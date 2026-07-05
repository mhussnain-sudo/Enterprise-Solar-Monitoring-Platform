/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { Injectable, BadRequestException } from '@nestjs/common';
import { StringHour, StringHourSchema } from './schemas/string-hour.schema';
import { StringDay, StringDaySchema } from './schemas/string-day.schema';
import { GMDay, GMDaySchema } from './schemas/gm-day.schema';
import * as moment from 'moment';
import { PlantName } from '../plantname/schema/plStatic.schema';
import { getDynamicModel } from 'src/db/dynamicModel';
import { DbService } from 'src/db/db.service';
import { Model } from 'mongoose';
import { InjectModel } from '@nestjs/mongoose';
@Injectable()
export class DashboardService {
  constructor(
    @InjectModel(PlantName.name)
    private readonly plantNameModel: Model<PlantName>,
    private readonly dynamicMongoose: DbService,
  ) {}

  async getDashCostData(payload: { option: number; plant: string }) {
    const { option, plant } = payload;

    if (![1, 2, 3].includes(option)) {
      throw new BadRequestException(
        'Invalid option. Only options 1, 2, and 3 are supported.',
      );
    }

    const now = moment();
    const firstDayCurrentMonth = now.clone().startOf('month');
    const lastDayLastMonth = firstDayCurrentMonth.clone().subtract(1, 'day');
    const firstDayLastMonth = lastDayLastMonth.clone().startOf('month');
    const currentYear = now.year();
    const lastYear = currentYear - 1;

    let transformedPlants: string[] = [];

    if (plant === 'All') {
      const stationNames = await this.plantNameModel.distinct('stationName');
      transformedPlants = stationNames.map((name) =>
        name
          .trim()
          .replace(/[-\s]+/g, '_')
          .replace(/[^a-zA-Z0-9_]/g, ''),
      );
    } else {
      const transformedName = plant
        .trim()
        .replace(/[-\s]+/g, '_')
        .replace(/[^a-zA-Z0-9_]/g, '');
      transformedPlants = [transformedName];
    }

    const resultsByLabel: Record<string, number> = {};

    for (const plantName of transformedPlants) {
      const connection = this.dynamicMongoose.getConnection(`${plantName}`);
      const stringHourModel = getDynamicModel<StringHour>(
        connection,
        StringHour.name,
        StringHourSchema,
        'HR_IL_PRD',
      );
      const stringDayModel = getDynamicModel<StringDay>(
        connection,
        StringDay.name,
        StringDaySchema,
        'DY_IL_PRD',
      );

      let pipeline: any[] = [];

      if (option === 1) {
        const today = new Date();
        const yesterday = new Date(today);
        yesterday.setDate(today.getDate() - 1);

        const startDate = yesterday.toISOString().split('T')[0]; // format: YYYY-MM-DD
        const endDate = yesterday.toISOString().split('T')[0]; // format: YYYY-MM-DD

        pipeline = [
          {
            $match: {
              Day_Hour: {
                $regex: `^(${startDate}|${endDate})`,
                $options: 'i',
              },
            },
          },
          {
            $addFields: {
              date: { $substr: ['$Day_Hour', 0, 10] },
            },
          },
          {
            $group: {
              _id: { date: '$date' },
              active_power_sum: { $sum: '$P_abd' },
            },
          },
          { $sort: { '_id.date': 1 as 1 | -1 } },
        ];

        const results = await stringHourModel.aggregate(pipeline);
        for (const r of results) {
          const date = r._id.date;
          resultsByLabel[date] =
            (resultsByLabel[date] || 0) + Math.round(r.active_power_sum);
        }
        console.log(results);
      }

      if (option === 2) {
        pipeline = [
          {
            $match: {
              Day: {
                $gte: firstDayLastMonth.format('YYYY-MM-DD'),
                $lte: now.format('YYYY-MM-DD'),
              },
            },
          },
          {
            $addFields: {
              month: {
                $dateToString: { format: '%Y-%m', date: { $toDate: '$Day' } },
              },
            },
          },
          {
            $group: {
              _id: '$month',
              active_power_sum: { $sum: '$P_abd' },
            },
          },
          { $sort: { _id: 1 as 1 | -1 } },
        ];

        const results = await stringDayModel.aggregate(pipeline);
        for (const r of results) {
          const month = r._id;
          resultsByLabel[month] =
            (resultsByLabel[month] || 0) + Math.round(r.active_power_sum);
        }
        console.log(results);
      }

      if (option === 3) {
        pipeline = [
          {
            $match: {
              Day: { $exists: true, $ne: null },
            },
          },
          {
            $addFields: {
              year: { $substr: ['$Day', 0, 4] },
            },
          },
          {
            $group: {
              _id: { year: '$year' },
              active_power_sum: { $sum: '$P_abd' },
            },
          },
          { $sort: { _id: 1 as 1 | -1 } },
        ];

        const results = await stringDayModel.aggregate(pipeline);
        for (const r of results) {
          const year = r._id.year;
          resultsByLabel[year] =
            (resultsByLabel[year] || 0) + Math.round(r.active_power_sum);
        }
        console.log(results);
      }
    }

    if (Object.keys(resultsByLabel).length === 0) {
      throw new BadRequestException('No data found for the given date range.');
    }

    let labels: string[] = [];
    let data: number[] = [];

    if (option === 1) {
      const today = new Date();

      const yesterday = new Date(today);
      yesterday.setDate(today.getDate() - 1);
      const yesterdayStr = yesterday.toISOString().split('T')[0];

      const dayBeforeYesterday = new Date(today);
      dayBeforeYesterday.setDate(today.getDate() - 2);
      const dayBeforeYesterdayStr = dayBeforeYesterday
        .toISOString()
        .split('T')[0];
      labels = [dayBeforeYesterdayStr, yesterdayStr];
      data = labels.map((date) => resultsByLabel[date] || 0);
    } else if (option === 2) {
      const lastMonthStr = firstDayLastMonth.format('YYYY-MM');
      const currentMonthStr = firstDayCurrentMonth.format('YYYY-MM');
      labels = [
        firstDayLastMonth.format('MMMM YYYY'),
        firstDayCurrentMonth.format('MMMM YYYY'),
      ];
      data = [
        resultsByLabel[lastMonthStr] || 0,
        resultsByLabel[currentMonthStr] || 0,
      ];
    } else if (option === 3) {
      labels = [String(lastYear), String(currentYear)];
      data = [
        resultsByLabel[String(lastYear)] || 0,
        resultsByLabel[String(currentYear)] || 0,
      ];
    }

    return {
      labels,
      datasets: [
        {
          label: 'Active Power',
          data,
          backgroundColor: 'rgba(75, 192, 192, 0.4)',
          fill: true,
          tension: 0.4,
        },
      ],
    };
  }

