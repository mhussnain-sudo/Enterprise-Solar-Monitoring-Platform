/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { Injectable, NotFoundException } from '@nestjs/common';

import { StringHour, StringHourSchema } from './schemas/string-hour.schema';
import { GetHourlyValuesDto } from './dto/get-hourly-values.dto';
import { GetRadiationIntensityDto } from './dto/get-radiation-intensity.dto';
import { GetHourlyValuesInterDto } from './dto/get-hourly-inter.dto';
import { RadiationIntensityInterDto } from './dto/radiation-intensity-inter.dto';
import { GTHourly } from './schemas/temperature.schema';
import { TemperatureDto } from './dto/temperature.dto';
import * as moment from 'moment';
import { DbService } from 'src/db/db.service';
import { getDynamicModel } from 'src/db/dynamicModel';
import { GTHourSchema } from 'src/sld/schemas/gt_hour.schema';
import { RadiationData, RadiationDataSchema } from './schemas/radiation.schema';
import { Connection, PipelineStage } from 'mongoose';

@Injectable()
export class HealthService {
  constructor(private readonly dynamicMongoose: DbService) { }
  async getHourlyValues(dto: GetHourlyValuesDto) {
    const { start_date, end_date, plant, inverter, mppt, string, option } = dto;
    if (!plant) {
      throw new Error('plant name missing');
    }
    const transformedPlantName = plant
      .trim()
      .replace(/[-\s]+/g, '_') // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '');
    const connection = this.dynamicMongoose.getConnection(
      `${transformedPlantName}`,
    );

    // Use dynamic models
    const StringHourModel = getDynamicModel<StringHour>(
      connection,
      StringHour.name,
      StringHourSchema,
      'HR_IL_PRD',
    );
    const startDate = start_date.substring(0, 10);
    const endDate = end_date.substring(0, 10);

    const query: any = {
      $or: [
        { Day_Hour: { $regex: `^${startDate}` } },
        { Day_Hour: { $regex: `^${endDate}` } },
      ],
    };

    if (plant) query['Plant'] = plant;
    if (inverter) query['sn'] = inverter;
    if (mppt) query['MPPT'] = mppt;
    if (string) query['Strings'] = string;
    let field = '$P_abd'; // default
      let operator: any = { $sum: field };

      if (option === 'voltage') {
        field = '$u';
        operator = { $avg: field };  // Voltage → Average
      } else if (option === 'current') {
        field = '$i';
        operator = { $sum: field };  // Current → Sum
      }

    const pipeline = [
      { $match: query },
      {
        $group: {
          _id: {
            date: { $substr: ['$Day_Hour', 0, 10] },
            hour: { $toInt: { $substr: ['$Day_Hour', 11, 2] } },
            ...(plant && { plant: '$Plant' }),
            ...(inverter && { inverter: '$sn' }),
            ...(mppt && { mppt: '$MPPT' }),
            ...(string && { string: '$Strings' }),
          },
          avg_value: operator,
        },
      },
      {
        $group: {
          _id: '$_id.date',
          hourly_values: {
            $push: {
              hour: '$_id.hour',
              value: '$avg_value',
            },
          },
        },
      },
      { $sort: { _id: 1 as 1 | -1 } },
    ];
    const results = await StringHourModel.aggregate(pipeline).exec();

    return results.map((result) => ({
      date: result._id,
      hourly_values: result.hourly_values,
    }));
  }

