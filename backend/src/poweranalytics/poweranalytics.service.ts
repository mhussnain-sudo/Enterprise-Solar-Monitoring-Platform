/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable prefer-const */
/* eslint-disable @typescript-eslint/prefer-as-const */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
// power.service.ts
import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { CalculatePowerDto } from './dto/calculate-power.dto';
import { CalculatePowerDayDto } from './dto/active_power_day.dto';
import { CalculatePowerWeekDto } from './dto/active_power_weekday.dto';
import { CalculateActivePowerWeek1Dto } from './dto/calculate_active_power_week1.dto';
import { CalculateActivePowerHourWeek1Dto } from './dto/active_power_hour_week1.dto';
import { startOfISOWeek, endOfISOWeek, addWeeks, parseISO } from 'date-fns';

import { ActivePeakPowerDto } from './dto/active-peak-power.dto';
import { ActivePowerWeekdayDto } from './dto/active_power_monday.dto';
import { PipelineStage } from 'mongoose';
import * as moment from 'moment';
import { DbService } from 'src/db/db.service';
import { getDynamicModel } from 'src/db/dynamicModel';
import { GmHourly, GmHourlySchema } from './schemas/gm-hourly.schema';

@Injectable()
export class PowerService {
  constructor(private readonly dynamicMongoose: DbService) { }
  // Tab 1  HOUR WISE CONSUMPTION
  async calculateActivePower(payload: CalculatePowerDto) {
    try {
      const { start_date, end_date, peakhour, nonpeakhour, plant } = payload;
      if (!plant) {
        throw new HttpException('plant is required', HttpStatus.BAD_REQUEST);
      }
      const transformedPlantName = plant
       .trim()
      .replace(/[-\s]+/g, '_')            // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '')
      const connection = this.dynamicMongoose.getConnection(
        `${transformedPlantName}`,
      );

      // Use dynamic models
      const gmHourlyModel = getDynamicModel<GmHourly>(
        connection,
        GmHourly.name,
        GmHourlySchema,
        'HR_OD_PRD',
      );
      if (!start_date || !end_date) {
        throw new HttpException(
          'start_date and end_date are required',
          HttpStatus.BAD_REQUEST,
        );
      }

      const pipeline = [
        { $match: { Day: { $gte: start_date, $lte: end_date }, Plant: plant } },
        {
          $project: {
            hour: { $arrayElemAt: [{ $split: ['$Day_Hour', ' '] }, 1] },
            active_power: 1,
          },
        },
        {
          $group: {
            _id: '$hour',
            average_active_power: { $sum: '$active_power' },
          },
        },
        // eslint-disable-next-line @typescript-eslint/prefer-as-const
        { $sort: { _id: 1 as 1 } },
      ];

      const results = await gmHourlyModel.aggregate(pipeline);

      return {
        data: results.map((result) => {
          const hour = result._id.padStart(2, '0');
          const averagePower = result.average_active_power;
          const hourInt = parseInt(hour, 10);
          const costMultiplier =
            (hourInt >= 0 && hourInt <= 18) || hourInt === 23
              ? nonpeakhour
              : hourInt >= 19 && hourInt <= 22
                ? peakhour
                : 0;
          const cost = averagePower * costMultiplier;

          return {
            hour,
            value: parseFloat(averagePower.toFixed(2)),
            cost: parseFloat(cost.toFixed(2)),
          };
        }),
      };
    } catch (error) {
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }
  // Tab 1  SHIFT WISE CONSUMPTION
  async calculateActivePowerGroup(payload: CalculatePowerDto) {
    try {
      const { start_date, end_date, plant, peakhour, nonpeakhour } = payload;
      const transformedPlantName = plant
        .trim()
      .replace(/[-\s]+/g, '_')            // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '')
      const connection = this.dynamicMongoose.getConnection(
        `${transformedPlantName}`,
      );

      // Use dynamic models
      const gmHourlyModel = getDynamicModel<GmHourly>(
        connection,
        GmHourly.name,
        GmHourlySchema,
        'HR_OD_PRD',
      );
      if (!start_date || !end_date) {
        throw new HttpException(
          'start_date and end_date are required',
          HttpStatus.BAD_REQUEST,
        );
      }

      const pipeline = [
        { $match: { Day: { $gte: start_date, $lte: end_date }, Plant: plant } },
        {
          $project: {
            hour: {
              $toInt: { $arrayElemAt: [{ $split: ['$Day_Hour', ' '] }, 1] },
            },
            active_power: 1,
          },
        },
        {
          $project: {
            hour_range: {
              $switch: {
                branches: [
                  { case: { $lt: ['$hour', 6] }, then: '0-6' },
                  { case: { $lt: ['$hour', 12] }, then: '6-12' },
                  { case: { $lt: ['$hour', 18] }, then: '12-18' },
                  { case: { $lt: ['$hour', 24] }, then: '18-24' },
                ],
                default: 'Unknown',
              },
            },
            active_power: 1,
          },
        },
        {
          $group: {
            _id: '$hour_range',
            total_active_power: { $sum: '$active_power' },
          },
        },
        { $sort: { _id: 1 as 1 } },
      ];

      const results = await gmHourlyModel.aggregate(pipeline);

      const response_data = results.map((result) => {
        const hour_range = result._id;
        const total_power = result.total_active_power;
        const cost_multiplier = hour_range === '18-24' ? peakhour : nonpeakhour;
        const cost = total_power * cost_multiplier;

        return {
          hour_range,
          value: parseFloat(total_power.toFixed(2)),
          cost: parseFloat(cost.toFixed(2)),
        };
      });

      return { data: response_data };
    } catch (error) {
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }
  // Tab 1  POWER CONSUMPTION
  async calculateActivePowerDay(payload: CalculatePowerDayDto) {
    try {
      const { start_date, end_date, plant, tarrif, option = 1 } = payload;
      if (!plant) {
        throw new HttpException('plant is required', HttpStatus.BAD_REQUEST);
      }
      const transformedPlantName = plant
        .trim()
      .replace(/[-\s]+/g, '_')            // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '')
      const connection = this.dynamicMongoose.getConnection(
        `${transformedPlantName}`,
      );

      // Use dynamic models
      const gmHourlyModel = getDynamicModel<GmHourly>(
        connection,
        GmHourly.name,
        GmHourlySchema,
        'HR_OD_PRD',
      );
      if (!start_date || !end_date) {
        throw new HttpException(
          'start_date and end_date are required',
          HttpStatus.BAD_REQUEST,
        );
      }
      if (![1, 2, 3].includes(option)) {
        throw new HttpException(
          'Invalid option. Must be 1, 2, or 3',
          HttpStatus.BAD_REQUEST,
        );
      }

      const matchStage: any = {
        $match: { Day: { $gte: start_date, $lte: end_date } },
      };
      if (plant) {
        matchStage.$match.Plant = plant;
      }

      let groupStage;
      let sortStage = { $sort: { _id: 1 } };

      if (option === 1) {
        groupStage = {
          $group: {
            _id: '$Day',
            total_active_power: { $sum: '$active_power' },
          },
        };
      } else if (option === 2) {
        groupStage = {
          $group: {
            _id: { $isoWeek: { $dateFromString: { dateString: '$Day' } } },
            total_active_power: { $sum: '$active_power' },
          },
        };
      } else {
        groupStage = {
          $group: {
            _id: { $month: { $dateFromString: { dateString: '$Day' } } },
            total_active_power: { $sum: '$active_power' },
          },
        };
      }

      const pipeline = [matchStage, groupStage, sortStage];
      const results = await gmHourlyModel.aggregate(pipeline);

      // Month names array
      const monthNames = [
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
      ];

      return {
        data: results.map((result) => {
          const groupKey = result._id;
          const totalPower = result.total_active_power;
          const cost = totalPower * (tarrif ?? 0);

          let groupLabel;
          if (option === 1) {
            groupLabel = groupKey;
          } else if (option === 2) {
            groupLabel = `Week ${groupKey}`;
          } else {
            // ⬇️ Here replace "Month X" with real month name
            groupLabel = monthNames[groupKey - 1]; // month number 1-12 to index 0-11
          }

          return {
            group: groupLabel,
            value: parseFloat(totalPower.toFixed(2)),
            cost: parseFloat(cost.toFixed(2)),
          };
        }),
      };
    } catch (error) {
      throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  // Tab 1  DAY WISE CONSUMPTION
 async activePowerWeekday(payload: CalculatePowerWeekDto) {
  try {
    const { start_date, end_date, aggregation, plant } = payload;
    const transformedPlantName = plant
      .trim()
      .replace(/[-\s]+/g, '_')
      .replace(/[^a-zA-Z0-9_]/g, '');

    const connection = this.dynamicMongoose.getConnection(`${transformedPlantName}`);

    const gmHourlyModel = getDynamicModel<GmHourly>(
      connection,
      GmHourly.name,
      GmHourlySchema,
      'HR_OD_PRD',
    );

    if (!start_date || !end_date) {
      throw new HttpException(
        'start_date and end_date are required',
        HttpStatus.BAD_REQUEST,
      );
    }

    const pipeline: PipelineStage[] = [
  {
    $match: {
      Day: { $gte: start_date, $lte: end_date },
      Plant: plant,
    },
  },
  {
    $project: {
      parsedDate: { $dateFromString: { dateString: '$Day' } },
      active_power: 1,
    },
  },
  {
    // Group by date (Day) to get total power per day
    $group: {
      _id: '$parsedDate',
      totalPowerPerDay: { $sum: '$active_power' },
    },
  },
  {
    // Extract weekday from the actual date
    $project: {
      weekday: { $isoDayOfWeek: '$_id' },
      totalPowerPerDay: 1,
    },
  },
  {
    // Group by weekday (1=Mon ... 7=Sun)
    $group: {
      _id: '$weekday',
      sumPower: { $sum: '$totalPowerPerDay' },
      count: { $sum: 1 },
    },
  },
  {
    $project: {
      _id: 0,
      weekday: '$_id',
      value: {
        $cond: [
          { $eq: [aggregation, 1] },
          { $round: ['$sumPower', 2] },
          {
            $cond: [
              { $eq: ['$count', 1] },
              { $round: ['$sumPower', 2] },
              { $round: [{ $divide: ['$sumPower', '$count'] }, 2] },
            ],
          },
        ],
      },
    },
  },
  {
    $sort: { weekday: 1 as 1 | -1 },
  },
];



    const results = await gmHourlyModel.aggregate(pipeline);

    const weekdayMap = {
      1: 'Monday',
      2: 'Tuesday',
      3: 'Wednesday',
      4: 'Thursday',
      5: 'Friday',
      6: 'Saturday',
      7: 'Sunday',
    };

    const responseData = results.map((result) => ({
      weekday: weekdayMap[result.weekday],
      value: result.value,
    }));

    return { data: responseData };
  } catch (error) {
    throw new HttpException(error.message, HttpStatus.INTERNAL_SERVER_ERROR);
  }
}

  // Tab 2  WEEKLY POWER CONSUMPTION
  async calculateActivePowerWeek1(payload: CalculateActivePowerWeek1Dto) {
    try {
      const { week_numbers, year, plant } = payload;
      const transformedPlantName = plant
        .trim()
      .replace(/[-\s]+/g, '_')            // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '')
      const connection = this.dynamicMongoose.getConnection(
        `${transformedPlantName}`,
      );

      // Use dynamic models
      const gmHourlyModel = getDynamicModel<GmHourly>(
        connection,
        GmHourly.name,
        GmHourlySchema,
        'HR_OD_PRD',
      );
      // Aggregation Pipeline
      const pipeline: any[] = [
        {
          $match: { Plant: plant },
        },
        {
          $project: {
            day: {
              $dateToString: {
                format: '%Y-%m-%d',
                date: { $dateFromString: { dateString: '$Day' } },
              },
            },
            weekday: {
              $dayOfWeek: { $dateFromString: { dateString: '$Day' } },
            },
            week_number: {
              $isoWeek: { $dateFromString: { dateString: '$Day' } },
            },
            year: { $year: { $dateFromString: { dateString: '$Day' } } },
            active_power: 1,
          },
        },
        {
          $match: {
            week_number: { $in: week_numbers },
            year: year,
          },
        },
        {
          $group: {
            _id: {
              day: '$day',
              weekday: '$weekday',
              week_number: '$week_number',
            },
            total_P_abd: { $sum: '$active_power' },
          },
        },
        {
          $sort: { '_id.week_number': 1, '_id.weekday': 1 },
        },
      ];

      const results = await gmHourlyModel.aggregate(pipeline);

      // Prepare the response data
      const week_data: Record<number, any> = {
        1: {},
        2: {},
        3: {},
        4: {},
        5: {},
        6: {},
        7: {},
      };

      for (const result of results) {
        const week_number = result._id.week_number;
        const weekday = result._id.weekday;
        const total_P_abd = result.total_P_abd;

        const weekday_name = [
          'Sunday',
          'Monday',
          'Tuesday',
          'Wednesday',
          'Thursday',
          'Friday',
          'Saturday',
        ][weekday - 1];

        if (!week_data[weekday][`week${week_number}`]) {
          week_data[weekday][`week${week_number}`] =
            Math.round(total_P_abd * 100) / 100;
        }
      }

      const response_data = [
        { weekday: 'Monday', week_data: [week_data[2]] },
        { weekday: 'Tuesday', week_data: [week_data[3]] },
        { weekday: 'Wednesday', week_data: [week_data[4]] },
        { weekday: 'Thursday', week_data: [week_data[5]] },
        { weekday: 'Friday', week_data: [week_data[6]] },
        { weekday: 'Saturday', week_data: [week_data[7]] },
        { weekday: 'Sunday', week_data: [week_data[1]] },
      ];

      return { data: response_data };
    } catch (error) {
      return { error: error.message };
    }
  }
  // Tab 2  HOURLY POWER CONSUMPTION
  async calculateActivePowerHourWeek1(
    dto: CalculateActivePowerHourWeek1Dto,
  ): Promise<any> {
    try {
      const { week_number, year, plant, option } = dto;
      const transformedPlantName = plant
        .trim()
      .replace(/[-\s]+/g, '_')            // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '')
      const connection = this.dynamicMongoose.getConnection(
        `${transformedPlantName}`,
      );

      // Use dynamic models
      const gmHourlyModel = getDynamicModel<GmHourly>(
        connection,
        GmHourly.name,
        GmHourlySchema,
        'HR_OD_PRD',
      );
      // ✅ Use your original logic to calculate weekly date ranges
      const dateRanges = week_number.map((week) => {
  const janFirst = new Date(`${year}-01-01`);
  const janFourth = new Date(`${year}-01-04`);
  const startOfFirstISOWeek = startOfISOWeek(janFourth);

  // Calculate week start
  let startOfWeek = addWeeks(startOfFirstISOWeek, week - 1);
  let endOfWeek = endOfISOWeek(startOfWeek);

  // ✅ Special case for week 1: include Jan 1–3 if week starts after Jan 1
  if (week === 1 && startOfWeek > janFirst) {
    startOfWeek = janFirst;
  }

  return {
    start: startOfWeek.toISOString().split('T')[0],
    end: endOfWeek.toISOString().split('T')[0],
  };
});

      // Create aggregation pipeline
      const pipeline: PipelineStage[] = [
  {
    $match: {
      $or: dateRanges.map((range) => ({
        Day: { $gte: range.start, $lte: range.end },
      })),
      Day_Hour: { $regex: /^\d{4}-\d{2}-\d{2} \d{1,2}$/ },
      Plant: plant,
    },
  },
  {
    $project: {
      date: { $arrayElemAt: [{ $split: ['$Day_Hour', ' '] }, 0] },
      hour_raw: { $arrayElemAt: [{ $split: ['$Day_Hour', ' '] }, 1] },
      active_power: 1,
    },
  },
  {
    $project: {
      date: 1,
      hour: {
        $cond: {
          if: { $lt: [{ $toInt: '$hour_raw' }, 10] },
          then: { $concat: ['0', '$hour_raw'] },
          else: '$hour_raw',
        },
      },
      active_power: 1,
    },
  },
  {
    // First: group by (date, hour)
    $group: {
      _id: { date: '$date', hour: '$hour' },
      totalPowerPerHour: { $sum: '$active_power' },
    },
  },
  {
    // Extract weekday and keep hour
    $project: {
      hour: '$_id.hour',
      date: { $dateFromString: { dateString: '$_id.date' } },
      totalPowerPerHour: 1,
    },
  },
  {
  $project: {
    hour: 1,
    weekday: {
      $let: {
        vars: {
          dow: { $dayOfWeek: '$date' }, // MongoDB: Sunday=1, Monday=2, ..., Saturday=7
        },
        in: {
          $cond: [
            { $eq: ['$$dow', 1] }, // If Sunday
            7,                     // → Make it 7 (i.e. Sunday at end)
            { $subtract: ['$$dow', 1] }, // Otherwise shift: Monday=1, Tuesday=2, ...
          ],
        },
      },
    },
    totalPowerPerHour: 1,
  },
},

  {
    // Now group by (hour, weekday) and average across days
    $group: {
      _id: { hour: '$hour', weekday: '$weekday' },
      total_active_power:
        option === 1
          ? { $sum: '$totalPowerPerHour' }
          : { $avg: '$totalPowerPerHour' },
    },
  },
  {
    $sort: {
      '_id.hour': 1 as 1,
      '_id.weekday': 1 as 1,
    },
  },
];


      const results = await gmHourlyModel.aggregate(pipeline);

      const hourData: Record<string, Record<number, number>> = {};
      for (let i = 0; i < 24; i++) {
        hourData[i.toString().padStart(2, '0')] = {
          1: 0, // Monday
    2: 0, // Tuesday
    3: 0, // Wednesday
    4: 0, // Thursday
    5: 0, // Friday
    6: 0, // Saturday
    7: 0, // Sunday
        };
      }

      for (const result of results) {
        const hour = result._id.hour;
        const weekday = result._id.weekday;
        const totalActivePower = result.total_active_power;
        hourData[hour][weekday] = Math.round(totalActivePower * 100) / 100;
      }

      const weekdayNames = [
         'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
      ];

      // Always output hours 00-23 in order
      const responseData: Array<{ hour: string; weekdays: Record<string, number> }> = [];
      for (let i = 0; i < 24; i++) {
        const hour = i.toString().padStart(2, '0');
        const weekdays = hourData[hour];
        responseData.push({
          hour,
          weekdays: Object.entries(weekdays).reduce((acc: Record<string, number>, [weekday, value]) => {
            acc[weekdayNames[parseInt(weekday) - 1]] = value;
            return acc;
          }, {}),
        });
      }
      return { data: responseData };
    } catch (error) {
      throw new Error(`Aggregation Error: ${error.message}`);
    }
  }
  // Tab 3rd  PEAK HOUR
  async getActivePeakPower(dto: ActivePeakPowerDto): Promise<any> {
    try {
      const { start_date, end_date, plant } = dto;
      const transformedPlantName = plant
        .trim()
      .replace(/[-\s]+/g, '_')            // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '')
      const connection = this.dynamicMongoose.getConnection(
        `${transformedPlantName}`,
      );

      // Use dynamic models
      const gmHourlyModel = getDynamicModel<GmHourly>(
        connection,
        GmHourly.name,
        GmHourlySchema,
        'HR_OD_PRD',
      );
      const pipeline: PipelineStage[] = [
        {
          $match: {
            Day: { $gte: start_date, $lte: end_date },
            Plant: plant,
          },
        },
        {
          $addFields: {
            hour: {
              $arrayElemAt: [{ $split: ['$Day_Hour', ' '] }, 1],
            },
          },
        },
        { $sort: { active_power: -1 as const } }, // sort descending to get peak
        {
          $group: {
            _id: '$Day',
            max_active_power: { $first: '$active_power' },
            hour_with_max_power: { $first: '$hour' },
          },
        },
        { $sort: { _id: 1 as const } },
      ];

      const results = await gmHourlyModel.aggregate(pipeline);

      return {
        data: results.map((result) => ({
          date: result._id, // ✅ _id is your date now
          hour: result.hour_with_max_power?.padStart(2, '0') || '--',
          max_active_power: result.max_active_power
            ? Math.round(result.max_active_power * 100) / 100
            : 0,
        })),
      };
    } catch (error) {
      throw new Error(`Aggregation Error: ${error.message}`);
    }
  }
  // Tab 3rd  HOURLY COMPARISON
  async getActivePowerHourlyComparison(dto: ActivePeakPowerDto) {
    const { start_date, end_date, plant } = dto;
    const transformedPlantName = plant
      .trim()
      .replace(/[-\s]+/g, '_')            // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '') 
    const connection = this.dynamicMongoose.getConnection(
      `${transformedPlantName}`,
    );

    // Use dynamic models
    const gmHourlyModel = getDynamicModel<GmHourly>(
      connection,
      GmHourly.name,
      GmHourlySchema,
      'HR_OD_PRD',
    );
    const formattedStart = moment(start_date, 'YYYY-MM-DD').format(
      'YYYY-MM-DD',
    );
    const formattedEnd = moment(end_date, 'YYYY-MM-DD').format('YYYY-MM-DD');

    const query = {
      $or: [
        { Day_Hour: { $regex: `^${formattedStart}` } },
        { Day_Hour: { $regex: `^${formattedEnd}` } },
      ],
      Plant: plant,
    };

    const pipeline: PipelineStage[] = [
      { $match: query },
      {
        $group: {
          _id: {
            date: { $substr: ['$Day_Hour', 0, 10] },
            hour: { $toInt: { $substr: ['$Day_Hour', 11, 2] } },
          },
          avg_u: { $sum: '$active_power' },
        },
      },
      {
        $group: {
          _id: '$_id.date',
          hourly_values: {
            $push: {
              hour: '$_id.hour',
              value: '$avg_u',
            },
          },
        },
      },
      {
        $sort: { _id: 1 as const },
      },
    ];

    const results = await gmHourlyModel.aggregate(pipeline);

    return results.map((result) => ({
      date: result._id,
      hourly_values: result.hourly_values,
    }));
  }
  // Tab 3rd  LAST VS BUSIEST WEEKDAY
  async getActivePowerByWeekday(dto: ActivePowerWeekdayDto) {
    const { start_date, end_date, plant, weekday } = dto;
    const transformedPlantName = plant
      .trim()
      .replace(/[-\s]+/g, '_')            // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '') 
    const connection = this.dynamicMongoose.getConnection(
      `${transformedPlantName}`,
    );

    // Use dynamic models
    const gmHourlyModel = getDynamicModel<GmHourly>(
      connection,
      GmHourly.name,
      GmHourlySchema,
      'HR_OD_PRD',
    );
    const weekdayMap = {
      Monday: 1,
      Tuesday: 2,
      Wednesday: 3,
      Thursday: 4,
      Friday: 5,
      Saturday: 6,
      Sunday: 7,
    };

    if (!(weekday in weekdayMap)) {
      throw new Error('Invalid weekday specified');
    }

    const weekdayNumber = weekdayMap[weekday];

    const query = {
      Day_Hour: {
        $gte: `${start_date} 00`,
        $lte: `${end_date} 23`,
      },
      Plant: plant,
    };

    const pipeline: PipelineStage[] = [
      { $match: query },
      {
        $group: {
          _id: {
            date: { $substr: ['$Day_Hour', 0, 10] },
            hour: { $toInt: { $substr: ['$Day_Hour', 11, 2] } },
          },
          avg_u: { $sum: '$active_power' },
        },
      },
      {
        $group: {
          _id: '$_id.date',
          hourly_values: {
            $push: {
              hour: '$_id.hour',
              value: '$avg_u',
            },
          },
          total_power: { $sum: '$avg_u' },
        },
      },
      { $sort: { _id: 1 as const } },
    ];

    const results = await gmHourlyModel.aggregate(pipeline);

    const weekdayResults = results
      .filter(
        (res) => moment(res._id, 'YYYY-MM-DD').isoWeekday() === weekdayNumber,
      )
      .map((res) => ({
        date: res._id,
        hourly_values: res.hourly_values,
        total_power: res.total_power,
      }));

    if (weekdayResults.length === 0) {
      return [];
    }

    const lastWeekday = weekdayResults[weekdayResults.length - 1];
    const busiestWeekday = weekdayResults.reduce((prev, current) =>
      current.total_power > prev.total_power ? current : prev,
    );

    return [
      {
        description: `Last ${weekday} (${lastWeekday.date})`,
        date: lastWeekday.date,
        hourly_values: lastWeekday.hourly_values,
      },
      {
        description: `Busy ${weekday} (${busiestWeekday.date})`,
        date: busiestWeekday.date,
        hourly_values: busiestWeekday.hourly_values,
      },
    ];
  }

  async getActivePowerByWeekend(dto: ActivePowerWeekdayDto) {
    const { start_date, end_date, plant, weekday: weekdayName } = dto;
    const transformedPlantName = plant
      .trim()
      .replace(/[-\s]+/g, '_')            // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '') 
    const connection = this.dynamicMongoose.getConnection(
      `${transformedPlantName}`,
    );

    // Use dynamic models
    const gmHourlyModel = getDynamicModel<GmHourly>(
      connection,
      GmHourly.name,
      GmHourlySchema,
      'HR_OD_PRD',
    );
    const weekdayMap = {
      Monday: 1,
      Tuesday: 2,
      Wednesday: 3,
      Thursday: 4,
      Friday: 5,
      Saturday: 6,
      Sunday: 7,
    };

    if (!(weekdayName in weekdayMap)) {
      throw new Error('Invalid weekday specified');
    }

    const weekdayNumber = weekdayMap[weekdayName];

    const query = {
      Day_Hour: {
        $gte: `${start_date} 00`,
        $lte: `${end_date} 23`,
      },
      Plant: plant,
    };

    const pipeline: PipelineStage[] = [
      { $match: query },
      {
        $group: {
          _id: {
            date: { $substr: ['$Day_Hour', 0, 10] },
            hour: { $toInt: { $substr: ['$Day_Hour', 11, 2] } },
          },
          avg_u: { $sum: '$active_power' },
        },
      },
      {
        $group: {
          _id: '$_id.date',
          hourly_values: {
            $push: {
              hour: '$_id.hour',
              value: '$avg_u',
            },
          },
          total_power: { $sum: '$avg_u' },
        },
      },
      { $sort: { _id: 1 as const } },
    ];

    const results = await gmHourlyModel.aggregate(pipeline);

    const filteredResults = results
      .filter(
        (res) => moment(res._id, 'YYYY-MM-DD').isoWeekday() === weekdayNumber,
      )
      .map((entry) => ({
        description: `${weekdayName} (${entry._id})`,
        date: entry._id,
        hourly_values: entry.hourly_values,
      }));

    return filteredResults;
  }
}