  //2nd api
  async getDashData(payload: { option: number; plant: string }) {
    const { option, plant } = payload;

    if (![1, 2, 3].includes(option)) {
      throw new BadRequestException(
        'Invalid option. Only options 1, 2, and 3 are supported.',
      );
    }

    // Prepare plants list for querying (single or all)
    let transformedPlants: string[] = [];
    if (plant === 'All') {
      const stationNames = await this.plantNameModel.distinct('stationName');
      transformedPlants = stationNames.map((name) =>
        name
          .trim()
          .replace(/[-\s]+/g, '_')
          .replace(/[^a-zA-Z0-9_]/g, ''),
      );
    } else {
      transformedPlants = [
        plant
          .trim()
          .replace(/[-\s]+/g, '_')
          .replace(/[^a-zA-Z0-9_]/g, ''),
      ];
    }

    if (option === 1) {
      // const yesterday = '2025-01-02';
      // const dayBeforeYesterday = '2025-01-01';
      const today = new Date();

      const y = new Date(today);
      y.setDate(today.getDate() - 1);
      const yesterday = y.toISOString().split('T')[0];

      const dby = new Date(today);
      dby.setDate(today.getDate() - 2);
      const dayBeforeYesterday = dby.toISOString().split('T')[0];
      const queries = [
        { Day_Hour: { $regex: `^${yesterday}` } },
        { Day_Hour: { $regex: `^${dayBeforeYesterday}` } },
      ];

      // Accumulate results from all plants
      const allResults: any[] = [];

      for (const plantName of transformedPlants) {
        const connection = this.dynamicMongoose.getConnection(plantName);
        const stringHourModel = getDynamicModel<StringHour>(
          connection,
          StringHour.name,
          StringHourSchema,
          'HR_IL_PRD',
        );

        const pipeline = [
          { $match: { $or: queries } },
          {
            $group: {
              _id: {
                plant: '$Plant',
                day_hour: '$Day_Hour',
              },
              active_power_sum: { $sum: '$P_abd' },
            },
          },
          { $sort: { '_id.day_hour': 1 as 1 | -1 } },
        ];

        const results = await stringHourModel.aggregate(pipeline);
        allResults.push(...results);
      }

      if (allResults.length === 0) {
        throw new BadRequestException(
          'No data found for the given date range.',
        );
      }

      const yesterdayData: { hour: number; value: number; plant: string }[] =
        [];
      const dayBeforeYesterdayData: {
        hour: number;
        value: number;
        plant: string;
      }[] = [];
      const allHours = new Set<number>();

      allResults.forEach((record) => {
        const plant: string = record._id.plant;
        const dayHour: string = record._id.day_hour;
        const activePowerSum: number = record.active_power_sum;

        const hour = parseInt(dayHour.split(' ')[1], 10);
        allHours.add(hour);

        if (dayHour.startsWith(yesterday)) {
          yesterdayData.push({ hour, value: activePowerSum, plant });
        } else if (dayHour.startsWith(dayBeforeYesterday)) {
          dayBeforeYesterdayData.push({ hour, value: activePowerSum, plant });
        }
      });

      const sortedHours = [...allHours].sort((a, b) => a - b);
      const labels = sortedHours.map((hour) => `Hour ${hour}`);

      return {
        labels,
        datasets: [
          {
            label: yesterday,
            data: sortedHours.map(
              (hour) => yesterdayData.find((d) => d.hour === hour)?.value || 0,
            ),
            backgroundColor: 'rgba(75, 192, 192, 0.4)',
            borderColor: 'rgba(75, 192, 192, 1)',
            fill: true,
            tension: 0.4,
          },
          {
            label: dayBeforeYesterday,
            data: sortedHours.map(
              (hour) =>
                dayBeforeYesterdayData.find((d) => d.hour === hour)?.value || 0,
            ),
            backgroundColor: 'rgba(255, 99, 132, 0.4)',
            borderColor: 'rgba(255, 99, 132, 1)',
            fill: true,
            tension: 0.4,
          },
        ],
      };
    }

    if (option === 2) {
      const now = moment();
      const firstDayCurrentMonth = now.startOf('month');
      const lastDayLastMonth = firstDayCurrentMonth.clone().subtract(1, 'day');
      const firstDayLastMonth = lastDayLastMonth.clone().startOf('month');

      const allResults: any[] = [];

      for (const plantName of transformedPlants) {
        const connection = this.dynamicMongoose.getConnection(plantName);
        const stringDayModel = getDynamicModel<StringDay>(
          connection,
          StringDay.name,
          StringDaySchema,
          'DY_IL_PRD',
        );

        const pipeline = [
          {
            $match: {
              Day: { $exists: true, $ne: null },
            },
          },
          {
            $addFields: {
              parsedDate: {
                $dateFromString: { dateString: '$Day', format: '%Y-%m-%d' },
              },
            },
          },
          {
            $addFields: {
              week: {
                $switch: {
                  branches: [
                    {
                      case: { $lte: [{ $dayOfMonth: '$parsedDate' }, 7] },
                      then: 1,
                    },
                    {
                      case: { $lte: [{ $dayOfMonth: '$parsedDate' }, 14] },
                      then: 2,
                    },
                    {
                      case: { $lte: [{ $dayOfMonth: '$parsedDate' }, 21] },
                      then: 3,
                    },
                    {
                      case: { $lte: [{ $dayOfMonth: '$parsedDate' }, 28] },
                      then: 4,
                    },
                  ],
                  default: 4,
                },
              },
              month: { $month: '$parsedDate' },
            },
          },
          {
            $group: {
              _id: { month: '$month', week: '$week' },
              active_power_sum: { $sum: '$P_abd' },
            },
          },
          {
            $sort: { '_id.week': 1 as 1 | -1 },
          },
        ];

        const results = await stringDayModel.aggregate(pipeline);
        allResults.push(...results);
      }

      if (allResults.length === 0) {
        throw new BadRequestException(
          'No data found for the given date range.',
        );
      }

      const currentMonthData = [0, 0, 0, 0]; // Weeks 1 to 4
      const lastMonthData = [0, 0, 0, 0]; // Weeks 1 to 4

      allResults.forEach((record) => {
        const { month, week } = record._id;
        const activePowerSum = record.active_power_sum;

        if (month === firstDayCurrentMonth.month() + 1) {
          currentMonthData[week - 1] += activePowerSum;
        } else if (month === firstDayLastMonth.month() + 1) {
          lastMonthData[week - 1] += activePowerSum;
        }
      });

      return {
        labels: ['Week 1', 'Week 2', 'Week 3', 'Week 4'],
        datasets: [
          {
            label: firstDayCurrentMonth.format('MMMM'),
            data: currentMonthData,
            backgroundColor: 'rgba(75, 192, 192, 0.4)',
            borderColor: 'rgba(75, 192, 192, 1)',
            fill: true,
            tension: 0.4,
          },
          {
            label: firstDayLastMonth.format('MMMM'),
            data: lastMonthData,
            backgroundColor: 'rgba(255, 99, 132, 0.4)',
            borderColor: 'rgba(255, 99, 132, 1)',
            fill: true,
            tension: 0.4,
          },
        ],
      };
    }

    if (option === 3) {
      const currentYear = moment().year();
      const lastYear = currentYear - 1;

      const allResults: any[] = [];

      for (const plantName of transformedPlants) {
        const connection = this.dynamicMongoose.getConnection(plantName);
        const stringDayModel = getDynamicModel<StringDay>(
          connection,
          StringDay.name,
          StringDaySchema,
          'DY_IL_PRD',
        );

        const pipeline = [
          {
            $match: {
              Day: { $exists: true, $ne: null },
            },
          },
          {
            $addFields: {
              parsedDate: {
                $dateFromString: { dateString: '$Day', format: '%Y-%m-%d' },
              },
            },
          },
          {
            $addFields: {
              quarter: {
                $switch: {
                  branches: [
                    { case: { $lte: [{ $month: '$parsedDate' }, 3] }, then: 1 },
                    { case: { $lte: [{ $month: '$parsedDate' }, 6] }, then: 2 },
                    { case: { $lte: [{ $month: '$parsedDate' }, 9] }, then: 3 },
                    {
                      case: { $lte: [{ $month: '$parsedDate' }, 12] },
                      then: 4,
                    },
                  ],
                  default: 4,
                },
              },
              year: { $year: '$parsedDate' },
            },
          },
          {
            $group: {
              _id: { year: '$year', quarter: '$quarter' },
              active_power_sum: { $sum: '$P_abd' },
            },
          },
          {
            $sort: { '_id.year': 1 as 1 | -1, '_id.quarter': 1 as 1 | -1 },
          },
        ];

        const results = await stringDayModel.aggregate(pipeline);
        allResults.push(...results);
      }

      if (allResults.length === 0) {
        throw new BadRequestException(
          'No data found for the given date range.',
        );
      }

      const quarterDataCurrentYear = [0, 0, 0, 0]; // Q1 - Q4 (Current Year)
      const quarterDataLastYear = [0, 0, 0, 0]; // Q1 - Q4 (Last Year)

      for (const record of allResults) {
        const { year, quarter } = record._id;
        const activePowerSum = record.active_power_sum;

        if (year === currentYear) {
          quarterDataCurrentYear[quarter - 1] += activePowerSum;
        } else if (year === lastYear) {
          quarterDataLastYear[quarter - 1] += activePowerSum;
        }
      }

      return {
        labels: ['Quarter 1', 'Quarter 2', 'Quarter 3', 'Quarter 4'],
        datasets: [
          {
            label: `${lastYear}`,
            data: quarterDataLastYear,
            backgroundColor: 'rgba(75, 192, 192, 0.4)',
            borderColor: 'rgba(75, 192, 192, 1)',
            fill: true,
            tension: 0.4,
          },
          {
            label: `${currentYear}`,
            data: quarterDataCurrentYear,
            backgroundColor: 'rgba(255, 99, 132, 0.4)',
            borderColor: 'rgba(255, 99, 132, 1)',
            fill: true,
            tension: 0.4,
          },
        ],
      };
    }
  }