  async getRadiationIntensity(dto: GetRadiationIntensityDto): Promise<any> {
    const { start_date, end_date, plant } = dto;
    if (!plant) {
      throw new Error('plant name missing');
    }
    const transformedPlantName = plant
      .trim()
      .replace(/[-\s]+/g, '_') // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '');
    const connection = this.dynamicMongoose.getConnection(
      `${transformedPlantName}`,
    );
    const radiationModel = getDynamicModel<RadiationData>(
      connection,
      RadiationData.name,
      RadiationDataSchema,
      'HR_PL_PRD',
    );
    if (!start_date || !end_date) {
      throw new Error('Missing required parameters.');
    }

    // const startTimestamp = start_date;
    // const endTimestamp = end_date;
    const startTimestamp = moment(start_date, 'YYYY-MM-DD'); // 00:00:00 by default
    const endTimestamp = moment(end_date, 'YYYY-MM-DD').endOf('day'); // 23:59:59
    const Plant = plant;
    const query = {
      $and: [
        { Plant },
        {
          $or: [
            {
              timestamp: {
                $gte: startTimestamp.format('YYYY-MM-DD HH:mm:ss'),
                $lt: startTimestamp
                  .clone()
                  .add(1, 'day')
                  .format('YYYY-MM-DD HH:mm:ss'),
              },
            },
            {
              timestamp: {
                $gte: endTimestamp
                  .clone()
                  .subtract(1, 'day')
                  .format('YYYY-MM-DD HH:mm:ss'),
                $lte: endTimestamp.format('YYYY-MM-DD HH:mm:ss'),
              },
            },
          ],
        },
      ],
    };
    const projection = {
      timestamp: 1,
      'dataItemMap.radiation_intensity': 1,
      _id: 0,
    };

    const results = await radiationModel.find(query, projection).lean().exec();

    const groupedData: Record<string, number[]> = {};

    for (const result of results) {
      const collectTime = result.timestamp;
      const collectTimeDt = moment(collectTime, 'YYYY-MM-DD HH:mm:ss');
      const date = collectTimeDt.format('YYYY-MM-DD');
      const hour = collectTimeDt.hour();
      const value = result?.dataItemMap?.radiation_intensity ?? 0;

      if (!groupedData[date]) {
        groupedData[date] = new Array(24).fill(0);
      }

      groupedData[date][hour] = value;
    }

    const output = Object.entries(groupedData).map(([date, hourlyValues]) => ({
      date,
      hourly_values: hourlyValues.map((value, hour) => ({ hour, value })),
    }));

    return output;
  }

