/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-return */
import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { OverallData, OverallDataSchema } from './schemas/overall-data.schema';
import { StringHour, StringHourSchema } from './schemas/string-hour.schema';
import { GroupedEfficiencyDto } from './dto/grouped-efficiency.dto';
import * as moment from 'moment';
import { StringDay } from './schemas/string-day.schema';
import { DbService } from '../db/db.service';
import { GetDataDto } from './dto/get-data.dto';
import { getDynamicModel } from 'src/db/dynamicModel';
import { StringDaySchema } from 'src/dashboard/schemas/string-day.schema';
import { DateTime } from 'luxon';
@Injectable()
export class SolarAnalyticsService {
  constructor(private readonly dynamicMongoose: DbService) { }

  async getStrings(Plant: string, devId: string, mppt: string) {
    try {
      const transformedPlantName = Plant
      .trim()
      .replace(/[-\s]+/g, '_')            // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '')
      const connection = this.dynamicMongoose.getConnection(
        `${transformedPlantName}`,
      );

      const OverallDataModel = getDynamicModel<OverallData>(
        connection,
        OverallData.name,
        OverallDataSchema,
        'DY_IL_PL_PRD',
      );

      const pipeline = [
        {
          $match: {
            'dataItemMap.Plant': Plant, // Use plantName here
            'dataItemMap.sn': devId,
            'dataItemMap.MPPT': mppt,
          },
        },
        { $group: { _id: '$dataItemMap.Strings' } },
        {
          $project: {
            _id: 0,
            value: '$_id',
            label: '$_id',
          },
        },
      ];

      const results = await OverallDataModel.aggregate(pipeline).exec();
      return results;
    } catch (error) {
      throw new HttpException(
        { error: error.message },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

async getGroupedEfficiency(dto: GroupedEfficiencyDto) {
  try {
    const { start_date, end_date, plant, inverter, mppt, string } = dto;

    const transformedPlantName = plant
      .trim()
      .replace(/[-\s]+/g, '_')
      .replace(/[^a-zA-Z0-9_]/g, '');

    const connection = this.dynamicMongoose.getConnection(transformedPlantName);

    const StringHourModel = getDynamicModel<StringHour>(
      connection,
      StringHour.name,
      StringHourSchema,
      'HR_IL_PRD',
    );

    const startDateLuxon = DateTime.fromISO(start_date, { zone: 'Asia/Karachi' }).startOf('day');
    const endDateLuxon = DateTime.fromISO(end_date, { zone: 'Asia/Karachi' }).endOf('day');

    const startDate = startDateLuxon.toFormat('yyyy-MM-dd');
    const endDate = endDateLuxon.plus({ days: 1 }).toFormat('yyyy-MM-dd'); // exclusive upper bound

    const baseQuery: any = {
      Plant: plant,
      Day_Hour: {
        $gte: startDate,
        $lt: endDate,
      },
    };

    // 🔍 Pre-calculate capacity maps with only non-zero wattPerString
    const capacityResults = await StringHourModel.aggregate([
  {
    $addFields: {
      wattPerString: {
        $convert: {
          input: '$Watt/String',
          to: 'double',
          onError: 0,
          onNull: 0,
        },
      },
    },
  },
  {
    $match: {
      ...baseQuery,
      wattPerString: { $gt: 0 },      // ✅ only valid values
      Strings: { $ne: '' },           // ✅ no empty strings
    },
  },
  {
    $group: {
      _id: {
        sn: '$sn',
        MPPT: '$MPPT',
        Strings: '$Strings',
      },
      stringCapacity: { $max: '$wattPerString' },
    },
  },
  {
    $group: {
      _id: {
        sn: '$_id.sn',
        MPPT: '$_id.MPPT',
      },
      totalCapacity: { $sum: '$stringCapacity' },
    },
  },
]).exec();

// console.log('Capacity Results (MPPT):', capacityResults);





    const mpptCapMap = new Map<string, number>();
    const inverterCapMap = new Map<string, number>();

    for (const entry of capacityResults) {
      const mpptKey = entry._id.MPPT;
      const invKey = entry._id.sn;
      const cap = (entry.totalCapacity || 0) / 1000;

       if (mpptKey) {
    mpptCapMap.set(mpptKey, cap); // don't sum — already per MPPT
  }

      if (invKey) {
        const existing = inverterCapMap.get(invKey) || 0;
        inverterCapMap.set(invKey, existing + cap);
      }
    }

    // 🔄 Main query
    const query = { ...baseQuery };
    if (inverter) query['sn'] = inverter;
    if (mppt) query['MPPT'] = mppt;
    if (string) query['Strings'] = string;

    const pipeline = [
      { $match: query },
      {
        $addFields: {
          wattPerString: {
            $convert: {
              input: '$Watt/String',
              to: 'double',
              onError: 0,
              onNull: 0,
            },
          },
        },
      },
      {
        $group: {
          _id: {
            Day_Hour: '$Day_Hour',
            Plant: '$Plant',
            ...(inverter ? { sn: '$sn' } : {}),
            ...(mppt ? { MPPT: '$MPPT' } : {}),
            ...(string ? { Strings: '$Strings', WattPerString: '$wattPerString' } : {}),
            ...(plant ? { PlantCapacity: '$Plant Capacity' } : {}),
          },
          P_abd_sum: { $sum: '$P_abd' },
        },
      },
      { $sort: { '_id.Day_Hour': 1 as 1 | -1 } },
    ];

    const results = await StringHourModel.aggregate(pipeline).exec();

    return results.map((result) => {
      if (!result._id.Day_Hour) return { ...result, Hour: null };

      const [dateOnly, hourStr] = result._id.Day_Hour.split(' ');
      const hour = parseInt(hourStr, 10);
      if (isNaN(hour)) return { ...result, Hour: null };

      const wattPerString = Number(result._id?.WattPerString) || 0;
      const plantCapacity = parseFloat(result._id?.PlantCapacity || '0');
      const mpptKey = result._id?.MPPT;
      const invKey = result._id?.sn;

      let denominator = 0;

      if (string) {
        denominator = wattPerString / 1000;
      } else if (mppt) {
        denominator = mpptCapMap.get(mpptKey) || 0;
      } else if (inverter) {
        denominator = inverterCapMap.get(invKey) || 0;
      } else if (!isNaN(plantCapacity) && plantCapacity > 0) {
        denominator = plantCapacity;
      }
    //  console.log("MPPT Capacities:", Object.fromEntries(mpptCapMap.entries()));
//     console.log('Looking for MPPT key:', mpptKey);
// console.log('MPPT Capacity:', mpptCapMap.get(mpptKey));
      const efficiency = denominator > 0 ? (result.P_abd_sum / denominator) * 100 : 0;
      const efficiency1 = result.P_abd_sum;

      return {
        Day_Hour: dateOnly,
        Hour: hour,
        Plant: result._id.Plant,
        P_abd_sum: efficiency,
        power: efficiency1,
        Capacity: denominator,
        ...(inverter && { sn: result._id.sn }),
        ...(mppt && { MPPT: result._id.MPPT }),
        ...(string && { Strings: result._id.Strings }),
      };
    });
  } catch (error) {
    throw new Error(`Error fetching efficiency data: ${error.message}`);
  }
}


  //generation and cost
  async getData(dto: GetDataDto) {
    const { start_date, end_date, plant, inverter, mppt, string, option, ph } =
      dto;
    const transformedPlantName = plant
      .trim()
      .replace(/[-\s]+/g, '_')            // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '')
    const connection = this.dynamicMongoose.getConnection(
      `${transformedPlantName}`,
    );

    const StringDayModel = getDynamicModel<StringDay>(
      connection,
      StringDay.name,
      StringDaySchema,
      'DY_IL_PRD',
    );
    const matchStage = {
      $match: {
        Day: { $gte: start_date, $lte: end_date },
        Plant: plant,
      },
    };

    if (inverter) matchStage.$match['sn'] = inverter;
    if (mppt) matchStage.$match['MPPT'] = mppt;
    if (string) matchStage.$match['Strings'] = string;

    let groupStage;
    if (option === 1) {
      groupStage = {
        $group: {
          _id: {
            date: '$Day',
            plant: '$Plant',
            inverter: inverter ? '$sn' : null,
            mppt: mppt ? '$MPPT' : null,
            string: string ? '$Strings' : null,
          },
          total_P_abd: { $sum: '$P_abd' },
          P_abd: { $first: '$P_abd' }, // Include first P_abd value
        },
      };
    } else if (option === 2) {
      groupStage = {
        $group: {
          _id: {
            date: {
              $toString: {
                $isoWeek: {
                  $dateFromString: {
                    dateString: '$Day',
                    format: '%Y-%m-%d',
                  },
                },
              },
            },
            plant: '$Plant',
            inverter: inverter ? '$sn' : null,
            mppt: mppt ? '$MPPT' : null,
            string: string ? '$Strings' : null,
          },
          total_P_abd: { $sum: '$P_abd' },
          P_abd: { $first: '$P_abd' }, // Include first P_abd value
        },
      };
    } else if (option === 3) {
      // Group by Month
      groupStage = {
        $group: {
          _id: {
            date: {
              $toString: {
                $month: {
                  $dateFromString: {
                    dateString: '$Day',
                    format: '%Y-%m-%d',
                  },
                },
              },
            },
            year: { $year: { $dateFromString: { dateString: '$Day' } } },
            plant: '$Plant',
            inverter: inverter ? '$sn' : null,
            mppt: mppt ? '$MPPT' : null,
            string: string ? '$Strings' : null,
          },
          total_P_abd: { $sum: '$P_abd' },
          P_abd: { $first: '$P_abd' }, // Include first P_abd value
        },
      };
    } else {
      groupStage = {
        $group: {
          _id: {
            month: { $month: '$Day' },
            year: { $year: '$Day' },
            plant: '$Plant',
          },
          total_P_abd: { $sum: '$P_abd' },
        },
      };
    }

    const projectStage = {
      $project: {
        _id: 0,
        date:
          option === 2
            ? { $concat: ['Week ', '$_id.date'] }
            : option === 3
              ? {
                $arrayElemAt: [
                  [
                    '',
                    'January',
                    'February',
                    'March',
                    'April',
                    'May',
                    'June',
                    'July',
                    'August',
                    'September',
                    'October',
                    'November',
                    'December',
                  ],
                  { $toInt: '$_id.date' },
                ],
              }
              : '$_id.date',
        year: option === 3 ? '$_id.year' : null,
        plant: '$_id.plant',
        inverter: '$_id.inverter',
        mppt: '$_id.mppt',
        string: '$_id.string',
        sum_abd: { $multiply: ['$total_P_abd', ph] },
        P_abd: '$total_P_abd',
      },
    };

    const pipeline = [matchStage, groupStage, projectStage];
    return StringDayModel.aggregate(pipeline);
  }

  async getGrouped(dto: GroupedEfficiencyDto) {
    try {
      const { start_date, end_date, plant, inverter, mppt, string } = dto;
      const transformedPlantName = plant
        .trim()
      .replace(/[-\s]+/g, '_')            // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '')
      const connection = this.dynamicMongoose.getConnection(
        `${transformedPlantName}`,
      );
      const StringHourModel = getDynamicModel<StringHour>(
        connection,
        StringHour.name,
        StringHourSchema,
        'HR_IL_PRD',
      );
      const startDate = moment(start_date, 'YYYY-MM-DD').toDate();
      const endDate = moment(end_date, 'YYYY-MM-DD').add(1, 'days').toDate();

      const query: any = {
        Plant: plant,
        Day_Hour: {
          $gte: moment(startDate).format('YYYY-MM-DD'),
          $lte: moment(endDate).format('YYYY-MM-DD'),
        },
      };
      if (inverter) query.sn = inverter;
      if (mppt) query.MPPT = mppt;
      if (string) query.Strings = string;

      const pipeline = [
        { $match: query },
        {
          $group: {
            _id: {
              Day_Hour: '$Day_Hour',
              Plant: '$Plant',
              sn: inverter ? '$sn' : null,
              MPPT: mppt ? '$MPPT' : null,
              Strings: string ? '$Strings' : null,
            },
            P_abd_sum: { $sum: '$P_abd' },
          },
        },
        { $sort: { '_id.Day_Hour': 1 as 1 | -1 } },
      ];

      const results = await StringHourModel.aggregate(pipeline).exec();

      return results.map((result) => {
        if (!result._id.Day_Hour) {
          console.error('Error: Day_Hour is null or undefined!', result);
          return { ...result, Hour: null };
        }
        // Split Day_Hour to get hour (format: "YYYY-MM-DD H")
        const parts = result._id.Day_Hour.split(' '); // ["2024-09-21", "0"]
        const dateOnly = parts[0];
        const hour = parseInt(parts[1], 10); // Convert "0" to 0 (integer)
        if (isNaN(hour)) {
          console.error('Error: Invalid Hour!', result._id.Day_Hour);
          return { ...result, Hour: null };
        }
        const output: any = {
          Day_Hour: dateOnly,
          Hour: isNaN(hour) ? null : hour,
          Plant: result._id.Plant,
          P_abd_sum: result.P_abd_sum,
          ...(inverter && { sn: result._id.sn }),
          ...(mppt && { MPPT: result._id.MPPT }),
          ...(string && { Strings: result._id.Strings }),
        };
        return output;
      });
    } catch (error) {
      throw new Error(`Error fetching efficiency data: ${error.message}`);
    }
  }
  //waterfall
  async getwaterfall(dto: GroupedEfficiencyDto) {
    const { start_date, end_date, plant, inverter, mppt, string } = dto;
    const transformedPlantName = plant
     .trim()
      .replace(/[-\s]+/g, '_')            // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '')
    const connection = this.dynamicMongoose.getConnection(
      `${transformedPlantName}`,
    );
    const StringDayModel = getDynamicModel<StringDay>(
      connection,
      StringDay.name,
      StringDaySchema,
      'DY_IL_PRD',
    );
    // Parse dates
    const startDate = moment(start_date, 'YYYY-MM-DD').format('YYYY-MM-DD');
    const endDate = moment(end_date, 'YYYY-MM-DD').format('YYYY-MM-DD');

    // Build the aggregation pipeline
    const pipeline: any[] = [
      {
        $match: {
          Day: { $gte: startDate, $lte: endDate },
          Plant: plant,
          ...(inverter ? { sn: inverter } : {}),
          ...(mppt ? { MPPT: mppt } : {}),
          ...(string ? { Strings: string } : {}),
        },
      },
      {
        $group: {
          _id: { month: { $substr: ['$Day', 0, 7] } },
          total_P_abd: { $sum: '$P_abd' },
        },
      },
      { $sort: { '_id.month': 1 } },
    ];

    // Execute the aggregation query
    const records = await StringDayModel.aggregate(pipeline);

    // Prepare result data
    let previousValue = 0;
    const result = records.map((record) => {
      const monthYear = record._id.month;
      const value = record.total_P_abd;
      const diffValue = parseFloat((value - previousValue).toFixed(2));

      previousValue = value;

      return {
        category: monthYear,
        value: diffValue,
        open: diffValue,
        stepValue: parseFloat(value.toFixed(2)),
        displayValue: diffValue,
      };
    });

    return result;
  }
}