  async getDashColumnData(payload: { option: number; plant: string }) {
    const { option, plant } = payload;
    if (![1, 2, 3].includes(option)) {
      throw new BadRequestException(
        'Invalid option. Only options 1, 2, and 3 are supported.',
      );
    }

    // Get plant names
    let plantNames: string[] = [];
    if (plant === 'All') {
      const stationNames = await this.plantNameModel.distinct('stationName');
      plantNames = stationNames.map((name) =>
        name
          .trim()
          .replace(/[-\s]+/g, '_')
          .replace(/[^a-zA-Z0-9_]/g, ''),
      );
    } else {
      const transformedPlantName = plant
        .trim()
        .replace(/[-\s]+/g, '_')
        .replace(/[^a-zA-Z0-9_]/g, '');
      plantNames = [transformedPlantName];
    }

    // Shared accumulators
    const allHours = new Set<number>();
    const hourlyPower: Record<number, number> = {};
    const hourlyCost: Record<number, number> = {};
    const weeklyPower = [0, 0, 0, 0];
    const weeklyCost = [0, 0, 0, 0];
    const quarterlyPower = [0, 0, 0, 0];
    const quarterlyCost = [0, 0, 0, 0];

    // const testDate = '2025-07-18'; // static testing date

    for (const plantDb of plantNames) {
      const connection = this.dynamicMongoose.getConnection(plantDb);

      const stringHourModel = getDynamicModel<StringHour>(
        connection,
        StringHour.name,
        StringHourSchema,
        'HR_IL_PRD',
      );

      const stringDayModel = getDynamicModel<StringDay>(
        connection,
        StringDay.name,
        StringDaySchema,
        'DY_IL_PRD',
      );

      if (option === 1) {
        const yesterday = moment().subtract(1, 'day').format('YYYY-MM-DD');
        const pipeline = [
          { $match: { Day_Hour: { $regex: `^${yesterday}` } } },
          {
            $group: {
              _id: {
                plant: '$Plant',
                day_hour: '$Day_Hour',
              },
              active_power_sum: { $sum: '$P_abd' },
            },
          },
          { $sort: { '_id.day_hour': 1 as 1 | -1 } as any },
        ];

        const results = await stringHourModel.aggregate(pipeline);

        results.forEach((record) => {
          const dayHour: string = record._id.day_hour;
          const hour = parseInt(dayHour.split(' ')[1], 10);
          const value = Math.round(record.active_power_sum || 0);
          allHours.add(hour);
          hourlyPower[hour] = (hourlyPower[hour] || 0) + value;
          hourlyCost[hour] = (hourlyCost[hour] || 0) + value * 60;
        });
      }

      if (option === 2) {
        const now = moment();
        const currentMonth = now.month() + 1; // shift to 1–12
        console.log(currentMonth);
        const currentYear = now.year();

        const pipeline = [
          { $match: { Day: { $exists: true, $ne: null } } },
          {
            $addFields: {
              parsedDate: {
                $dateFromString: {
                  dateString: '$Day',
                  format: '%Y-%m-%d',
                  onError: null,
                  onNull: null,
                },
              },
            },
          },
          {
            $addFields: {
              week: {
                $cond: [
                  { $ne: ['$parsedDate', null] },
                  { $ceil: { $divide: [{ $dayOfMonth: '$parsedDate' }, 7] } },
                  null,
                ],
              },
            },
          },
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: [{ $month: '$parsedDate' }, currentMonth] },
                  { $eq: [{ $year: '$parsedDate' }, currentYear] },
                ],
              },
            },
          },
          {
            $group: {
              _id: '$week',
              active_power_sum: { $sum: '$P_abd' },
            },
          },
          { $sort: { _id: 1 as 1 } },
        ];

        const results = await stringDayModel.aggregate(pipeline);
        console.log(results);

        results.forEach((record) => {
          const week = record._id;
          const value = Math.round(record.active_power_sum || 0);
          if (week >= 1 && week <= 4) {
            weeklyPower[week - 1] += value;
            weeklyCost[week - 1] += value * 60;
          }
        });
      }

      if (option === 3) {
        const currentYear = new Date().getFullYear();
        console.log(currentYear);

        const pipeline = [
          { $match: { Day: { $exists: true, $ne: null } } },
          {
            $addFields: {
              parsedDate: {
                $dateFromString: {
                  dateString: '$Day',
                  format: '%Y-%m-%d',
                  onError: null,
                  onNull: null,
                },
              },
            },
          },
          {
            $addFields: {
              month: { $month: '$parsedDate' },
              quarter: { $ceil: { $divide: [{ $month: '$parsedDate' }, 3] } },
            },
          },
          {
            $match: {
              $expr: { $eq: [{ $year: '$parsedDate' }, currentYear] },
            },
          },
          {
            $group: {
              _id: '$quarter',
              active_power_sum: { $sum: '$P_abd' },
            },
          },
          { $sort: { _id: 1 } as any },
        ];

        const results = await stringDayModel.aggregate(pipeline);
        console.log('Raw results:', results);

        // Fill values from aggregation
        results.forEach((record) => {
          const q = record._id;
          const value = Math.round(record.active_power_sum || 0);
          if (q >= 1 && q <= 4) {
            quarterlyPower[q - 1] = value;
            quarterlyCost[q - 1] = value * 60;
          }
        });

        console.log('Quarterly Power:', quarterlyPower);
        console.log('Quarterly Cost:', quarterlyCost);
      }
    }

    // Return formatted results
    if (option === 1) {
      const sortedHours = [...allHours].sort((a, b) => a - b);
      return {
        labels: sortedHours.map((h) => `Hour ${h}`),
        datasets: [
          {
            type: 'bar',
            label: 'Power (KW)',
            data: sortedHours.map((h) => hourlyPower[h] || 0),
            backgroundColor: 'rgba(75, 192, 192, 0.4)',
            borderColor: 'rgba(75, 192, 192, 1)',
          },
          {
            type: 'line',
            label: 'Cost (PKR)',
            data: sortedHours.map((h) => hourlyCost[h] || 0),
            borderColor: 'rgba(255, 99, 132, 1)',
            backgroundColor: 'rgba(255, 99, 132, 0.2)',
            yAxisID: 'y-axis-cost',
          },
        ],
      };
    }

    if (option === 2) {
      return {
        labels: ['Week 1', 'Week 2', 'Week 3', 'Week 4'],
        datasets: [
          {
            type: 'bar',
            label: 'Power (KW)',
            data: weeklyPower,
            backgroundColor: 'rgba(75, 192, 192, 0.4)',
            borderColor: 'rgba(75, 192, 192, 1)',
          },
          {
            type: 'line',
            label: 'Cost (PKR)',
            data: weeklyCost,
            borderColor: 'rgba(255, 99, 132, 1)',
            backgroundColor: 'rgba(255, 99, 132, 0.2)',
            yAxisID: 'y-axis-cost',
          },
        ],
      };
    }

    return {
      labels: ['Quarter 1', 'Quarter 2', 'Quarter 3', 'Quarter 4'],
      datasets: [
        {
          type: 'bar',
          label: 'Power (KW)',
          data: quarterlyPower,
          backgroundColor: 'rgba(75, 192, 192, 0.4)',
          borderColor: 'rgba(75, 192, 192, 1)',
        },
        {
          type: 'line',
          label: 'Cost (PKR)',
          data: quarterlyCost,
          borderColor: 'rgba(255, 99, 132, 1)',
          backgroundColor: 'rgba(255, 99, 132, 0.2)',
          yAxisID: 'y-axis-cost',
        },
      ],
    };
  }

  async getDashStatData(payload: { option: number; plant: string }) {
    const { option, plant } = payload;

    if (![1, 2, 3].includes(option)) {
      throw new BadRequestException(
        'Invalid option. Only options 1, 2, and 3 are supported.',
      );
    }

    // Get list of plant DBs
    let plantNames: string[] = [];
    if (plant === 'All') {
      const stationNames = await this.plantNameModel.distinct('stationName');
      plantNames = stationNames.map((name) =>
        name
          .trim()
          .replace(/[-\s]+/g, '_')
          .replace(/[^a-zA-Z0-9_]/g, ''),
      );
    } else {
      const transformed = plant
        .trim()
        .replace(/[-\s]+/g, '_')
        .replace(/[^a-zA-Z0-9_]/g, '');
      plantNames = [transformed];
    }

    // Shared accumulators
    let totalKW = 0;
    let totalUniqueDays = 0;

    // const staticDate = '2024-09-21'; // for option 1
    const now = moment();
    const firstDayCurrentMonth = now.startOf('month').format('YYYY-MM-DD');
    const currentYear = new Date().getFullYear();
    const yearRegex = `^${currentYear}`;

    for (const plantDb of plantNames) {
      const connection = this.dynamicMongoose.getConnection(plantDb);

      const stringHourModel = getDynamicModel<StringHour>(
        connection,
        StringHour.name,
        StringHourSchema,
        'HR_IL_PRD',
      );
      const stringDayModel = getDynamicModel<StringDay>(
        connection,
        StringDay.name,
        StringDaySchema,
        'DY_IL_PRD',
      );

      if (option === 1) {
        const today = new Date();
        const yesterday = new Date(today);
        yesterday.setDate(today.getDate() - 1);

        // Format to match your `Day_Hour` prefix (YYYY-MM-DD)
        const yesterdayStr = yesterday.toISOString().split('T')[0];
        const pipeline = [
          { $match: { Day_Hour: { $regex: `^${yesterdayStr}` } } },
          {
            $group: {
              _id: null,
              active_power_sum: { $sum: '$P_abd' },
            },
          },
        ];

        const results = await stringHourModel.aggregate(pipeline);
        const kw =
          results.length > 0 ? Math.round(results[0].active_power_sum) : 0;
        totalKW += kw;
        totalUniqueDays += 1; // for option 1, 1 day is considered
      }

      if (option === 2) {
        const pipeline = [
          { $match: { Day: { $gte: firstDayCurrentMonth } } },
          {
            $addFields: {
              month: { $substr: ['$Day', 0, 7] },
            },
          },
          {
            $group: {
              _id: { month: '$month' },
              active_power_sum: { $sum: '$P_abd' },
              unique_days: { $addToSet: '$Day' },
            },
          },
          { $sort: { '_id.month': 1 as 1 | -1 } },
        ];

        const results = await stringDayModel.aggregate(pipeline);
        if (results.length > 0) {
          totalKW += Math.round(results[0].active_power_sum || 0);
          totalUniqueDays += results[0].unique_days.length;
        }
      }

      if (option === 3) {
        const pipeline = [
          { $match: { Day: { $regex: yearRegex } } },
          {
            $addFields: {
              year: { $substr: ['$Day', 0, 4] },
            },
          },
          {
            $group: {
              _id: { year: '$year' },
              active_power_sum: { $sum: '$P_abd' },
              unique_days: { $addToSet: '$Day' },
            },
          },
          { $sort: { '_id.year': 1 as 1 | -1 } },
        ];

        const results = await stringDayModel.aggregate(pipeline);
        if (results.length > 0) {
          totalKW += Math.round(results[0].active_power_sum || 0);
          totalUniqueDays += results[0].unique_days.length;
        }
      }
    }

    const capacity = totalUniqueDays * 2400;
    const predictedco2 = Math.round(capacity * 0.56);
    const actualco2 = Math.round(totalKW * 0.56);

    return {
      actualco2,
      capacity,
      kw: totalKW,
      predictedco2,
    };
  }

  async getDashActiveData(payload: { option: number; plant: string }) {
    const { option, plant } = payload;

    if (![1, 2, 3].includes(option)) {
      throw new BadRequestException(
        'Invalid option. Only options 1, 2, and 3 are supported.',
      );
    }

    // Get list of plant DBs
    let plantNames: string[] = [];
    if (plant === 'All') {
      const stationNames = await this.plantNameModel.distinct('stationName');
      plantNames = stationNames.map((name) =>
        name
          .trim()
          .replace(/[-\s]+/g, '_')
          .replace(/[^a-zA-Z0-9_]/g, ''),
      );
    } else {
      const transformed = plant
        .trim()
        .replace(/[-\s]+/g, '_')
        .replace(/[^a-zA-Z0-9_]/g, '');
      plantNames = [transformed];
    }

    //const yesterday = '2024-09-21';
    const now = moment();
    const firstDayCurrentMonth = now.startOf('month').format('YYYY-MM-DD');
    const currentYear = new Date().getFullYear().toString();

    const combined: Record<string, number> = {};

    for (const plantDb of plantNames) {
      const connection = this.dynamicMongoose.getConnection(plantDb);
      const gmDayModel = getDynamicModel<GMDay>(
        connection,
        GMDay.name,
        GMDaySchema,
        'DY_OD_PRD',
      );

      if (option === 1) {
        const now = moment();
        const yesterday = now.clone().subtract(1, 'day').format('YYYY-MM-DD');
        const pipeline = [
          { $match: { Day: yesterday } },
          {
            $group: {
              _id: null,
              active_power_sum: { $sum: '$active_power' },
            },
          },
        ];

        const results = await gmDayModel.aggregate(pipeline);
        const value = results.length
          ? Math.round(results[0].active_power_sum)
          : 0;
        combined[yesterday] = (combined[yesterday] || 0) + value;
      }

      if (option === 2) {
        const pipeline = [
          {
            $match: {
              Day: { $gte: firstDayCurrentMonth },
            },
          },
          {
            $addFields: {
              month: { $substr: ['$Day', 0, 7] },
            },
          },
          {
            $group: {
              _id: { month: '$month' },
              active_power_sum: { $sum: '$active_power' },
            },
          },
          { $sort: { '_id.month': 1 as 1 | -1 } },
        ];

        const results = await gmDayModel.aggregate(pipeline).exec();

        results.forEach((record) => {
          const month = record._id.month;
          const value = Math.round(record.active_power_sum);
          combined[month] = (combined[month] || 0) + value;
        });
      }

      if (option === 3) {
        const pipeline = [
          {
            $match: {
              Day: { $regex: `^${currentYear}` },
            },
          },
          {
            $addFields: {
              year: { $substr: ['$Day', 0, 4] },
            },
          },
          {
            $group: {
              _id: { year: '$year' },
              active_power_sum: { $sum: '$active_power' },
            },
          },
          { $sort: { '_id.year': 1 as 1 | -1 } },
        ];

        const results = await gmDayModel.aggregate(pipeline).exec();

        results.forEach((record) => {
          const year = record._id.year;
          const value = Math.round(record.active_power_sum);
          combined[year] = (combined[year] || 0) + value;
        });
      }
    }

    return combined;
  }

  async getDashSufficiencyData(payload: { option: number; plant: string }) {
    const { option, plant } = payload;

    if (![1, 2, 3].includes(option)) {
      throw new BadRequestException(
        'Invalid option. Only options 1, 2, and 3 are supported.',
      );
    }

    // Fetch both metrics in parallel
    const [statData, activeData] = await Promise.all([
      this.getDashStatData({ option, plant }),
      this.getDashActiveData({ option, plant }),
    ]);

    // Total power (KW) from PV
    const kw = Number(statData?.kw) || 0;

    // Total grid/other power from activeData (sum all values if multi-plant)
    const active_power_sum = Object.values(activeData || {}).reduce(
      (acc, val) => acc + Number(val || 0),
      0,
    );

    // Calculate PV sufficiency (%)
    const PV_Sufficiency =
      kw + active_power_sum === 0 ? 0 : (kw / (kw + active_power_sum)) * 100;

    return {
      PV_Sufficiency,
    };
  }
}