  async getHourlyValuesInter(dto: GetHourlyValuesInterDto): Promise<any> {
    const {
      date,
      plant1,
      inverter1,
      mppt1,
      string1,
      plant2,
      inverter2,
      mppt2,
      string2,
      option,
    } = dto;

    // Validate inputs
    if (!plant1 || !plant2) {
      throw new Error('Both plant names are required');
    }

    // Transform plant names for DB connections
    const transformName = (name: string) =>
      name
        .trim()
        .replace(/[-\s]+/g, '_') // Replace spaces/hyphens with a single underscore
        .replace(/[^a-zA-Z0-9_]/g, '');

    const plant1Transformed = transformName(plant1);
    const plant2Transformed = transformName(plant2);

    // Connect to both databases
    const connection1 = this.dynamicMongoose.getConnection(plant1Transformed);
    const connection2 = this.dynamicMongoose.getConnection(plant2Transformed);

    // Get models for both plants
    const getModel = (connection: Connection) =>
      getDynamicModel<StringHour>(
        connection,
        StringHour.name,
        StringHourSchema,
        'HR_IL_PRD',
      );

    const model1 = getModel(connection1);
    const model2 = getModel(connection2);

    const date_filter = date.slice(0, 10);

    // Build query with proper type handling
    const buildQuery = (p: string, i?: string, m?: string, s?: string) => {
      const query: any = { Day_Hour: { $regex: `^${date_filter}` } };
      if (p) query.Plant = p;
      if (i) query.sn = i;
      if (m) query.MPPT = m;
      if (s) query.Strings = s; // Fixed typo (Strings vs String)
      return query;
    };

    // Improved pipeline with proper type handling
    const buildPipeline = (query: any): PipelineStage[] => {
      const grouping: any = {
        date: { $substr: ['$Day_Hour', 0, 10] },
        hour: { $toInt: { $substr: ['$Day_Hour', 11, 2] } },
      };

      if (query.Plant) grouping.plant = '$Plant';
      if (query.sn) grouping.inverter = '$sn';
      if (query.MPPT) grouping.mppt = '$MPPT';
      if (query.Strings) grouping.string = '$Strings';

      let field = '$P_abd';
if (option === 'voltage') field = '$u';
else if (option === 'current') field = '$i';

let aggregation: any;

if (option === 'power') {
  aggregation = { $sum: field };        // Sum power
} else if (option === 'current') {
  aggregation = { $sum: field };        // Sum current
} else if (option === 'voltage') {
  aggregation = { $avg: field };        // Average voltage
}

      // Fixed pipeline with proper typing
      return [
        { $match: query },
        {
          $group: {
            _id: grouping,
            value: aggregation,
          },
        },
        {
          $group: {
            _id: '$_id.date',
            hourly_values: {
              $push: {
                hour: '$_id.hour',
                value: '$value',
              },
            },
          },
        },
        { $sort: { _id: 1 } }, // Fixed sort syntax
      ];
    };

    // Create queries and pipelines
    const query1 = buildQuery(plant1, inverter1, mppt1, string1);
    const query2 = buildQuery(plant2, inverter2, mppt2, string2);
    const pipeline1 = buildPipeline(query1);
    const pipeline2 = buildPipeline(query2);

    // Execute both queries in parallel
    const [results1, results2] = await Promise.all([
      model1.aggregate(pipeline1).exec(),
      model2.aggregate(pipeline2).exec(),
    ]);

    // Fill in missing hours with 0 values
    const fillMissingHours = (hourlyValues: any[]) => {
      const filled = Array(24)
        .fill(null)
        .map((_, hour) => ({ hour, value: 0 }));

      hourlyValues.forEach((entry) => {
        if (entry.hour >= 0 && entry.hour < 24) {
          filled[entry.hour] = entry;
        }
      });
      return filled;
    };

    // Process results with filling
    const processResults = (results: any[]) => {
      return results.length > 0
        ? fillMissingHours(results[0].hourly_values)
        : fillMissingHours([]);
    };

    const hourlyValues1 = processResults(results1);
    const hourlyValues2 = processResults(results2);

    // Generate dynamic keys based on comparison level
    const getKey = (level: string, plantName: string): string => {
      const levelNum = level; // '1' or '2'
      const inverter =
        dto[`inverter${levelNum}` as keyof GetHourlyValuesInterDto];
      const mppt = dto[`mppt${levelNum}` as keyof GetHourlyValuesInterDto];
      const string = dto[`string${levelNum}` as keyof GetHourlyValuesInterDto];

      let identifier = plantName;

      if (string) {
        return `  (${plantName}) - ST ${level} - ${string}`;
      }
      if (mppt) {
        return ` (${plantName}) - MPPT ${level} - ${mppt}`;
      }
      if (inverter) {
        return `(${plantName}) - INV ${level} - ${inverter} `;
      }
      return `Plant ${level} - ${plantName}`;
    };

    return {
      [getKey('1', plant1)]: [
        {
          date: date_filter,
          hourly_values: hourlyValues1,
        },
      ],
      [getKey('2', plant2)]: [
        {
          date: date_filter,
          hourly_values: hourlyValues2,
        },
      ],
    };
  }

