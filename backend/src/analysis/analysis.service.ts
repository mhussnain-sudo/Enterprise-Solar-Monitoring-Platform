/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import * as moment from 'moment';
import { BadRequestException, Injectable } from '@nestjs/common';
import {
  FinalFormatRecord,
  FinalFormatSchema,
} from './schemas/final_format.schema';
import {
  AggregateDataDto,
  AttributeType,
  ResolutionType,
} from './dto/aggregate-data.dto';
import {
  StringHourlyRecord,
  StringHourlySchema,
} from './schemas/string_hourly.schema';
import { StringDay, StringDaySchema } from './schemas/sting_day.schema';
import { getDynamicModel } from 'src/db/dynamicModel';
import { DbService } from 'src/db/db.service';
@Injectable()
export class AnalysisService {
  constructor(private readonly dynamicMongoose: DbService) { }
  generateFiveMinTimestampsBetween(start: string, end: string): string[] {
  const timestamps: string[] = [];
  const current = moment(start).startOf('day');
  const endDate = moment(end).endOf('day');

  while (current <= endDate) {
    for (let i = 0; i < 24 * 60; i += 5) {
      timestamps.push(current.clone().add(i, 'minutes').format('YYYY-MM-DD HH:mm'));
    }
    current.add(1, 'day');
  }

  return timestamps;
}
generateHourlyTimestampsBetween(start: string, end: string): string[] {
  const timestamps: string[] = [];
  const current = moment(start).startOf('day');
  const endDate = moment(end).endOf('day');

  while (current <= endDate) {
    for (let h = 0; h < 24; h++) {
      timestamps.push(current.clone().hour(h).format('YYYY-MM-DD HH'));
    }
    current.add(1, 'day');
  }

  return timestamps;
}


generateEmptyValues(plant?: string, inverter?: string, mppt?: string, stringsList?: string[]): any[] {
  // Case 1: String level (most specific)
  if (plant && inverter && mppt && stringsList?.length) {
    return stringsList.map((s) => ({
      Strings: s,
      value1: 0,
      Plant: plant,
      sn: inverter,
      mppt: mppt,
    }));
  }

  // Case 2: MPPT level
  if (plant && inverter && mppt) {
    return [{ sn: inverter, value1: 0, mppt: mppt, Plant: plant }];
  }

  // Case 3: Inverter level
  if (plant && inverter) {
    return [{ sn: inverter, value1: 0, Plant: plant, mppt: '' }];
  }

  // Case 4: Plant only
  if (plant) {
    return [{ sn: '', value1: 0, Plant: plant }];
  }

  return [{ sn: '', value1: 0 }];
}



