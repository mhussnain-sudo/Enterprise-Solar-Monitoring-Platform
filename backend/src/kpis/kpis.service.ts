import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';

import { Model } from 'mongoose';
import { DbService } from 'src/db/db.service';
import { getDynamicModel } from 'src/db/dynamicModel';
import { PlantName } from 'src/plantname/schema/plStatic.schema';
import {
    // getCombinedKpiAggregationPipeline,
    getIrradianceKpiAggregationPipeline,
    getPowerKpiAggregationPipeline,
} from './kpiformulas/kpisformulasheet';
import {
    FinalFormatRecord,
    FinalFormatSchema,
    REALTIMERecord,
    REALTIMESchema,
    RadiationData,
    RadiationDataSchema,
} from './schema/kpis.Schema';
import * as moment from 'moment-timezone'
@Injectable()
export class KpisService {
    constructor(
        private readonly dynamicMongoose: DbService,
        @InjectModel(FinalFormatRecord.name)
        @InjectModel(RadiationData.name)
        @InjectModel(REALTIMERecord.name)
        @InjectModel(PlantName.name)
        private readonly plantNameModel: Model<PlantName>,
    ) { }

    async kpi(dto) {
        const timeoutMs = 180000; // 2 minutes
        const startTime = Date.now();
        const executeKpiLogic = async () => {
            console.log('🔵 KPI logic started...');

            const {
                startDate,
                endDate,
                plant,
                kpiTypes,
                resolution,
                kpilevel,
                kpitoggle,
                timezone = 'Asia/Karachi'
            } = dto;

            console.log('🟢 KPI function started');
            console.time('Total KPI Execution Time');

            if (!Array.isArray(kpiTypes) || kpiTypes.length === 0) {
                throw new Error('kpiTypes must be a non-empty array');
            }

            // 1️⃣ Transform plant names
            console.log('1️⃣ Transforming plant names...');
            console.time('Transform Plants');
            let transformedPlants: string[] = [];

            if (plant === 'All') {
                const stationNames = await this.plantNameModel.distinct('stationName');
                transformedPlants = stationNames.map((name) =>
                    name
                        .trim()
                        .replace(/[-\s]+/g, '_')
                        .replace(/[^a-zA-Z0-9_]/g, ''),
                );
            } else if (Array.isArray(plant)) {
                transformedPlants = plant.map((name) =>
                    name
                        .trim()
                        .replace(/[-\s]+/g, '_')
                        .replace(/[^a-zA-Z0-9_]/g, '')
                );
            } else {
                transformedPlants = [
                    plant
                        .trim()
                        .replace(/[-\s]+/g, '_')
                        .replace(/[^a-zA-Z0-9_]/g, ''),
                ];
            }

            //console.log('✅ Transformed Plants:', transformedPlants);
            //console.timeEnd('Transform Plants');
            const now = moment.tz(timezone);
            console.log(now)
            // 2️⃣ Prepare date range
            //console.log('2️⃣ Preparing date range...');
            //console.time('Prepare Date Range');
            //console.log(now);
            //const startMoment = startDate
            //  ? moment(startDate, 'YYYY-MM-DD').startOf('day')
            //  : moment().startOf('day'); // midnight today

            //const endMoment = endDate
            //  ? moment(endDate, 'YYYY-MM-DD').endOf('day')
            //  : now; // current time now


            console.time('Moment Date Calculations with Timezone');

            const startMoment = startDate
                ? moment.tz(startDate, 'YYYY-MM-DD', timezone).startOf('day')
                : now.startOf('day');
            const endMoment = endDate
                ? moment.tz(endDate, 'YYYY-MM-DD', timezone).endOf('day')
                : now;
            console.timeEnd('Moment Date Calculations with Timezone');
            const startDateStr = startMoment.format('YYYY-MM-DD HH:mm:ss');
            const endDateStr = endMoment.format('YYYY-MM-DD HH:mm:ss');
            const numberOfDays = endMoment.diff(startMoment, 'days') + 1;

            // 3️⃣ Process all plants in parallel
            //console.log('3️⃣ Processing all plants in parallel...');
            //console.time('Process Plants');

            const plantResults = await Promise.all(
                transformedPlants.map(async (plantName) => {
                    //console.log(`➡ Connecting to plant DB: ${plantName}`);
                    //console.time(`DB Connection: ${plantName}`);
                    const connection = this.dynamicMongoose.getConnection(plantName);
                    //console.timeEnd(`DB Connection: ${plantName}`);

                    const REALTIMEModel = getDynamicModel<REALTIMERecord>(
                        connection,
                        REALTIMERecord.name,
                        REALTIMESchema,
                        'FM_IL_PRD_Real',
                    );

                    const FMILModel = getDynamicModel<FinalFormatRecord>(
                        connection,
                        FinalFormatRecord.name,
                        FinalFormatSchema,
                        'FM_IL_PRD',
                    );

                    const HRPLModel = getDynamicModel<RadiationData>(
                        connection,
                        RadiationData.name,
                        RadiationDataSchema,
                        'HR_PL_PRD',
                    );

                    //console.log(`➡ Processing KPI types for plant: ${plantName}`);
                    //console.time(`Process KPI Types: ${plantName}`);

                    const kpiResults = await Promise.all(
                        kpiTypes.map(async (kpiType) => {
                            //console.log(`   🔹 Starting KPI: ${kpiType} for ${plantName}`);
                            //console.time(`KPI ${kpiType} for ${plantName}`);

                            let result;
                            switch (kpiType) {
                                case 'Power': {
                                    const model = kpitoggle ? REALTIMEModel : FMILModel;
                                    result = await model
                                        .aggregate(
                                            getPowerKpiAggregationPipeline(
                                                startDateStr,
                                                endDateStr,
                                                resolution,
                                            ),
                                        )
                                        .exec();
                                    break;
                                }
                                case 'Production': {
                                    const model = kpitoggle ? REALTIMEModel : FMILModel;
                                    result = await model
                                        .find({
                                            timestamp: {
                                                $gte: startDateStr,
                                                $lte: endDateStr,
                                            },
                                        })
                                        .sort({ timestamp: 1 })
                                        .lean()
                                        .exec();

                                    // 1️⃣ Calculate production per record (in kW)
                                    const productionData = result.map((doc) => ({
                                        timestamp: doc.timestamp,
                                        sn: doc.sn,
                                        MPPT: doc.MPPT,
                                        Strings: doc.Strings,
                                        u: Number(doc.u || 0),
                                        i: Number(doc.i || 0),
                                        production: (Number(doc.u || 0) * Number(doc.i || 0)) / 1000,
                                        Plant: doc.Plant,
                                    }));

                                    // 2️⃣ Filter invalid / MPPT0 / zero records
                                    const filteredData = productionData.filter(
                                        (d) => d.Plant && d.Plant !== '0',
                                    );

                                    // 3️⃣ Group by interval + plant + sn + mppt + string
                                    const groupedByInterval: any = {};

                                    for (const d of filteredData) {
                                        const intervalKey = d.timestamp;
                                        const plantKey = d.Plant;
                                        const snKey = d.sn;
                                        const mpptKey = d.MPPT;
                                        const stringKey = d.Strings;

                                        if (!groupedByInterval[intervalKey])
                                            groupedByInterval[intervalKey] = {};
                                        if (!groupedByInterval[intervalKey][plantKey])
                                            groupedByInterval[intervalKey][plantKey] = {
                                                total: 0,
                                                sns: {},
                                            };
                                        if (!groupedByInterval[intervalKey][plantKey].sns[snKey])
                                            groupedByInterval[intervalKey][plantKey].sns[snKey] = {
                                                total: 0,
                                                mppts: {},
                                            };
                                        if (
                                            !groupedByInterval[intervalKey][plantKey].sns[snKey].mppts[
                                            mpptKey
                                            ]
                                        )
                                            groupedByInterval[intervalKey][plantKey].sns[snKey].mppts[
                                                mpptKey
                                            ] = {
                                                total: 0,
                                                strings: {},
                                            };

                                        const mpptStrings =
                                            groupedByInterval[intervalKey][plantKey].sns[snKey].mppts[
                                                mpptKey
                                            ].strings;

                                        // Add or merge string entry
                                        if (!mpptStrings[stringKey]) {
                                            mpptStrings[stringKey] = {
                                                production: 0,
                                                count: 0, // Add count for averaging
                                            };
                                        }

                                        mpptStrings[stringKey].production += d.production;
                                        mpptStrings[stringKey].count += 1;

                                        // Update totals
                                        groupedByInterval[intervalKey][plantKey].sns[snKey].mppts[
                                            mpptKey
                                        ].total += d.production;
                                        groupedByInterval[intervalKey][plantKey].sns[snKey].total +=
                                            d.production;
                                        groupedByInterval[intervalKey][plantKey].total +=
                                            d.production;
                                    }

                                    // 4️⃣ Check resolution and process accordingly
                                    const isHighResolution =
                                        !resolution ||
                                        resolution === '5mins' ||
                                        resolution === '5Mins' ||
                                        resolution === '5 mins' ||
                                        resolution === '5 Mins' ||
                                        resolution === 'raw';

                                    // Helper function to get week number
                                    const getWeekNumber = (date: Date): number => {
                                        const firstDayOfYear = new Date(date.getFullYear(), 0, 1);
                                        const pastDaysOfYear =
                                            (date.getTime() - firstDayOfYear.getTime()) / 86400000;
                                        return Math.ceil(
                                            (pastDaysOfYear + firstDayOfYear.getDay() + 1) / 7,
                                        );
                                    };

                                    // Helper function to generate all expected intervals
                                    const generateAllIntervals = (start: moment.Moment, end: moment.Moment, res: string): string[] => {
                                        const intervals: string[] = [];
                                        let current = start.clone();

                                        const formatInterval = (date: moment.Moment, resolution: string): string => {
                                            switch (resolution.toLowerCase()) {
                                                case '5 mins':
                                                case '5mins':
                                                case 'raw':
                                                    return date.format('YYYY-MM-DD HH:mm:00');
                                                case 'hour':
                                                case 'hourly':
                                                    return date.format('YYYY-MM-DD HH:00:00');
                                                case 'day':
                                                    return date.format('YYYY-MM-DD');
                                                case 'week':
                                                    return `W${date.isoWeek()} ${date.year()}`;
                                                case 'month':
                                                    return date.format('MMM YYYY');
                                                case 'quarter':
                                                    const quarter = Math.floor(date.month() / 3) + 1;
                                                    return `Q${quarter} ${date.year()}`;
                                                case 'half-year':
                                                case 'halfyear':
                                                    const half = date.month() < 6 ? 'H1' : 'H2';
                                                    return `${half} ${date.year()}`;
                                                case 'year':
                                                    return date.year().toString();
                                                default:
                                                    return date.format('YYYY-MM-DD HH:mm:ss');
                                            }
                                        };

                                        const getIncrement = (resolution: string): moment.DurationInputArg1 => {
                                            switch (resolution.toLowerCase()) {
                                                case '5 mins':
                                                case '5mins':
                                                case 'raw': return { minutes: 5 };
                                                case 'hour':
                                                case 'hourly': return { hours: 1 };
                                                case 'day': return { days: 1 };
                                                case 'week': return { weeks: 1 };
                                                case 'month': return { months: 1 };
                                                case 'quarter': return { months: 3 };
                                                case 'half-year':
                                                case 'halfyear': return { months: 6 };
                                                case 'year': return { years: 1 };
                                                default: return { hours: 1 };
                                            }
                                        };

                                        const increment = getIncrement(res);

                                        while (current <= end) {
                                            intervals.push(formatInterval(current, res));
                                            current.add(increment);
                                        }

                                        return intervals;
                                    };

                                    // Get all unique plants from the data
                                    const allPlants = new Set<string>();
                                    Object.values(groupedByInterval).forEach((plants: any) => {
                                        Object.keys(plants).forEach(plant => allPlants.add(plant));
                                    });
                                    const plantsList = Array.from(allPlants);

                                    // Generate all expected time intervals
                                    const allExpectedIntervals = generateAllIntervals(startMoment, endMoment, resolution);

                                    // Helper function to fill missing production intervals
                                    const fillMissingProductionBuckets = (data: any[], allBuckets: string[], plantsList: string[]) => {
                                        const dataMap = new Map();
                                        data.forEach(item => {
                                            dataMap.set(item.interval, item);
                                        });

                                        return allBuckets.map(bucket => {
                                            if (dataMap.has(bucket)) {
                                                return dataMap.get(bucket);
                                            } else {
                                                // Create empty structure for missing bucket
                                                return {
                                                    interval: bucket,
                                                    Plants: plantsList.map(plantName => ({
                                                        Plant: plantName,
                                                        totalProduction: 0,
                                                        SNs: [] // Empty SNs array for missing data
                                                    }))
                                                };
                                            }
                                        });
                                    };

                                    if (isHighResolution) {
                                        // Original 5-minute resolution (format: 2025-01-01T01:05:00)
                                        const hierarchicalResult = Object.entries(
                                            groupedByInterval,
                                        ).map(([interval, plants]: any) => ({
                                            interval, // Already in correct format: 2025-01-01T01:05:00
                                            Plants: Object.entries(plants).map(
                                                ([plantName, plantData]: any) => ({
                                                    Plant: plantName,
                                                    totalProduction: plantData.total,
                                                    SNs: Object.entries(plantData.sns).map(
                                                        ([sn, snData]: any) => ({
                                                            sn,
                                                            totalProduction: snData.total,
                                                            MPPTs: Object.entries(snData.mppts).map(
                                                                ([mppt, mpptData]: any) => ({
                                                                    MPPT: mppt,
                                                                    totalProduction: mpptData.total,
                                                                    Strings: Object.entries(mpptData.strings).map(
                                                                        ([string, stringData]: any) => ({
                                                                            String: string,
                                                                            production: stringData.production,
                                                                        }),
                                                                    ),
                                                                }),
                                                            ),
                                                        }),
                                                    ),
                                                }),
                                            ),
                                        }));

                                        // Fill missing 5-minute intervals
                                        result = fillMissingProductionBuckets(hierarchicalResult, allExpectedIntervals, plantsList);
                                    } else {
                                        // First group by hour (for all other resolutions)
                                        interface PlantData {
                                            total: number;
                                            count: number;
                                            sns: {
                                                [sn: string]: {
                                                    total: number;
                                                    count: number;
                                                    mppts: {
                                                        [mppt: string]: {
                                                            total: number;
                                                            count: number;
                                                            strings: {
                                                                [string: string]: {
                                                                    production: number;
                                                                    count: number;
                                                                };
                                                            };
                                                        };
                                                    };
                                                };
                                            };
                                        }

                                        interface HourlyGrouped {
                                            [hour: string]: {
                                                [plant: string]: PlantData;
                                            };
                                        }

                                        // Group 5-minute intervals by hour first
                                        const hourlyGrouped: HourlyGrouped = {};

                                        for (const [timestamp, plants] of Object.entries(
                                            groupedByInterval,
                                        )) {
                                            const hourKey = timestamp.substring(0, 13) + ':00:00';

                                            if (!hourlyGrouped[hourKey]) {
                                                hourlyGrouped[hourKey] = {};
                                            }

                                            const plantsData = plants as { [plant: string]: PlantData };

                                            for (const [plantName, plantData] of Object.entries(
                                                plantsData,
                                            )) {
                                                if (!hourlyGrouped[hourKey][plantName]) {
                                                    hourlyGrouped[hourKey][plantName] = {
                                                        total: 0,
                                                        count: 0,
                                                        sns: {},
                                                    };
                                                }

                                                hourlyGrouped[hourKey][plantName].total +=
                                                    plantData.total;
                                                hourlyGrouped[hourKey][plantName].count += 1;

                                                for (const [sn, snData] of Object.entries(
                                                    plantData.sns,
                                                )) {
                                                    if (!hourlyGrouped[hourKey][plantName].sns[sn]) {
                                                        hourlyGrouped[hourKey][plantName].sns[sn] = {
                                                            total: 0,
                                                            count: 0,
                                                            mppts: {},
                                                        };
                                                    }

                                                    hourlyGrouped[hourKey][plantName].sns[sn].total +=
                                                        snData.total;
                                                    hourlyGrouped[hourKey][plantName].sns[sn].count += 1;

                                                    for (const [mppt, mpptData] of Object.entries(
                                                        snData.mppts,
                                                    )) {
                                                        if (
                                                            !hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                            mppt
                                                            ]
                                                        ) {
                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ] = {
                                                                total: 0,
                                                                count: 0,
                                                                strings: {},
                                                            };
                                                        }

                                                        hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                            mppt
                                                        ].total += mpptData.total;
                                                        hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                            mppt
                                                        ].count += 1;

                                                        for (const [string, stringData] of Object.entries(
                                                            mpptData.strings,
                                                        )) {
                                                            if (
                                                                !hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                    mppt
                                                                ].strings[string]
                                                            ) {
                                                                hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                    mppt
                                                                ].strings[string] = {
                                                                    production: 0,
                                                                    count: 0,
                                                                };
                                                            }

                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ].strings[string].production +=
                                                                stringData.production;
                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ].strings[string].count += 1;
                                                        }
                                                    }
                                                }
                                            }
                                        }

                                        // Calculate hourly averages first
                                        const hourlyAverages = Object.entries(hourlyGrouped).map(
                                            ([hour, plants]) => ({
                                                hour,
                                                Plants: Object.entries(plants).map(
                                                    ([plantName, plantData]) => ({
                                                        Plant: plantName,
                                                        totalProduction: plantData.total / plantData.count,
                                                        SNs: Object.entries(plantData.sns).map(
                                                            ([sn, snData]) => ({
                                                                sn,
                                                                totalProduction: snData.total / snData.count,
                                                                MPPTs: Object.entries(snData.mppts).map(
                                                                    ([mppt, mpptData]) => ({
                                                                        MPPT: mppt,
                                                                        totalProduction:
                                                                            mpptData.total / mpptData.count,
                                                                        Strings: Object.entries(mpptData.strings).map(
                                                                            ([string, stringData]) => ({
                                                                                String: string,
                                                                                production:
                                                                                    stringData.production /
                                                                                    stringData.count,
                                                                            }),
                                                                        ),
                                                                    }),
                                                                ),
                                                            }),
                                                        ),
                                                    }),
                                                ),
                                            }),
                                        );

                                        // Now group by the requested resolution with new display formats
                                        const groupByResolution = (
                                            hourlyAverages: any[],
                                            resolution: string,
                                        ) => {
                                            const grouped: any = {};

                                            for (const hourData of hourlyAverages) {
                                                let intervalKey: string;
                                                const date = new Date(hourData.hour);

                                                switch (resolution) {
                                                    case 'hour':
                                                    case 'hourly':
                                                        // Format: 2025-01-01T01:00:00
                                                        intervalKey =
                                                            hourData.hour.substring(0, 13) + ':00:00';
                                                        break;
                                                    case 'day':
                                                        // Format: 2025-01-01
                                                        intervalKey = hourData.hour.substring(0, 10);
                                                        break;
                                                    case 'week':
                                                        // Format: W35
                                                        const weekNumber = getWeekNumber(date);
                                                        intervalKey = `W${weekNumber} ${date.getFullYear()}`;
                                                        break;
                                                    case 'month':
                                                        // Format: Sep 2025
                                                        const monthNames = [
                                                            'Jan',
                                                            'Feb',
                                                            'Mar',
                                                            'Apr',
                                                            'May',
                                                            'Jun',
                                                            'Jul',
                                                            'Aug',
                                                            'Sep',
                                                            'Oct',
                                                            'Nov',
                                                            'Dec',
                                                        ];
                                                        intervalKey = `${monthNames[date.getMonth()]} ${date.getFullYear()}`;
                                                        break;
                                                    case 'quarter':
                                                        // Format: Q1 2025
                                                        const quarter = Math.floor(date.getMonth() / 3) + 1;
                                                        intervalKey = `Q${quarter} ${date.getFullYear()}`;
                                                        break;
                                                    case 'half-year':
                                                    case 'halfyear':
                                                        // Format: H1 2025
                                                        const half = date.getMonth() < 6 ? 'H1' : 'H2';
                                                        intervalKey = `${half} ${date.getFullYear()}`;
                                                        break;
                                                    case 'year':
                                                        // Format: 2025
                                                        intervalKey = date.getFullYear().toString();
                                                        break;
                                                    default:
                                                        intervalKey = hourData.hour;
                                                }

                                                if (!grouped[intervalKey]) {
                                                    grouped[intervalKey] = {};
                                                }

                                                // Sum the hourly averages for this interval
                                                for (const plant of hourData.Plants) {
                                                    if (!grouped[intervalKey][plant.Plant]) {
                                                        grouped[intervalKey][plant.Plant] = {
                                                            totalProduction: 0,
                                                            SNs: {},
                                                        };
                                                    }

                                                    grouped[intervalKey][plant.Plant].totalProduction +=
                                                        plant.totalProduction;

                                                    for (const sn of plant.SNs) {
                                                        if (!grouped[intervalKey][plant.Plant].SNs[sn.sn]) {
                                                            grouped[intervalKey][plant.Plant].SNs[sn.sn] = {
                                                                totalProduction: 0,
                                                                MPPTs: {},
                                                            };
                                                        }

                                                        grouped[intervalKey][plant.Plant].SNs[
                                                            sn.sn
                                                        ].totalProduction += sn.totalProduction;

                                                        for (const mppt of sn.MPPTs) {
                                                            if (
                                                                !grouped[intervalKey][plant.Plant].SNs[sn.sn]
                                                                    .MPPTs[mppt.MPPT]
                                                            ) {
                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT] = {
                                                                    totalProduction: 0,
                                                                    Strings: {},
                                                                };
                                                            }

                                                            grouped[intervalKey][plant.Plant].SNs[sn.sn].MPPTs[
                                                                mppt.MPPT
                                                            ].totalProduction += mppt.totalProduction;

                                                            for (const string of mppt.Strings) {
                                                                if (
                                                                    !grouped[intervalKey][plant.Plant].SNs[sn.sn]
                                                                        .MPPTs[mppt.MPPT].Strings[string.String]
                                                                ) {
                                                                    grouped[intervalKey][plant.Plant].SNs[
                                                                        sn.sn
                                                                    ].MPPTs[mppt.MPPT].Strings[string.String] = {
                                                                        production: 0,
                                                                    };
                                                                }

                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT].Strings[
                                                                    string.String
                                                                ].production += string.production;
                                                            }
                                                        }
                                                    }
                                                }
                                            }

                                            return grouped;
                                        };

                                        const resolutionGrouped = groupByResolution(
                                            hourlyAverages,
                                            resolution,
                                        );

                                        // Convert to final hierarchical structure
                                        const hierarchicalResult = Object.entries(
                                            resolutionGrouped,
                                        ).map(([interval, plants]: any) => ({
                                            interval,
                                            Plants: Object.entries(plants).map(
                                                ([plantName, plantData]: any) => ({
                                                    Plant: plantName,
                                                    totalProduction: plantData.totalProduction,
                                                    SNs: Object.entries(plantData.SNs).map(
                                                        ([sn, snData]: any) => ({
                                                            sn,
                                                            totalProduction: snData.totalProduction,
                                                            MPPTs: Object.entries(snData.MPPTs).map(
                                                                ([mppt, mpptData]: any) => ({
                                                                    MPPT: mppt,
                                                                    totalProduction: mpptData.totalProduction,
                                                                    Strings: Object.entries(mpptData.Strings).map(
                                                                        ([string, stringData]: any) => ({
                                                                            String: string,
                                                                            production: stringData.production,
                                                                        }),
                                                                    ),
                                                                }),
                                                            ),
                                                        }),
                                                    ),
                                                }),
                                            ),
                                        }));

                                        // Fill missing intervals for the final resolution
                                        const finalAllBuckets = generateAllIntervals(startMoment, endMoment, resolution);
                                        result = fillMissingProductionBuckets(hierarchicalResult, finalAllBuckets, plantsList);
                                    }
                                    break;
                                }
                                case 'Irradiance': {
                                    const model = kpitoggle ? HRPLModel : HRPLModel;
                                    let irradianceResult = await model
                                        .aggregate(
                                            getIrradianceKpiAggregationPipeline(
                                                startDateStr,
                                                endDateStr,
                                                resolution,
                                            ),
                                        )
                                        .exec();

                                    // Generate all expected time intervals
                                    const generateAllIntervals = (start: moment.Moment, end: moment.Moment, res: string): string[] => {
                                        const intervals: string[] = [];
                                        let current = start.clone();

                                        const formatInterval = (date: moment.Moment, resolution: string): string => {
                                            switch (resolution.toLowerCase()) {
                                                case '5 mins':
                                                    return date.format('YYYY-MM-DD HH:mm:00');
                                                case 'hour':
                                                    return date.format('YYYY-MM-DD HH:00:00');
                                                case 'day':
                                                    return date.format('YYYY-MM-DD');
                                                case 'week':
                                                    return `W${date.isoWeek()} ${date.year()}`;
                                                case 'month':
                                                    return date.format('MMM YYYY');
                                                case 'quarter':
                                                    const quarter = Math.floor(date.month() / 3) + 1;
                                                    return `Q${quarter} ${date.year()}`;
                                                case 'halfyear':
                                                    const half = date.month() < 6 ? 'H1' : 'H2';
                                                    return `${half} ${date.year()}`;
                                                case 'year':
                                                    return date.year().toString();
                                                default:
                                                    return date.format('YYYY-MM-DD HH:mm:ss');
                                            }
                                        };

                                        const getIncrement = (resolution: string): moment.DurationInputArg1 => {
                                            switch (resolution.toLowerCase()) {
                                                case '5 mins': return { minutes: 5 };
                                                case 'hour': return { hours: 1 };
                                                case 'day': return { days: 1 };
                                                case 'week': return { weeks: 1 };
                                                case 'month': return { months: 1 };
                                                case 'quarter': return { months: 3 };
                                                case 'halfyear': return { months: 6 };
                                                case 'year': return { years: 1 };
                                                default: return { hours: 1 };
                                            }
                                        };

                                        const increment = getIncrement(res);

                                        while (current <= end) {
                                            intervals.push(formatInterval(current, res));
                                            current.add(increment);
                                        }

                                        return intervals;
                                    };

                                    // Get all expected intervals for the date range
                                    const allExpectedIntervals = generateAllIntervals(startMoment, endMoment, resolution);

                                    // Fill missing intervals
                                    if (irradianceResult && irradianceResult.length > 0) {
                                        // Fill missing intervals for each plant
                                        const filledResult = irradianceResult.map((plantData: any) => {
                                            const existingIntervals = new Map();
                                            plantData.allDates.forEach((dateItem: any) => {
                                                existingIntervals.set(dateItem.interval, dateItem);
                                            });

                                            const filledDates = allExpectedIntervals.map(interval => {
                                                if (existingIntervals.has(interval)) {
                                                    return existingIntervals.get(interval);
                                                } else {
                                                    // Create empty data for missing interval
                                                    return {
                                                        interval: interval,
                                                        totalRadiation: 0,
                                                        avgRadiation: 0,
                                                        count: 0
                                                    };
                                                }
                                            });

                                            return {
                                                ...plantData,
                                                allDates: filledDates
                                            };
                                        });

                                        result = filledResult;
                                    } else {
                                        // If no data at all, create empty structure with all intervals for all plants
                                        result = transformedPlants.map(plantName => ({
                                            Plant: plantName,
                                            allDates: allExpectedIntervals.map(interval => ({
                                                interval: interval,
                                                totalRadiation: 0,
                                                avgRadiation: 0,
                                                count: 0
                                            })),
                                            grandTotalRadiation: 0,
                                            grandAvgRadiation: 0,
                                            grandCount: 0
                                        }));
                                    }
                                    break;
                                }
                                case 'SpecificYield':
                                    {
                                        //console.log('case matched specific yield ....')
                                        const model = kpitoggle ? REALTIMEModel : FMILModel;
                                        result = await model
                                            .find({
                                                timestamp: {
                                                    $gte: startDateStr,
                                                    $lte: endDateStr,
                                                },
                                            })
                                            .sort({ timestamp: 1 })
                                            .lean()
                                            .exec();

                                        // Define interfaces for type safety
                                        interface StringData {
                                            production: number;
                                            ratedCapacity: number;
                                            u: number;
                                            i: number;
                                            count: number;
                                            specificYield?: number;
                                        }

                                        interface MPPTData {
                                            totalProduction: number;
                                            totalRatedCapacity: number;
                                            strings: { [key: string]: StringData };
                                            specificYield?: number;
                                            count?: number;
                                        }

                                        interface SNData {
                                            totalProduction: number;
                                            totalRatedCapacity: number;
                                            mppts: { [key: string]: MPPTData };
                                            specificYield?: number;
                                            count?: number;
                                        }

                                        interface PlantData {
                                            totalProduction: number;
                                            totalRatedCapacity: number;
                                            sns: { [key: string]: SNData };
                                            specificYield?: number;
                                            count?: number;
                                        }

                                        interface IntervalData {
                                            [plant: string]: PlantData;
                                        }

                                        // 1️⃣ Calculate production per record (in kW) and rated capacity
                                        const SpecificYieldData = result.map((doc) => {
                                            const u = Number(doc.u || 0);
                                            const i = Number(doc.i || 0);
                                            const production = (u * i) / 1000; // kW
                                            const wattPerString = Number(doc['Watt/String'] || 0);
                                            const ratedCapacity = wattPerString / 1000; // convert W → kW

                                            return {
                                                timestamp: doc.timestamp,
                                                sn: doc.sn,
                                                MPPT: doc.MPPT,
                                                Strings: doc.Strings,
                                                u,
                                                i,
                                                production,
                                                ratedCapacity,
                                                Plant: doc.Plant,
                                            };
                                        });

                                        // 2️⃣ Filter invalid records
                                        const SpecificYieldfilteredData = SpecificYieldData.filter(
                                            (d) => d.Plant && d.Plant !== '0',
                                        );

                                        // 🔧 KEY FIX: Calculate rated capacities ONCE for all levels
                                        const {
                                            plantRatedCapacity,
                                            snRatedCapacities,
                                            mpptRatedCapacities,
                                            stringRatedCapacities,
                                        } = calculateRatedCapacities(SpecificYieldfilteredData);

                                        // 3️⃣ Group by timestamp → plant → sn → mppt → string (PRODUCTION ONLY)
                                        const SpecificYieldgroupedByInterval: {
                                            [interval: string]: IntervalData;
                                        } = {};

                                        for (const d of SpecificYieldfilteredData) {
                                            const intervalKey = d.timestamp;
                                            const plantKey = d.Plant;
                                            const snKey = d.sn;
                                            const mpptKey = d.MPPT;
                                            const stringKey = d.Strings;

                                            if (!SpecificYieldgroupedByInterval[intervalKey])
                                                SpecificYieldgroupedByInterval[intervalKey] = {};
                                            if (!SpecificYieldgroupedByInterval[intervalKey][plantKey])
                                                SpecificYieldgroupedByInterval[intervalKey][plantKey] = {
                                                    totalProduction: 0,
                                                    totalRatedCapacity: plantRatedCapacity,
                                                    sns: {},
                                                };
                                            if (
                                                !SpecificYieldgroupedByInterval[intervalKey][plantKey]
                                                    .sns[snKey]
                                            )
                                                SpecificYieldgroupedByInterval[intervalKey][plantKey].sns[
                                                    snKey
                                                ] = {
                                                    totalProduction: 0,
                                                    totalRatedCapacity: snRatedCapacities[snKey] || 0,
                                                    mppts: {},
                                                };
                                            if (
                                                !SpecificYieldgroupedByInterval[intervalKey][plantKey]
                                                    .sns[snKey].mppts[mpptKey]
                                            )
                                                SpecificYieldgroupedByInterval[intervalKey][plantKey].sns[
                                                    snKey
                                                ].mppts[mpptKey] = {
                                                    totalProduction: 0,
                                                    totalRatedCapacity:
                                                        mpptRatedCapacities[`${snKey}_${mpptKey}`] || 0,
                                                    strings: {},
                                                };

                                            const mpptStrings =
                                                SpecificYieldgroupedByInterval[intervalKey][plantKey].sns[
                                                    snKey
                                                ].mppts[mpptKey].strings;

                                            // --- String level ---
                                            if (!mpptStrings[stringKey]) {
                                                mpptStrings[stringKey] = {
                                                    production: 0,
                                                    ratedCapacity:
                                                        stringRatedCapacities[
                                                        `${snKey}_${mpptKey}_${stringKey}`
                                                        ] || 0,
                                                    u: 0,
                                                    i: 0,
                                                    count: 0,
                                                };
                                            }

                                            mpptStrings[stringKey].production += d.production;
                                            mpptStrings[stringKey].count += 1;

                                            // --- Aggregate upward --- ONLY PRODUCTION!
                                            const plantObj =
                                                SpecificYieldgroupedByInterval[intervalKey][plantKey];
                                            const snObj = plantObj.sns[snKey];
                                            const mpptObj = snObj.mppts[mpptKey];

                                            mpptObj.totalProduction += d.production;
                                            snObj.totalProduction += d.production;
                                            plantObj.totalProduction += d.production;
                                        }

                                        // 4️⃣ Resolution check
                                        const isHighResolution =
                                            !resolution ||
                                            ['5mins', '5Mins', '5 mins', '5 Mins', 'raw'].includes(
                                                resolution,
                                            );

                                        // Helper: get week number
                                        const getWeekNumber = (date: Date): number => {
                                            const firstDayOfYear = new Date(date.getFullYear(), 0, 1);
                                            const pastDaysOfYear =
                                                (date.getTime() - firstDayOfYear.getTime()) / 86400000;
                                            return Math.ceil(
                                                (pastDaysOfYear + firstDayOfYear.getDay() + 1) / 7,
                                            );
                                        };

                                        // =========================================================
                                        // 🟢 HIGH RESOLUTION
                                        // =========================================================
                                        if (isHighResolution) {
                                            // Calculate specific yields for all levels
                                            for (const [interval, plants] of Object.entries(
                                                SpecificYieldgroupedByInterval,
                                            )) {
                                                for (const [plantName, plantData] of Object.entries(
                                                    plants,
                                                )) {
                                                    plantData.specificYield =
                                                        plantData.totalRatedCapacity > 0
                                                            ? plantData.totalProduction /
                                                            plantData.totalRatedCapacity
                                                            : 0;

                                                    for (const [sn, snData] of Object.entries(
                                                        plantData.sns,
                                                    )) {
                                                        snData.specificYield =
                                                            snData.totalRatedCapacity > 0
                                                                ? snData.totalProduction /
                                                                snData.totalRatedCapacity
                                                                : 0;

                                                        for (const [mppt, mpptData] of Object.entries(
                                                            snData.mppts,
                                                        )) {
                                                            mpptData.specificYield =
                                                                mpptData.totalRatedCapacity > 0
                                                                    ? mpptData.totalProduction /
                                                                    mpptData.totalRatedCapacity
                                                                    : 0;

                                                            for (const [string, stringData] of Object.entries(
                                                                mpptData.strings,
                                                            )) {
                                                                stringData.specificYield =
                                                                    stringData.ratedCapacity > 0
                                                                        ? stringData.production /
                                                                        stringData.ratedCapacity
                                                                        : 0;
                                                            }
                                                        }
                                                    }
                                                }
                                            }

                                            const SpecificYieldhierarchicalResult = Object.entries(
                                                SpecificYieldgroupedByInterval,
                                            ).map(([interval, plants]) => ({
                                                interval,
                                                Plants: Object.entries(plants).map(
                                                    ([plantName, plantData]) => ({
                                                        Plant: plantName,
                                                        totalProduction: plantData.totalProduction,
                                                        totalRatedCapacity: plantData.totalRatedCapacity,
                                                        specificYield: plantData.specificYield,
                                                        SNs: Object.entries(plantData.sns).map(
                                                            ([sn, snData]) => ({
                                                                sn,
                                                                totalProduction: snData.totalProduction,
                                                                totalRatedCapacity: snData.totalRatedCapacity,
                                                                specificYield: snData.specificYield,
                                                                MPPTs: Object.entries(snData.mppts).map(
                                                                    ([mppt, mpptData]) => ({
                                                                        MPPT: mppt,
                                                                        totalProduction: mpptData.totalProduction,
                                                                        totalRatedCapacity:
                                                                            mpptData.totalRatedCapacity,
                                                                        specificYield: mpptData.specificYield,
                                                                        Strings: Object.entries(mpptData.strings).map(
                                                                            ([string, stringData]) => ({
                                                                                String: string,
                                                                                ratedCapacity: stringData.ratedCapacity,
                                                                                production: stringData.production,
                                                                                specificYield: stringData.specificYield,
                                                                            }),
                                                                        ),
                                                                    }),
                                                                ),
                                                            }),
                                                        ),
                                                    }),
                                                ),
                                            }));

                                            result = SpecificYieldhierarchicalResult;
                                        }

                                        // =========================================================
                                        // 🟡 LOWER RESOLUTIONS (hour/day/week/month/quarter/etc.)
                                        // =========================================================
                                        else {
                                            // Define interface for hourly grouped data with full hierarchy
                                            interface HourlyStringData {
                                                production: number;
                                                ratedCapacity: number;
                                                count: number;
                                            }

                                            interface HourlyMPPTData {
                                                totalProduction: number;
                                                totalRatedCapacity: number;
                                                strings: { [key: string]: HourlyStringData };
                                                count: number;
                                            }

                                            interface HourlySNData {
                                                totalProduction: number;
                                                totalRatedCapacity: number;
                                                mppts: { [key: string]: HourlyMPPTData };
                                                count: number;
                                            }

                                            interface HourlyPlantData {
                                                totalProduction: number;
                                                totalRatedCapacity: number;
                                                sns: { [key: string]: HourlySNData };
                                                count: number;
                                            }

                                            const hourlyGrouped: {
                                                [hour: string]: { [plant: string]: HourlyPlantData };
                                            } = {};

                                            // Group by hour - WITH FULL HIERARCHY
                                            for (const [timestamp, plants] of Object.entries(
                                                SpecificYieldgroupedByInterval,
                                            )) {
                                                const hourKey = timestamp.substring(0, 13) + ':00:00';
                                                if (!hourlyGrouped[hourKey]) hourlyGrouped[hourKey] = {};

                                                for (const [plantName, plantData] of Object.entries(
                                                    plants,
                                                )) {
                                                    if (!hourlyGrouped[hourKey][plantName]) {
                                                        hourlyGrouped[hourKey][plantName] = {
                                                            totalProduction: 0,
                                                            totalRatedCapacity: plantData.totalRatedCapacity,
                                                            sns: {},
                                                            count: 0,
                                                        };
                                                    }

                                                    hourlyGrouped[hourKey][plantName].totalProduction +=
                                                        plantData.totalProduction;
                                                    hourlyGrouped[hourKey][plantName].count += 1;

                                                    // Process SN level
                                                    for (const [snKey, snData] of Object.entries(
                                                        plantData.sns,
                                                    )) {
                                                        const typedSnData = snData as SNData;
                                                        if (!hourlyGrouped[hourKey][plantName].sns[snKey]) {
                                                            hourlyGrouped[hourKey][plantName].sns[snKey] = {
                                                                totalProduction: 0,
                                                                totalRatedCapacity:
                                                                    typedSnData.totalRatedCapacity,
                                                                mppts: {},
                                                                count: 0,
                                                            };
                                                        }

                                                        hourlyGrouped[hourKey][plantName].sns[
                                                            snKey
                                                        ].totalProduction += typedSnData.totalProduction;
                                                        hourlyGrouped[hourKey][plantName].sns[snKey].count +=
                                                            1;

                                                        // Process MPPT level
                                                        for (const [mpptKey, mpptData] of Object.entries(
                                                            typedSnData.mppts,
                                                        )) {
                                                            const typedMpptData = mpptData as MPPTData;
                                                            if (
                                                                !hourlyGrouped[hourKey][plantName].sns[snKey]
                                                                    .mppts[mpptKey]
                                                            ) {
                                                                hourlyGrouped[hourKey][plantName].sns[
                                                                    snKey
                                                                ].mppts[mpptKey] = {
                                                                    totalProduction: 0,
                                                                    totalRatedCapacity:
                                                                        typedMpptData.totalRatedCapacity,
                                                                    strings: {},
                                                                    count: 0,
                                                                };
                                                            }

                                                            hourlyGrouped[hourKey][plantName].sns[snKey].mppts[
                                                                mpptKey
                                                            ].totalProduction += typedMpptData.totalProduction;
                                                            hourlyGrouped[hourKey][plantName].sns[snKey].mppts[
                                                                mpptKey
                                                            ].count += 1;

                                                            // Process String level
                                                            for (const [
                                                                stringKey,
                                                                stringData,
                                                            ] of Object.entries(typedMpptData.strings)) {
                                                                const typedStringData = stringData as StringData;
                                                                if (
                                                                    !hourlyGrouped[hourKey][plantName].sns[snKey]
                                                                        .mppts[mpptKey].strings[stringKey]
                                                                ) {
                                                                    hourlyGrouped[hourKey][plantName].sns[
                                                                        snKey
                                                                    ].mppts[mpptKey].strings[stringKey] = {
                                                                        production: 0,
                                                                        ratedCapacity: typedStringData.ratedCapacity,
                                                                        count: 0,
                                                                    };
                                                                }

                                                                hourlyGrouped[hourKey][plantName].sns[
                                                                    snKey
                                                                ].mppts[mpptKey].strings[stringKey].production +=
                                                                    typedStringData.production;
                                                                hourlyGrouped[hourKey][plantName].sns[
                                                                    snKey
                                                                ].mppts[mpptKey].strings[stringKey].count += 1;
                                                            }
                                                        }
                                                    }
                                                }
                                            }

                                            // Calculate hourly averages WITH FULL HIERARCHY
                                            const hourlyAverages = Object.entries(hourlyGrouped).map(
                                                ([hour, plants]) => ({
                                                    hour,
                                                    Plants: Object.entries(plants).map(
                                                        ([plantName, plantData]) => {
                                                            const avgPlantData = {
                                                                Plant: plantName,
                                                                totalProduction:
                                                                    plantData.totalProduction / plantData.count,
                                                                totalRatedCapacity: plantData.totalRatedCapacity,
                                                                sns: {} as { [sn: string]: SNData },
                                                            };

                                                            // Calculate averages for SN level
                                                            for (const [snKey, snData] of Object.entries(
                                                                plantData.sns,
                                                            )) {
                                                                const typedSnData = snData as HourlySNData;
                                                                avgPlantData.sns[snKey] = {
                                                                    totalProduction:
                                                                        typedSnData.totalProduction /
                                                                        typedSnData.count,
                                                                    totalRatedCapacity:
                                                                        typedSnData.totalRatedCapacity,
                                                                    mppts: {} as { [mppt: string]: MPPTData },
                                                                };

                                                                // Calculate averages for MPPT level
                                                                for (const [mpptKey, mpptData] of Object.entries(
                                                                    typedSnData.mppts,
                                                                )) {
                                                                    const typedMpptData =
                                                                        mpptData as HourlyMPPTData;
                                                                    avgPlantData.sns[snKey].mppts[mpptKey] = {
                                                                        totalProduction:
                                                                            typedMpptData.totalProduction /
                                                                            typedMpptData.count,
                                                                        totalRatedCapacity:
                                                                            typedMpptData.totalRatedCapacity,
                                                                        strings: {} as {
                                                                            [string: string]: StringData;
                                                                        },
                                                                    };

                                                                    // Calculate averages for String level
                                                                    for (const [
                                                                        stringKey,
                                                                        stringData,
                                                                    ] of Object.entries(typedMpptData.strings)) {
                                                                        const typedStringData =
                                                                            stringData as HourlyStringData;
                                                                        avgPlantData.sns[snKey].mppts[
                                                                            mpptKey
                                                                        ].strings[stringKey] = {
                                                                            production:
                                                                                typedStringData.production /
                                                                                typedStringData.count,
                                                                            ratedCapacity:
                                                                                typedStringData.ratedCapacity,
                                                                            u: 0,
                                                                            i: 0,
                                                                            count: 0,
                                                                        };
                                                                    }
                                                                }
                                                            }

                                                            return avgPlantData;
                                                        },
                                                    ),
                                                }),
                                            );

                                            // Group by resolution WITH FULL HIERARCHY
                                            const groupByResolution = (
                                                hourlyAverages: any[],
                                                resolution: string,
                                            ) => {
                                                const grouped: any = {};

                                                for (const hourData of hourlyAverages) {
                                                    const date = new Date(hourData.hour);
                                                    let intervalKey = '';

                                                    switch (resolution.toLowerCase()) {
                                                        case 'day':
                                                            intervalKey = hourData.hour.substring(0, 10);
                                                            break;
                                                        case 'week':
                                                            intervalKey = `W${getWeekNumber(date)} ${date.getFullYear()}`;
                                                            break;
                                                        case 'month':
                                                            intervalKey = `${date.toLocaleString('en', { month: 'short' })} ${date.getFullYear()}`;
                                                            break;
                                                        case 'quarter':
                                                            intervalKey = `Q${Math.floor(date.getMonth() / 3) + 1} ${date.getFullYear()}`;
                                                            break;
                                                        case 'half-year':
                                                        case 'halfyear':
                                                            intervalKey = `${date.getMonth() < 6 ? 'H1' : 'H2'} ${date.getFullYear()}`;
                                                            break;
                                                        case 'year':
                                                            intervalKey = date.getFullYear().toString();
                                                            break;
                                                        default:
                                                            intervalKey = hourData.hour;
                                                    }

                                                    if (!grouped[intervalKey]) grouped[intervalKey] = {};

                                                    for (const plant of hourData.Plants) {
                                                        if (!grouped[intervalKey][plant.Plant]) {
                                                            grouped[intervalKey][plant.Plant] = {
                                                                totalProduction: 0,
                                                                totalRatedCapacity: plant.totalRatedCapacity,
                                                                sns: {} as { [sn: string]: SNData },
                                                            };
                                                        }

                                                        grouped[intervalKey][plant.Plant].totalProduction +=
                                                            plant.totalProduction;

                                                        // Aggregate SN level
                                                        for (const [snKey, snData] of Object.entries(
                                                            plant.sns,
                                                        )) {
                                                            const typedSnData = snData as SNData;
                                                            if (!grouped[intervalKey][plant.Plant].sns[snKey]) {
                                                                grouped[intervalKey][plant.Plant].sns[snKey] = {
                                                                    totalProduction: 0,
                                                                    totalRatedCapacity:
                                                                        typedSnData.totalRatedCapacity,
                                                                    mppts: {} as { [mppt: string]: MPPTData },
                                                                };
                                                            }

                                                            grouped[intervalKey][plant.Plant].sns[
                                                                snKey
                                                            ].totalProduction += typedSnData.totalProduction;

                                                            // Aggregate MPPT level
                                                            for (const [mpptKey, mpptData] of Object.entries(
                                                                typedSnData.mppts,
                                                            )) {
                                                                const typedMpptData = mpptData as MPPTData;
                                                                if (
                                                                    !grouped[intervalKey][plant.Plant].sns[snKey]
                                                                        .mppts[mpptKey]
                                                                ) {
                                                                    grouped[intervalKey][plant.Plant].sns[
                                                                        snKey
                                                                    ].mppts[mpptKey] = {
                                                                        totalProduction: 0,
                                                                        totalRatedCapacity:
                                                                            typedMpptData.totalRatedCapacity,
                                                                        strings: {} as {
                                                                            [string: string]: StringData;
                                                                        },
                                                                    };
                                                                }

                                                                grouped[intervalKey][plant.Plant].sns[
                                                                    snKey
                                                                ].mppts[mpptKey].totalProduction +=
                                                                    typedMpptData.totalProduction;

                                                                // Aggregate String level
                                                                for (const [
                                                                    stringKey,
                                                                    stringData,
                                                                ] of Object.entries(typedMpptData.strings)) {
                                                                    const typedStringData =
                                                                        stringData as StringData;
                                                                    if (
                                                                        !grouped[intervalKey][plant.Plant].sns[snKey]
                                                                            .mppts[mpptKey].strings[stringKey]
                                                                    ) {
                                                                        grouped[intervalKey][plant.Plant].sns[
                                                                            snKey
                                                                        ].mppts[mpptKey].strings[stringKey] = {
                                                                            production: 0,
                                                                            ratedCapacity:
                                                                                typedStringData.ratedCapacity,
                                                                            u: 0,
                                                                            i: 0,
                                                                            count: 0,
                                                                        };
                                                                    }

                                                                    grouped[intervalKey][plant.Plant].sns[
                                                                        snKey
                                                                    ].mppts[mpptKey].strings[
                                                                        stringKey
                                                                    ].production += typedStringData.production;
                                                                }
                                                            }
                                                        }
                                                    }
                                                }

                                                return grouped;
                                            };

                                            const resolutionGrouped = groupByResolution(
                                                hourlyAverages,
                                                resolution,
                                            );

                                            // Apply day multiplication for aggregated resolutions - APPLY AT ALL LEVELS
                                            const aggregatedResolutions = [
                                                'week',
                                                'month',
                                                'quarter',
                                                'half-year',
                                                'halfyear',
                                                'year',
                                            ];
                                            const dayMultiplier = aggregatedResolutions.includes(
                                                resolution.toLowerCase(),
                                            )
                                                ? numberOfDays
                                                : 1;

                                            // Build final result with FULL HIERARCHY
                                            result = Object.entries(resolutionGrouped).map(
                                                ([interval, plants]: any) => ({
                                                    interval,
                                                    Plants: Object.entries(plants).map(
                                                        ([plantName, plantData]: any) => {
                                                            // Recalculate rated capacities with day multiplier applied at ALL levels
                                                            let totalPlantRatedCapacity = 0;
                                                            const snsWithYield = Object.entries(
                                                                plantData.sns,
                                                            ).map(([sn, snData]: any) => {
                                                                let totalSnRatedCapacity = 0;
                                                                const mpptsWithYield = Object.entries(
                                                                    snData.mppts,
                                                                ).map(([mppt, mpptData]: any) => {
                                                                    let totalMpptRatedCapacity = 0;
                                                                    const stringsWithYield = Object.entries(
                                                                        mpptData.strings,
                                                                    ).map(([string, stringData]: any) => {
                                                                        // Apply day multiplier at STRING level
                                                                        const stringRatedCapacityWithMultiplier =
                                                                            stringData.ratedCapacity * dayMultiplier;
                                                                        totalMpptRatedCapacity +=
                                                                            stringRatedCapacityWithMultiplier;

                                                                        return {
                                                                            String: string,
                                                                            ratedCapacity: stringRatedCapacityWithMultiplier,
                                                                            production: stringData.production,
                                                                            specificYield:
                                                                                stringRatedCapacityWithMultiplier > 0
                                                                                    ? stringData.production /
                                                                                    stringRatedCapacityWithMultiplier
                                                                                    : 0,
                                                                        };
                                                                    });

                                                                    totalSnRatedCapacity += totalMpptRatedCapacity;

                                                                    const mpptSpecificYield =
                                                                        totalMpptRatedCapacity > 0
                                                                            ? mpptData.totalProduction /
                                                                            totalMpptRatedCapacity
                                                                            : 0;

                                                                    return {
                                                                        MPPT: mppt,
                                                                        totalProduction: mpptData.totalProduction,
                                                                        totalRatedCapacity: totalMpptRatedCapacity,
                                                                        specificYield: mpptSpecificYield,
                                                                        Strings: stringsWithYield,
                                                                    };
                                                                });

                                                                totalPlantRatedCapacity += totalSnRatedCapacity;

                                                                const snSpecificYield =
                                                                    totalSnRatedCapacity > 0
                                                                        ? snData.totalProduction /
                                                                        totalSnRatedCapacity
                                                                        : 0;

                                                                return {
                                                                    sn,
                                                                    totalProduction: snData.totalProduction,
                                                                    totalRatedCapacity: totalSnRatedCapacity,
                                                                    specificYield: snSpecificYield,
                                                                    MPPTs: mpptsWithYield,
                                                                };
                                                            });

                                                            const plantSpecificYield =
                                                                totalPlantRatedCapacity > 0
                                                                    ? plantData.totalProduction /
                                                                    totalPlantRatedCapacity
                                                                    : 0;

                                                            return {
                                                                Plant: plantName,
                                                                totalProduction: plantData.totalProduction,
                                                                totalRatedCapacity: totalPlantRatedCapacity,
                                                                specificYield: plantSpecificYield,
                                                                SNs: snsWithYield,
                                                            };
                                                        },
                                                    ),
                                                }),
                                            );
                                        }

                                        // =========================================================
                                        // 🔧 ADD MISSING INTERVAL BUCKETS - FOR ALL RESOLUTIONS
                                        // =========================================================

                                        // Get all unique plants from the data
                                        const allPlants = new Set<string>();
                                        Object.values(SpecificYieldgroupedByInterval).forEach((plants: any) => {
                                            Object.keys(plants).forEach(plant => allPlants.add(plant));
                                        });
                                        const plantsList = Array.from(allPlants);

                                        // Generate all expected time intervals
                                        const generateAllIntervals = (start: moment.Moment, end: moment.Moment, res: string): string[] => {
                                            const intervals: string[] = [];
                                            let current = start.clone();

                                            const formatInterval = (date: moment.Moment, resolution: string): string => {
                                                switch (resolution.toLowerCase()) {
                                                    case '5 mins':
                                                    case '5mins':
                                                    case 'raw':
                                                        return date.format('YYYY-MM-DD HH:mm:00');
                                                    case 'hour':
                                                    case 'hourly':
                                                        return date.format('YYYY-MM-DD HH:00:00');
                                                    case 'day':
                                                        return date.format('YYYY-MM-DD');
                                                    case 'week':
                                                        return `W${date.isoWeek()} ${date.year()}`;
                                                    case 'month':
                                                        return date.format('MMM YYYY');
                                                    case 'quarter':
                                                        const quarter = Math.floor(date.month() / 3) + 1;
                                                        return `Q${quarter} ${date.year()}`;
                                                    case 'half-year':
                                                    case 'halfyear':
                                                        const half = date.month() < 6 ? 'H1' : 'H2';
                                                        return `${half} ${date.year()}`;
                                                    case 'year':
                                                        return date.year().toString();
                                                    default:
                                                        return date.format('YYYY-MM-DD HH:mm:ss');
                                                }
                                            };

                                            const getIncrement = (resolution: string): moment.DurationInputArg1 => {
                                                switch (resolution.toLowerCase()) {
                                                    case '5 mins':
                                                    case '5mins':
                                                    case 'raw': return { minutes: 5 };
                                                    case 'hour':
                                                    case 'hourly': return { hours: 1 };
                                                    case 'day': return { days: 1 };
                                                    case 'week': return { weeks: 1 };
                                                    case 'month': return { months: 1 };
                                                    case 'quarter': return { months: 3 };
                                                    case 'half-year':
                                                    case 'halfyear': return { months: 6 };
                                                    case 'year': return { years: 1 };
                                                    default: return { hours: 1 };
                                                }
                                            };

                                            const increment = getIncrement(res);

                                            while (current <= end) {
                                                intervals.push(formatInterval(current, res));
                                                current.add(increment);
                                            }

                                            return intervals;
                                        };

                                        const allExpectedIntervals = generateAllIntervals(startMoment, endMoment, resolution);

                                        // Fill missing intervals
                                        const dataMap = new Map();
                                        (result as any[]).forEach((item: any) => {
                                            dataMap.set(item.interval, item);
                                        });

                                        const filledResult = allExpectedIntervals.map(interval => {
                                            if (dataMap.has(interval)) {
                                                return dataMap.get(interval);
                                            } else {
                                                // Create empty structure for missing interval
                                                return {
                                                    interval,
                                                    Plants: plantsList.map(plantName => ({
                                                        Plant: plantName,
                                                        totalProduction: 0,
                                                        totalRatedCapacity: plantRatedCapacity,
                                                        specificYield: 0,
                                                        SNs: []
                                                    }))
                                                };
                                            }
                                        });

                                        result = filledResult;
                                        break;
                                    }

                                    // Helper function to calculate rated capacities once
                                    function calculateRatedCapacities(data: any[]): {
                                        plantRatedCapacity: number;
                                        snRatedCapacities: { [sn: string]: number };
                                        mpptRatedCapacities: { [mpptKey: string]: number };
                                        stringRatedCapacities: { [stringKey: string]: number };
                                    } {
                                        const uniqueStrings = new Map<string, number>();
                                        const snRatedCapacities: { [sn: string]: number } = {};
                                        const mpptRatedCapacities: { [mpptKey: string]: number } = {};
                                        const stringRatedCapacities: { [stringKey: string]: number } = {};

                                        // Collect all unique strings and their capacities
                                        for (const d of data) {
                                            const stringKey = `${d.sn}_${d.MPPT}_${d.Strings}`;
                                            const mpptKey = `${d.sn}_${d.MPPT}`;

                                            if (!uniqueStrings.has(stringKey)) {
                                                uniqueStrings.set(stringKey, d.ratedCapacity);
                                                stringRatedCapacities[stringKey] = d.ratedCapacity;

                                                // Accumulate for MPPT level
                                                mpptRatedCapacities[mpptKey] =
                                                    (mpptRatedCapacities[mpptKey] || 0) + d.ratedCapacity;

                                                // Accumulate for SN level
                                                snRatedCapacities[d.sn] =
                                                    (snRatedCapacities[d.sn] || 0) + d.ratedCapacity;
                                            }
                                        }

                                        // Calculate total plant rated capacity
                                        const plantRatedCapacity = Array.from(
                                            uniqueStrings.values(),
                                        ).reduce((sum, capacity) => sum + capacity, 0);

                                        return {
                                            plantRatedCapacity,
                                            snRatedCapacities,
                                            mpptRatedCapacities,
                                            stringRatedCapacities,
                                        };
                                    }
                                case 'PerformanceRatio': {
                                    const model = kpitoggle ? REALTIMEModel : FMILModel;
                                    const HRPLModelToUse = HRPLModel;

                                    // 1️⃣ Fetch production data
                                    const productionDocs = await model
                                        .find({
                                            timestamp: { $gte: startDateStr, $lte: endDateStr },
                                        })
                                        .sort({ timestamp: 1 })
                                        .lean()
                                        .exec();

                                    // 2️⃣ Fetch irradiance data
                                    const irradianceDocs = await HRPLModelToUse.find({
                                        timestamp: { $gte: startDateStr, $lte: endDateStr },
                                    })
                                        .sort({ timestamp: 1 })
                                        .lean()
                                        .exec();

                                    // 3️⃣ Prepare production data with calculations
                                    const productionData = productionDocs.map((doc) => {
                                        const u = Number(doc.u || 0);
                                        const i = Number(doc.i || 0);
                                        const production = (u * i) / 1000;
                                        const wattPerString = Number(doc['Watt/String'] || 0);
                                        const ratedCapacity = wattPerString / 1000;

                                        return {
                                            timestamp: doc.timestamp,
                                            sn: doc.sn,
                                            MPPT: doc.MPPT,
                                            Strings: doc.Strings,
                                            u,
                                            i,
                                            production,
                                            ratedCapacity,
                                            Plant: doc.Plant,
                                        };
                                    });

                                    const filteredProduction = productionData.filter(
                                        (d) => d.Plant && d.Plant !== '0',
                                    );

                                    // 4️⃣ Prepare irradiance data
                                    const irradianceMap = new Map();

                                    irradianceDocs.forEach((doc) => {
                                        const irradiance = Number(
                                            doc.dataItemMap?.radiation_intensity || 0,
                                        );
                                        const plantName = doc.Plant;

                                        const exactKey = `${doc.timestamp}_${plantName}`;
                                        irradianceMap.set(exactKey, irradiance);

                                        const hourKey = `${doc.timestamp.substring(0, 13)}:00:00_${plantName}`;
                                        irradianceMap.set(hourKey, irradiance);
                                    });

                                    // 5️⃣ Merge irradiance with production data
                                    const mergedData = filteredProduction.map((p) => {
                                        const plantName = p.Plant;

                                        const exactKey = `${p.timestamp}_${plantName}`;
                                        let irradiance = irradianceMap.get(exactKey) || 0;

                                        if (!irradiance) {
                                            const hourKey = `${p.timestamp.substring(0, 13)}:00:00_${plantName}`;
                                            irradiance = irradianceMap.get(hourKey) || 0;
                                        }

                                        if (!irradiance) {
                                            const fallbackKey = p.timestamp.substring(0, 13) + ':00:00';
                                            irradiance = irradianceMap.get(fallbackKey) || 0;
                                        }

                                        return {
                                            ...p,
                                            irradiance: irradiance,
                                        };
                                    });

                                    // 6️⃣ Group by 5-minute intervals (base grouping)
                                    const groupedBy5Min: any = {};

                                    for (const d of mergedData) {
                                        const { timestamp, Plant, sn, MPPT, Strings, irradiance } = d;

                                        if (!groupedBy5Min[timestamp]) groupedBy5Min[timestamp] = {};
                                        if (!groupedBy5Min[timestamp][Plant]) {
                                            groupedBy5Min[timestamp][Plant] = {
                                                total: 0,
                                                irradiance: irradiance,
                                                sns: {},
                                            };
                                        }

                                        if (irradiance > 0) {
                                            groupedBy5Min[timestamp][Plant].irradiance = irradiance;
                                        }

                                        if (!groupedBy5Min[timestamp][Plant].sns[sn]) {
                                            groupedBy5Min[timestamp][Plant].sns[sn] = {
                                                total: 0,
                                                irradiance: irradiance,
                                                mppts: {},
                                            };
                                        }

                                        if (irradiance > 0) {
                                            groupedBy5Min[timestamp][Plant].sns[sn].irradiance =
                                                irradiance;
                                        }

                                        if (!groupedBy5Min[timestamp][Plant].sns[sn].mppts[MPPT]) {
                                            groupedBy5Min[timestamp][Plant].sns[sn].mppts[MPPT] = {
                                                total: 0,
                                                irradiance: irradiance,
                                                strings: {},
                                            };
                                        }

                                        const stringKey = Strings;
                                        const mpptStrings =
                                            groupedBy5Min[timestamp][Plant].sns[sn].mppts[MPPT].strings;
                                        if (!mpptStrings[stringKey]) {
                                            mpptStrings[stringKey] = {
                                                production: 0,
                                                u: 0,
                                                i: 0,
                                                irradiance: irradiance,
                                                ratedCapacity: 0,
                                            };
                                        }

                                        mpptStrings[stringKey].production += d.production;
                                        mpptStrings[stringKey].u = d.u;
                                        mpptStrings[stringKey].i = d.i;
                                        mpptStrings[stringKey].ratedCapacity = d.ratedCapacity;

                                        groupedBy5Min[timestamp][Plant].sns[sn].mppts[MPPT].total +=
                                            d.production;
                                        groupedBy5Min[timestamp][Plant].sns[sn].total += d.production;
                                        groupedBy5Min[timestamp][Plant].total += d.production;
                                    }

                                    // 7️⃣ Check resolution and process accordingly
                                    const isHighResolution =
                                        !resolution ||
                                        resolution === '5mins' ||
                                        resolution === '5Mins' ||
                                        resolution === '5 mins' ||
                                        resolution === '5 Mins' ||
                                        resolution === 'raw';

                                    // Helper function to get week number
                                    const getWeekNumber = (date: Date): number => {
                                        const firstDayOfYear = new Date(date.getFullYear(), 0, 1);
                                        const pastDaysOfYear =
                                            (date.getTime() - firstDayOfYear.getTime()) / 86400000;
                                        return Math.ceil(
                                            (pastDaysOfYear + firstDayOfYear.getDay() + 1) / 7,
                                        );
                                    };

                                    // Helper function to calculate PR
                                    const calculatePR = (
                                        production: number,
                                        ratedCapacity: number,
                                        irradiance: number,
                                    ): number => {
                                        if (ratedCapacity <= 0 || irradiance <= 0) {
                                            return 0;
                                        }
                                        const expected = ratedCapacity * irradiance;
                                        const pr = production / expected;
                                        return pr;
                                    };

                                    if (isHighResolution) {
                                        // 5-minute resolution - use original timestamps
                                        const hierarchicalResult = Object.entries(groupedBy5Min).map(
                                            ([interval, plants]: any) => ({
                                                interval,
                                                Plants: Object.entries(plants).map(
                                                    ([plantName, plantData]: any) => {
                                                        const plantRatedCapacity = Object.values(
                                                            plantData.sns,
                                                        )
                                                            .flatMap((sn: any) =>
                                                                Object.values(sn.mppts).flatMap((mppt: any) =>
                                                                    Object.values(mppt.strings).map(
                                                                        (s: any) => s.ratedCapacity || 0,
                                                                    ),
                                                                ),
                                                            )
                                                            .reduce((a: number, b: number) => a + b, 0);

                                                        const plantPR = calculatePR(
                                                            plantData.total,
                                                            plantRatedCapacity,
                                                            plantData.irradiance,
                                                        );

                                                        return {
                                                            Plant: plantName,
                                                            totalProduction: plantData.total,
                                                            irradiance: plantData.irradiance,
                                                            ratedCapacity: plantRatedCapacity,
                                                            performanceRatio: Number(plantPR.toFixed(2)),

                                                            SNs: Object.entries(plantData.sns).map(
                                                                ([sn, snData]: any) => {
                                                                    const snRatedCapacity = Object.values(
                                                                        snData.mppts,
                                                                    )
                                                                        .flatMap((mppt: any) =>
                                                                            Object.values(mppt.strings).map(
                                                                                (s: any) => s.ratedCapacity || 0,
                                                                            ),
                                                                        )
                                                                        .reduce((a: number, b: number) => a + b, 0);

                                                                    const snPR = calculatePR(
                                                                        snData.total,
                                                                        snRatedCapacity,
                                                                        snData.irradiance,
                                                                    );

                                                                    return {
                                                                        sn,
                                                                        totalProduction: snData.total,
                                                                        irradiance: snData.irradiance,
                                                                        ratedCapacity: snRatedCapacity,
                                                                        performanceRatio: Number(snPR.toFixed(2)),

                                                                        MPPTs: Object.entries(snData.mppts).map(
                                                                            ([mppt, mpptData]: any) => {
                                                                                const mpptRatedCapacity = Object.values(
                                                                                    mpptData.strings,
                                                                                )
                                                                                    .map((s: any) => s.ratedCapacity || 0)
                                                                                    .reduce(
                                                                                        (a: number, b: number) => a + b,
                                                                                        0,
                                                                                    );

                                                                                const mpptPR = calculatePR(
                                                                                    mpptData.total,
                                                                                    mpptRatedCapacity,
                                                                                    mpptData.irradiance,
                                                                                );

                                                                                return {
                                                                                    MPPT: mppt,
                                                                                    totalProduction: mpptData.total,
                                                                                    irradiance: mpptData.irradiance,
                                                                                    ratedCapacity: mpptRatedCapacity,
                                                                                    performanceRatio: Number(
                                                                                        mpptPR.toFixed(2),
                                                                                    ),

                                                                                    Strings: Object.entries(
                                                                                        mpptData.strings,
                                                                                    ).map(([string, stringData]: any) => {
                                                                                        const stringPR = calculatePR(
                                                                                            stringData.production,
                                                                                            stringData.ratedCapacity,
                                                                                            stringData.irradiance,
                                                                                        );

                                                                                        return {
                                                                                            String: string,
                                                                                            u: stringData.u,
                                                                                            i: stringData.i,
                                                                                            production: stringData.production,
                                                                                            irradiance: stringData.irradiance,
                                                                                            ratedCapacity:
                                                                                                stringData.ratedCapacity,
                                                                                            performanceRatio: Number(
                                                                                                stringPR.toFixed(2),
                                                                                            ),
                                                                                        };
                                                                                    }),
                                                                                };
                                                                            },
                                                                        ),
                                                                    };
                                                                },
                                                            ),
                                                        };
                                                    },
                                                ),
                                            }),
                                        );

                                        result = hierarchicalResult;
                                    } else {
                                        // For other resolutions, first group by hour
                                        interface PlantData {
                                            total: number;
                                            irradiance: number;
                                            count: number;
                                            sns: {
                                                [sn: string]: {
                                                    total: number;
                                                    irradiance: number;
                                                    count: number;
                                                    mppts: {
                                                        [mppt: string]: {
                                                            total: number;
                                                            irradiance: number;
                                                            count: number;
                                                            strings: {
                                                                [string: string]: {
                                                                    production: number;
                                                                    u: number;
                                                                    i: number;
                                                                    irradiance: number;
                                                                    ratedCapacity: number;
                                                                    count: number;
                                                                };
                                                            };
                                                        };
                                                    };
                                                };
                                            };
                                        }

                                        interface HourlyGrouped {
                                            [hour: string]: {
                                                [plant: string]: PlantData;
                                            };
                                        }

                                        // Group 5-minute intervals by hour first
                                        const hourlyGrouped: HourlyGrouped = {};

                                        for (const [timestamp, plants] of Object.entries(
                                            groupedBy5Min,
                                        )) {
                                            const hourKey = timestamp.substring(0, 13) + ':00:00';

                                            if (!hourlyGrouped[hourKey]) {
                                                hourlyGrouped[hourKey] = {};
                                            }

                                            const plantsData = plants as { [plant: string]: PlantData };

                                            for (const [plantName, plantData] of Object.entries(
                                                plantsData,
                                            )) {
                                                if (!hourlyGrouped[hourKey][plantName]) {
                                                    hourlyGrouped[hourKey][plantName] = {
                                                        total: 0,
                                                        irradiance: 0,
                                                        count: 0,
                                                        sns: {},
                                                    };
                                                }

                                                hourlyGrouped[hourKey][plantName].total +=
                                                    plantData.total;
                                                hourlyGrouped[hourKey][plantName].irradiance +=
                                                    plantData.irradiance;
                                                hourlyGrouped[hourKey][plantName].count += 1;

                                                for (const [sn, snData] of Object.entries(
                                                    plantData.sns,
                                                )) {
                                                    if (!hourlyGrouped[hourKey][plantName].sns[sn]) {
                                                        hourlyGrouped[hourKey][plantName].sns[sn] = {
                                                            total: 0,
                                                            irradiance: 0,
                                                            count: 0,
                                                            mppts: {},
                                                        };
                                                    }

                                                    hourlyGrouped[hourKey][plantName].sns[sn].total +=
                                                        snData.total;
                                                    hourlyGrouped[hourKey][plantName].sns[sn].irradiance +=
                                                        snData.irradiance;
                                                    hourlyGrouped[hourKey][plantName].sns[sn].count += 1;

                                                    for (const [mppt, mpptData] of Object.entries(
                                                        snData.mppts,
                                                    )) {
                                                        if (
                                                            !hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                            mppt
                                                            ]
                                                        ) {
                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ] = {
                                                                total: 0,
                                                                irradiance: 0,
                                                                count: 0,
                                                                strings: {},
                                                            };
                                                        }

                                                        hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                            mppt
                                                        ].total += mpptData.total;
                                                        hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                            mppt
                                                        ].irradiance += mpptData.irradiance;
                                                        hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                            mppt
                                                        ].count += 1;

                                                        for (const [string, stringData] of Object.entries(
                                                            mpptData.strings,
                                                        )) {
                                                            if (
                                                                !hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                    mppt
                                                                ].strings[string]
                                                            ) {
                                                                hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                    mppt
                                                                ].strings[string] = {
                                                                    production: 0,
                                                                    u: 0,
                                                                    i: 0,
                                                                    irradiance: 0,
                                                                    ratedCapacity: 0,
                                                                    count: 0,
                                                                };
                                                            }

                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ].strings[string].production +=
                                                                stringData.production;
                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ].strings[string].u += stringData.u;
                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ].strings[string].i += stringData.i;
                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ].strings[string].irradiance +=
                                                                stringData.irradiance;
                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ].strings[string].ratedCapacity =
                                                                stringData.ratedCapacity;
                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ].strings[string].count += 1;
                                                        }
                                                    }
                                                }
                                            }
                                        }

                                        // Calculate hourly averages
                                        const hourlyAverages = Object.entries(hourlyGrouped).map(
                                            ([hour, plants]) => ({
                                                hour,
                                                Plants: Object.entries(plants).map(
                                                    ([plantName, plantData]) => ({
                                                        Plant: plantName,
                                                        totalProduction: plantData.total / plantData.count,
                                                        irradiance: plantData.irradiance / plantData.count,
                                                        SNs: Object.entries(plantData.sns).map(
                                                            ([sn, snData]) => ({
                                                                sn,
                                                                totalProduction: snData.total / snData.count,
                                                                irradiance: snData.irradiance / snData.count,
                                                                MPPTs: Object.entries(snData.mppts).map(
                                                                    ([mppt, mpptData]) => ({
                                                                        MPPT: mppt,
                                                                        totalProduction:
                                                                            mpptData.total / mpptData.count,
                                                                        irradiance:
                                                                            mpptData.irradiance / mpptData.count,
                                                                        Strings: Object.entries(mpptData.strings).map(
                                                                            ([string, stringData]) => ({
                                                                                String: string,
                                                                                production:
                                                                                    stringData.production /
                                                                                    stringData.count,
                                                                                u: stringData.u / stringData.count,
                                                                                i: stringData.i / stringData.count,
                                                                                irradiance:
                                                                                    stringData.irradiance /
                                                                                    stringData.count,
                                                                                ratedCapacity: stringData.ratedCapacity,
                                                                            }),
                                                                        ),
                                                                    }),
                                                                ),
                                                            }),
                                                        ),
                                                    }),
                                                ),
                                            }),
                                        );

                                        // Group by the requested resolution with proper display formats
                                        const groupByResolution = (
                                            hourlyAverages: any[],
                                            resolution: string,
                                        ) => {
                                            const grouped: any = {};

                                            for (const hourData of hourlyAverages) {
                                                let intervalKey: string;
                                                const date = new Date(hourData.hour);

                                                switch (resolution) {
                                                    case 'hour':
                                                    case 'hourly':
                                                        intervalKey =
                                                            hourData.hour.substring(0, 13) + ':00:00';
                                                        break;
                                                    case 'day':
                                                        intervalKey = hourData.hour.substring(0, 10);
                                                        break;
                                                    case 'week':
                                                        const weekNumber = getWeekNumber(date);
                                                        intervalKey = `W${weekNumber} ${date.getFullYear()}`;
                                                        break;
                                                    case 'month':
                                                        const monthNames = [
                                                            'Jan',
                                                            'Feb',
                                                            'Mar',
                                                            'Apr',
                                                            'May',
                                                            'Jun',
                                                            'Jul',
                                                            'Aug',
                                                            'Sep',
                                                            'Oct',
                                                            'Nov',
                                                            'Dec',
                                                        ];
                                                        intervalKey = `${monthNames[date.getMonth()]} ${date.getFullYear()}`;
                                                        break;
                                                    case 'quarter':
                                                        const quarter = Math.floor(date.getMonth() / 3) + 1;
                                                        intervalKey = `Q${quarter} ${date.getFullYear()}`;
                                                        break;
                                                    case 'half-year':
                                                    case 'halfyear':
                                                        const half = date.getMonth() < 6 ? 'H1' : 'H2';
                                                        intervalKey = `${half} ${date.getFullYear()}`;
                                                        break;
                                                    case 'year':
                                                        intervalKey = date.getFullYear().toString();
                                                        break;
                                                    default:
                                                        intervalKey = hourData.hour;
                                                }

                                                if (!grouped[intervalKey]) {
                                                    grouped[intervalKey] = {};
                                                }

                                                // Sum the hourly averages for this interval
                                                for (const plant of hourData.Plants) {
                                                    if (!grouped[intervalKey][plant.Plant]) {
                                                        grouped[intervalKey][plant.Plant] = {
                                                            totalProduction: 0,
                                                            irradiance: 0,
                                                            count: 0,
                                                            SNs: {},
                                                        };
                                                    }

                                                    grouped[intervalKey][plant.Plant].totalProduction +=
                                                        plant.totalProduction;
                                                    grouped[intervalKey][plant.Plant].irradiance +=
                                                        plant.irradiance;
                                                    grouped[intervalKey][plant.Plant].count += 1;

                                                    for (const sn of plant.SNs) {
                                                        if (!grouped[intervalKey][plant.Plant].SNs[sn.sn]) {
                                                            grouped[intervalKey][plant.Plant].SNs[sn.sn] = {
                                                                totalProduction: 0,
                                                                irradiance: 0,
                                                                count: 0,
                                                                MPPTs: {},
                                                            };
                                                        }

                                                        grouped[intervalKey][plant.Plant].SNs[
                                                            sn.sn
                                                        ].totalProduction += sn.totalProduction;
                                                        grouped[intervalKey][plant.Plant].SNs[
                                                            sn.sn
                                                        ].irradiance += sn.irradiance;
                                                        grouped[intervalKey][plant.Plant].SNs[sn.sn].count +=
                                                            1;

                                                        for (const mppt of sn.MPPTs) {
                                                            if (
                                                                !grouped[intervalKey][plant.Plant].SNs[sn.sn]
                                                                    .MPPTs[mppt.MPPT]
                                                            ) {
                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT] = {
                                                                    totalProduction: 0,
                                                                    irradiance: 0,
                                                                    count: 0,
                                                                    Strings: {},
                                                                };
                                                            }

                                                            grouped[intervalKey][plant.Plant].SNs[sn.sn].MPPTs[
                                                                mppt.MPPT
                                                            ].totalProduction += mppt.totalProduction;
                                                            grouped[intervalKey][plant.Plant].SNs[sn.sn].MPPTs[
                                                                mppt.MPPT
                                                            ].irradiance += mppt.irradiance;
                                                            grouped[intervalKey][plant.Plant].SNs[sn.sn].MPPTs[
                                                                mppt.MPPT
                                                            ].count += 1;

                                                            for (const string of mppt.Strings) {
                                                                if (
                                                                    !grouped[intervalKey][plant.Plant].SNs[sn.sn]
                                                                        .MPPTs[mppt.MPPT].Strings[string.String]
                                                                ) {
                                                                    grouped[intervalKey][plant.Plant].SNs[
                                                                        sn.sn
                                                                    ].MPPTs[mppt.MPPT].Strings[string.String] = {
                                                                        production: 0,
                                                                        u: 0,
                                                                        i: 0,
                                                                        irradiance: 0,
                                                                        ratedCapacity: 0,
                                                                        count: 0,
                                                                    };
                                                                }

                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT].Strings[
                                                                    string.String
                                                                ].production += string.production;
                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT].Strings[string.String].u +=
                                                                    string.u;
                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT].Strings[string.String].i +=
                                                                    string.i;
                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT].Strings[
                                                                    string.String
                                                                ].irradiance += string.irradiance;
                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT].Strings[
                                                                    string.String
                                                                ].ratedCapacity = string.ratedCapacity;
                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT].Strings[string.String].count +=
                                                                    1;
                                                            }
                                                        }
                                                    }
                                                }
                                            }

                                            return grouped;
                                        };

                                        const resolutionGrouped = groupByResolution(
                                            hourlyAverages,
                                            resolution,
                                        );

                                        // Convert to final hierarchical structure with PR calculations
                                        const hierarchicalResult = Object.entries(
                                            resolutionGrouped,
                                        ).map(([interval, plants]: any) => ({
                                            interval,
                                            Plants: Object.entries(plants).map(
                                                ([plantName, plantData]: any) => {
                                                    // Calculate average values for the resolution interval
                                                    const avgTotalProduction =
                                                        plantData.totalProduction / plantData.count;
                                                    const avgIrradiance =
                                                        plantData.irradiance / plantData.count;

                                                    // Calculate rated capacity (sum of all string rated capacities)
                                                    let plantRatedCapacity = 0;
                                                    Object.values(plantData.SNs).forEach((sn: any) => {
                                                        Object.values(sn.MPPTs).forEach((mppt: any) => {
                                                            Object.values(mppt.Strings).forEach(
                                                                (string: any) => {
                                                                    plantRatedCapacity += string.ratedCapacity || 0;
                                                                },
                                                            );
                                                        });
                                                    });

                                                    const plantPR = calculatePR(
                                                        avgTotalProduction,
                                                        plantRatedCapacity,
                                                        avgIrradiance,
                                                    );

                                                    return {
                                                        Plant: plantName,
                                                        totalProduction: Number(
                                                            avgTotalProduction.toFixed(2),
                                                        ),
                                                        irradiance: Number(avgIrradiance.toFixed(2)),
                                                        ratedCapacity: Number(plantRatedCapacity.toFixed(2)),
                                                        performanceRatio: Number(plantPR.toFixed(2)),

                                                        SNs: Object.entries(plantData.SNs).map(
                                                            ([sn, snData]: any) => {
                                                                const avgSNProduction =
                                                                    snData.totalProduction / snData.count;
                                                                const avgSNIrradiance =
                                                                    snData.irradiance / snData.count;

                                                                let snRatedCapacity = 0;
                                                                Object.values(snData.MPPTs).forEach(
                                                                    (mppt: any) => {
                                                                        Object.values(mppt.Strings).forEach(
                                                                            (string: any) => {
                                                                                snRatedCapacity +=
                                                                                    string.ratedCapacity || 0;
                                                                            },
                                                                        );
                                                                    },
                                                                );

                                                                const snPR = calculatePR(
                                                                    avgSNProduction,
                                                                    snRatedCapacity,
                                                                    avgSNIrradiance,
                                                                );

                                                                return {
                                                                    sn,
                                                                    totalProduction: Number(
                                                                        avgSNProduction.toFixed(2),
                                                                    ),
                                                                    irradiance: Number(avgSNIrradiance.toFixed(2)),
                                                                    ratedCapacity: Number(
                                                                        snRatedCapacity.toFixed(2),
                                                                    ),
                                                                    performanceRatio: Number(snPR.toFixed(2)),

                                                                    MPPTs: Object.entries(snData.MPPTs).map(
                                                                        ([mppt, mpptData]: any) => {
                                                                            const avgMPPTProduction =
                                                                                mpptData.totalProduction / mpptData.count;
                                                                            const avgMPPTIrradiance =
                                                                                mpptData.irradiance / mpptData.count;

                                                                            let mpptRatedCapacity = 0;
                                                                            Object.values(mpptData.Strings).forEach(
                                                                                (string: any) => {
                                                                                    mpptRatedCapacity +=
                                                                                        string.ratedCapacity || 0;
                                                                                },
                                                                            );

                                                                            const mpptPR = calculatePR(
                                                                                avgMPPTProduction,
                                                                                mpptRatedCapacity,
                                                                                avgMPPTIrradiance,
                                                                            );

                                                                            return {
                                                                                MPPT: mppt,
                                                                                totalProduction: Number(
                                                                                    avgMPPTProduction.toFixed(2),
                                                                                ),
                                                                                irradiance: Number(
                                                                                    avgMPPTIrradiance.toFixed(2),
                                                                                ),
                                                                                ratedCapacity: Number(
                                                                                    mpptRatedCapacity.toFixed(2),
                                                                                ),
                                                                                performanceRatio: Number(
                                                                                    mpptPR.toFixed(2),
                                                                                ),

                                                                                Strings: Object.entries(
                                                                                    mpptData.Strings,
                                                                                ).map(([string, stringData]: any) => {
                                                                                    const avgStringProduction =
                                                                                        stringData.production /
                                                                                        stringData.count;
                                                                                    const avgStringIrradiance =
                                                                                        stringData.irradiance /
                                                                                        stringData.count;
                                                                                    const stringRatedCapacity =
                                                                                        stringData.ratedCapacity || 0;

                                                                                    const stringPR = calculatePR(
                                                                                        avgStringProduction,
                                                                                        stringRatedCapacity,
                                                                                        avgStringIrradiance,
                                                                                    );

                                                                                    return {
                                                                                        String: string,
                                                                                        production: Number(
                                                                                            avgStringProduction.toFixed(2),
                                                                                        ),
                                                                                        u: Number(
                                                                                            (
                                                                                                stringData.u / stringData.count
                                                                                            ).toFixed(2),
                                                                                        ),
                                                                                        i: Number(
                                                                                            (
                                                                                                stringData.i / stringData.count
                                                                                            ).toFixed(2),
                                                                                        ),
                                                                                        irradiance: Number(
                                                                                            avgStringIrradiance.toFixed(2),
                                                                                        ),
                                                                                        ratedCapacity: Number(
                                                                                            stringRatedCapacity.toFixed(2),
                                                                                        ),
                                                                                        performanceRatio: Number(
                                                                                            stringPR.toFixed(2),
                                                                                        ),
                                                                                    };
                                                                                }),
                                                                            };
                                                                        },
                                                                    ),
                                                                };
                                                            },
                                                        ),
                                                    };
                                                },
                                            ),
                                        }));

                                        result = hierarchicalResult;
                                    }

                                    // =========================================================
                                    // 🔧 ADD MISSING INTERVAL BUCKETS - FOR ALL RESOLUTIONS
                                    // =========================================================

                                    // Get all unique plants from the data
                                    const allPlants = new Set<string>();
                                    Object.values(groupedBy5Min).forEach((plants: any) => {
                                        Object.keys(plants).forEach(plant => allPlants.add(plant));
                                    });
                                    const plantsList = Array.from(allPlants);

                                    // Generate all expected time intervals
                                    const generateAllIntervals = (start: moment.Moment, end: moment.Moment, res: string): string[] => {
                                        const intervals: string[] = [];
                                        let current = start.clone();

                                        const formatInterval = (date: moment.Moment, resolution: string): string => {
                                            switch (resolution.toLowerCase()) {
                                                case '5 mins':
                                                case '5mins':
                                                case 'raw':
                                                    return date.format('YYYY-MM-DD HH:mm:00');
                                                case 'hour':
                                                case 'hourly':
                                                    return date.format('YYYY-MM-DD HH:00:00');
                                                case 'day':
                                                    return date.format('YYYY-MM-DD');
                                                case 'week':
                                                    return `W${date.isoWeek()} ${date.year()}`;
                                                case 'month':
                                                    return date.format('MMM YYYY');
                                                case 'quarter':
                                                    const quarter = Math.floor(date.month() / 3) + 1;
                                                    return `Q${quarter} ${date.year()}`;
                                                case 'half-year':
                                                case 'halfyear':
                                                    const half = date.month() < 6 ? 'H1' : 'H2';
                                                    return `${half} ${date.year()}`;
                                                case 'year':
                                                    return date.year().toString();
                                                default:
                                                    return date.format('YYYY-MM-DD HH:mm:ss');
                                            }
                                        };

                                        const getIncrement = (resolution: string): moment.DurationInputArg1 => {
                                            switch (resolution.toLowerCase()) {
                                                case '5 mins':
                                                case '5mins':
                                                case 'raw': return { minutes: 5 };
                                                case 'hour':
                                                case 'hourly': return { hours: 1 };
                                                case 'day': return { days: 1 };
                                                case 'week': return { weeks: 1 };
                                                case 'month': return { months: 1 };
                                                case 'quarter': return { months: 3 };
                                                case 'half-year':
                                                case 'halfyear': return { months: 6 };
                                                case 'year': return { years: 1 };
                                                default: return { hours: 1 };
                                            }
                                        };

                                        const increment = getIncrement(res);

                                        while (current <= end) {
                                            intervals.push(formatInterval(current, res));
                                            current.add(increment);
                                        }

                                        return intervals;
                                    };

                                    const allExpectedIntervals = generateAllIntervals(startMoment, endMoment, resolution);

                                    // Fill missing intervals
                                    const dataMap = new Map();
                                    (result as any[]).forEach((item: any) => {
                                        dataMap.set(item.interval, item);
                                    });

                                    const filledResult = allExpectedIntervals.map(interval => {
                                        if (dataMap.has(interval)) {
                                            return dataMap.get(interval);
                                        } else {
                                            // Create empty structure for missing interval
                                            return {
                                                interval,
                                                Plants: plantsList.map(plantName => ({
                                                    Plant: plantName,
                                                    totalProduction: 0,
                                                    irradiance: 0,
                                                    ratedCapacity: 0,
                                                    performanceRatio: 0,
                                                    SNs: []
                                                }))
                                            };
                                        }
                                    });

                                    result = filledResult;
                                    break;
                                }
                                case 'Deviation': {
                                    const model = kpitoggle ? REALTIMEModel : FMILModel;
                                    const HRPLModelToUse = HRPLModel;

                                    // 1️⃣ Fetch production data
                                    const productionDocs = await model
                                        .find({
                                            timestamp: { $gte: startDateStr, $lte: endDateStr },
                                        })
                                        .sort({ timestamp: 1 })
                                        .lean()
                                        .exec();

                                    //console.log(
                                    //  `Found ${productionDocs.length} production records`,
                                    //);

                                    // 2️⃣ Fetch irradiance data
                                    const irradianceDocs = await HRPLModelToUse.find({
                                        timestamp: { $gte: startDateStr, $lte: endDateStr },
                                    })
                                        .sort({ timestamp: 1 })
                                        .lean()
                                        .exec();

                                    //console.log(
                                    //  `Found ${irradianceDocs.length} irradiance records`,
                                    //);

                                    //// 🔹 DEBUG: Check data samples
                                    //console.log('🔍 PRODUCTION DATA SAMPLES:');
                                    productionDocs.slice(0, 3).forEach((doc, i) => {
                                        //console.log(
                                        //  `  ${i + 1}. Timestamp: ${doc.timestamp}, Plant: ${doc.Plant}`,
                                        //);
                                    });

                                    //console.log('🔍 IRRADIANCE DATA SAMPLES:');
                                    irradianceDocs.slice(0, 3).forEach((doc, i) => {
                                        //console.log(
                                        //  `  ${i + 1}. Timestamp: ${doc.timestamp}, Irradiance: ${doc.dataItemMap?.radiation_intensity}, Plant: ${doc.Plant}`,
                                        //);
                                    });

                                    // 3️⃣ Prepare production data with calculations
                                    const productionData = productionDocs.map((doc) => {
                                        const u = Number(doc.u || 0);
                                        const i = Number(doc.i || 0);
                                        const production = (u * i) / 1000;
                                        const wattPerString = Number(doc['Watt/String'] || 0);
                                        const ratedCapacity = wattPerString / 1000;

                                        return {
                                            timestamp: doc.timestamp,
                                            sn: doc.sn,
                                            MPPT: doc.MPPT,
                                            Strings: doc.Strings,
                                            u,
                                            i,
                                            production,
                                            ratedCapacity,
                                            Plant: doc.Plant,
                                        };
                                    });

                                    const filteredProduction = productionData.filter(
                                        (d) => d.Plant && d.Plant !== '0',
                                    );

                                    // 4️⃣ Prepare irradiance data - FIXED: Create proper hourly mapping
                                    const irradianceMap = new Map();

                                    irradianceDocs.forEach((doc) => {
                                        const irradiance = Number(
                                            doc.dataItemMap?.radiation_intensity || 0,
                                        );
                                        const plantName = doc.Plant;

                                        // Create key with both timestamp and plant for exact matching
                                        const exactKey = `${doc.timestamp}_${plantName}`;
                                        irradianceMap.set(exactKey, irradiance);

                                        // Also create hourly key for matching
                                        const hourKey = `${doc.timestamp.substring(0, 13)}:00:00_${plantName}`;
                                        irradianceMap.set(hourKey, irradiance);

                                        //console.log(
                                        //  `📊 IRRADIANCE MAP: ${doc.timestamp} (${plantName}) -> ${irradiance}`,
                                        //);
                                    });

                                    // 5️⃣ Merge irradiance with production data - FIXED: Use plant-specific matching
                                    const mergedData = filteredProduction.map((p) => {
                                        const plantName = p.Plant;

                                        // Try exact match first
                                        const exactKey = `${p.timestamp}_${plantName}`;
                                        let irradiance = irradianceMap.get(exactKey) || 0;

                                        // If no exact match, try hourly match
                                        if (!irradiance) {
                                            const hourKey = `${p.timestamp.substring(0, 13)}:00:00_${plantName}`;
                                            irradiance = irradianceMap.get(hourKey) || 0;
                                        }

                                        // If still no match, try without plant name (fallback)
                                        if (!irradiance) {
                                            const fallbackKey = p.timestamp.substring(0, 13) + ':00:00';
                                            irradiance = irradianceMap.get(fallbackKey) || 0;
                                        }

                                        // Debug for specific time
                                        if (
                                            p.timestamp.includes('08:00:00') ||
                                            p.timestamp.includes('08:05:00')
                                        ) {
                                            //console.log(
                                            //  `🕗 DEBUG 8AM: ${p.timestamp} (${plantName}) -> Irradiance: ${irradiance}`,
                                            //);
                                        }

                                        return {
                                            ...p,
                                            irradiance: irradiance,
                                        };
                                    });

                                    //// 🔹 DEBUG: Check merged data
                                    //console.log('🔍 MERGED DATA SAMPLES (8AM):');
                                    mergedData
                                        .filter(
                                            (d) =>
                                                d.timestamp.includes('08:00:00') ||
                                                d.timestamp.includes('08:05:00'),
                                        )
                                        .slice(0, 5)
                                        .forEach((d, i) => {
                                            //console.log(
                                            //  `  ${i + 1}. Time: ${d.timestamp}, Plant: ${d.Plant}, Production: ${d.production}, Irradiance: ${d.irradiance}`,
                                            //);
                                        });

                                    // 6️⃣ Group by 5-minute intervals (base grouping)
                                    const groupedBy5Min: any = {};

                                    for (const d of mergedData) {
                                        const { timestamp, Plant, sn, MPPT, Strings, irradiance } = d;

                                        if (!groupedBy5Min[timestamp]) groupedBy5Min[timestamp] = {};
                                        if (!groupedBy5Min[timestamp][Plant]) {
                                            groupedBy5Min[timestamp][Plant] = {
                                                total: 0,
                                                irradiance: irradiance, // Store the matched irradiance
                                                sns: {},
                                            };
                                        }

                                        // Only update irradiance if we have a valid value (don't overwrite with 0)
                                        if (irradiance > 0) {
                                            groupedBy5Min[timestamp][Plant].irradiance = irradiance;
                                        }

                                        if (!groupedBy5Min[timestamp][Plant].sns[sn]) {
                                            groupedBy5Min[timestamp][Plant].sns[sn] = {
                                                total: 0,
                                                irradiance: irradiance,
                                                mppts: {},
                                            };
                                        }

                                        if (irradiance > 0) {
                                            groupedBy5Min[timestamp][Plant].sns[sn].irradiance =
                                                irradiance;
                                        }

                                        if (!groupedBy5Min[timestamp][Plant].sns[sn].mppts[MPPT]) {
                                            groupedBy5Min[timestamp][Plant].sns[sn].mppts[MPPT] = {
                                                total: 0,
                                                irradiance: irradiance,
                                                strings: {},
                                            };
                                        }

                                        const stringKey = Strings;
                                        const mpptStrings =
                                            groupedBy5Min[timestamp][Plant].sns[sn].mppts[MPPT].strings;
                                        if (!mpptStrings[stringKey]) {
                                            mpptStrings[stringKey] = {
                                                production: 0,
                                                u: 0,
                                                i: 0,
                                                irradiance: irradiance,
                                                ratedCapacity: 0,
                                            };
                                        }

                                        // Accumulate data
                                        mpptStrings[stringKey].production += d.production;
                                        mpptStrings[stringKey].u = d.u;
                                        mpptStrings[stringKey].i = d.i;
                                        mpptStrings[stringKey].ratedCapacity = d.ratedCapacity;

                                        groupedBy5Min[timestamp][Plant].sns[sn].mppts[MPPT].total +=
                                            d.production;
                                        groupedBy5Min[timestamp][Plant].sns[sn].total += d.production;
                                        groupedBy5Min[timestamp][Plant].total += d.production;
                                    }

                                    //// 🔹 DEBUG: Check final grouped data
                                    //console.log('🔍 FINAL GROUPED DATA (8AM):');
                                    Object.keys(groupedBy5Min)
                                        .filter((key) => key.includes('08:00:00'))
                                        .forEach((key) => {
                                            const plants = groupedBy5Min[key];
                                            Object.keys(plants).forEach((plant) => {
                                                const data = plants[plant];
                                                //console.log(
                                                //  `  ${key} - ${plant}: Production: ${data.total}, Irradiance: ${data.irradiance}`,
                                                //);
                                            });
                                        });

                                    // 7️⃣ Check resolution and process accordingly
                                    const isHighResolution =
                                        !resolution ||
                                        resolution === '5mins' ||
                                        resolution === '5Mins' ||
                                        resolution === '5 mins' ||
                                        resolution === '5 Mins' ||
                                        resolution === 'raw';

                                    // Helper function to get week number
                                    const getWeekNumber = (date: Date): number => {
                                        const firstDayOfYear = new Date(date.getFullYear(), 0, 1);
                                        const pastDaysOfYear =
                                            (date.getTime() - firstDayOfYear.getTime()) / 86400000;
                                        return Math.ceil(
                                            (pastDaysOfYear + firstDayOfYear.getDay() + 1) / 7,
                                        );
                                    };

                                    // Helper function to calculate Deviation - FIXED: Better debugging
                                    const calculateDeviation = (
                                        production: number,
                                        ratedCapacity: number,
                                        irradiance: number,
                                    ): number => {
                                        if (ratedCapacity <= 0 || irradiance <= 0) {
                                            //console.log(
                                            //  `❌ DEVIATION CALC SKIPPED: RatedCapacity: ${ratedCapacity}, Irradiance: ${irradiance}`,
                                            //);
                                            return 0;
                                        }
                                        const expected = ratedCapacity * irradiance;
                                        const performanceRatio = production / expected;
                                        const deviation = performanceRatio - 1;
                                        //console.log(
                                        //  `✅ DEVIATION CALC: (${production} / (${ratedCapacity} × ${irradiance})) - 1 = (${production} / ${expected}) - 1 = ${performanceRatio} - 1 = ${deviation}`,
                                        //);
                                        return deviation;
                                    };

                                    if (isHighResolution) {
                                        // 5-minute resolution - use original timestamps
                                        const hierarchicalResult = Object.entries(groupedBy5Min).map(
                                            ([interval, plants]: any) => ({
                                                interval,
                                                Plants: Object.entries(plants).map(
                                                    ([plantName, plantData]: any) => {
                                                        const plantRatedCapacity = Object.values(
                                                            plantData.sns,
                                                        )
                                                            .flatMap((sn: any) =>
                                                                Object.values(sn.mppts).flatMap((mppt: any) =>
                                                                    Object.values(mppt.strings).map(
                                                                        (s: any) => s.ratedCapacity || 0,
                                                                    ),
                                                                ),
                                                            )
                                                            .reduce((a: number, b: number) => a + b, 0);

                                                        const plantDeviation = calculateDeviation(
                                                            plantData.total,
                                                            plantRatedCapacity,
                                                            plantData.irradiance,
                                                        );

                                                        return {
                                                            Plant: plantName,
                                                            totalProduction: plantData.total,
                                                            irradiance: plantData.irradiance,
                                                            ratedCapacity: plantRatedCapacity,
                                                            deviation: Number(plantDeviation.toFixed(2)),

                                                            SNs: Object.entries(plantData.sns).map(
                                                                ([sn, snData]: any) => {
                                                                    const snRatedCapacity = Object.values(
                                                                        snData.mppts,
                                                                    )
                                                                        .flatMap((mppt: any) =>
                                                                            Object.values(mppt.strings).map(
                                                                                (s: any) => s.ratedCapacity || 0,
                                                                            ),
                                                                        )
                                                                        .reduce((a: number, b: number) => a + b, 0);

                                                                    const snDeviation = calculateDeviation(
                                                                        snData.total,
                                                                        snRatedCapacity,
                                                                        snData.irradiance,
                                                                    );

                                                                    return {
                                                                        sn,
                                                                        totalProduction: snData.total,
                                                                        irradiance: snData.irradiance,
                                                                        ratedCapacity: snRatedCapacity,
                                                                        deviation: Number(snDeviation.toFixed(2)),

                                                                        MPPTs: Object.entries(snData.mppts).map(
                                                                            ([mppt, mpptData]: any) => {
                                                                                const mpptRatedCapacity = Object.values(
                                                                                    mpptData.strings,
                                                                                )
                                                                                    .map((s: any) => s.ratedCapacity || 0)
                                                                                    .reduce(
                                                                                        (a: number, b: number) => a + b,
                                                                                        0,
                                                                                    );

                                                                                const mpptDeviation = calculateDeviation(
                                                                                    mpptData.total,
                                                                                    mpptRatedCapacity,
                                                                                    mpptData.irradiance,
                                                                                );

                                                                                return {
                                                                                    MPPT: mppt,
                                                                                    totalProduction: mpptData.total,
                                                                                    irradiance: mpptData.irradiance,
                                                                                    ratedCapacity: mpptRatedCapacity,
                                                                                    deviation: Number(
                                                                                        mpptDeviation.toFixed(2),
                                                                                    ),

                                                                                    Strings: Object.entries(
                                                                                        mpptData.strings,
                                                                                    ).map(([string, stringData]: any) => {
                                                                                        const stringDeviation =
                                                                                            calculateDeviation(
                                                                                                stringData.production,
                                                                                                stringData.ratedCapacity,
                                                                                                stringData.irradiance,
                                                                                            );

                                                                                        return {
                                                                                            String: string,
                                                                                            u: stringData.u,
                                                                                            i: stringData.i,
                                                                                            production: stringData.production,
                                                                                            irradiance: stringData.irradiance,
                                                                                            ratedCapacity:
                                                                                                stringData.ratedCapacity,
                                                                                            deviation: Number(
                                                                                                stringDeviation.toFixed(2),
                                                                                            ),
                                                                                        };
                                                                                    }),
                                                                                };
                                                                            },
                                                                        ),
                                                                    };
                                                                },
                                                            ),
                                                        };
                                                    },
                                                ),
                                            }),
                                        );

                                        result = hierarchicalResult;
                                    } else {
                                        // For other resolutions, first group by hour
                                        interface PlantData {
                                            total: number;
                                            irradiance: number;
                                            count: number;
                                            sns: {
                                                [sn: string]: {
                                                    total: number;
                                                    irradiance: number;
                                                    count: number;
                                                    mppts: {
                                                        [mppt: string]: {
                                                            total: number;
                                                            irradiance: number;
                                                            count: number;
                                                            strings: {
                                                                [string: string]: {
                                                                    production: number;
                                                                    u: number;
                                                                    i: number;
                                                                    irradiance: number;
                                                                    ratedCapacity: number;
                                                                    count: number;
                                                                };
                                                            };
                                                        };
                                                    };
                                                };
                                            };
                                        }

                                        interface HourlyGrouped {
                                            [hour: string]: {
                                                [plant: string]: PlantData;
                                            };
                                        }

                                        // Group 5-minute intervals by hour first
                                        const hourlyGrouped: HourlyGrouped = {};

                                        for (const [timestamp, plants] of Object.entries(
                                            groupedBy5Min,
                                        )) {
                                            const hourKey = timestamp.substring(0, 13) + ':00:00';

                                            if (!hourlyGrouped[hourKey]) {
                                                hourlyGrouped[hourKey] = {};
                                            }

                                            const plantsData = plants as { [plant: string]: PlantData };

                                            for (const [plantName, plantData] of Object.entries(
                                                plantsData,
                                            )) {
                                                if (!hourlyGrouped[hourKey][plantName]) {
                                                    hourlyGrouped[hourKey][plantName] = {
                                                        total: 0,
                                                        irradiance: 0,
                                                        count: 0,
                                                        sns: {},
                                                    };
                                                }

                                                hourlyGrouped[hourKey][plantName].total +=
                                                    plantData.total;
                                                hourlyGrouped[hourKey][plantName].irradiance +=
                                                    plantData.irradiance;
                                                hourlyGrouped[hourKey][plantName].count += 1;

                                                for (const [sn, snData] of Object.entries(
                                                    plantData.sns,
                                                )) {
                                                    if (!hourlyGrouped[hourKey][plantName].sns[sn]) {
                                                        hourlyGrouped[hourKey][plantName].sns[sn] = {
                                                            total: 0,
                                                            irradiance: 0,
                                                            count: 0,
                                                            mppts: {},
                                                        };
                                                    }

                                                    hourlyGrouped[hourKey][plantName].sns[sn].total +=
                                                        snData.total;
                                                    hourlyGrouped[hourKey][plantName].sns[sn].irradiance +=
                                                        snData.irradiance;
                                                    hourlyGrouped[hourKey][plantName].sns[sn].count += 1;

                                                    for (const [mppt, mpptData] of Object.entries(
                                                        snData.mppts,
                                                    )) {
                                                        if (
                                                            !hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                            mppt
                                                            ]
                                                        ) {
                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ] = {
                                                                total: 0,
                                                                irradiance: 0,
                                                                count: 0,
                                                                strings: {},
                                                            };
                                                        }

                                                        hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                            mppt
                                                        ].total += mpptData.total;
                                                        hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                            mppt
                                                        ].irradiance += mpptData.irradiance;
                                                        hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                            mppt
                                                        ].count += 1;

                                                        for (const [string, stringData] of Object.entries(
                                                            mpptData.strings,
                                                        )) {
                                                            if (
                                                                !hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                    mppt
                                                                ].strings[string]
                                                            ) {
                                                                hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                    mppt
                                                                ].strings[string] = {
                                                                    production: 0,
                                                                    u: 0,
                                                                    i: 0,
                                                                    irradiance: 0,
                                                                    ratedCapacity: 0,
                                                                    count: 0,
                                                                };
                                                            }

                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ].strings[string].production +=
                                                                stringData.production;
                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ].strings[string].u += stringData.u;
                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ].strings[string].i += stringData.i;
                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ].strings[string].irradiance +=
                                                                stringData.irradiance;
                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ].strings[string].ratedCapacity =
                                                                stringData.ratedCapacity; // Keep latest
                                                            hourlyGrouped[hourKey][plantName].sns[sn].mppts[
                                                                mppt
                                                            ].strings[string].count += 1;
                                                        }
                                                    }
                                                }
                                            }
                                        }

                                        // Calculate hourly averages
                                        const hourlyAverages = Object.entries(hourlyGrouped).map(
                                            ([hour, plants]) => ({
                                                hour,
                                                Plants: Object.entries(plants).map(
                                                    ([plantName, plantData]) => ({
                                                        Plant: plantName,
                                                        totalProduction: plantData.total / plantData.count,
                                                        irradiance: plantData.irradiance / plantData.count,
                                                        SNs: Object.entries(plantData.sns).map(
                                                            ([sn, snData]) => ({
                                                                sn,
                                                                totalProduction: snData.total / snData.count,
                                                                irradiance: snData.irradiance / snData.count,
                                                                MPPTs: Object.entries(snData.mppts).map(
                                                                    ([mppt, mpptData]) => ({
                                                                        MPPT: mppt,
                                                                        totalProduction:
                                                                            mpptData.total / mpptData.count,
                                                                        irradiance:
                                                                            mpptData.irradiance / mpptData.count,
                                                                        Strings: Object.entries(mpptData.strings).map(
                                                                            ([string, stringData]) => ({
                                                                                String: string,
                                                                                production:
                                                                                    stringData.production /
                                                                                    stringData.count,
                                                                                u: stringData.u / stringData.count,
                                                                                i: stringData.i / stringData.count,
                                                                                irradiance:
                                                                                    stringData.irradiance /
                                                                                    stringData.count,
                                                                                ratedCapacity: stringData.ratedCapacity,
                                                                            }),
                                                                        ),
                                                                    }),
                                                                ),
                                                            }),
                                                        ),
                                                    }),
                                                ),
                                            }),
                                        );

                                        // Group by the requested resolution with proper display formats
                                        const groupByResolution = (
                                            hourlyAverages: any[],
                                            resolution: string,
                                        ) => {
                                            const grouped: any = {};

                                            for (const hourData of hourlyAverages) {
                                                let intervalKey: string;
                                                const date = new Date(hourData.hour);

                                                switch (resolution) {
                                                    case 'hour':
                                                    case 'hourly':
                                                        intervalKey =
                                                            hourData.hour.substring(0, 13) + ':00:00';
                                                        break;
                                                    case 'day':
                                                        intervalKey = hourData.hour.substring(0, 10);
                                                        break;
                                                    case 'week':
                                                        const weekNumber = getWeekNumber(date);
                                                        intervalKey = `W${weekNumber} ${date.getFullYear()}`;
                                                        break;
                                                    case 'month':
                                                        const monthNames = [
                                                            'Jan',
                                                            'Feb',
                                                            'Mar',
                                                            'Apr',
                                                            'May',
                                                            'Jun',
                                                            'Jul',
                                                            'Aug',
                                                            'Sep',
                                                            'Oct',
                                                            'Nov',
                                                            'Dec',
                                                        ];
                                                        intervalKey = `${monthNames[date.getMonth()]} ${date.getFullYear()}`;
                                                        break;
                                                    case 'quarter':
                                                        const quarter = Math.floor(date.getMonth() / 3) + 1;
                                                        intervalKey = `Q${quarter} ${date.getFullYear()}`;
                                                        break;
                                                    case 'half-year':
                                                    case 'halfyear':
                                                        const half = date.getMonth() < 6 ? 'H1' : 'H2';
                                                        intervalKey = `${half} ${date.getFullYear()}`;
                                                        break;
                                                    case 'year':
                                                        intervalKey = date.getFullYear().toString();
                                                        break;
                                                    default:
                                                        intervalKey = hourData.hour;
                                                }

                                                if (!grouped[intervalKey]) {
                                                    grouped[intervalKey] = {};
                                                }

                                                // Sum the hourly averages for this interval
                                                for (const plant of hourData.Plants) {
                                                    if (!grouped[intervalKey][plant.Plant]) {
                                                        grouped[intervalKey][plant.Plant] = {
                                                            totalProduction: 0,
                                                            irradiance: 0,
                                                            count: 0,
                                                            SNs: {},
                                                        };
                                                    }

                                                    grouped[intervalKey][plant.Plant].totalProduction +=
                                                        plant.totalProduction;
                                                    grouped[intervalKey][plant.Plant].irradiance +=
                                                        plant.irradiance;
                                                    grouped[intervalKey][plant.Plant].count += 1;

                                                    for (const sn of plant.SNs) {
                                                        if (!grouped[intervalKey][plant.Plant].SNs[sn.sn]) {
                                                            grouped[intervalKey][plant.Plant].SNs[sn.sn] = {
                                                                totalProduction: 0,
                                                                irradiance: 0,
                                                                count: 0,
                                                                MPPTs: {},
                                                            };
                                                        }

                                                        grouped[intervalKey][plant.Plant].SNs[
                                                            sn.sn
                                                        ].totalProduction += sn.totalProduction;
                                                        grouped[intervalKey][plant.Plant].SNs[
                                                            sn.sn
                                                        ].irradiance += sn.irradiance;
                                                        grouped[intervalKey][plant.Plant].SNs[sn.sn].count +=
                                                            1;

                                                        for (const mppt of sn.MPPTs) {
                                                            if (
                                                                !grouped[intervalKey][plant.Plant].SNs[sn.sn]
                                                                    .MPPTs[mppt.MPPT]
                                                            ) {
                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT] = {
                                                                    totalProduction: 0,
                                                                    irradiance: 0,
                                                                    count: 0,
                                                                    Strings: {},
                                                                };
                                                            }

                                                            grouped[intervalKey][plant.Plant].SNs[sn.sn].MPPTs[
                                                                mppt.MPPT
                                                            ].totalProduction += mppt.totalProduction;
                                                            grouped[intervalKey][plant.Plant].SNs[sn.sn].MPPTs[
                                                                mppt.MPPT
                                                            ].irradiance += mppt.irradiance;
                                                            grouped[intervalKey][plant.Plant].SNs[sn.sn].MPPTs[
                                                                mppt.MPPT
                                                            ].count += 1;

                                                            for (const string of mppt.Strings) {
                                                                if (
                                                                    !grouped[intervalKey][plant.Plant].SNs[sn.sn]
                                                                        .MPPTs[mppt.MPPT].Strings[string.String]
                                                                ) {
                                                                    grouped[intervalKey][plant.Plant].SNs[
                                                                        sn.sn
                                                                    ].MPPTs[mppt.MPPT].Strings[string.String] = {
                                                                        production: 0,
                                                                        u: 0,
                                                                        i: 0,
                                                                        irradiance: 0,
                                                                        ratedCapacity: 0,
                                                                        count: 0,
                                                                    };
                                                                }

                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT].Strings[
                                                                    string.String
                                                                ].production += string.production;
                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT].Strings[string.String].u +=
                                                                    string.u;
                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT].Strings[string.String].i +=
                                                                    string.i;
                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT].Strings[
                                                                    string.String
                                                                ].irradiance += string.irradiance;
                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT].Strings[
                                                                    string.String
                                                                ].ratedCapacity = string.ratedCapacity;
                                                                grouped[intervalKey][plant.Plant].SNs[
                                                                    sn.sn
                                                                ].MPPTs[mppt.MPPT].Strings[string.String].count +=
                                                                    1;
                                                            }
                                                        }
                                                    }
                                                }
                                            }

                                            return grouped;
                                        };

                                        const resolutionGrouped = groupByResolution(
                                            hourlyAverages,
                                            resolution,
                                        );

                                        // Convert to final hierarchical structure with Deviation calculations
                                        const hierarchicalResult = Object.entries(
                                            resolutionGrouped,
                                        ).map(([interval, plants]: any) => ({
                                            interval,
                                            Plants: Object.entries(plants).map(
                                                ([plantName, plantData]: any) => {
                                                    // Calculate average values for the resolution interval
                                                    const avgTotalProduction =
                                                        plantData.totalProduction / plantData.count;
                                                    const avgIrradiance =
                                                        plantData.irradiance / plantData.count;

                                                    // Calculate rated capacity (sum of all string rated capacities)
                                                    let plantRatedCapacity = 0;
                                                    Object.values(plantData.SNs).forEach((sn: any) => {
                                                        Object.values(sn.MPPTs).forEach((mppt: any) => {
                                                            Object.values(mppt.Strings).forEach(
                                                                (string: any) => {
                                                                    plantRatedCapacity += string.ratedCapacity || 0;
                                                                },
                                                            );
                                                        });
                                                    });

                                                    const plantDeviation = calculateDeviation(
                                                        avgTotalProduction,
                                                        plantRatedCapacity,
                                                        avgIrradiance,
                                                    );

                                                    return {
                                                        Plant: plantName,
                                                        totalProduction: Number(
                                                            avgTotalProduction.toFixed(2),
                                                        ),
                                                        irradiance: Number(avgIrradiance.toFixed(2)),
                                                        ratedCapacity: Number(plantRatedCapacity.toFixed(2)),
                                                        deviation: Number(plantDeviation.toFixed(2)),

                                                        SNs: Object.entries(plantData.SNs).map(
                                                            ([sn, snData]: any) => {
                                                                const avgSNProduction =
                                                                    snData.totalProduction / snData.count;
                                                                const avgSNIrradiance =
                                                                    snData.irradiance / snData.count;

                                                                let snRatedCapacity = 0;
                                                                Object.values(snData.MPPTs).forEach(
                                                                    (mppt: any) => {
                                                                        Object.values(mppt.Strings).forEach(
                                                                            (string: any) => {
                                                                                snRatedCapacity +=
                                                                                    string.ratedCapacity || 0;
                                                                            },
                                                                        );
                                                                    },
                                                                );

                                                                const snDeviation = calculateDeviation(
                                                                    avgSNProduction,
                                                                    snRatedCapacity,
                                                                    avgSNIrradiance,
                                                                );

                                                                return {
                                                                    sn,
                                                                    totalProduction: Number(
                                                                        avgSNProduction.toFixed(2),
                                                                    ),
                                                                    irradiance: Number(avgSNIrradiance.toFixed(2)),
                                                                    ratedCapacity: Number(
                                                                        snRatedCapacity.toFixed(2),
                                                                    ),
                                                                    deviation: Number(snDeviation.toFixed(2)),

                                                                    MPPTs: Object.entries(snData.MPPTs).map(
                                                                        ([mppt, mpptData]: any) => {
                                                                            const avgMPPTProduction =
                                                                                mpptData.totalProduction / mpptData.count;
                                                                            const avgMPPTIrradiance =
                                                                                mpptData.irradiance / mpptData.count;

                                                                            let mpptRatedCapacity = 0;
                                                                            Object.values(mpptData.Strings).forEach(
                                                                                (string: any) => {
                                                                                    mpptRatedCapacity +=
                                                                                        string.ratedCapacity || 0;
                                                                                },
                                                                            );

                                                                            const mpptDeviation = calculateDeviation(
                                                                                avgMPPTProduction,
                                                                                mpptRatedCapacity,
                                                                                avgMPPTIrradiance,
                                                                            );

                                                                            return {
                                                                                MPPT: mppt,
                                                                                totalProduction: Number(
                                                                                    avgMPPTProduction.toFixed(2),
                                                                                ),
                                                                                irradiance: Number(
                                                                                    avgMPPTIrradiance.toFixed(2),
                                                                                ),
                                                                                ratedCapacity: Number(
                                                                                    mpptRatedCapacity.toFixed(2),
                                                                                ),
                                                                                deviation: Number(
                                                                                    mpptDeviation.toFixed(2),
                                                                                ),

                                                                                Strings: Object.entries(
                                                                                    mpptData.Strings,
                                                                                ).map(([string, stringData]: any) => {
                                                                                    const avgStringProduction =
                                                                                        stringData.production /
                                                                                        stringData.count;
                                                                                    const avgStringIrradiance =
                                                                                        stringData.irradiance /
                                                                                        stringData.count;
                                                                                    const stringRatedCapacity =
                                                                                        stringData.ratedCapacity || 0;

                                                                                    const stringDeviation =
                                                                                        calculateDeviation(
                                                                                            avgStringProduction,
                                                                                            stringRatedCapacity,
                                                                                            avgStringIrradiance,
                                                                                        );

                                                                                    return {
                                                                                        String: string,
                                                                                        production: Number(
                                                                                            avgStringProduction.toFixed(2),
                                                                                        ),
                                                                                        u: Number(
                                                                                            (
                                                                                                stringData.u / stringData.count
                                                                                            ).toFixed(2),
                                                                                        ),
                                                                                        i: Number(
                                                                                            (
                                                                                                stringData.i / stringData.count
                                                                                            ).toFixed(2),
                                                                                        ),
                                                                                        irradiance: Number(
                                                                                            avgStringIrradiance.toFixed(2),
                                                                                        ),
                                                                                        ratedCapacity: Number(
                                                                                            stringRatedCapacity.toFixed(2),
                                                                                        ),
                                                                                        deviation: Number(
                                                                                            stringDeviation.toFixed(2),
                                                                                        ),
                                                                                    };
                                                                                }),
                                                                            };
                                                                        },
                                                                    ),
                                                                };
                                                            },
                                                        ),
                                                    };
                                                },
                                            ),
                                        }));

                                        result = hierarchicalResult;
                                    }

                                    // =========================================================
                                    // 🔧 ADD MISSING INTERVAL BUCKETS - FOR ALL RESOLUTIONS
                                    // =========================================================

                                    // Get all unique plants from the data
                                    const allPlants = new Set<string>();
                                    Object.values(groupedBy5Min).forEach((plants: any) => {
                                        Object.keys(plants).forEach(plant => allPlants.add(plant));
                                    });
                                    const plantsList = Array.from(allPlants);

                                    // Generate all expected time intervals
                                    const generateAllIntervals = (start: moment.Moment, end: moment.Moment, res: string): string[] => {
                                        const intervals: string[] = [];
                                        let current = start.clone();

                                        const formatInterval = (date: moment.Moment, resolution: string): string => {
                                            switch (resolution.toLowerCase()) {
                                                case '5 mins':
                                                case '5mins':
                                                case 'raw':
                                                    return date.format('YYYY-MM-DD HH:mm:00');
                                                case 'hour':
                                                case 'hourly':
                                                    return date.format('YYYY-MM-DD HH:00:00');
                                                case 'day':
                                                    return date.format('YYYY-MM-DD');
                                                case 'week':
                                                    return `W${date.isoWeek()} ${date.year()}`;
                                                case 'month':
                                                    return date.format('MMM YYYY');
                                                case 'quarter':
                                                    const quarter = Math.floor(date.month() / 3) + 1;
                                                    return `Q${quarter} ${date.year()}`;
                                                case 'half-year':
                                                case 'halfyear':
                                                    const half = date.month() < 6 ? 'H1' : 'H2';
                                                    return `${half} ${date.year()}`;
                                                case 'year':
                                                    return date.year().toString();
                                                default:
                                                    return date.format('YYYY-MM-DD HH:mm:ss');
                                            }
                                        };

                                        const getIncrement = (resolution: string): moment.DurationInputArg1 => {
                                            switch (resolution.toLowerCase()) {
                                                case '5 mins':
                                                case '5mins':
                                                case 'raw': return { minutes: 5 };
                                                case 'hour':
                                                case 'hourly': return { hours: 1 };
                                                case 'day': return { days: 1 };
                                                case 'week': return { weeks: 1 };
                                                case 'month': return { months: 1 };
                                                case 'quarter': return { months: 3 };
                                                case 'half-year':
                                                case 'halfyear': return { months: 6 };
                                                case 'year': return { years: 1 };
                                                default: return { hours: 1 };
                                            }
                                        };

                                        const increment = getIncrement(res);

                                        while (current <= end) {
                                            intervals.push(formatInterval(current, res));
                                            current.add(increment);
                                        }

                                        return intervals;
                                    };

                                    const allExpectedIntervals = generateAllIntervals(startMoment, endMoment, resolution);

                                    // Fill missing intervals
                                    const dataMap = new Map();
                                    (result as any[]).forEach((item: any) => {
                                        dataMap.set(item.interval, item);
                                    });

                                    const filledResult = allExpectedIntervals.map(interval => {
                                        if (dataMap.has(interval)) {
                                            return dataMap.get(interval);
                                        } else {
                                            // Create empty structure for missing interval
                                            return {
                                                interval,
                                                Plants: plantsList.map(plantName => ({
                                                    Plant: plantName,
                                                    totalProduction: 0,
                                                    irradiance: 0,
                                                    ratedCapacity: 0,
                                                    deviation: 0,
                                                    SNs: []
                                                }))
                                            };
                                        }
                                    });

                                    result = filledResult;
                                    break;
                                }

                                default:
                                    throw new Error(`Invalid kpiType: ${kpiType}`);
                            }

                            //console.timeEnd(`KPI ${kpiType} for ${plantName}`);
                            return [kpiType, result];
                        }),
                    );

                    //console.timeEnd(`Process KPI Types: ${plantName}`);
                    return [plantName, Object.fromEntries(kpiResults)];
                }),
            );

            //console.timeEnd('Process Plants');
            //console.timeEnd('Total KPI Execution Time');

            //console.log('🟢 KPI function finished');
            return Object.fromEntries(plantResults);
        }
        try {
            console.log(`🚀 Starting KPI function with ${timeoutMs / 1000 / 60} minute timeout`);

            const timeoutPromise = new Promise((_, reject) => {
                setTimeout(() => {
                    const elapsed = Date.now() - startTime;
                    reject(new Error(`KPI request timeout after ${elapsed}ms`));
                }, timeoutMs);
            });

            const result = await Promise.race([
                executeKpiLogic(),
                timeoutPromise
            ]);

            console.log('🎉 KPI request completed successfully');
            return result;

        } catch (error) {
            const elapsed = Date.now() - startTime;
            console.error(`💥 KPI failed after ${elapsed}ms:`, error.message);

            if (error.message.includes('timeout') || error.message.includes('Timeout')) {
                throw new HttpException(
                    {
                        status: HttpStatus.REQUEST_TIMEOUT,
                        error: 'Request Timeout',
                        message: `Your query was aborted after ${Math.round(elapsed / 1000)} seconds. The operation exceeded the 2-minute limit.`,
                        suggestion: 'Please try:\n• Reducing the date range\n• Selecting fewer plants\n• Choosing fewer KPI types\n• Using daily resolution instead of hourly',
                        elapsedTime: `${elapsed}ms`,
                        timeoutLimit: '2 minutes'
                    },
                    HttpStatus.REQUEST_TIMEOUT
                );
            }

            // Re-throw other errors with proper formatting
            throw new HttpException(
                {
                    status: HttpStatus.INTERNAL_SERVER_ERROR,
                    error: 'Processing Error',
                    message: error.message,
                },
                HttpStatus.INTERNAL_SERVER_ERROR
            );
        }
    }
}