  async getRadiationIntensityInter(
    dto: RadiationIntensityInterDto,
  ): Promise<any> {
    const { date, option, plant1, plant2 } = dto;

    // Validate input
    if (!plant1 || !plant2) {
      throw new Error('Both plant names are required.');
    }

    const transformedPlant1Name = plant1
      .trim()
      .replace(/[-\s]+/g, '_') // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '');
    const transformedPlant2Name = plant2
      .trim()
      .replace(/[-\s]+/g, '_') // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '');

    // Connect to databases
    const connection1 = this.dynamicMongoose.getConnection(
      `${transformedPlant1Name}`,
    );
    const connection2 = this.dynamicMongoose.getConnection(
      `${transformedPlant2Name}`,
    );

    // Get models
    const radiationModel1 = getDynamicModel<RadiationData>(
      connection1,
      RadiationData.name,
      RadiationDataSchema,
      'HR_PL_PRD',
    );

    const radiationModel2 = getDynamicModel<RadiationData>(
      connection2,
      RadiationData.name,
      RadiationDataSchema,
      'HR_PL_PRD',
    );

    // CORRECTED QUERY: Remove Plant filter since field doesn't exist
    const query = {
      timestamp: { $regex: `^${date}` },
    };

    const projection: any = {
      timestamp: 1,
      _id: 0,
      'dataItemMap.radiation_intensity': 1,
      'dataItemMap.inverter_power': 1,
    };

    // Fetch data
    const [resultsPlant1, resultsPlant2] = await Promise.all([
      radiationModel1.find(query, projection).lean(),
      radiationModel2.find(query, projection).lean(),
    ]);

    // Validate data exists
    if (resultsPlant1.length === 0 || resultsPlant2.length === 0) {
      throw new NotFoundException('Data not found for specified date');
    }

    // Process data
    const processData = (results: any[]) => {
      const hourlyData = Array.from({ length: 24 }, (_, hour) => ({
        hour,
        value: 0,
      }));

      results.forEach((result) => {
        const hour = moment(result.timestamp, 'YYYY-MM-DD HH:mm:ss').hour();
        const value =
          option === 1
            ? (result.dataItemMap?.radiation_intensity ?? 0)
            : (result.dataItemMap?.inverter_power ?? 0);

        // Handle null values
        hourlyData[hour].value = value === null ? 0 : Number(value);
      });

      return hourlyData;
    };
    const getKey = (level: string, plantName: string): string => {
  return `Plant ${level} - ${plantName}`;
};
//

    return {
  [getKey('1', plant1)]: [
    {
      date,
      hourly_values: processData(resultsPlant1),
    },
  ],
  [getKey('2', plant2)]: [
    {
      date,
      hourly_values: processData(resultsPlant2),
    },
  ],
};

  }

  async getTemperatureData(dto: TemperatureDto) {
    const { start_date, end_date, Plant, option, tag } = dto;
    if (!Plant) {
      throw new Error('plant name missing');
    }
    const transformedPlantName = Plant.trim()
      .replace(/[-\s]+/g, '_') // Replace spaces/hyphens with a single underscore
      .replace(/[^a-zA-Z0-9_]/g, '');
    const connection = this.dynamicMongoose.getConnection(
      `${transformedPlantName}`,
    );
    const gtHourlyModel = getDynamicModel<GTHourly>(
      connection,
      GTHourly.name,
      GTHourSchema,
      'HR_GT_IL_PRD',
    );
    // Validate input dates
    const startDate = start_date
      ? moment(start_date).format('YYYY-MM-DD')
      : moment().format('YYYY-MM-DD');
    const endDate = end_date
      ? moment(end_date).format('YYYY-MM-DD')
      : moment().format('YYYY-MM-DD');
    // Determine the field to query based on the tag
    const field = tag == 1 ? 'temperature' : 'efficiency';

    // Querying the database
    const query = {
      Day_Hour: {
        $gte: startDate,
        $lte: endDate,
      },
    };
    const cursor = await gtHourlyModel.find(query).lean().exec();

    // Processing the data
    const groupedData: Record<string, any> = {};
    for (const record of cursor) {
      const { Day_Hour, sn } = record;
      const value = record[field];

      const [datePart] = Day_Hour.split(' ');

      if (option === 1) {
        groupedData[sn] = groupedData[sn] || {};
        groupedData[sn][Day_Hour] = value;
      } else if (option === 2) {
        groupedData[sn] = groupedData[sn] || {};
        groupedData[sn][datePart] = groupedData[sn][datePart] || [];
        groupedData[sn][datePart].push(value);
      }
    }

    // Average calculation for option 2
    if (option === 2) {
      // Calculate average for each date
      Object.keys(groupedData).forEach((sn) => {
        Object.keys(groupedData[sn]).forEach((date) => {
          const values = groupedData[sn][date];
          groupedData[sn][date] =
            values.reduce((sum, value) => sum + value, 0) / values.length;
        });
      });
    }

    // Format the response
    return Object.entries(groupedData).map(([sn, data]) => ({
      sn,
      data: Object.entries(data as Record<string, number>).map(
        ([category, value]) => ({
          category,
          value: value ?? 0, // ✅ Fallback to 0 if undefined/null
        }),
      ),
    }));
  }
}