  async aggregateData(payload: AggregateDataDto): Promise<any> {
    const {
      start_date,
      end_date,
      plant,
      inverter,
      mppt,
      attribute,
      resolution,
    } = payload;
    if (!plant) {
      throw new BadRequestException('Plant is required.');
    }
    const transformedPlantName = plant
      .trim()
      .replace(/[-\s]+/g, '_')            // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '') 
    const connection = this.dynamicMongoose.getConnection(
      `${transformedPlantName}`,
    );

    // Use dynamic models
    const finalFormatModel = getDynamicModel<FinalFormatRecord>(
      connection,
      FinalFormatRecord.name,
      FinalFormatSchema,
      'FM_IL_PRD',
    );
    const stringHourlyModel = getDynamicModel<StringHourlyRecord>(
      connection,
      StringHourlyRecord.name,
      StringHourlySchema,
      'HR_IL_PRD',
    );
    const stringDayModel = getDynamicModel<StringDay>(
      connection,
      StringDay.name,
      StringDaySchema,
      'DY_IL_PRD',
    );
    if (!start_date || !end_date) {
      throw new BadRequestException('start_date and end_date are required.');
    }

    const startDateObj = `${start_date} 00:00:00`;
    const endDateObj = `${end_date} 23:59:59`;

    // ✅ Define Base Query
    const query: any = {
      timestamp: { $gte: startDateObj, $lte: endDateObj },
    };

    if (plant) query['Plant'] = plant;
    if (inverter) query['sn'] = inverter;
    if (mppt) query['MPPT'] = mppt;

    // ✅ MPPT Filter (Ensure valid MPPT values)
    const mpptFilter = {
      $expr: {
        $and: [{ $ne: ['$MPPT', null] }, { $ne: ['$MPPT', NaN] }],
      },
    };

    // ✅ Define Attribute Mapping
    let selectedAttribute: any = '$u'; // Default: Voltage
    if (attribute === AttributeType.Current) selectedAttribute = '$i';
    if (attribute === AttributeType.Power)
      selectedAttribute = { $multiply: ['$u', '$i'] }; // Only for 5min resolution

    let pipeline: any[] = [];

    // ✅ **Logic for Resolution Selection**

    // ✅ Case 1: `5min` Resolution (Keep existing logic, Fetch from `final_format`)
    
if (resolution === ResolutionType.FiveMin) {
  let pipeline: any[] = [];

  const stringsList = await finalFormatModel.distinct('Strings', {
    Plant: plant,
    sn: inverter,
    MPPT: mppt,
  });

  let mpptList: string[] = [];
  if (plant && inverter && !mppt) {
    mpptList = await finalFormatModel.distinct('MPPT', {
      Plant: plant,
      sn: inverter,
    });
  }

  let inverterList: string[] = [];
  if (plant && !inverter && !mppt) {
    inverterList = await finalFormatModel.distinct('sn', {
      Plant: plant,
    });
  }

  // ✅ Case 1: Plant, Inverter, and MPPT are selected — Strings ka sum
  if (plant && inverter && mppt) {
    pipeline = [
      { $match: { ...query, ...mpptFilter } },
      {
        $group: {
          _id: {
            timestamp: '$timestamp',
            Strings: '$Strings',
            Plant: plant,
            sn: inverter,
            mppt: mppt,
          },
          value1: { $sum: { $divide: [selectedAttribute, 1000] } }, // ✅ updated to $sum
        },
      },
      {
        $group: {
          _id: '$_id.timestamp',
          values: {
            $push: {
              Strings: '$_id.Strings',
              value1: '$value1',
              Plant: '$_id.Plant',
              sn: '$_id.sn',
              mppt: '$_id.mppt',
            },
          },
        },
      },
      { $sort: { _id: 1 } },
    ];
  }

  // ✅ Case 2: Plant and Inverter are selected — MPPTs ka sum
  else if (plant && inverter && !mppt) {
    pipeline = [
      { $match: { ...query, ...mpptFilter } },
      {
        $group: {
          _id: {
            timestamp: '$timestamp',
            mppt: '$MPPT',
            plant: plant,
            sn: inverter,
          },
          value1: { $sum: { $divide: [selectedAttribute, 1000] } }, // ✅ updated to $sum
        },
      },
      {
        $group: {
          _id: '$_id.timestamp',
          values: {
            $push: {
              sn: '$_id.sn',
              value1: '$value1',
              mppt: '$_id.mppt',
              Plant: '$_id.plant',
            },
          },
        },
      },
      { $sort: { _id: 1 } },
    ];
  }

  // ✅ Case 3: Only Plant is selected — Inverters ka sum
  else {
    pipeline = [
      { $match: { ...query, ...mpptFilter } },
      {
        $group: {
          _id: {
            timestamp: '$timestamp',
            sn: '$sn',
          },
          value1: { $sum: { $divide: [selectedAttribute, 1000] } }, // ✅ updated to $sum
        },
      },
      {
        $group: {
          _id: '$_id.timestamp',
          values: {
            $push: {
              sn: '$_id.sn',
              value1: '$value1',
            },
          },
        },
      },
      { $sort: { _id: 1 } },
    ];
  }

  // ✅ Run aggregation
  const results = await finalFormatModel.aggregate(pipeline);

  // ✅ Generate 5-minute timestamps
  const allTimestamps = this.generateFiveMinTimestampsBetween(
    moment(startDateObj).format('YYYY-MM-DD'),
    moment(endDateObj).format('YYYY-MM-DD')
  );

  // ✅ Fill missing timestamps
  const filledResults = allTimestamps.map((timestamp) => {
    const existing = results.find((r) =>
      moment(r._id).format('YYYY-MM-DD HH:mm') === timestamp
    );

    return {
      _id: timestamp,
      values: existing?.values || (
        stringsList.length
          ? stringsList.map((stringName) => ({
              sn: inverter,
              Plant: plant,
              mppt: mppt,
              Strings: stringName,
              value1: 0,
            }))
          : mpptList.length
          ? mpptList.map((mpptName) => ({
              sn: inverter,
              value1: 0,
              Strings: '',
              Plant: plant,
              mppt: mpptName,
            }))
          : inverterList.length
          ? inverterList.map((sn) => ({
              sn,
              value1: 0,
              Strings: '',
              Plant: plant,
              mppt: '',
            }))
          : [{ sn: '', value1: 0, Strings: '', Plant: plant, mppt: '' }]
      ),
    };
  });

  return this.formatOutput(filledResults, startDateObj, plant, inverter, mppt);
}






    // ✅ Case 2: `hourly` Resolution (Fetch from `String_hourly`)
   if (resolution === ResolutionType.Hourly) {
  let selectedHourlyAttribute: any = '$u'; // Default: Voltage
  if (attribute === AttributeType.Current) selectedHourlyAttribute = '$i';
  if (attribute === AttributeType.Power) selectedHourlyAttribute = '$P_abd';

  // Base query
  const query: any = {
    Day_Hour: {
      $gte: `${start_date} 00`,
      $lte: `${end_date} 23`,
    },
  };
  if (plant) query['Plant'] = plant;
  if (inverter) query['sn'] = inverter;
  if (mppt) query['MPPT'] = mppt;

  const mpptFilter = {
    $expr: {
      $and: [{ $ne: ['$MPPT', null] }, { $ne: ['$MPPT', NaN] }],
    },
  };

  const pipeline: any[] = [];

  let stringsList: string[] = [];
  let mpptList: string[] = [];
  let inverterList: string[] = [];

  if (plant && inverter && mppt) {
    stringsList = await stringHourlyModel.distinct('Strings', {
      Plant: plant,
      sn: inverter,
      MPPT: mppt,
    });
  }

  if (plant && inverter && !mppt) {
    mpptList = await stringHourlyModel.distinct('MPPT', {
      Plant: plant,
      sn: inverter,
    });
  }

  if (plant && !inverter && !mppt) {
    inverterList = await stringHourlyModel.distinct('sn', {
      Plant: plant,
    });
  }

  // Case 1: Plant, Inverter, and MPPT are selected
  if (plant && inverter && mppt) {
    pipeline.push(
      { $match: { ...query, ...mpptFilter } },
      {
        $group: {
          _id: {
            timestamp: '$Day_Hour',
            Strings: '$Strings',
            Plant: plant,
            sn: inverter,
            mppt: mppt,
          },
          value1: { $sum: selectedHourlyAttribute }
        },
      },
      {
        $group: {
          _id: '$_id.timestamp',
          values: {
            $push: {
              Strings: '$_id.Strings',
              value1: '$value1',
              Plant: '$_id.Plant',
              sn: '$_id.sn',
              mppt: '$_id.mppt',
            },
          },
        },
      },
      { $sort: { _id: 1 } }
    );
  }
  // Case 2: Plant and Inverter are selected
  else if (plant && inverter && !mppt) {
    pipeline.push(
      { $match: { ...query, ...mpptFilter } },
      {
        $group: {
          _id: {
            timestamp: '$Day_Hour',
            mppt: '$MPPT',
            Plant: plant,
            sn: inverter,
          },
          value1: { $sum: selectedHourlyAttribute }
        },
      },
      {
        $group: {
          _id: '$_id.timestamp',
          values: {
            $push: {
              sn: '$_id.sn',
              value1: '$value1',
              mppt: '$_id.mppt',
              Plant: '$_id.Plant',
            },
          },
        },
      },
      { $sort: { _id: 1 } }
    );
  }
  // Case 3: Only Plant is selected
  else {
    pipeline.push(
      { $match: { ...query, ...mpptFilter } },
      {
        $group: {
          _id: {
            timestamp: '$Day_Hour',
            sn: '$sn',
          },
          value1: { $sum: selectedHourlyAttribute }
        },
      },
      {
        $group: {
          _id: '$_id.timestamp',
          values: {
            $push: {
              sn: '$_id.sn',
              value1: '$value1',
            },
          },
        },
      },
      { $sort: { _id: 1 } }
    );
  }

  const results = await stringHourlyModel.aggregate(pipeline);

  const hourlyTimestamps = this.generateHourlyTimestampsBetween(start_date, end_date);
  const filledResults = hourlyTimestamps.map((timestamp) => {
    const existing = results.find((r) => r._id === timestamp);
    return {
      _id: timestamp,
      values: existing?.values || (
        stringsList.length
          ? stringsList.map((s) => ({
              Strings: s,
              value1: 0,
              Plant: plant,
              sn: inverter,
              mppt: mppt,
            }))
          : mpptList.length
          ? mpptList.map((m) => ({
              sn: inverter,
              value1: 0,
              Strings: '',
              Plant: plant,
              mppt: m,
            }))
          : inverterList.length
          ? inverterList.map((sn) => ({
              sn,
              value1: 0,
              Strings: '',
              Plant: plant,
              mppt: '',
            }))
          : [
              {
                sn: '',
                value1: 0,
                Strings: '',
                Plant: plant,
                mppt: '',
              },
            ]
      ),
    };
  });

  return this.formatOutput(filledResults, startDateObj, plant, inverter, mppt);
}


    // ✅ Case 3: `daily` Resolution (Fetch from `String_Day`)
    // ✅ Case 3: `daily` Resolution (Fetch from `String_Day`)
    if (resolution === ResolutionType.Daily) {
      let selectedDailyAttribute: any = '$u'; // Default: Voltage
      if (attribute === AttributeType.Current) selectedDailyAttribute = '$i';
      if (attribute === AttributeType.Power) selectedDailyAttribute = '$P_abd';

      const query: any = {
        Day: {
          $gte: start_date,
          $lte: end_date,
        },
      };
      if (plant) query['Plant'] = plant;
      if (inverter) query['sn'] = inverter;
      if (mppt) query['MPPT'] = mppt;

      const mpptFilter = {
        $expr: {
          $and: [{ $ne: ['$MPPT', null] }, { $ne: ['$MPPT', NaN] }],
        },
      };

      // ✅ Case 1: Plant, Inverter, and MPPT are selected
      if (plant && inverter && mppt) {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $group: {
              _id: {
                timestamp: '$Day',
                Strings: '$Strings',
                Plant: plant,
                sn: inverter,
                mppt: mppt,
              },
              value1: { $sum: selectedDailyAttribute },
            },
          },
          {
            $group: {
              _id: '$_id.timestamp',
              values: {
                $push: {
                  Strings: '$_id.Strings',
                  value1: '$value1',
                  Plant: '$_id.Plant',
                  sn: '$_id.sn',
                  mppt: '$_id.mppt',
                },
              },
            },
          },
          { $sort: { _id: 1 } },
        ];
      }

      // ✅ Case 2: Plant and Inverter are selected, but MPPT is not
      else if (plant && inverter && !mppt) {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $group: {
              _id: {
                timestamp: '$Day',
                mppt: '$MPPT',
                Plant: plant,
                sn: inverter,
              },
              value1: { $sum: selectedDailyAttribute },
            },
          },
          {
            $group: {
              _id: '$_id.timestamp',
              values: {
                $push: {
                  sn: '$_id.sn',
                  value1: '$value1',
                  mppt: '$_id.mppt',
                  Plant: '$_id.Plant',
                },
              },
            },
          },
          { $sort: { _id: 1 } },
        ];
      }

      // ✅ Case 3: Only Plant is selected
      else {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $group: {
              _id: {
                timestamp: '$Day',
                sn: '$sn',
              },
              value1: { $sum: selectedDailyAttribute },
            },
          },
          {
            $group: {
              _id: '$_id.timestamp',
              values: {
                $push: {
                  sn: '$_id.sn',
                  value1: '$value1',
                },
              },
            },
          },
          { $sort: { _id: 1 } },
        ];
      }

      const results = await stringDayModel.aggregate(pipeline);
      return this.formatOutput(results, startDateObj, plant, inverter, mppt);
    }

    // ✅ Case 4: Weekly Resolution (Derived from `String_Day`)
    if (resolution === ResolutionType.Weekly) {
      let selectedWeeklyAttribute: any = '$u'; // Default: Voltage
      if (attribute === AttributeType.Current) selectedWeeklyAttribute = '$i';
      if (attribute === AttributeType.Power) selectedWeeklyAttribute = '$P_abd';

      const query: any = {
        Day: { $gte: start_date, $lte: end_date },
      };
      if (plant) query['Plant'] = plant;
      if (inverter) query['sn'] = inverter;
      if (mppt) query['MPPT'] = mppt;

      const mpptFilter = {
        $expr: {
          $and: [{ $ne: ['$MPPT', null] }, { $ne: ['$MPPT', NaN] }],
        },
      };

      // ✅ Case 1: Plant, Inverter, and MPPT are selected
      if (plant && inverter && mppt) {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: { dateString: '$Day', format: '%Y-%m-%d' },
              },
            },
          },
          {
            $addFields: {
              week: { $week: '$fullDate' },
              year: { $year: '$fullDate' },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                week: '$week',
                Strings: '$Strings',
                Plant: plant,
                sn: inverter,
                mppt: mppt,
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedWeeklyAttribute }
                  : { $avg: selectedWeeklyAttribute },
            },
          },
          {
            $group: {
              _id: { year: '$_id.year', week: '$_id.week' },
              values: {
                $push: {
                  Strings: '$_id.Strings',
                  value1: '$value1',
                  Plant: '$_id.Plant',
                  sn: '$_id.sn',
                  mppt: '$_id.mppt',
                },
              },
            },
          },
          { $sort: { '_id.year': 1, '_id.week': 1 } },
        ];
      }

      // ✅ Case 2: Plant and Inverter are selected, but MPPT is not
      else if (plant && inverter && !mppt) {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: { dateString: '$Day', format: '%Y-%m-%d' },
              },
            },
          },
          {
            $addFields: {
              week: { $week: '$fullDate' },
              year: { $year: '$fullDate' },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                week: '$week',
                Plant: plant,
                sn: inverter,
                mppt: '$MPPT',
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedWeeklyAttribute }
                  : { $avg: selectedWeeklyAttribute },
            },
          },
          {
            $group: {
              _id: { year: '$_id.year', week: '$_id.week' },
              values: {
                $push: {
                  sn: '$_id.sn',
                  value1: '$value1',
                  mppt: '$_id.mppt',
                  Plant: '$_id.Plant',
                },
              },
            },
          },
          { $sort: { '_id.year': 1, '_id.week': 1 } },
        ];
      }

      // ✅ Case 3: Only Plant is selected
      else {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: { dateString: '$Day', format: '%Y-%m-%d' },
              },
            },
          },
          {
            $addFields: {
              week: { $week: '$fullDate' },
              year: { $year: '$fullDate' },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                week: '$week',
                sn: '$sn',
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedWeeklyAttribute }
                  : { $avg: selectedWeeklyAttribute },
            },
          },
          {
            $group: {
              _id: { year: '$_id.year', week: '$_id.week' },
              values: {
                $push: {
                  sn: '$_id.sn',
                  value1: '$value1',
                },
              },
            },
          },
          { $sort: { '_id.year': 1, '_id.week': 1 } },
        ];
      }

      const results = await stringDayModel.aggregate(pipeline);
      return this.formatOutput(results, startDateObj, plant, inverter, mppt);
    }

    // ✅ Case 5: Monthly Resolution (Derived from `String_Day`)
    if (resolution === ResolutionType.Monthly) {
      let selectedMonthlyAttribute: any = '$u'; // Default: Voltage
      if (attribute === AttributeType.Current) selectedMonthlyAttribute = '$i';
      if (attribute === AttributeType.Power)
        selectedMonthlyAttribute = '$P_abd';

      const query: any = {
        Day: { $gte: start_date, $lte: end_date },
      };
      if (plant) query['Plant'] = plant;
      if (inverter) query['sn'] = inverter;
      if (mppt) query['MPPT'] = mppt;

      const mpptFilter = {
        $expr: {
          $and: [{ $ne: ['$MPPT', null] }, { $ne: ['$MPPT', NaN] }],
        },
      };

      // ✅ Case 1: Plant, Inverter, and MPPT are selected
      if (plant && inverter && mppt) {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: { dateString: '$Day', format: '%Y-%m-%d' },
              },
            },
          },
          {
            $addFields: {
              month: { $month: '$fullDate' },
              year: { $year: '$fullDate' },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                month: '$month',
                Strings: '$Strings',
                Plant: plant,
                sn: inverter,
                mppt: mppt,
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedMonthlyAttribute }
                  : { $avg: selectedMonthlyAttribute },
            },
          },
          {
            $group: {
              _id: { year: '$_id.year', month: '$_id.month' },
              values: {
                $push: {
                  Strings: '$_id.Strings',
                  value1: '$value1',
                  Plant: '$_id.Plant',
                  sn: '$_id.sn',
                  mppt: '$_id.mppt',
                },
              },
            },
          },
          { $sort: { '_id.year': 1, '_id.month': 1 } },
        ];
      }

      // ✅ Case 2: Plant and Inverter are selected, but MPPT is not
      else if (plant && inverter && !mppt) {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: { dateString: '$Day', format: '%Y-%m-%d' },
              },
            },
          },
          {
            $addFields: {
              month: { $month: '$fullDate' },
              year: { $year: '$fullDate' },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                month: '$month',
                Plant: plant,
                sn: inverter,
                mppt: '$MPPT',
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedMonthlyAttribute }
                  : { $avg: selectedMonthlyAttribute },
            },
          },
          {
            $group: {
              _id: { year: '$_id.year', month: '$_id.month' },
              values: {
                $push: {
                  sn: '$_id.sn',
                  value1: '$value1',
                  mppt: '$_id.mppt',
                  Plant: '$_id.Plant',
                },
              },
            },
          },
          { $sort: { '_id.year': 1, '_id.month': 1 } },
        ];
      }

      // ✅ Case 3: Only Plant is selected
      else {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: { dateString: '$Day', format: '%Y-%m-%d' },
              },
            },
          },
          {
            $addFields: {
              month: { $month: '$fullDate' },
              year: { $year: '$fullDate' },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                month: '$month',
                sn: '$sn',
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedMonthlyAttribute }
                  : { $avg: selectedMonthlyAttribute },
            },
          },
          {
            $group: {
              _id: { year: '$_id.year', month: '$_id.month' },
              values: {
                $push: {
                  sn: '$_id.sn',
                  value1: '$value1',
                },
              },
            },
          },
          { $sort: { '_id.year': 1, '_id.month': 1 } },
        ];
      }

      const results = await stringDayModel.aggregate(pipeline);
      return this.formatOutput(results, startDateObj, plant, inverter, mppt);
    }

    // ✅ Case 6: Quarterly Resolution (Derived from `String_Day`)
    if (resolution === ResolutionType.Quarter) {
      let selectedQuarterlyAttribute: any = '$u'; // Default: Voltage
      if (attribute === AttributeType.Current)
        selectedQuarterlyAttribute = '$i';
      if (attribute === AttributeType.Power)
        selectedQuarterlyAttribute = '$P_abd';

      const query: any = {
        Day: { $gte: start_date, $lte: end_date },
      };
      if (plant) query['Plant'] = plant;
      if (inverter) query['sn'] = inverter;
      if (mppt) query['MPPT'] = mppt;

      const mpptFilter = {
        $expr: {
          $and: [{ $ne: ['$MPPT', null] }, { $ne: ['$MPPT', NaN] }],
        },
      };

      // ✅ Case 1: Plant, Inverter, and MPPT are selected
      if (plant && inverter && mppt) {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: { dateString: '$Day', format: '%Y-%m-%d' },
              },
            },
          },
          {
            $addFields: {
              quarter: {
                $switch: {
                  branches: [
                    { case: { $lte: [{ $month: '$fullDate' }, 3] }, then: 1 },
                    { case: { $lte: [{ $month: '$fullDate' }, 6] }, then: 2 },
                    { case: { $lte: [{ $month: '$fullDate' }, 9] }, then: 3 },
                    { case: { $lte: [{ $month: '$fullDate' }, 12] }, then: 4 },
                  ],
                  default: null,
                },
              },
              year: { $year: '$fullDate' },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                quarter: '$quarter',
                Strings: '$Strings',
                Plant: plant,
                sn: inverter,
                mppt: mppt,
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedQuarterlyAttribute }
                  : { $avg: selectedQuarterlyAttribute },
            },
          },
          {
            $group: {
              _id: { year: '$_id.year', quarter: '$_id.quarter' },
              values: {
                $push: {
                  Strings: '$_id.Strings',
                  value1: '$value1',
                  Plant: '$_id.Plant',
                  sn: '$_id.sn',
                  mppt: '$_id.mppt',
                },
              },
            },
          },
          { $sort: { '_id.year': 1, '_id.quarter': 1 } },
        ];
      }

      // ✅ Case 2: Plant and Inverter are selected, but MPPT is not
      else if (plant && inverter && !mppt) {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: { dateString: '$Day', format: '%Y-%m-%d' },
              },
            },
          },
          {
            $addFields: {
              quarter: {
                $switch: {
                  branches: [
                    { case: { $lte: [{ $month: '$fullDate' }, 3] }, then: 1 },
                    { case: { $lte: [{ $month: '$fullDate' }, 6] }, then: 2 },
                    { case: { $lte: [{ $month: '$fullDate' }, 9] }, then: 3 },
                    { case: { $lte: [{ $month: '$fullDate' }, 12] }, then: 4 },
                  ],
                  default: null,
                },
              },
              year: { $year: '$fullDate' },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                quarter: '$quarter',
                Plant: plant,
                sn: inverter,
                mppt: '$MPPT',
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedQuarterlyAttribute }
                  : { $avg: selectedQuarterlyAttribute },
            },
          },
          {
            $group: {
              _id: { year: '$_id.year', quarter: '$_id.quarter' },
              values: {
                $push: {
                  sn: '$_id.sn',
                  value1: '$value1',
                  mppt: '$_id.mppt',
                  Plant: '$_id.Plant',
                },
              },
            },
          },
          { $sort: { '_id.year': 1, '_id.quarter': 1 } },
        ];
      }

      // ✅ Case 3: Only Plant is selected
      else {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: { dateString: '$Day', format: '%Y-%m-%d' },
              },
            },
          },
          {
            $addFields: {
              quarter: {
                $switch: {
                  branches: [
                    { case: { $lte: [{ $month: '$fullDate' }, 3] }, then: 1 },
                    { case: { $lte: [{ $month: '$fullDate' }, 6] }, then: 2 },
                    { case: { $lte: [{ $month: '$fullDate' }, 9] }, then: 3 },
                    { case: { $lte: [{ $month: '$fullDate' }, 12] }, then: 4 },
                  ],
                  default: null,
                },
              },
              year: { $year: '$fullDate' },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                quarter: '$quarter',
                sn: '$sn',
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedQuarterlyAttribute }
                  : { $avg: selectedQuarterlyAttribute },
            },
          },
          {
            $group: {
              _id: { year: '$_id.year', quarter: '$_id.quarter' },
              values: {
                $push: {
                  sn: '$_id.sn',
                  value1: '$value1',
                },
              },
            },
          },
          { $sort: { '_id.year': 1, '_id.quarter': 1 } },
        ];
      }

      const results = await stringDayModel.aggregate(pipeline);
      return this.formatOutput(results, startDateObj, plant, inverter, mppt);
    }

    // ✅ Case 7: Half-Yearly Resolution (Derived from `String_Day`)
    if (resolution === ResolutionType.HalfYearly) {
      let selectedHalfYearlyAttribute: any = '$u';
      if (attribute === AttributeType.Current)
        selectedHalfYearlyAttribute = '$i';
      if (attribute === AttributeType.Power)
        selectedHalfYearlyAttribute = '$P_abd';

      const query: any = {
        Day: { $gte: start_date, $lte: end_date },
      };
      if (plant) query['Plant'] = plant;
      if (inverter) query['sn'] = inverter;
      if (mppt) query['MPPT'] = mppt;

      const mpptFilter = {
        $expr: {
          $and: [{ $ne: ['$MPPT', null] }, { $ne: ['$MPPT', NaN] }],
        },
      };

      if (plant && inverter && mppt) {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: {
                  dateString: '$Day',
                  format: '%Y-%m-%d',
                },
              },
            },
          },
          {
            $addFields: {
              year: { $year: '$fullDate' },
              half: {
                $cond: [{ $lte: [{ $month: '$fullDate' }, 6] }, 1, 2],
              },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                half: '$half',
                Strings: '$Strings',
                Plant: plant,
                sn: inverter,
                mppt: mppt,
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedHalfYearlyAttribute }
                  : { $avg: selectedHalfYearlyAttribute },
            },
          },
          {
            $group: {
              _id: {
                year: '$_id.year',
                half: '$_id.half',
              },
              values: {
                $push: {
                  Strings: '$_id.Strings',
                  value1: '$value1',
                  Plant: '$_id.Plant',
                  sn: '$_id.sn',
                  mppt: '$_id.mppt',
                },
              },
            },
          },
          { $sort: { '_id.year': 1, '_id.half': 1 } },
        ];
      } else if (plant && inverter && !mppt) {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: {
                  dateString: '$Day',
                  format: '%Y-%m-%d',
                },
              },
            },
          },
          {
            $addFields: {
              year: { $year: '$fullDate' },
              half: {
                $cond: [{ $lte: [{ $month: '$fullDate' }, 6] }, 1, 2],
              },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                half: '$half',
                Plant: plant,
                sn: inverter,
                mppt: '$MPPT',
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedHalfYearlyAttribute }
                  : { $avg: selectedHalfYearlyAttribute },
            },
          },
          {
            $group: {
              _id: {
                year: '$_id.year',
                half: '$_id.half',
              },
              values: {
                $push: {
                  sn: '$_id.sn',
                  value1: '$value1',
                  mppt: '$_id.mppt',
                  Plant: '$_id.Plant',
                },
              },
            },
          },
          { $sort: { '_id.year': 1, '_id.half': 1 } },
        ];
      } else {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: {
                  dateString: '$Day',
                  format: '%Y-%m-%d',
                },
              },
            },
          },
          {
            $addFields: {
              year: { $year: '$fullDate' },
              half: {
                $cond: [{ $lte: [{ $month: '$fullDate' }, 6] }, 1, 2],
              },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                half: '$half',
                sn: '$sn',
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedHalfYearlyAttribute }
                  : { $avg: selectedHalfYearlyAttribute },
            },
          },
          {
            $group: {
              _id: {
                year: '$_id.year',
                half: '$_id.half',
              },
              values: {
                $push: {
                  sn: '$_id.sn',
                  value1: '$value1',
                },
              },
            },
          },
          { $sort: { '_id.year': 1, '_id.half': 1 } },
        ];
      }

      const results = await stringDayModel.aggregate(pipeline);
      return this.formatOutput(results, startDateObj, plant, inverter, mppt);
    }

    // ✅ Case 8:Yearly Resolution (Derived from `String_Day`)
    if (resolution === ResolutionType.Yearly) {
      let selectedYearlyAttribute: any = '$u';
      if (attribute === AttributeType.Current) selectedYearlyAttribute = '$i';
      if (attribute === AttributeType.Power) selectedYearlyAttribute = '$P_abd';

      const query: any = {
        Day: {
          $gte: start_date,
          $lte: end_date,
        },
      };
      if (plant) query['Plant'] = plant;
      if (inverter) query['sn'] = inverter;
      if (mppt) query['MPPT'] = mppt;

      const mpptFilter = {
        $expr: {
          $and: [{ $ne: ['$MPPT', null] }, { $ne: ['$MPPT', NaN] }],
        },
      };

      if (plant && inverter && mppt) {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: {
                  dateString: '$Day',
                  format: '%Y-%m-%d',
                },
              },
            },
          },
          {
            $addFields: {
              year: { $year: '$fullDate' },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                Strings: '$Strings',
                Plant: plant,
                sn: inverter,
                mppt: mppt,
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedYearlyAttribute }
                  : { $avg: selectedYearlyAttribute },
            },
          },
          {
            $group: {
              _id: { year: '$_id.year' },
              values: {
                $push: {
                  Strings: '$_id.Strings',
                  value1: '$value1',
                  Plant: '$_id.Plant',
                  sn: '$_id.sn',
                  mppt: '$_id.mppt',
                },
              },
            },
          },
          { $sort: { '_id.year': 1 } },
        ];
      } else if (plant && inverter && !mppt) {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: {
                  dateString: '$Day',
                  format: '%Y-%m-%d',
                },
              },
            },
          },
          {
            $addFields: {
              year: { $year: '$fullDate' },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                Plant: plant,
                sn: inverter,
                mppt: '$MPPT',
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedYearlyAttribute }
                  : { $avg: selectedYearlyAttribute },
            },
          },
          {
            $group: {
              _id: { year: '$_id.year' },
              values: {
                $push: {
                  sn: '$_id.sn',
                  value1: '$value1',
                  mppt: '$_id.mppt',
                  Plant: '$_id.Plant',
                },
              },
            },
          },
          { $sort: { '_id.year': 1 } },
        ];
      } else {
        pipeline = [
          { $match: { ...query, ...mpptFilter } },
          {
            $addFields: {
              fullDate: {
                $dateFromString: {
                  dateString: '$Day',
                  format: '%Y-%m-%d',
                },
              },
            },
          },
          {
            $addFields: {
              year: { $year: '$fullDate' },
            },
          },
          {
            $group: {
              _id: {
                year: '$year',
                sn: '$sn',
              },
              value1:
                attribute === AttributeType.Power
                  ? { $sum: selectedYearlyAttribute }
                  : { $avg: selectedYearlyAttribute },
            },
          },
          {
            $group: {
              _id: { year: '$_id.year' },
              values: {
                $push: {
                  sn: '$_id.sn',
                  value1: '$value1',
                },
              },
            },
          },
          { $sort: { '_id.year': 1 } },
        ];
      }

      const results = await stringDayModel.aggregate(pipeline);
      return this.formatOutput(results, startDateObj, plant, inverter, mppt);
    }

    throw new BadRequestException(
      'Invalid resolution. Allowed values: 5min, hourly.',
    );
  }

  // ✅ **Format Output Function (Reused for Both Resolutions)**
  private formatOutput(
    results: any[],
    startDateStr: string,
    plant?: string,
    inverter?: string,
    mppt?: string,
  ) {
    const output: {
      timestamp: string;
      values: {
        sn: string;
        value1: number;
        Strings: string;
        Plant: string;
        mppt: string;
      }[];
    }[] = [];

    if (results.length) {
      for (const result of results) {
        const timestamp = result._id;
        const values = result.values || [];

        const formattedValues = values.map((value: any) => ({
          sn:
            plant && inverter && mppt
              ? value.Strings
              : plant && inverter
                ? value.mppt
                : value.sn,
          value1: value.value1,
          Strings: value.Strings || '',
          Plant: value.Plant || '',
          mppt: value.mppt || '',
        }));

        output.push({ timestamp, values: formattedValues });
      }
    } else {
      output.push({
        timestamp: startDateStr,
        values: [
          { sn: 'Unknown', value1: 0.0, Strings: '', Plant: '', mppt: '' },
        ],
      });
    }

    return output;
  }
}
