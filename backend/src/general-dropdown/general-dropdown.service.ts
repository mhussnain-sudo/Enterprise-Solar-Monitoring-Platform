/* eslint-disable prettier/prettier */
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
    RawInverterData,
    RawInverterDataSchema,
    RawInverterRealTimeData,
    RawInverterRealTimeDataSchema
} from './schema/raw-inverter-data.Schema';
import {
    RawOtherDevicesData,
    RawOtherDevicesDataSchema,
    RawOtherDevicesRealTimeData,
    RawOtherDevicesRealTimeDataSchema
} from './schema/raw-otherdevices-data.Schema';
import { HRPLPRD, HRPLPRDSchema } from './schema/hourly-plant-data.Schema';
import {
    MappingSheetData
} from './schema/plStaticMapping.Schema';
import { AnalysisChartDataSchema, AnalysisChartData } from './schema/analysisChart.Schema';
import { PlantName } from 'src/plantname/schema/plStatic.schema';
import { getDynamicModel } from 'src/db/dynamicModel';
import { DbService } from 'src/db/db.service';
import { AnalysisChartDto } from './dto/analysisChart.dto';
import * as moment from 'moment-timezone'

const inverterParamMap: Record<string, string> = {
    'Grid Phase A Current (A)': 'Grid Phase A Current (A)',
    'Grid Phase B Current (A)': 'Grid Phase B Current (A)',
    'Grid Phase C Current (A)': 'Grid Phase C Current (A)',
    'Grid Phase A Voltage (V)': 'Grid Phase A Voltage (V)',
    'Grid Phase B Voltage (V)': 'Grid Phase B Voltage (V)',
    'Grid Phase C Voltage (V)': 'Grid Phase C Voltage (V)',
    'Grid AB Line Voltage (V)': 'Grid AB Line Voltage (V)',
    'Grid BC Line Voltage (V)': 'Grid BC Line Voltage (V)',
    'Grid CA Line Voltage (V)': 'Grid CA Line Voltage (V)',
    'Device Efficiency (%)': 'Device Efficiency (%)',
    'Device Temperature (°C)': 'Device Temperature (°C)',
    'Power Factor': 'Power Factor',
    'Active Power (kW)': 'Active Power (kW)',
    'Reactive Power (kvar)': 'Reactive Power (kvar)',
    'Grid Frequency (Hz)': 'Grid Frequency (Hz)',
    'Daily Energy (kWh)': 'Daily Energy (kWh)',
    'Total Input Power (kW)': 'Total Input Power (kW)',
    'Rated Capacity (kWp)': 'Power',
    'Irradiance (kW/m²)': 'Irradiance',
    'Specific Yield (kWh/kWp)': 'SpecificYield',
    Deviation: 'Deviation',
    'Performance Ratio (%)': 'PerformanceRatio',
    'Active Power (kW) ': 'Production',
    'Deviation SY': 'Deviation SY'
};


const mpptParamSuffixMap: Record<string, string> = {
    'DC Cumulative Energy (kWh)': 'DC Cumulative Energy (kWh)',
    'Rated Capacity (kWp)': 'Power',
    'Irradiance (kW/m²)': 'Irradiance',
    'Specific Yield (kWh/kWp)': 'SpecificYield',
    Deviation: 'Deviation',
    'Performance Ratio (%)': 'PerformanceRatio',
    'Active Power (kW)': 'Production',
    'Deviation SY': 'Deviation SY'
};


const pvParamSuffixMap: Record<string, string> = {
    'Input Current (A)': 'Input Current (A)',
    'Input Voltage (V)': 'Input Voltage (V)',
    'Rated Capacity (kWp)': 'Power',
    'Irradiance (kW/m²)': 'Irradiance',
    'Specific Yield (kWh/kWp)': 'SpecificYield',
    Deviation: 'Deviation',
    'Performance Ratio (%)': 'PerformanceRatio',
    'Active Power (kW)': 'Production',
    'Deviation SY': 'Deviation SY'
};

interface BaselineCalculationParams {
    plantName: string;
    startDate: Date;
    endDate: Date;
    level: 'PLANT' | 'INVERTER' | 'MPPT' | 'PV';
    deviceId?: string; // For filtering specific devices
}

interface BaselineResult {
    baseline: number;
    deviceCount: number;
    level: string;
    plantName: string;
}

@Injectable()
export class GeneralDropdownService {
    constructor(
        private readonly dynamicMongoose: DbService,
        @InjectModel(RawInverterData.name)
        private readonly rawInverterModel: Model<RawInverterData>,
        @InjectModel(RawOtherDevicesData.name)
        private readonly rawOtherDevicesModel: Model<RawOtherDevicesData>,
        @InjectModel(HRPLPRD.name)
        private readonly hrplprdModel: Model<HRPLPRD>,
        @InjectModel(MappingSheetData.name)
        private readonly mappingSheetModel: Model<MappingSheetData>,
        @InjectModel(PlantName.name)
        private readonly plantNameModel: Model<PlantName>,
        @InjectModel(AnalysisChartData.name)
        private readonly analysisChartModel: Model<AnalysisChartData>,
    ) { }
    async getInverterHierarchy(dto?: { plants?: string[] }) {
        const { plants } = dto || {};

        if (!plants || plants.length === 0) {
            throw new Error('Please provide at least one plant');
        }

        const invertersByPlant = await Promise.all(
            plants.map(async (plant) => {
                let snList: string[] = await this.mappingSheetModel.distinct('sn', {
                    Plant: plant,
                    'Device Type': 'Inverter',
                });
                snList.sort();

                const inverterDetails = await Promise.all(
                    snList.map(async (sn) => {
                        let mpptList: string[] = await this.mappingSheetModel.distinct(
                            'MPPT',
                            {
                                Plant: plant,
                                'Device Type': 'Inverter',
                                sn,
                            },
                        );
                        mpptList = mpptList.filter(Boolean).sort();

                        const mpptDetails = await Promise.all(
                            mpptList.map(async (mppt) => {
                                let strings: string[] = await this.mappingSheetModel.distinct(
                                    'String Configured',
                                    {
                                        Plant: plant,
                                        'Device Type': 'Inverter',
                                        sn,
                                        MPPT: mppt,
                                        'Watt/String': { $gt: '0' },
                                    },
                                );
                                strings = strings.filter(Boolean).sort();
                                return strings.length > 0 ? { mppt, strings } : 0;
                            }),
                        );
                        const validMpptDetails = mpptDetails.filter(Boolean);

                        return validMpptDetails.length > 0 ? { sn, mppts: validMpptDetails } : 0;
                    }),
                );
                const validInverterDetails = inverterDetails.filter(Boolean);

                return validInverterDetails.length > 0 ? { plant, inverters: validInverterDetails } : 0;
            }),
        );
        const validInvertersByPlant = invertersByPlant.filter(Boolean);

        return {
            message: 'Inverter hierarchy fetched successfully',
            inverters: validInvertersByPlant,
            paramMappings: {
                inverter: inverterParamMap,
                mppt: mpptParamSuffixMap,
                pv: pvParamSuffixMap,
            },
        };
    }
    private fillMissingTimeIntervals(
        data: any[],
        startDate: Date,
        endDate: Date,
        resolution: string,
        requestedKpis: string[] = [],
        requestedParams: string[] = [],
        plantName: string,
        sampleLabel: string
    ): any[] {
        if (['week', 'month', 'quarter', 'halfyear', 'year'].includes(resolution)) {
            return data;
        }

        if (data.length === 0) {
            return this.createEmptyIntervals(startDate, endDate, resolution, plantName, requestedKpis, requestedParams, sampleLabel);
        }

        const allTimestamps: Date[] = [];
        let current = new Date(startDate);

        while (current <= endDate) {
            const utcTimestamp = new Date(Date.UTC(
                current.getUTCFullYear(),
                current.getUTCMonth(),
                current.getUTCDate(),
                current.getUTCHours(),
                current.getUTCMinutes(),
                current.getUTCSeconds()
            ));
            allTimestamps.push(utcTimestamp);

            if (resolution === 'day') {
                current.setUTCDate(current.getUTCDate() + 1);
            } else if (resolution === 'hour') {
                current.setUTCHours(current.getUTCHours() + 1);
            } else {
                current.setUTCMinutes(current.getUTCMinutes() + 5);
            }
        }

        const dataMap = new Map();
        data.forEach(item => {
            const timestampKey = new Date(item.timestamp).getTime();
            dataMap.set(timestampKey, item);
        });

        let constantPowerValue = 0;

        const sortedData = [...data].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

        for (let i = sortedData.length - 1; i >= 0; i--) {
            if (sortedData[i].power && sortedData[i].power > 0) {
                constantPowerValue = sortedData[i].power;
                console.log(`🔋 [AGGREGATE] Using constant power value: ${constantPowerValue}`);
                break;
            }
        }
        if (constantPowerValue === 0) {
            for (let i = 0; i < sortedData.length; i++) {
                if (sortedData[i].power && sortedData[i].power > 0) {
                    constantPowerValue = sortedData[i].power;
                    console.log(`🔋 [AGGREGATE] Using first available power value: ${constantPowerValue}`);
                    break;
                }
            }
        }

        const filledData = allTimestamps.map(timestamp => {
            const timestampKey = timestamp.getTime();
            const existingData = dataMap.get(timestampKey);

            if (existingData) {
                return existingData;
            }

            const sampleData = data[0] || {};
            const emptyData: any = {
                timestamp: timestamp.toISOString(),
                label: sampleData?.label || sampleLabel
            };
            const requestedFields = this.getRequestedFields(requestedKpis, requestedParams);
            requestedFields.forEach(field => {
                if (field === 'power' && constantPowerValue > 0) {
                    emptyData[field] = constantPowerValue;
                } else if (requestedParams.includes(field)) {
                    emptyData[field] = 0;
                } else {
                    emptyData[field] = 0;
                }
            });

            return emptyData;
        });

        console.log(`✅ [AGGREGATE] Filled ${filledData.length} data points with constant power: ${constantPowerValue}`);
        return filledData;
    }
    private getRequestedFields(kpis: string[], params: string[]): string[] {
        const requestedFields: string[] = [];

        kpis.forEach(kpi => {
            switch (kpi) {
                case 'POWER':
                    requestedFields.push('power');
                    break;
                case 'PRODUCTION':
                    requestedFields.push('production');
                    break;
                case 'IRRADIANCE':
                    requestedFields.push('irradiance');
                    break;
                case 'SPECIFIC YIELD':
                    requestedFields.push('specific_yield');
                    break;
                case 'DEVIATION':
                    requestedFields.push('deviation');
                    break;
                case 'PERFORMANCE RATIO':
                    requestedFields.push('performance_ratio');
                    break;
                case 'DEVIATION SY':
                    requestedFields.push('Deviation_SY');
                    break;
                case 'THEORETICAL YIELD':
                    requestedFields.push('theory_power');
                    break;
                // case 'WAPDA POWER':
                //     requestedFields.push('wapda_power');
                //     break;
            }
        });
        params.forEach(param => {
            requestedFields.push(param);
        });
        return requestedFields;
    }
    private createEmptyIntervals(
        startDate: Date,
        endDate: Date,
        resolution: string,
        plantName: string,
        requestedKpis: string[] = [],
        requestedParams: string[] = [],
        sampleLabel: string
    ): any[] {
        const emptyData: any[] = [];
        let current = new Date(startDate);

        const requestedFields = this.getRequestedFields(requestedKpis, requestedParams);

        while (current <= endDate) {
            const utcTimestamp = new Date(Date.UTC(
                current.getUTCFullYear(),
                current.getUTCMonth(),
                current.getUTCDate(),
                current.getUTCHours(),
                current.getUTCMinutes(),
                current.getUTCSeconds()
            ));

            const emptyPoint: any = {
                timestamp: utcTimestamp.toISOString(),
                label: sampleLabel
            };

            requestedFields.forEach(field => {
                if (requestedParams.includes(field)) {
                    emptyPoint[field] = 0;
                } else {
                    emptyPoint[field] = 0;
                }
            });

            emptyData.push(emptyPoint);

            if (resolution === 'day') {
                current.setUTCDate(current.getUTCDate() + 1);
            } else if (resolution === 'hour') {
                current.setUTCHours(current.getUTCHours() + 1);
            } else {
                current.setUTCMinutes(current.getUTCMinutes() + 5);
            }
        }

        return emptyData;
    }
    private generateLabel(plantName: string, level: string, inverterId?: string, mpptId?: string, pvId?: string): string {
        let label = plantName;

        if (level === 'INVERTER' && inverterId) {
            label += `_${inverterId}`;
        } else if (level === 'MPPT' && inverterId && mpptId) {
            label += `_${inverterId}_${mpptId}`;
        } else if (level === 'PV' && inverterId && mpptId && pvId) {
            label += `_${inverterId}_${mpptId}_${pvId.toUpperCase()}`;
        }

        return label;
    }
    private getPeriodFormat(timestamp: Date, resolution: string): string {
        const date = new Date(timestamp);

        switch (resolution) {
            case 'week':
                const weekNumber = this.getWeekNumber(date);
                // For ISO weeks, we need to get the ISO week year, not the calendar year
                const weekYear = this.getWeekYear(date);
                return `W${weekNumber} ${weekYear}`;

            case 'month':
                const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                return `${monthNames[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
            case 'quarter':
                const quarter = Math.floor(date.getUTCMonth() / 3) + 1;
                return `Q${quarter} ${date.getUTCFullYear()}`;
            case 'halfyear':
                const half = date.getUTCMonth() < 6 ? 1 : 2;
                return `H${half} ${date.getUTCFullYear()}`;
            case 'year':
                return date.getUTCFullYear().toString();
            default:
                return timestamp.toISOString();
        }
    }

    private getWeekYear(date: Date): number {
        console.log(date)
        // Get ISO week year (might be different from calendar year)
        const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
        const weekNum = this.getWeekNumber(d);

        // If week number is 1 and month is December, it belongs to next year
        if (weekNum === 1 && d.getUTCMonth() === 11) {
            return d.getUTCFullYear() + 1;
        }

        // If week number is 52 or 53 and month is January, it belongs to previous year
        if ((weekNum === 52 || weekNum === 53) && d.getUTCMonth() === 0) {
            return d.getUTCFullYear() - 1;
        }

        return d.getUTCFullYear();
    }

    private getWeekNumber(date: Date): number {
        const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

        // Set to nearest Thursday: current date + 4 - current day number
        // Make Sunday's day number 7
        d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));

        // Get first day of year
        const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));

        // Calculate week number
        return Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    }
    private async calculateBaseline(params: BaselineCalculationParams): Promise<BaselineResult> {
        const { plantName, startDate, endDate, level, deviceId } = params;

        try {
            console.log(`\n🔍 ========== BASELINE CALCULATION START ==========`);
            console.log(`📍 Plant: ${plantName}`);
            console.log(`📍 Level: ${level}`);
            console.log(`📍 Device ID: ${deviceId || 'ALL'}`);
            console.log(`📍 Date Range: ${startDate.toISOString()} to ${endDate.toISOString()}`);

            // Get database connection for the plant
            const dbName = plantName.trim().replace(/[-\s]+/g, '_');
            console.log(`🔌 Connecting to database: ${dbName}`);
            const connection = await this.dynamicMongoose.getConnection(dbName);

            // Use DY_AL_HIS_ANALYSIS collection for day-level data
            const collectionName = 'DY_AL_HIS_ANALYSIS';
            const analysisModel = getDynamicModel<AnalysisChartData>(
                connection,
                AnalysisChartData.name,
                AnalysisChartDataSchema,
                collectionName,
            );

            // Calculate number of days for specific yield formula
            const noOfDays = Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
            console.log(`📅 Number of days in range: ${noOfDays}`);

            let pipeline: any[] = [];

            // Base match stage for all levels
            const matchStage: any = {
                $match: {
                    Plant: plantName,
                    timestamp: { $gte: startDate, $lte: endDate }
                }
            };
            pipeline.push(matchStage);

            // First, let's count total documents
            const totalDocsCount = await analysisModel.countDocuments({
                Plant: plantName,
                timestamp: { $gte: startDate, $lte: endDate }
            });
            console.log(`📊 Total documents found: ${totalDocsCount}`);

            // Level-specific aggregation pipelines
            if (level === 'PLANT') {
                console.log(`🌱 Processing PLANT level baseline...`);

                pipeline.push(
                    {
                        $match: {
                            Plant_capacity: { $gt: 0 }
                        }
                    },
                    {
                        $group: {
                            _id: null,
                            totalProduction: { $sum: "$Plant_P_abd" },
                            capacity: { $first: "$Plant_capacity" }
                        }
                    },
                    {
                        $project: {
                            _id: 0,
                            baseline: {
                                $divide: [
                                    "$totalProduction",
                                    { $multiply: ["$capacity", noOfDays] }
                                ]
                            },
                            deviceCount: { $literal: 1 }
                        }
                    }
                );
            }
            else if (level === 'INVERTER') {
                console.log(`🔌 Processing INVERTER level baseline...`);

                // First, let's see all unique inverter IDs in the data
                const allInverters = await analysisModel.aggregate([
                    { $match: { Plant: plantName, timestamp: { $gte: startDate, $lte: endDate } } },
                    { $unwind: "$sns" },
                    { $group: { _id: "$sns.snid" } }
                ]).exec();

                console.log(`📋 All inverters found in data:`, allInverters.map(i => i._id).join(', '));
                console.log(`📋 Total unique inverters: ${allInverters.length}`);

                if (deviceId) {
                    console.log(`🎯 Filtering for specific inverter: ${deviceId}`);
                }

                pipeline.push(
                    { $unwind: "$sns" },
                    ...(deviceId ? [{ $match: { "sns.snid": deviceId } }] : []),
                    {
                        $match: {
                            "sns.Inverter_capacity": { $gt: 0 }
                        }
                    },
                    {
                        $group: {
                            _id: "$sns.snid",  // Group by inverter
                            totalProduction: { $sum: "$sns.Inverter_P_abd" },  // SUM production over all days
                            capacity: { $first: "$sns.Inverter_capacity" }  // Capacity (same for all days)
                        }
                    },
                    {
                        $project: {
                            _id: 1,
                            specificYield: {
                                $divide: [
                                    "$totalProduction",
                                    { $multiply: ["$capacity", noOfDays] }  // capacity × number of days
                                ]
                            }
                        }
                    },
                    {
                        $group: {
                            _id: null,
                            baseline: { $avg: "$specificYield" },  // Average across all inverters
                            deviceCount: { $sum: 1 }
                        }
                    },
                    {
                        $project: {
                            _id: 0,
                            baseline: { $ifNull: ["$baseline", 0] },
                            deviceCount: 1
                        }
                    }
                );

                // Add a stage to log intermediate results
                pipeline.push({
                    $addFields: {
                        logMessage: {
                            $concat: [
                                "✅ Processed ",
                                { $toString: "$deviceCount" },
                                " unique inverters"
                            ]
                        }
                    }
                });
            }
            else if (level === 'MPPT') {
                console.log(`🔋 Processing MPPT level baseline...`);

                if (deviceId) {
                    console.log(`🎯 Filtering for specific MPPT: ${deviceId}`);
                }

                pipeline.push(
                    { $unwind: "$sns" },
                    { $unwind: "$sns.mppts" },

                    // Filter for specific MPPT if deviceId provided (format: "inverterId_mpptId")
                    ...(deviceId ? [{
                        $match: {
                            $expr: {
                                $eq: [
                                    { $concat: ["$sns.snid", "_", "$sns.mppts.mpptId"] },
                                    deviceId
                                ]
                            }
                        }
                    }] : []),

                    {
                        $match: {
                            "sns.mppts.mppt_Capacity": { $gt: 0 }
                        }
                    },
                    {
                        $group: {
                            _id: {
                                inverterId: "$sns.snid",
                                mpptId: "$sns.mppts.mpptId"
                            },
                            totalProduction: { $sum: "$sns.mppts.mppt_P_abd" },  // SUM over all days
                            capacity: { $first: "$sns.mppts.mppt_Capacity" }
                        }
                    },
                    {
                        $project: {
                            _id: 1,
                            specificYield: {
                                $divide: [
                                    "$totalProduction",
                                    { $multiply: ["$capacity", noOfDays] }
                                ]
                            }
                        }
                    },
                    {
                        $group: {
                            _id: null,
                            baseline: { $avg: "$specificYield" },  // Average across all MPPTs
                            deviceCount: { $sum: 1 }
                        }
                    },
                    {
                        $project: {
                            _id: 0,
                            baseline: { $ifNull: ["$baseline", 0] },
                            deviceCount: 1
                        }
                    }
                );
            }
            else if (level === 'PV') {
                console.log(`☀️ Processing PV level baseline...`);

                if (deviceId) {
                    console.log(`🎯 Filtering for specific PV: ${deviceId}`);
                }

                pipeline.push(
                    { $unwind: "$sns" },
                    { $unwind: "$sns.mppts" },
                    { $unwind: "$sns.mppts.pvs" },

                    // Filter for specific PV if deviceId provided (format: "inverterId_mpptId_pvId")
                    ...(deviceId ? [{
                        $match: {
                            $expr: {
                                $eq: [
                                    {
                                        $concat: [
                                            "$sns.snid",
                                            "_",
                                            "$sns.mppts.mpptId",
                                            "_",
                                            "$sns.mppts.pvs.pvId"
                                        ]
                                    },
                                    deviceId
                                ]
                            }
                        }
                    }] : []),

                    {
                        $match: {
                            "sns.mppts.pvs.pv_Capacity": { $gt: 0 }
                        }
                    },
                    {
                        $group: {
                            _id: {
                                inverterId: "$sns.snid",
                                mpptId: "$sns.mppts.mpptId",
                                pvId: "$sns.mppts.pvs.pvId"
                            },
                            totalProduction: { $sum: "$sns.mppts.pvs.pv_P_abd" },  // SUM over all days
                            capacity: { $first: "$sns.mppts.pvs.pv_Capacity" }
                        }
                    },
                    {
                        $project: {
                            _id: 1,
                            specificYield: {
                                $divide: [
                                    "$totalProduction",
                                    { $multiply: ["$capacity", noOfDays] }
                                ]
                            }
                        }
                    },
                    {
                        $group: {
                            _id: null,
                            baseline: { $avg: "$specificYield" },  // Average across all PVs
                            deviceCount: { $sum: 1 }
                        }
                    },
                    {
                        $project: {
                            _id: 0,
                            baseline: { $ifNull: ["$baseline", 0] },
                            deviceCount: 1
                        }
                    }
                );
            }

            console.log(`⚙️ Executing aggregation pipeline with ${pipeline.length} stages...`);

            // Execute aggregation
            const result = await analysisModel.aggregate(pipeline).allowDiskUse(true).exec();

            console.log(`📊 Aggregation result:`, JSON.stringify(result, null, 2));

            if (!result || result.length === 0) {
                console.log(`⚠️ No baseline data found for ${plantName} at ${level} level`);
                return { baseline: 0, deviceCount: 0, level, plantName };
            }

            const baseline = result[0]?.baseline || 0;
            const deviceCount = result[0]?.deviceCount || 0;

            console.log(`✅ Baseline calculated for ${plantName} at ${level} level:`, {
                baseline,
                deviceCount,
                ...(deviceId && { specificDevice: deviceId })
            });

            console.log(`🔍 ========== BASELINE CALCULATION END ==========\n`);

            return {
                baseline,
                deviceCount,
                level,
                plantName
            };

        } catch (error) {
            console.error(`❌ Error calculating baseline for ${plantName}:`, error);
            console.error(`🔍 Stack trace:`, error.stack);
            return {
                baseline: 0,
                deviceCount: 0,
                level,
                plantName
            };
        }
    }
    private aggregateDataInMemory(data: any[], resolution: string, noOfDays: number, baselineMap?: Map<string, number>): any[] {
        if (data.length === 0) return [];

        // 1. First sort the input data by timestamp (oldest to newest)
        const sortedData = [...data].sort((a, b) => {
            return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
        });

        const periodMap = new Map();

        // 2. Process the sorted data
        sortedData.forEach(item => {
            const period = this.getPeriodFormat(new Date(item.timestamp), resolution);
            if (!periodMap.has(period)) {
                periodMap.set(period, {
                    timestamp: period,
                    Plant: item.Plant,
                    Plant_capacity: item.Plant_capacity || 0,
                    Plant_P_abd: 0,
                    radiation_intensity: 0,
                    specific_yield_PL: 0,
                    Deviation_PL: 0,
                    PR_PL: 0,
                    theory_power: 0,
                   // wapda_power: 0,
                    daysInPeriod: 0,
                    sns: new Map()
                });
            }
            const periodData = periodMap.get(period);
            periodData.Plant_P_abd += item.Plant_P_abd || 0;
            periodData.theory_power += item.theory_power || 0;
           // periodData.wapda_power += item.wapda_power || 0;
            periodData.radiation_intensity += item.radiation_intensity || 0;
            periodData.daysInPeriod++;

            // Process SN/Inverter data
            if (item.sns && Array.isArray(item.sns)) {
                item.sns.forEach((sn: any) => {
                    if (!sn || !sn.snid) return;

                    if (!periodData.sns.has(sn.snid)) {
                        periodData.sns.set(sn.snid, {
                            snid: sn.snid,
                            Inverter_capacity: sn.Inverter_capacity || 0,
                            Inverter_P_abd: 0,
                            // Add all inverter metric fields
                            PR_SN: 0,
                            Deviation_SN: 0,
                            specific_yield_SN: 0,
                            Deviation_SY_SN: 0,
                            mppts: new Map()
                        });
                    }

                    const snData: any = periodData.sns.get(sn.snid);
                    snData.Inverter_P_abd += sn.Inverter_P_abd || 0;

                    // Process MPPT data
                    if (sn.mppts && Array.isArray(sn.mppts)) {
                        sn.mppts.forEach((mppt: any) => {
                            if (!mppt || !mppt.mpptId) return;

                            if (!snData.mppts.has(mppt.mpptId)) {
                                snData.mppts.set(mppt.mpptId, {
                                    mpptId: mppt.mpptId,
                                    mppt_Capacity: mppt.mppt_Capacity || 0,
                                    mppt_P_abd: 0,
                                    // Add all MPPT metric fields
                                    PR_MPPT: 0,
                                    Deviation_MPPT: 0,
                                    specific_yield_MPPT: 0,
                                    Deviation_SY_MPPT: 0,
                                    pvs: new Map()
                                });
                            }

                            const mpptData: any = snData.mppts.get(mppt.mpptId);
                            mpptData.mppt_P_abd += mppt.mppt_P_abd || 0;

                            // Process PV data
                            if (mppt.pvs && Array.isArray(mppt.pvs)) {
                                mppt.pvs.forEach((pv: any) => {
                                    if (!pv || !pv.pvId) return;

                                    if (!mpptData.pvs.has(pv.pvId)) {
                                        mpptData.pvs.set(pv.pvId, {
                                            pvId: pv.pvId,
                                            pv_Capacity: pv.pv_Capacity || 0,
                                            pv_P_abd: 0,
                                            // Add all PV metric fields
                                            PR_PV: 0,
                                            Deviation_PV: 0,
                                            specific_yield_PV: 0,
                                            //Deviation_SY_PV: 0  
                                            Deviation_SY_PV_inverter: 0
                                        });
                                    }

                                    const pvData: any = mpptData.pvs.get(pv.pvId);
                                    pvData.pv_P_abd += pv.pv_P_abd || 0;
                                });
                            }
                        });
                    }
                });
            }
        });

        // 3. Calculate metrics for each period
        const result = Array.from(periodMap.values()).map(periodData => {
            const rad = periodData.radiation_intensity || 1;
            const daysInPeriod = periodData.daysInPeriod;

            // Plant level calculations
            if (periodData.Plant_capacity > 0) {
                periodData.PR_PL = periodData.Plant_P_abd / (periodData.Plant_capacity * rad);
                periodData.Deviation_PL = periodData.PR_PL - 1;

                if (daysInPeriod > 0) {
                    const calculatedRatedCapacity = periodData.Plant_capacity * daysInPeriod;
                    periodData.specific_yield_PL = periodData.Plant_P_abd / calculatedRatedCapacity;

                    const plantBaseline = baselineMap?.get('PLANT') || 0;
                    if (plantBaseline !== 0) {
                        periodData.Deviation_SY_PL = (periodData.specific_yield_PL - plantBaseline) / plantBaseline;
                    }
                }
            }

            // SN/Inverter level calculations
            periodData.sns = Array.from(periodData.sns.values()).map((snData: any) => {
                const invCap = snData.Inverter_capacity;

                if (invCap > 0) {
                    snData.PR_SN = snData.Inverter_P_abd / (invCap * rad);
                    snData.Deviation_SN = snData.PR_SN - 1;

                    if (daysInPeriod > 0) {
                        const calculatedRatedCapacity = invCap * daysInPeriod;
                        snData.specific_yield_SN = snData.Inverter_P_abd / calculatedRatedCapacity;

                        const snBaseline = baselineMap?.get(`INVERTER_${snData.snid}`) ||
                            baselineMap?.get('INVERTER') || 0;

                        console.log(`Calculating Deviation_SY for SN ${snData.snid} with specific_yield_SN: ${snData.specific_yield_SN} and baseline: ${snBaseline}`);

                        if (snBaseline !== 0) {
                            snData.Deviation_SY_SN = (snData.specific_yield_SN - snBaseline) / snBaseline;
                        }
                    }
                }

                // MPPT level calculations
                snData.mppts = Array.from(snData.mppts.values()).map((mpptData: any) => {
                    const mpptCap = mpptData.mppt_Capacity;

                    if (mpptCap > 0) {
                        mpptData.PR_MPPT = mpptData.mppt_P_abd / (mpptCap * rad);
                        mpptData.Deviation_MPPT = mpptData.PR_MPPT - 1;

                        if (daysInPeriod > 0) {
                            const calculatedRatedCapacity = mpptCap * daysInPeriod;
                            mpptData.specific_yield_MPPT = mpptData.mppt_P_abd / calculatedRatedCapacity;

                            const mpptKey = `${snData.snid}_${mpptData.mpptId}`;
                            const mpptBaseline = baselineMap?.get(`MPPT_${mpptKey}`) ||
                                baselineMap?.get('MPPT') || 0;

                            console.log(`Calculating Deviation_SY for MPPT ${mpptKey} with specific_yield_MPPT: ${mpptData.specific_yield_MPPT} and baseline: ${mpptBaseline}`);

                            if (mpptBaseline !== 0) {
                                mpptData.Deviation_SY_MPPT = (mpptData.specific_yield_MPPT - mpptBaseline) / mpptBaseline;
                            }
                        }
                    }

                    // PV level calculations
                    mpptData.pvs = Array.from(mpptData.pvs.values()).map((pvData: any) => {
                        const pvCap = pvData.pv_Capacity;

                        if (pvCap > 0) {
                            pvData.PR_PV = pvData.pv_P_abd / (pvCap * rad);
                            pvData.Deviation_PV = pvData.PR_PV - 1;

                            if (daysInPeriod > 0) {
                                const calculatedRatedCapacity = pvCap * daysInPeriod;
                                pvData.specific_yield_PV = pvData.pv_P_abd / calculatedRatedCapacity;

                                const pvKey = `${snData.snid}_${mpptData.mpptId}_${pvData.pvId}`;
                                const pvBaseline = baselineMap?.get(`PV_${pvKey}`) ||
                                    baselineMap?.get('PV') || 0;

                                console.log(`Calculating Deviation_SY for PV ${pvKey} with specific_yield_PV: ${pvData.specific_yield_PV} and baseline: ${pvBaseline}`);

                                if (pvBaseline !== 0) {
                                    pvData.Deviation_SY_PV_inverter = (pvData.specific_yield_PV - pvBaseline) / pvBaseline;
                                }
                            }
                        }

                        return pvData;
                    });

                    return mpptData;
                });

                return snData;
            });

            // Clean up temporary fields
            delete periodData.daysInPeriod;

            return periodData;
        });

        return result;
    }
    async analysisChart(dto: AnalysisChartDto) {
        const { startDate, endDate, resolution, kpitoggle, primary = [], secondary = [], timezone = "Asia/Karachi" } = dto;

        const getCollectionName = (resolution: string, kpiToggle: boolean): string => {
            if (['week', 'month', 'quarter', 'halfyear', 'year'].includes(resolution)) {
                return 'DY_AL_HIS_ANALYSIS';
            }
            if (resolution === 'day') {
                return 'DY_AL_HIS_ANALYSIS';
            } else if (resolution === 'hour') {
                return 'HR_AL_HIS_ANALYSIS';
            } else {
                return 'FM_AL_HIS_ANALYSIS';
            }
        };

        const plantDeviceMap = new Map<string, Set<string>>();
        const deviceLevelMap = new Map<string, 'INVERTER' | 'MPPT' | 'PV'>();
        [...primary, ...secondary].forEach(config => {
            config.plants.forEach(plantConfig => {
                const plantName = plantConfig.plant[0];
                if (!plantDeviceMap.has(plantName)) {
                    plantDeviceMap.set(plantName, new Set());
                }
                plantConfig.ids?.forEach(id => {
                    if (id && id !== '') {
                        plantDeviceMap.get(plantName)!.add(id);
                        if (id.includes('_MPPT') && id.includes('_PV')) {
                            deviceLevelMap.set(id, 'PV');
                        } else if (id.includes('_MPPT')) {
                            deviceLevelMap.set(id, 'MPPT');
                        } else {
                            deviceLevelMap.set(id, 'INVERTER');
                        }
                    }
                });
            });
        });

        const allPlants = Array.from(plantDeviceMap.keys());

        if (allPlants.length === 0) {
            return {
                success: true,
                message: 'No plants found in request',
                data: {
                    primary: [],
                    secondary: []
                }
            };
        }

        try {
            const connectionMap = new Map<string, any>();
            const failedConnections: { plantName: string; error: string }[] = [];

            await Promise.all(allPlants.map(async (plantName) => {
                try {
                    const dbName = plantName.trim().replace(/[-\s]+/g, '_');
                    const connection = await this.dynamicMongoose.getConnection(dbName);
                    connectionMap.set(plantName, connection);
                } catch (error: any) {
                    failedConnections.push({ plantName, error: error.message });
                }
            }));

            if (connectionMap.size === 0) {
                return {
                    success: true,
                    message: `All connections failed: ${failedConnections.map(f => f.plantName).join(', ')}`,
                    data: {
                        primary: [],
                        secondary: []
                    }
                };
            }

            console.log(`startDate`, startDate, `endDate`, endDate);
            let start;
            let end;
            if (kpitoggle) {
                console.log('🔄 KPI toggle is TRUE - setting date range to today');
                const today = new Date();
                start = new Date(today);
                start.setHours(0, 0, 0, 0);
                end = new Date();
                end.setUTCHours(23, 59, 59, 0);
                console.log(`📅 KPI Date range - Start: ${start}, End: ${end}`);
            } else {
                start = new Date(startDate);
                console.log(`start`, start);
                end = new Date(endDate);
                end.setUTCHours(23, 59, 59, 0);
            }
            console.log(`end`, end);
            const noOfDays = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
            console.log(noOfDays);

            // ============ Calculate baselines for all plants and levels ============
            console.log('📊 Starting baseline calculations...');
            const baselineMap = new Map<string, Map<string, number>>(); // plantName -> Map<level, baseline>

            // Collect all unique baseline calculations needed
            const baselinePromises: Promise<void>[] = [];

            for (const plantName of allPlants) {
                // Initialize plant baseline map
                if (!baselineMap.has(plantName)) {
                    baselineMap.set(plantName, new Map<string, number>());
                }
                const plantBaselines = baselineMap.get(plantName)!;

                // Check if we need plant level baseline
                const needsPlantLevel = [...primary, ...secondary].some(config =>
                    config.plants.some(p =>
                        p.plant[0] === plantName &&
                        (!p.ids || p.ids.length === 0 || p.ids.every(id => !id))
                    )
                );

                if (needsPlantLevel) {
                    console.log(`📊 Queuing PLANT baseline for ${plantName}`);
                    baselinePromises.push(
                        this.calculateBaseline({
                            plantName,
                            startDate: start,
                            endDate: end,
                            level: 'PLANT'
                        }).then(result => {
                            plantBaselines.set('PLANT', result.baseline);
                            console.log(`✅ PLANT baseline for ${plantName}: ${result.baseline} (from ${result.deviceCount} records)`);
                        })
                    );
                }

                // ============ ALWAYS QUEUE ALL INVERTERS BASELINE ============
                console.log(`📊 Queuing ALL INVERTERS baseline for ${plantName}`);
                baselinePromises.push(
                    this.calculateBaseline({
                        plantName,
                        startDate: start,
                        endDate: end,
                        level: 'INVERTER'
                        // No deviceId - calculates across ALL inverters
                    }).then(result => {
                        plantBaselines.set('INVERTER', result.baseline);
                        console.log(`✅ ALL INVERTERS baseline for ${plantName}: ${result.baseline} (from ${result.deviceCount} inverters)`);
                    })
                );

                // ============ ALWAYS QUEUE ALL MPPTS BASELINE ============
                console.log(`📊 Queuing ALL MPPTS baseline for ${plantName}`);
                baselinePromises.push(
                    this.calculateBaseline({
                        plantName,
                        startDate: start,
                        endDate: end,
                        level: 'MPPT'
                        // No deviceId - calculates across ALL MPPTs
                    }).then(result => {
                        plantBaselines.set('MPPT', result.baseline);
                        console.log(`✅ ALL MPPTS baseline for ${plantName}: ${result.baseline} (from ${result.deviceCount} MPPTs)`);
                    })
                );

                // ============ ALWAYS QUEUE ALL PVS BASELINE ============
                console.log(`📊 Queuing ALL PVS baseline for ${plantName}`);
                baselinePromises.push(
                    this.calculateBaseline({
                        plantName,
                        startDate: start,
                        endDate: end,
                        level: 'PV'
                        // No deviceId - calculates across ALL PVs
                    }).then(result => {
                        plantBaselines.set('PV', result.baseline);
                        console.log(`✅ ALL PVS baseline for ${plantName}: ${result.baseline} (from ${result.deviceCount} PVs)`);
                    })
                );

                // ============ REMOVED: No more specific device baselines ============
                // The loop for specific device baselines has been completely removed
                // Now we ONLY use overall averages for each level
            }

            // Wait for all baseline calculations to complete
            console.log(`⏳ Waiting for ${baselinePromises.length} baseline calculations...`);
            await Promise.all(baselinePromises);
            console.log('✅ All baseline calculations complete');

            // Log the complete baseline map for debugging
            console.log('📊 Baseline Map Summary:');
            baselineMap.forEach((plantBaselines, plantName) => {
                console.log(`  🌱 ${plantName}:`, Object.fromEntries(plantBaselines));
            });
            // ============ END of baseline calculation ============

            const dataFetchPromises = Array.from(connectionMap.entries()).map(async ([plantName, connection]) => {
                try {
                    const collectionName = getCollectionName(resolution, kpitoggle);
                    const modelKey = `${AnalysisChartData.name}-${collectionName}`;
                    if (connection.models[modelKey]) {
                        delete connection.models[modelKey];
                    }

                    const analysisModel = getDynamicModel<AnalysisChartData>(
                        connection,
                        AnalysisChartData.name,
                        AnalysisChartDataSchema,
                        collectionName,
                    );

                    const requestedDeviceIds = Array.from(plantDeviceMap.get(plantName) || []);
                    const isPlantLevelQuery = requestedDeviceIds.length === 0 ||
                        requestedDeviceIds.every(id => !id || id.trim() === '');

                    const hasDeviceQueries = !isPlantLevelQuery;

                    console.log(`🌱 Plant: ${plantName}, Plant Level Query: ${isPlantLevelQuery}, Device Queries: ${hasDeviceQueries}`);

                    const baseQuery: any = {
                        Plant: plantName,
                        timestamp: { $gte: start, $lte: end }
                    };

                    if (hasDeviceQueries && requestedDeviceIds.length > 0) {
                        const validDeviceIds = requestedDeviceIds.filter(id => id && id.trim() !== '');
                        if (validDeviceIds.length > 0) {
                            const inverterIdsForQuery = Array.from(new Set(
                                validDeviceIds.map(deviceId => {
                                    if (deviceId.includes('_MPPT')) {
                                        const inverterId = deviceId.split('_MPPT')[0];
                                        return inverterId;
                                    }
                                    return deviceId;
                                })
                            ));

                            if (inverterIdsForQuery.length > 0) {
                                baseQuery['sns.snid'] = { $in: inverterIdsForQuery };
                                console.log(`🔍 Device query for inverters: ${inverterIdsForQuery.join(', ')}`);
                            }
                        }
                    }

                    const selectFields: any = {
                        timestamp: 1,
                        Plant: 1,
                        radiation_intensity: 1,
                        Plant_capacity: 1,
                        Plant_P_abd: 1,
                        specific_yield_PL: 1,
                        Deviation_PL: 1,
                        PR_PL: 1,
                        theory_power: 1,
                        //wapda_power: 1,
                    };

                    if (hasDeviceQueries) {
                        selectFields.sns = 1;
                        console.log(`📋 Including device data (sns) in query`);
                    }

                    console.log(`🗄️ Executing query for plant: ${plantName}`);
                    let analysisData = await analysisModel
                        .find(baseQuery)
                        .select(selectFields)
                        .sort({ timestamp: 1 })
                        .lean()
                        .exec();

                    console.log(`📄 Retrieved ${analysisData.length} records for ${plantName}`);

                    // ============ Pass baselineMap to aggregateDataInMemory ============
                    if (['week', 'month', 'quarter', 'halfyear', 'year'].includes(resolution)) {
                        const plantBaselines = baselineMap.get(plantName) || new Map();
                        analysisData = this.aggregateDataInMemory(analysisData, resolution, noOfDays, plantBaselines);
                        console.log(`📊 Aggregated to ${analysisData.length} records for ${resolution}`);
                    }
                    // ============ END of modification ============

                    console.log(analysisData)
                    return {
                        plantName,
                        success: true,
                        analysisData,
                        requestedDeviceIds,
                        isPlantLevelQuery
                    };

                } catch (error: any) {
                    console.error(`❌ Error fetching data for plant ${plantName}:`, error);
                    return {
                        plantName,
                        success: false,
                        error: error.message,
                        analysisData: [],
                        requestedDeviceIds: [],
                        isPlantLevelQuery: false
                    };
                }
            });

            const dataResults = await Promise.allSettled(dataFetchPromises);
            const plantDataMap = new Map<string, any>();

            dataResults.forEach(result => {
                if (result.status === 'fulfilled') {
                    const data = result.value;
                    plantDataMap.set(data.plantName, data);
                }
            });

            // ============ Pass baselineMap to transform functions ============
            const [transformedPrimary, transformedSecondary] = await Promise.all([
                this.transformPrimaryDataOptimized(plantDataMap, primary, deviceLevelMap, start, end, resolution, baselineMap),
                this.transformSecondaryDataOptimized(plantDataMap, secondary, deviceLevelMap, start, end, resolution, baselineMap)
            ]);
            // ============ END of modification ============

            const responseData = {
                primary: transformedPrimary,
                secondary: transformedSecondary
            };

            return {
                success: true,
                message: `Data fetched from ${plantDataMap.size}/${allPlants.length} plants`,
                data: responseData
            };

        } catch (error: any) {
            return {
                success: true,
                message: `Analysis completed with issues: ${error.message}`,
                data: {
                    primary: [],
                    secondary: []
                }
            };
        }
    }
    private async transformPrimaryDataOptimized(
        plantDataMap: Map<string, any>,
        primaryConfig: any[],
        deviceLevelMap: Map<string, 'INVERTER' | 'MPPT' | 'PV'>,
        startDate: Date,
        endDate: Date,
        resolution: string,
        baseline: Map<string, Map<string, number>>
    ): Promise<any[]> {
        const result: any[] = [];

        for (const primaryItem of primaryConfig) {
            const effectiveKpis = (primaryItem.kpi || []).filter(kpi => kpi && kpi.trim() !== '');
            const effectiveParams = (primaryItem.params || []).filter(param => param && param.trim() !== '');


            if (effectiveKpis.length === 0 && effectiveParams.length === 0) {
                console.log(`⏭️ Skipping primary item - no valid KPIs or Params specified`);
                continue;
            }

            const primaryResult = {
                plants: [] as any[]
            };

            const plantPromises = primaryItem.plants.map(async (plantConfig: any) => {
                const plantName = plantConfig.plant[0];
                const deviceIds = plantConfig.ids || [];
                const plantData = plantDataMap.get(plantName);

                if (!plantData?.success) {
                    console.log(`❌ No successful plant data for: ${plantName}`);
                    return 0;
                }

                const isPlantLevelQuery = deviceIds.length === 0 ||
                    deviceIds.includes('') ||
                    deviceIds.every(id => !id || id.trim() === '');

                console.log(`🏭 Processing plant: ${plantName}, Plant Level: ${isPlantLevelQuery}, Device IDs: ${deviceIds.join(', ')}`);

                if (isPlantLevelQuery) {
                    console.log(`📊 Extracting plant level data for: ${plantName}`);
                    const plantLevelData = this.extractPlantLevelKPIData(
                        plantData.analysisData,
                        effectiveKpis,
                        effectiveParams,
                        startDate,
                        endDate,
                        resolution,
                        plantName
                    );

                    console.log(`✅ Plant level data points: ${plantLevelData.length} for ${plantName}`);

                    return {
                        plant: plantName,
                        deviceIds: [],
                        level: 'PLANT',
                        data: plantLevelData
                    };
                } else {
                    console.log(`🔧 Extracting device level data for: ${plantName}, Devices: ${deviceIds.join(', ')}`);
                    const deviceData = await Promise.all(
                        deviceIds.map(deviceId => {
                            if (!deviceId || deviceId.trim() === '') {
                                console.log(`⏭️ Skipping empty device ID for plant: ${plantName}`);
                                return 0;
                            }

                            const level = deviceLevelMap.get(deviceId);
                            console.log(`🆔 Processing device: ${deviceId}, Level: ${level}`);

                            if (level === 'PV') {
                                const [inverterId, mpptId, pvId] = deviceId.split('_');
                                console.log(`🔋 Extracting PV data: ${inverterId}, ${mpptId}, ${pvId}`);
                                const pvData = this.extractPvLevelKPIData(
                                    plantData.analysisData,
                                    inverterId,
                                    mpptId,
                                    pvId,
                                    effectiveKpis,
                                    effectiveParams,
                                    startDate,
                                    endDate,
                                    resolution,
                                    plantName
                                );

                                console.log(`✅ PV data points: ${pvData.length}`);

                                return {
                                    plant: plantName,
                                    deviceIds: [deviceId],
                                    level: 'PV',
                                    data: pvData
                                };
                            } else if (level === 'MPPT') {
                                const [inverterId, mpptId] = deviceId.split('_');
                                console.log(`🔌 Extracting MPPT data: ${inverterId}, ${mpptId}`);
                                const mpptData = this.extractMpptLevelKPIData(
                                    plantData.analysisData,
                                    inverterId,
                                    mpptId,
                                    effectiveKpis,
                                    effectiveParams,
                                    startDate,
                                    endDate,
                                    resolution,
                                    plantName
                                );

                                console.log(`✅ MPPT data points: ${mpptData.length}`);

                                return {
                                    plant: plantName,
                                    deviceIds: [deviceId],
                                    level: 'MPPT',
                                    data: mpptData
                                };
                            } else {
                                console.log(`⚡ Extracting Inverter data: ${deviceId}`);
                                const inverterData = this.extractInverterLevelKPIData(
                                    plantData.analysisData,
                                    deviceId,
                                    effectiveKpis,
                                    effectiveParams,
                                    startDate,
                                    endDate,
                                    resolution,
                                    plantName
                                );

                                console.log(`✅ Inverter data points: ${inverterData.length}`);

                                return {
                                    plant: plantName,
                                    deviceIds: [deviceId],
                                    level: 'INVERTER',
                                    data: inverterData
                                };
                            }
                        })
                    ).then(results => results.filter(Boolean));

                    return deviceData;
                }
            });

            const plantResults = (await Promise.all(plantPromises))
                .flat()
                .filter(Boolean);

            if (plantResults.length > 0) {
                primaryResult.plants.push(...plantResults);
                result.push(primaryResult);
                console.log(`✅ Added primary result with ${plantResults.length} plant entries`);
            } else {
                console.log(`❌ No plant results for primary item`);
            }
        }

        console.log(`🎯 Final primary results: ${result.length} items`);
        return result;
    }
    private async transformSecondaryDataOptimized(
        plantDataMap: Map<string, any>,
        secondaryConfig: any[],
        deviceLevelMap: Map<string, 'INVERTER' | 'MPPT' | 'PV'>,
        startDate: Date,
        endDate: Date,
        resolution: string,
        baseline: Map<string, Map<string, number>>
    ): Promise<any[]> {
        const result: any[] = [];

        for (const secondaryItem of secondaryConfig) {

            const effectiveKpis = (secondaryItem.kpi || []).filter(kpi => kpi && kpi.trim() !== '');
            const effectiveParams = (secondaryItem.params || []).filter(param => param && param.trim() !== '');


            if (effectiveKpis.length === 0 && effectiveParams.length === 0) {
                console.log(`⏭️ Skipping secondary item - no valid KPIs or Params specified`);
                continue;
            }

            const secondaryResult = {
                plants: [] as any[]
            };

            const plantPromises = secondaryItem.plants.map(async (plantConfig: any) => {
                const plantName = plantConfig.plant[0];
                const deviceIds = plantConfig.ids || [];
                const plantData = plantDataMap.get(plantName);

                if (!plantData?.success) {
                    console.log(`❌ No successful plant data for: ${plantName}`);
                    return 0;
                }

                const isPlantLevelQuery = deviceIds.length === 0 ||
                    deviceIds.includes('') ||
                    deviceIds.every(id => !id || id.trim() === '');

                console.log(`🏭 Processing plant: ${plantName}, Plant Level: ${isPlantLevelQuery}, Device IDs: ${deviceIds.join(', ')}`);

                if (isPlantLevelQuery) {
                    console.log(`📊 Extracting plant level data for: ${plantName}`);
                    const plantLevelData = this.extractPlantLevelKPIData(
                        plantData.analysisData,
                        effectiveKpis,
                        effectiveParams,
                        startDate,
                        endDate,
                        resolution,
                        plantName
                    );

                    console.log(`✅ Plant level data points: ${plantLevelData.length} for ${plantName}`);

                    return {
                        plant: plantName,
                        deviceIds: [],
                        level: 'PLANT',
                        data: plantLevelData
                    };
                } else {
                    console.log(`🔧 Extracting device level data for: ${plantName}, Devices: ${deviceIds.join(', ')}`);
                    const deviceData = await Promise.all(
                        deviceIds.map(deviceId => {
                            if (!deviceId || deviceId.trim() === '') {
                                console.log(`⏭️ Skipping empty device ID for plant: ${plantName}`);
                                return 0;
                            }

                            const level = deviceLevelMap.get(deviceId);
                            console.log(`🆔 Processing device: ${deviceId}, Level: ${level}`);

                            if (level === 'PV') {
                                const [inverterId, mpptId, pvId] = deviceId.split('_');
                                console.log(`🔋 Extracting PV data: ${inverterId}, ${mpptId}, ${pvId}`);
                                const pvData = this.extractPvLevelKPIData(
                                    plantData.analysisData,
                                    inverterId,
                                    mpptId,
                                    pvId,
                                    effectiveKpis,
                                    effectiveParams,
                                    startDate,
                                    endDate,
                                    resolution,
                                    plantName
                                );

                                console.log(`✅ PV data points: ${pvData.length}`);

                                return {
                                    plant: plantName,
                                    deviceIds: [deviceId],
                                    level: 'PV',
                                    data: pvData
                                };
                            } else if (level === 'MPPT') {
                                const [inverterId, mpptId] = deviceId.split('_');
                                console.log(`🔌 Extracting MPPT data: ${inverterId}, ${mpptId}`);
                                const mpptData = this.extractMpptLevelKPIData(
                                    plantData.analysisData,
                                    inverterId,
                                    mpptId,
                                    effectiveKpis,
                                    effectiveParams,
                                    startDate,
                                    endDate,
                                    resolution,
                                    plantName
                                );

                                console.log(`✅ MPPT data points: ${mpptData.length}`);

                                return {
                                    plant: plantName,
                                    deviceIds: [deviceId],
                                    level: 'MPPT',
                                    data: mpptData
                                };
                            } else {
                                console.log(`⚡ Extracting Inverter data: ${deviceId}`);
                                const inverterData = this.extractInverterLevelKPIData(
                                    plantData.analysisData,
                                    deviceId,
                                    effectiveKpis,
                                    effectiveParams,
                                    startDate,
                                    endDate,
                                    resolution,
                                    plantName
                                );

                                console.log(`✅ Inverter data points: ${inverterData.length}`);

                                return {
                                    plant: plantName,
                                    deviceIds: [deviceId],
                                    level: 'INVERTER',
                                    data: inverterData
                                };
                            }
                        })
                    ).then(results => results.filter(Boolean));

                    return deviceData;
                }
            });

            const plantResults = (await Promise.all(plantPromises))
                .flat()
                .filter(Boolean);


            if (plantResults.length > 0) {
                secondaryResult.plants.push(...plantResults);
                result.push(secondaryResult);
                console.log(`✅ Added secondary result with ${plantResults.length} plant entries`);
            } else {
                console.log(`❌ No plant results for secondary item`);
            }
        }

        console.log(`🎯 Final secondary results: ${result.length} items`);
        return result;
    }
    private extractPlantLevelKPIData(
        analysisData: any[],
        kpis: string[],
        params: string[],
        startDate: Date,
        endDate: Date,
        resolution: string,
        plantName: string
    ): any[] {
        const rawData = analysisData.map(analysisItem => {
            const kpiData: any = {
                timestamp: analysisItem.timestamp,
                label: this.generateLabel(analysisItem.Plant, 'PLANT'),
            };


            kpis.forEach(kpi => {
                switch (kpi) {
                    case 'POWER':
                        kpiData.power = analysisItem.Plant_capacity || 0;
                        break;
                    case 'PRODUCTION':
                        kpiData.production = analysisItem.Plant_P_abd || 0;
                        break;
                    case 'IRRADIANCE':
                        kpiData.irradiance = analysisItem.radiation_intensity || 0;
                        break;
                    case 'SPECIFIC YIELD':
                        kpiData.specific_yield = analysisItem.specific_yield_PL || 0;
                        break;
                    case 'DEVIATION':
                        kpiData.deviation = analysisItem.Deviation_PL || 0;
                        break;
                    case 'PERFORMANCE RATIO':
                        kpiData.performance_ratio = analysisItem.PR_PL || 0;
                        break;
                    case 'THEORETICAL YIELD':
                        kpiData.theory_power = analysisItem.theory_power || 0;
                        break;
                    // case 'WAPDA POWER':
                    //     const wapdaValue = analysisItem.wapda_power || 0;
                    //     switch (resolution) {
                    //         case '5min':
                    //             kpiData.wapda_power = wapdaValue * -1 / 1000;
                    //             break;
                    //         default:
                    //             kpiData.wapda_power = wapdaValue;
                    //     }
                }
            });

            //params.forEach(param => {
            //    switch (param) {
            //        case 'TEMPERATURE':
            //            kpiData.temperature = 0;
            //            break;
            //        case 'ACTIVE POWER (kWh)':
            //        case 'Active Power (kWh)':
            //            kpiData.active_power = analysisItem.Plant_P_abd || 0;
            //            break;
            //        case 'EFFICIENCY %':
            //        case 'Efficiency %':
            //            kpiData.efficiency = analysisItem.PR_PL || 0;
            //            break;
            //    }
            //});

            return kpiData;
        });
        const sampleLabel = plantName
        return this.fillMissingTimeIntervals(rawData, startDate, endDate, resolution, kpis, params, plantName, sampleLabel);
    }
    private extractInverterLevelKPIData(
        analysisData: any[],
        inverterId: string,
        kpis: string[],
        params: string[],
        startDate: Date,
        endDate: Date,
        resolution: string,
        plantName: string
    ): any[] {
        // Debug: Log what we're looking for
        console.log(`🔍 [DEBUG] Looking for inverter: ${inverterId}`);
        console.log(`🔍 [DEBUG] KPIs requested:`, kpis);
        console.log(`🔍 [DEBUG] Params requested:`, params);

        const inverterNewMapp: Record<string, string> = {
            'Grid Phase A Current (A)': 'a_i',
            'Grid Phase B Current (A)': 'b_i',
            'Grid Phase C Current (A)': 'c_i',
            'Grid Phase A Voltage (V)': 'a_u',
            'Grid Phase B Voltage (V)': 'b_u',
            'Grid Phase C Voltage (V)': 'c_u',
            'Grid AB Line Voltage (V)': 'ab_u',
            'Grid BC Line Voltage (V)': 'bc_u',
            'Grid CA Line Voltage (V)': 'ca_u',
            'Device Efficiency (%)': 'efficiency',
            'Device Temperature (°C)': 'temperature',
            'Power Factor': 'power_factor',
            'Active Power (kW)': 'active_power',
            'Reactive Power (kvar)': 'reactive_power',
            'Grid Frequency (Hz)': 'elec_freq',
            'Daily Energy (kWh)': 'day_cap',
            'Total Input Power (kW)': 'mppt_power',
        };

        console.log(`🔍 [DEBUG] Param mapping:`, inverterNewMapp);

        const rawData = analysisData
            .map((analysisItem, index) => {
                console.log(`🔍 [DEBUG] Processing analysis item ${index}, timestamp: ${analysisItem.timestamp}`);

                const inverterData = analysisItem.sns?.find((sn: any) => sn.snid === inverterId);
                if (!inverterData) {
                    console.log(`❌ [DEBUG] Inverter ${inverterId} not found in sns array`);
                    if (analysisItem.sns) {
                        console.log(`🔍 [DEBUG] Available inverters:`, analysisItem.sns.map((sn: any) => sn.snid));
                    }
                    return 0;
                }

                console.log(`✅ [DEBUG] Found inverter data for ${inverterId}`);
                console.log(`🔍 [DEBUG] Inverter data fields:`, Object.keys(inverterData));

                const kpiData: any = {
                    timestamp: analysisItem.timestamp,
                    label: this.generateLabel(analysisItem.Plant, 'INVERTER', inverterId),
                };

                // Process KPIs
                kpis.forEach(kpi => {
                    console.log(`🔍 [DEBUG] Processing KPI: ${kpi}`);
                    switch (kpi) {
                        case 'POWER':
                            kpiData.power = inverterData.Inverter_capacity || 0;
                            console.log(`🔍 [DEBUG] POWER value: ${kpiData.power}`);
                            break;
                        case 'PRODUCTION':
                            kpiData.production = inverterData.Inverter_P_abd || 0;
                            console.log(`🔍 [DEBUG] PRODUCTION value: ${kpiData.production}`);
                            break;
                        case 'IRRADIANCE':
                            kpiData.irradiance = analysisItem.radiation_intensity || 0;
                            console.log(`🔍 [DEBUG] IRRADIANCE value: ${kpiData.irradiance}`);
                            break;
                        case 'SPECIFIC YIELD':
                            kpiData.specific_yield = inverterData.specific_yield_SN || 0;
                            console.log(`🔍 [DEBUG] SPECIFIC YIELD value: ${kpiData.specific_yield}`);
                            break;
                        case 'DEVIATION':
                            kpiData.deviation = inverterData.Deviation_SN || 0;
                            console.log(`🔍 [DEBUG] DEVIATION value: ${kpiData.deviation}`);
                            break;
                        case 'PERFORMANCE RATIO':
                            kpiData.performance_ratio = inverterData.PR_SN || 0;
                            console.log(`🔍 [DEBUG] PERFORMANCE RATIO value: ${kpiData.performance_ratio}`);
                            break;
                        case 'DEVIATION SY':
                            kpiData.Deviation_SY = inverterData.Deviation_SY_SN || 0;
                            console.log(`🔍 [DEBUG] DEVIATION SY value: ${kpiData.Deviation_SY}`);
                            break;
                    }
                });

                // Process Params
                if (params && params.length > 0) {
                    params.forEach(param => {
                        const dbField = inverterNewMapp[param];
                        console.log(`🔍 [DEBUG] Processing param: ${param} -> dbField: ${dbField}`);

                        if (dbField && inverterData[dbField] !== undefined) {
                            kpiData[param] = inverterData[dbField];
                            console.log(`✅ [DEBUG] Found param ${param}: ${kpiData[param]}`);
                        } else {
                            kpiData[param] = 0;
                            console.log(`❌ [DEBUG] Param ${param} not found or undefined`);
                            console.log(`🔍 [DEBUG] Available fields in inverterData:`, Object.keys(inverterData));
                        }
                    });
                }

                console.log(`✅ [DEBUG] Final kpiData:`, kpiData);
                return kpiData;
            })
            .filter(Boolean);

        console.log(`✅ [DEBUG] Raw data count: ${rawData.length}`);

        const sampleLabel = rawData.length > 0 ? rawData[0].label : `${plantName} - ${inverterId}`;
        return this.fillMissingTimeIntervals(rawData, startDate, endDate, resolution, kpis, params, plantName, sampleLabel);
    }
    private extractMpptNumber(mpptId: string): number | null {
        if (!mpptId) return null;

        // Remove "MPPT" prefix and parse number
        const match = mpptId.match(/MPPT(\d+)/i);
        if (match && match[1]) {
            return parseInt(match[1], 10);
        }

        // Try other patterns if needed
        const numberMatch = mpptId.match(/\d+/);
        if (numberMatch) {
            return parseInt(numberMatch[0], 10);
        }

        console.log(`⚠️ [DEBUG-MPPT] Could not extract number from mpptId: ${mpptId}`);
        return null;
    }
    private extractMpptLevelKPIData(
        analysisData: any[],
        inverterId: string,
        mpptId: string,  // e.g., "MPPT1", "MPPT2", etc.
        kpis: string[],
        params: string[],
        startDate: Date,
        endDate: Date,
        resolution: string,
        plantName: string
    ): any[] {
        // Extract MPPT number from mpptId (e.g., "MPPT1" -> 1, "MPPT6" -> 6)
        const mpptNumber = this.extractMpptNumber(mpptId);

        const rawData = analysisData
            .map((analysisItem, index) => {
                const inverterData = analysisItem.sns?.find((sn: any) => sn.snid === inverterId);
                if (!inverterData) return null;

                const mpptData = inverterData.mppts?.find((mppt: any) => mppt.mpptId === mpptId);
                if (!mpptData) return null;

                const kpiData: any = {
                    timestamp: analysisItem.timestamp,
                    label: this.generateLabel(analysisItem.Plant, 'MPPT', inverterId, mpptId),
                };

                // Process KPIs
                kpis.forEach(kpi => {
                    switch (kpi) {
                        case 'POWER':
                            kpiData.power = mpptData.mppt_Capacity || 0;
                            break;
                        case 'PRODUCTION':
                            kpiData.production = mpptData.mppt_P_abd || 0;
                            break;
                        case 'IRRADIANCE':
                            kpiData.irradiance = analysisItem.radiation_intensity || 0;
                            break;
                        case 'SPECIFIC YIELD':
                            kpiData.specific_yield = mpptData.specific_yield_MPPT || 0;
                            break;
                        case 'DEVIATION':
                            kpiData.deviation = mpptData.Deviation_MPPT || 0;
                            break;
                        case 'PERFORMANCE RATIO':
                            kpiData.performance_ratio = mpptData.PR_MPPT || 0;
                            break;
                        case 'DEVIATION SY':
                            kpiData.Deviation_SY = mpptData.Deviation_SY_MPPT || 0;
                            break;
                    }
                });

                // Process Params - Look in inverterData for mppt_x_cap fields
                if (params && params.length > 0) {
                    params.forEach(param => {
                        if (param === 'DC Cumulative Energy (kWh)' && mpptNumber) {
                            // Construct the field name: mppt_1_cap, mppt_2_cap, etc.
                            const capField = `mppt_${mpptNumber}_cap`;
                            console.log(`🔍 [DEBUG-MPPT] Looking for ${capField} in inverterData`);

                            if (inverterData[capField] !== undefined) {
                                kpiData[param] = inverterData[capField];
                                console.log(`✅ [DEBUG-MPPT] Found ${capField}: ${kpiData[param]}`);
                            } else {
                                // Fallback: try mppt_total_cap or other variations
                                if (inverterData.mppt_total_cap !== undefined) {
                                    kpiData[param] = inverterData.mppt_total_cap;
                                    console.log(`⚠️ [DEBUG-MPPT] Using mppt_total_cap as fallback: ${kpiData[param]}`);
                                } else {
                                    kpiData[param] = 0;
                                    console.log(`❌ [DEBUG-MPPT] ${capField} not found in inverterData`);
                                    console.log(`🔍 [DEBUG-MPPT] Available fields in inverterData:`, Object.keys(inverterData));
                                }
                            }
                        } else {
                            kpiData[param] = 0;
                        }
                    });
                }

                return kpiData;
            })
            .filter(Boolean);

        console.log(`✅ [DEBUG-MPPT] Raw data count: ${rawData.length}`);

        const sampleLabel = rawData.length > 0 ? rawData[0].label : `${plantName} - ${inverterId}_${mpptId}`;
        return this.fillMissingTimeIntervals(rawData, startDate, endDate, resolution, kpis, params, plantName, sampleLabel);
    }
    private extractPvLevelKPIData(
        analysisData: any[],
        inverterId: string,
        mpptId: string,
        pvId: string,
        kpis: string[],
        params: string[],
        startDate: Date,
        endDate: Date,
        resolution: string,
        plantName: string
    ): any[] {
        const pvIdLower = pvId.toLowerCase();
        const PvNewMapp: Record<string, string> = {
            'Input Current (A)': 'i',
            'Input Voltage (V)': 'u',
        };
        const rawData = analysisData
            .map((analysisItem, index) => {
                const inverterData = analysisItem.sns?.find((sn: any) => sn.snid === inverterId);
                if (!inverterData) return 0;

                const mpptData = inverterData.mppts?.find((mppt: any) => mppt.mpptId === mpptId);
                if (!mpptData) return 0;

                const pvData = mpptData.pvs?.find((pv: any) => pv.pvId === pvIdLower);
                if (!pvData) return 0;

                const kpiData: any = {
                    timestamp: analysisItem.timestamp,
                    label: this.generateLabel(analysisItem.Plant, 'PV', inverterId, mpptId, pvId),
                    // Remove: Plant, level, inverterId, mpptId, pvId
                };

                // Keep the existing KPI mapping logic...
                kpis.forEach(kpi => {
                    switch (kpi) {
                        case 'POWER':
                            kpiData.power = pvData.pv_Capacity || 0;
                            break;
                        case 'PRODUCTION':
                            kpiData.production = pvData.pv_P_abd || 0;
                            break;
                        case 'IRRADIANCE':
                            kpiData.irradiance = analysisItem.radiation_intensity || 0;
                            break;
                        case 'SPECIFIC YIELD':
                            kpiData.specific_yield = pvData.specific_yield_PV || 0;
                            break;
                        case 'DEVIATION':
                            kpiData.deviation = pvData.Deviation_PV || 0;
                            break;
                        case 'PERFORMANCE RATIO':
                            kpiData.performance_ratio = pvData.PR_PV || 0;
                            break;
                        case 'DEVIATION SY':
                            kpiData.Deviation_SY = pvData.
                                Deviation_SY_PV_inverter || 0;
                            break;
                    }
                });
                // Process Params
                if (params && params.length > 0) {
                    params.forEach(param => {
                        const dbField = PvNewMapp[param];
                        console.log(`🔍 [DEBUG] Processing param: ${param} -> dbField: ${dbField}`);

                        if (dbField && pvData[dbField] !== undefined) {
                            kpiData[param] = pvData[dbField];
                            console.log(`✅ [DEBUG] Found param ${param}: ${kpiData[param]}`);
                        } else {
                            kpiData[param] = 0;
                            console.log(`❌ [DEBUG] Param ${param} not found or undefined`);
                            console.log(`🔍 [DEBUG] Available fields in inverterData:`, Object.keys(inverterData));
                        }
                    });
                }
                return kpiData;
            })
            .filter(Boolean);

        let sampleLabel: string;
        if (rawData.length > 0) {
            sampleLabel = rawData[0].label;
        } else {
            // Include plantName, inverterId, mpptId, AND pvId in the sample label
            sampleLabel = `${plantName} - ${inverterId} _ ${mpptId} _ ${pvId}`;
        }

        return this.fillMissingTimeIntervals(rawData, startDate, endDate, resolution, kpis, params, plantName, sampleLabel);
    }
    async analysisChartReal(dto: AnalysisChartDto) {
        const { resolution, primary = [], secondary = [], timezone = "Asia/Karachi" } = dto;


        const getCollectionName = () => {

            return 'FM_AL_LIVE_ANALYSIS';
        }


        const plantDeviceMap = new Map<string, Set<string>>();
        const deviceLevelMap = new Map<string, 'INVERTER' | 'MPPT' | 'PV'>();

        [...primary, ...secondary].forEach(config => {
            config.plants.forEach(plantConfig => {
                const plantName = plantConfig.plant[0];
                if (!plantDeviceMap.has(plantName)) {
                    plantDeviceMap.set(plantName, new Set());
                }
                plantConfig.ids?.forEach(id => {
                    if (id && id !== '') {
                        plantDeviceMap.get(plantName)!.add(id);
                        if (id.includes('_MPPT') && id.includes('_PV')) {
                            deviceLevelMap.set(id, 'PV');
                        } else if (id.includes('_MPPT')) {
                            deviceLevelMap.set(id, 'MPPT');
                        } else {
                            deviceLevelMap.set(id, 'INVERTER');
                        }
                    }
                });
            });
        });

        const allPlants = Array.from(plantDeviceMap.keys());

        if (allPlants.length === 0) {
            return {
                success: true,
                message: 'No plants found in request',
                data: {
                    primary: [],
                    secondary: []
                }
            };
        }

        try {
            const connectionMap = new Map<string, any>();
            const failedConnections: { plantName: string; error: string }[] = [];

            await Promise.all(allPlants.map(async (plantName) => {
                try {
                    const dbName = plantName.trim().replace(/[-\s]+/g, '_');
                    const connection = await this.dynamicMongoose.getConnection(dbName);
                    connectionMap.set(plantName, connection);
                } catch (error: any) {
                    failedConnections.push({ plantName, error: error.message });
                }
            }));

            if (connectionMap.size === 0) {
                return {
                    success: true,
                    message: `All connections failed: ${failedConnections.map(f => f.plantName).join(', ')}`,
                    data: {
                        primary: [],
                        secondary: []
                    }
                };
            }




            const today = new Date();
            const start = new Date(today);
            start.setUTCHours(0, 0, 0, 0);  // Midnight PKT

            const end = new Date(today);
            end.setUTCHours(23, 59, 59, 999);  // End of day UTC




            const noOfDays = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
            console.log(noOfDays);

            const dataFetchPromises = Array.from(connectionMap.entries()).map(async ([plantName, connection]) => {
                try {
                    const collectionName = getCollectionName();
                    const modelKey = `${AnalysisChartData.name}-${collectionName}`;
                    if (connection.models[modelKey]) {
                        delete connection.models[modelKey];
                    }

                    const analysisModel = getDynamicModel<AnalysisChartData>(
                        connection,
                        AnalysisChartData.name,
                        AnalysisChartDataSchema,
                        collectionName,
                    );

                    const requestedDeviceIds = Array.from(plantDeviceMap.get(plantName) || []);
                    const isPlantLevelQuery = requestedDeviceIds.length === 0 ||
                        requestedDeviceIds.every(id => !id || id.trim() === '');

                    const hasDeviceQueries = !isPlantLevelQuery;

                    console.log(`🌱 Plant: ${plantName}, Plant Level Query: ${isPlantLevelQuery}, Device Queries: ${hasDeviceQueries}`);

                    const baseQuery: any = {
                        Plant: plantName,
                        timestamp: { $gte: start, $lte: end }
                    };

                    if (hasDeviceQueries && requestedDeviceIds.length > 0) {
                        const validDeviceIds = requestedDeviceIds.filter(id => id && id.trim() !== '');
                        if (validDeviceIds.length > 0) {
                            const inverterIdsForQuery = Array.from(new Set(
                                validDeviceIds.map(deviceId => {
                                    if (deviceId.includes('_MPPT')) {
                                        const inverterId = deviceId.split('_MPPT')[0];
                                        return inverterId;
                                    }
                                    return deviceId;
                                })
                            ));

                            if (inverterIdsForQuery.length > 0) {
                                baseQuery['sns.snid'] = { $in: inverterIdsForQuery };
                                console.log(`🔍 Device query for inverters: ${inverterIdsForQuery.join(', ')}`);
                            }
                        }
                    }

                    const selectFields: any = {
                        timestamp: 1,
                        Plant: 1,
                        radiation_intensity: 1,
                        Plant_capacity: 1,
                        Plant_P_abd: 1,
                        specific_yield_PL: 1,
                        Deviation_PL: 1,
                        PR_PL: 1,
                        theory_power: 1,
                        //wapda_power: 1
                    };

                    if (hasDeviceQueries) {
                        selectFields.sns = 1;
                        console.log(`📋 Including device data (sns) in query`);
                    }

                    console.log(`🗄️ Executing query for plant: ${plantName}`);
                    let analysisData = await analysisModel
                        .find(baseQuery)
                        .select(selectFields)
                        .sort({ timestamp: 1 })
                        .lean()
                        .exec();

                    console.log(`📄 Retrieved ${analysisData.length} records for ${plantName}`);

                    if (['week', 'month', 'quarter', 'halfyear', 'year'].includes(resolution)) {
                        analysisData = this.aggregateDataInMemory(analysisData, resolution, noOfDays);
                        console.log(`📊 Aggregated to ${analysisData.length} records for ${resolution}`);
                    }

                    return {
                        plantName,
                        success: true,
                        analysisData,
                        requestedDeviceIds,
                        isPlantLevelQuery
                    };

                } catch (error: any) {
                    console.error(`❌ Error fetching data for plant ${plantName}:`, error);
                    return {
                        plantName,
                        success: false,
                        error: error.message,
                        analysisData: [],
                        requestedDeviceIds: [],
                        isPlantLevelQuery: false
                    };
                }
            });

            const dataResults = await Promise.allSettled(dataFetchPromises);
            const plantDataMap = new Map<string, any>();

            dataResults.forEach(result => {
                if (result.status === 'fulfilled') {
                    const data = result.value;
                    plantDataMap.set(data.plantName, data);
                }
            });

            // USE THE ORIGINAL primary AND secondary ARRAYS THAT CONTAIN PARAMS
            const [transformedPrimary, transformedSecondary] = await Promise.all([
                this.transformPrimaryDataOptimizedReal(plantDataMap, primary, deviceLevelMap, start, end, resolution),
                this.transformSecondaryDataOptimizedReal(plantDataMap, secondary, deviceLevelMap, start, end, resolution)
            ]);

            const responseData = {
                primary: transformedPrimary,
                secondary: transformedSecondary
            };

            return {
                success: true,
                message: `Data fetched from ${plantDataMap.size}/${allPlants.length} plants`,
                data: responseData
            };

        } catch (error: any) {
            return {
                success: true,
                message: `Analysis completed with issues: ${error.message}`,
                data: {
                    primary: [],
                    secondary: []
                }
            };
        }
    }
    private async transformPrimaryDataOptimizedReal(
        plantDataMap: Map<string, any>,
        primaryConfig: any[],
        deviceLevelMap: Map<string, 'INVERTER' | 'MPPT' | 'PV'>,
        startDate: Date,
        endDate: Date,
        resolution: string
    ): Promise<any[]> {
        const result: any[] = [];

        for (const primaryItem of primaryConfig) {
            // UPDATED: Check both kpi and params arrays
            const effectiveKpis = (primaryItem.kpi || []).filter(kpi => kpi && kpi.trim() !== '');
            const effectiveParams = (primaryItem.params || []).filter(param => param && param.trim() !== '');

            // Skip if both kpi and params are empty
            if (effectiveKpis.length === 0 && effectiveParams.length === 0) {
                console.log(`⏭️ Skipping primary item - no valid KPIs or Params specified`);
                continue;
            }

            const primaryResult = {
                plants: [] as any[]
            };

            const plantPromises = primaryItem.plants.map(async (plantConfig: any) => {
                const plantName = plantConfig.plant[0];
                const deviceIds = plantConfig.ids || [];
                const plantData = plantDataMap.get(plantName);

                if (!plantData?.success) {
                    console.log(`❌ No successful plant data for: ${plantName}`);
                    return 0;
                }

                const isPlantLevelQuery = deviceIds.length === 0 ||
                    deviceIds.includes('') ||
                    deviceIds.every(id => !id || id.trim() === '');

                console.log(`🏭 Processing plant: ${plantName}, Plant Level: ${isPlantLevelQuery}, Device IDs: ${deviceIds.join(', ')}`);

                if (isPlantLevelQuery) {
                    console.log(`📊 Extracting plant level data for: ${plantName}`);
                    const plantLevelData = this.extractPlantLevelKPIDataReal(
                        plantData.analysisData,
                        effectiveKpis,
                        effectiveParams, // Use the actual params
                        startDate,
                        endDate,
                        resolution,
                        plantName
                    );

                    console.log(`✅ Plant level data points: ${plantLevelData.length} for ${plantName}`);

                    return {
                        plant: plantName,
                        deviceIds: [],
                        level: 'PLANT',
                        data: plantLevelData
                    };
                } else {
                    console.log(`🔧 Extracting device level data for: ${plantName}, Devices: ${deviceIds.join(', ')}`);
                    const deviceData = await Promise.all(
                        deviceIds.map(deviceId => {
                            if (!deviceId || deviceId.trim() === '') {
                                console.log(`⏭️ Skipping empty device ID for plant: ${plantName}`);
                                return 0;
                            }

                            const level = deviceLevelMap.get(deviceId);
                            console.log(`🆔 Processing device: ${deviceId}, Level: ${level}`);

                            if (level === 'PV') {
                                const [inverterId, mpptId, pvId] = deviceId.split('_');
                                console.log(`🔋 Extracting PV data: ${inverterId}, ${mpptId}, ${pvId}`);
                                const pvData = this.extractPvLevelKPIDataReal(
                                    plantData.analysisData,
                                    inverterId,
                                    mpptId,
                                    pvId,
                                    effectiveKpis,
                                    effectiveParams, // Use the actual params
                                    startDate,
                                    endDate,
                                    resolution,
                                    plantName
                                );

                                console.log(`✅ PV data points: ${pvData.length}`);

                                return {
                                    plant: plantName,
                                    deviceIds: [deviceId],
                                    level: 'PV',
                                    data: pvData
                                };
                            } else if (level === 'MPPT') {
                                const [inverterId, mpptId] = deviceId.split('_');
                                console.log(`🔌 Extracting MPPT data: ${inverterId}, ${mpptId}`);
                                const mpptData = this.extractMpptLevelKPIDataReal(
                                    plantData.analysisData,
                                    inverterId,
                                    mpptId,
                                    effectiveKpis,
                                    effectiveParams, // Use the actual params
                                    startDate,
                                    endDate,
                                    resolution,
                                    plantName
                                );

                                console.log(`✅ MPPT data points: ${mpptData.length}`);

                                return {
                                    plant: plantName,
                                    deviceIds: [deviceId],
                                    level: 'MPPT',
                                    data: mpptData
                                };
                            } else {
                                console.log(`⚡ Extracting Inverter data: ${deviceId}`);
                                const inverterData = this.extractInverterLevelKPIDataReal(
                                    plantData.analysisData,
                                    deviceId,
                                    effectiveKpis,
                                    effectiveParams, // Use the actual params
                                    startDate,
                                    endDate,
                                    resolution,
                                    plantName
                                );

                                console.log(`✅ Inverter data points: ${inverterData.length}`);

                                return {
                                    plant: plantName,
                                    deviceIds: [deviceId],
                                    level: 'INVERTER',
                                    data: inverterData
                                };
                            }
                        })
                    ).then(results => results.filter(Boolean));

                    return deviceData;
                }
            });

            const plantResults = (await Promise.all(plantPromises))
                .flat()
                .filter(Boolean);

            if (plantResults.length > 0) {
                primaryResult.plants.push(...plantResults);
                result.push(primaryResult);
                console.log(`✅ Added primary result with ${plantResults.length} plant entries`);
            } else {
                console.log(`❌ No plant results for primary item`);
            }
        }

        console.log(`🎯 Final primary results: ${result.length} items`);
        return result;
    }
    private async transformSecondaryDataOptimizedReal(
        plantDataMap: Map<string, any>,
        secondaryConfig: any[],
        deviceLevelMap: Map<string, 'INVERTER' | 'MPPT' | 'PV'>,
        startDate: Date,
        endDate: Date,
        resolution: string
    ): Promise<any[]> {
        const result: any[] = [];

        for (const secondaryItem of secondaryConfig) {
            // UPDATED: Check both kpi and params arrays
            const effectiveKpis = (secondaryItem.kpi || []).filter(kpi => kpi && kpi.trim() !== '');
            const effectiveParams = (secondaryItem.params || []).filter(param => param && param.trim() !== '');

            // Skip if both kpi and params are empty
            if (effectiveKpis.length === 0 && effectiveParams.length === 0) {
                console.log(`⏭️ Skipping secondary item - no valid KPIs or Params specified`);
                continue;
            }

            const secondaryResult = {
                plants: [] as any[]
            };

            const plantPromises = secondaryItem.plants.map(async (plantConfig: any) => {
                const plantName = plantConfig.plant[0];
                const deviceIds = plantConfig.ids || [];
                const plantData = plantDataMap.get(plantName);

                if (!plantData?.success) {
                    console.log(`❌ No successful plant data for: ${plantName}`);
                    return 0;
                }

                const isPlantLevelQuery = deviceIds.length === 0 ||
                    deviceIds.includes('') ||
                    deviceIds.every(id => !id || id.trim() === '');

                console.log(`🏭 Processing plant: ${plantName}, Plant Level: ${isPlantLevelQuery}, Device IDs: ${deviceIds.join(', ')}`);

                if (isPlantLevelQuery) {
                    console.log(`📊 Extracting plant level data for: ${plantName}`);
                    const plantLevelData = this.extractPlantLevelKPIDataReal(
                        plantData.analysisData,
                        effectiveKpis,
                        effectiveParams, // Use the actual params
                        startDate,
                        endDate,
                        resolution,
                        plantName
                    );

                    console.log(`✅ Plant level data points: ${plantLevelData.length} for ${plantName}`);

                    return {
                        plant: plantName,
                        deviceIds: [],
                        level: 'PLANT',
                        data: plantLevelData
                    };
                } else {
                    console.log(`🔧 Extracting device level data for: ${plantName}, Devices: ${deviceIds.join(', ')}`);
                    const deviceData = await Promise.all(
                        deviceIds.map(deviceId => {
                            if (!deviceId || deviceId.trim() === '') {
                                console.log(`⏭️ Skipping empty device ID for plant: ${plantName}`);
                                return 0;
                            }

                            const level = deviceLevelMap.get(deviceId);
                            console.log(`🆔 Processing device: ${deviceId}, Level: ${level}`);

                            if (level === 'PV') {
                                const [inverterId, mpptId, pvId] = deviceId.split('_');
                                console.log(`🔋 Extracting PV data: ${inverterId}, ${mpptId}, ${pvId}`);
                                const pvData = this.extractPvLevelKPIDataReal(
                                    plantData.analysisData,
                                    inverterId,
                                    mpptId,
                                    pvId,
                                    effectiveKpis,
                                    effectiveParams, // Use the actual params
                                    startDate,
                                    endDate,
                                    resolution,
                                    plantName
                                );

                                console.log(`✅ PV data points: ${pvData.length}`);

                                return {
                                    plant: plantName,
                                    deviceIds: [deviceId],
                                    level: 'PV',
                                    data: pvData
                                };
                            } else if (level === 'MPPT') {
                                const [inverterId, mpptId] = deviceId.split('_');
                                console.log(`🔌 Extracting MPPT data: ${inverterId}, ${mpptId}`);
                                const mpptData = this.extractMpptLevelKPIDataReal(
                                    plantData.analysisData,
                                    inverterId,
                                    mpptId,
                                    effectiveKpis,
                                    effectiveParams, // Use the actual params
                                    startDate,
                                    endDate,
                                    resolution,
                                    plantName
                                );

                                console.log(`✅ MPPT data points: ${mpptData.length}`);

                                return {
                                    plant: plantName,
                                    deviceIds: [deviceId],
                                    level: 'MPPT',
                                    data: mpptData
                                };
                            } else {
                                console.log(`⚡ Extracting Inverter data: ${deviceId}`);
                                const inverterData = this.extractInverterLevelKPIDataReal(
                                    plantData.analysisData,
                                    deviceId,
                                    effectiveKpis,
                                    effectiveParams, // Use the actual params
                                    startDate,
                                    endDate,
                                    resolution,
                                    plantName
                                );

                                console.log(`✅ Inverter data points: ${inverterData.length}`);

                                return {
                                    plant: plantName,
                                    deviceIds: [deviceId],
                                    level: 'INVERTER',
                                    data: inverterData
                                };
                            }
                        })
                    ).then(results => results.filter(Boolean));

                    return deviceData;
                }
            });

            const plantResults = (await Promise.all(plantPromises))
                .flat()
                .filter(Boolean);

            // Only add secondaryResult if it has plants with data
            if (plantResults.length > 0) {
                secondaryResult.plants.push(...plantResults);
                result.push(secondaryResult);
                console.log(`✅ Added secondary result with ${plantResults.length} plant entries`);
            } else {
                console.log(`❌ No plant results for secondary item`);
            }
        }

        console.log(`🎯 Final secondary results: ${result.length} items`);
        return result;
    }
    private extractPlantLevelKPIDataReal(
        analysisData: any[],
        kpis: string[],
        params: string[],
        startDate: Date,
        endDate: Date,
        resolution: string,
        plantName: string
    ): any[] {
        const rawData = analysisData.map(analysisItem => {
            const kpiData: any = {
                timestamp: analysisItem.timestamp,
                label: this.generateLabel(analysisItem.Plant, 'PLANT'),
            };

            // Keep the existing KPI mapping logic...
            kpis.forEach(kpi => {
                switch (kpi) {
                    case 'POWER':
                        kpiData.power = analysisItem.Plant_capacity || 0;
                        break;
                    case 'PRODUCTION':
                        kpiData.production = analysisItem.Plant_P_abd || 0;
                        break;
                    case 'IRRADIANCE':
                        kpiData.irradiance = analysisItem.radiation_intensity || 0;
                        break;
                    case 'SPECIFIC YIELD':
                        kpiData.specific_yield = analysisItem.specific_yield_PL || 0;
                        break;
                    case 'DEVIATION':
                        kpiData.deviation = analysisItem.Deviation_PL || 0;
                        break;
                    case 'PERFORMANCE RATIO':
                        kpiData.performance_ratio = analysisItem.PR_PL || 0;
                        break;
                    // case 'WAPDA POWER':
                    //     kpiData.wapda_power = analysisItem.wapda_power || 0;
                    //     break;
                }
            });

            //params.forEach(param => {
            //    switch (param) {
            //        case 'TEMPERATURE':
            //            kpiData.temperature = 0;
            //            break;
            //        case 'ACTIVE POWER (kWh)':
            //        case 'Active Power (kWh)':
            //            kpiData.active_power = analysisItem.Plant_P_abd || 0;
            //            break;
            //        case 'EFFICIENCY %':
            //        case 'Efficiency %':
            //            kpiData.efficiency = analysisItem.PR_PL || 0;
            //            break;
            //    }
            //});

            return kpiData;
        });
        const sampleLabel = plantName
        return this.fillMissingTimeIntervals(rawData, startDate, endDate, resolution, kpis, params, plantName, sampleLabel);
    }
    private extractInverterLevelKPIDataReal(
        analysisData: any[],
        inverterId: string,
        kpis: string[],
        params: string[],
        startDate: Date,
        endDate: Date,
        resolution: string,
        plantName: string
    ): any[] {
        console.log(`🔍 [DEBUG] Looking for inverter: ${inverterId}`);
        console.log(`🔍 [DEBUG] KPIs requested:`, kpis);
        console.log(`🔍 [DEBUG] Params requested:`, params);

        const inverterNewMapp: Record<string, string> = {
            'Grid Phase A Current (A)': 'a_i',
            'Grid Phase B Current (A)': 'b_i',
            'Grid Phase C Current (A)': 'c_i',
            'Grid Phase A Voltage (V)': 'a_u',
            'Grid Phase B Voltage (V)': 'b_u',
            'Grid Phase C Voltage (V)': 'c_u',
            'Grid AB Line Voltage (V)': 'ab_u',
            'Grid BC Line Voltage (V)': 'bc_u',
            'Grid CA Line Voltage (V)': 'ca_u',
            'Device Efficiency (%)': 'efficiency',
            'Device Temperature (°C)': 'temperature',
            'Power Factor': 'power_factor',
            'Active Power (kW)': 'active_power',
            'Reactive Power (kvar)': 'reactive_power',
            'Grid Frequency (Hz)': 'elec_freq',
            'Daily Energy (kWh)': 'day_cap',
            'Total Input Power (kW)': 'mppt_power',
        };

        console.log(`🔍 [DEBUG] Param mapping:`, inverterNewMapp);

        const rawData = analysisData
            .map((analysisItem, index) => {
                console.log(`🔍 [DEBUG] Processing analysis item ${index}, timestamp: ${analysisItem.timestamp}`);

                const inverterData = analysisItem.sns?.find((sn: any) => sn.snid === inverterId);
                if (!inverterData) {
                    console.log(`❌ [DEBUG] Inverter ${inverterId} not found in sns array`);
                    if (analysisItem.sns) {
                        console.log(`🔍 [DEBUG] Available inverters:`, analysisItem.sns.map((sn: any) => sn.snid));
                    }
                    return 0;
                }

                console.log(`✅ [DEBUG] Found inverter data for ${inverterId}`);
                console.log(`🔍 [DEBUG] Inverter data fields:`, Object.keys(inverterData));

                // Get general_tags object
                const generalTags = inverterData['general_tags'] || {};
                console.log(`🔍 [DEBUG] General Tags object:`, generalTags);
                console.log(`🔍 [DEBUG] General Tags fields:`, Object.keys(generalTags));

                const kpiData: any = {
                    timestamp: analysisItem.timestamp,
                    label: this.generateLabel(analysisItem.Plant, 'INVERTER', inverterId),
                };

                // Process KPIs (these are typically in the main inverterData object)
                kpis.forEach(kpi => {
                    console.log(`🔍 [DEBUG] Processing KPI: ${kpi}`);
                    switch (kpi) {
                        case 'POWER':
                            kpiData.power = inverterData.Inverter_capacity || 0;
                            console.log(`🔍 [DEBUG] POWER value: ${kpiData.power}`);
                            break;
                        case 'PRODUCTION':
                            kpiData.production = inverterData.Inverter_P_abd || 0;
                            console.log(`🔍 [DEBUG] PRODUCTION value: ${kpiData.production}`);
                            break;
                        case 'IRRADIANCE':
                            kpiData.irradiance = analysisItem.radiation_intensity || 0;
                            console.log(`🔍 [DEBUG] IRRADIANCE value: ${kpiData.irradiance}`);
                            break;
                        case 'SPECIFIC YIELD':
                            kpiData.specific_yield = inverterData.specific_yield_SN || 0;
                            console.log(`🔍 [DEBUG] SPECIFIC YIELD value: ${kpiData.specific_yield}`);
                            break;
                        case 'DEVIATION':
                            kpiData.deviation = inverterData.Deviation_SN || 0;
                            console.log(`🔍 [DEBUG] DEVIATION value: ${kpiData.deviation}`);
                            break;
                        case 'PERFORMANCE RATIO':
                            kpiData.performance_ratio = inverterData.PR_SN || 0;
                            console.log(`🔍 [DEBUG] PERFORMANCE RATIO value: ${kpiData.performance_ratio}`);
                            break;
                        case 'DEVIATION SY':
                            kpiData.Deviation_SY = inverterData.Deviation_SY_SN || 0;
                            console.log(`🔍 [DEBUG] DEVIATION SY value: ${kpiData.Deviation_SY}`);
                            break;
                    }
                });

                // Process Params (these are in the general_tags object)
                if (params && params.length > 0) {
                    params.forEach(param => {
                        const dbField = inverterNewMapp[param];
                        console.log(`🔍 [DEBUG] Processing param: ${param} -> dbField: ${dbField}`);

                        let paramValue = 0;

                        // First, try to find in general_tags object
                        if (dbField && generalTags[dbField] !== undefined) {
                            paramValue = generalTags[dbField];
                            console.log(`✅ [DEBUG] Found param ${param} in general_tags: ${paramValue}`);
                        }
                        // If not found in general_tags, try direct inverterData
                        else if (dbField && inverterData[dbField] !== undefined) {
                            paramValue = inverterData[dbField];
                            console.log(`✅ [DEBUG] Found param ${param} in inverterData: ${paramValue}`);
                        }
                        else {
                            console.log(`❌ [DEBUG] Param ${param} not found in general_tags or inverterData`);
                            console.log(`🔍 [DEBUG] Available general_tags fields:`, Object.keys(generalTags));
                            console.log(`🔍 [DEBUG] Available inverterData fields:`, Object.keys(inverterData));
                        }

                        kpiData[param] = paramValue;
                    });
                }

                console.log(`✅ [DEBUG] Final kpiData:`, kpiData);
                return kpiData;
            })
            .filter(Boolean);

        console.log(`✅ [DEBUG] Raw data count: ${rawData.length}`);

        const sampleLabel = rawData.length > 0 ? rawData[0].label : `${plantName} - ${inverterId}`;
        return this.fillMissingTimeIntervals(rawData, startDate, endDate, resolution, kpis, params, plantName, sampleLabel);
    }
    private extractMpptLevelKPIDataReal(
        analysisData: any[],
        inverterId: string,
        mpptId: string,
        kpis: string[],
        params: string[],
        startDate: Date,
        endDate: Date,
        resolution: string,
        plantName: string
    ): any[] {
        // Extract MPPT number from mpptId
        const mpptNumber = this.extractMpptNumber(mpptId);

        // MPPT parameter mapping for general_tags
        const mpptParamMap: Record<string, string> = {
            'DC Cumulative Energy (kWh)': 'cap',  // Will look for mppt_x_cap in general_tags
            // Add other MPPT parameters here if needed
        };

        const rawData = analysisData
            .map((analysisItem, index) => {
                const inverterData = analysisItem.sns?.find((sn: any) => sn.snid === inverterId);
                if (!inverterData) return null;

                const mpptData = inverterData.mppts?.find((mppt: any) => mppt.mpptId === mpptId);
                if (!mpptData) return null;

                // Get general_tags object from inverterData
                const generalTags = inverterData['general_tags'] || {};
                console.log(`🔍 [DEBUG-MPPT-REAL] General Tags for ${inverterId}:`, Object.keys(generalTags));

                const kpiData: any = {
                    timestamp: analysisItem.timestamp,
                    label: this.generateLabel(analysisItem.Plant, 'MPPT', inverterId, mpptId),
                };

                // Process KPIs
                kpis.forEach(kpi => {
                    switch (kpi) {
                        case 'POWER':
                            kpiData.power = mpptData.mppt_Capacity || 0;
                            break;
                        case 'PRODUCTION':
                            kpiData.production = mpptData.mppt_P_abd || 0;
                            break;
                        case 'IRRADIANCE':
                            kpiData.irradiance = analysisItem.radiation_intensity || 0;
                            break;
                        case 'SPECIFIC YIELD':
                            kpiData.specific_yield = mpptData.specific_yield_MPPT || 0;
                            break;
                        case 'DEVIATION':
                            kpiData.deviation = mpptData.Deviation_MPPT || 0;
                            break;
                        case 'PERFORMANCE RATIO':
                            kpiData.performance_ratio = mpptData.PR_MPPT || 0;
                            break;
                        case 'DEVIATION SY':
                            kpiData.Deviation_SY = mpptData.Deviation_SY_MPPT || 0;
                            break;
                    }
                });

                // Process Params - Look in general_tags for mppt_x_cap fields
                if (params && params.length > 0 && mpptNumber) {
                    params.forEach(param => {
                        const dbFieldSuffix = mpptParamMap[param];

                        if (dbFieldSuffix) {
                            // Construct field name: mppt_1_cap, mppt_2_cap, etc.
                            const fieldName = `mppt_${mpptNumber}_${dbFieldSuffix}`;
                            console.log(`🔍 [DEBUG-MPPT-REAL] Looking for ${fieldName} in general_tags`);

                            // Try to find in general_tags first
                            if (generalTags[fieldName] !== undefined) {
                                kpiData[param] = generalTags[fieldName];
                                console.log(`✅ [DEBUG-MPPT-REAL] Found ${param} (${fieldName}) in general_tags: ${kpiData[param]}`);
                            }
                            // Fallback: try direct inverterData
                            else if (inverterData[fieldName] !== undefined) {
                                kpiData[param] = inverterData[fieldName];
                                console.log(`✅ [DEBUG-MPPT-REAL] Found ${param} (${fieldName}) in inverterData: ${kpiData[param]}`);
                            }
                            // Final fallback: try mppt_total_cap
                            else if (param === 'DC Cumulative Energy (kWh)') {
                                if (generalTags.mppt_total_cap !== undefined) {
                                    kpiData[param] = generalTags.mppt_total_cap;
                                    console.log(`⚠️ [DEBUG-MPPT-REAL] Using mppt_total_cap from general_tags as fallback: ${kpiData[param]}`);
                                } else if (inverterData.mppt_total_cap !== undefined) {
                                    kpiData[param] = inverterData.mppt_total_cap;
                                    console.log(`⚠️ [DEBUG-MPPT-REAL] Using mppt_total_cap from inverterData as fallback: ${kpiData[param]}`);
                                } else {
                                    kpiData[param] = 0;
                                    console.log(`❌ [DEBUG-MPPT-REAL] ${fieldName} not found in general_tags or inverterData`);
                                }
                            } else {
                                kpiData[param] = 0;
                                console.log(`❌ [DEBUG-MPPT-REAL] No mapping found for param: ${param}`);
                            }
                        } else {
                            kpiData[param] = 0;
                            console.log(`❌ [DEBUG-MPPT-REAL] No mapping found for param: ${param}`);
                        }
                    });
                }

                return kpiData;
            })
            .filter(Boolean);

        console.log(`✅ [DEBUG-MPPT-REAL] Raw data count: ${rawData.length}`);

        let sampleLabel: string;
        if (rawData.length > 0) {
            sampleLabel = rawData[0].label;
        } else {
            sampleLabel = `${plantName} - ${inverterId}_${mpptId}`;
        }

        return this.fillMissingTimeIntervals(rawData, startDate, endDate, resolution, kpis, params, plantName, sampleLabel);
    }
    private extractPvLevelKPIDataReal(
        analysisData: any[],
        inverterId: string,
        mpptId: string,
        pvId: string,
        kpis: string[],
        params: string[],
        startDate: Date,
        endDate: Date,
        resolution: string,
        plantName: string
    ): any[] {
        const pvIdLower = pvId.toLowerCase();
        const PvNewMapp: Record<string, string> = {
            'Input Current (A)': 'i',
            'Input Voltage (V)': 'u',
        };
        const rawData = analysisData
            .map((analysisItem, index) => {
                const inverterData = analysisItem.sns?.find((sn: any) => sn.snid === inverterId);
                if (!inverterData) return 0;

                const mpptData = inverterData.mppts?.find((mppt: any) => mppt.mpptId === mpptId);
                if (!mpptData) return 0;

                const pvData = mpptData.pvs?.find((pv: any) => pv.pvId === pvIdLower);
                if (!pvData) return 0;

                const kpiData: any = {
                    timestamp: analysisItem.timestamp,
                    label: this.generateLabel(analysisItem.Plant, 'PV', inverterId, mpptId, pvId),
                    // Remove: Plant, level, inverterId, mpptId, pvId
                };

                // Keep the existing KPI mapping logic...
                kpis.forEach(kpi => {
                    switch (kpi) {
                        case 'POWER':
                            kpiData.power = pvData.pv_Capacity || 0;
                            break;
                        case 'PRODUCTION':
                            kpiData.production = pvData.pv_P_abd || 0;
                            break;
                        case 'IRRADIANCE':
                            kpiData.irradiance = analysisItem.radiation_intensity || 0;
                            break;
                        case 'SPECIFIC YIELD':
                            kpiData.specific_yield = pvData.specific_yield_PV || 0;
                            break;
                        case 'DEVIATION':
                            kpiData.deviation = pvData.Deviation_PV || 0;
                            break;
                        case 'PERFORMANCE RATIO':
                            kpiData.performance_ratio = pvData.PR_PV || 0;
                            break;
                        case 'DEVIATION SY':
                            kpiData.Deviation_SY = pvData.
                                Deviation_SY_PV_inverter || 0;
                            break;
                    }
                });
                // Process Params
                if (params && params.length > 0) {
                    params.forEach(param => {
                        const dbField = PvNewMapp[param];
                        console.log(`🔍 [DEBUG] Processing param: ${param} -> dbField: ${dbField}`);

                        if (dbField && pvData[dbField] !== undefined) {
                            kpiData[param] = pvData[dbField];
                            console.log(`✅ [DEBUG] Found param ${param}: ${kpiData[param]}`);
                        } else {
                            kpiData[param] = 0;
                            console.log(`❌ [DEBUG] Param ${param} not found or undefined`);
                            console.log(`🔍 [DEBUG] Available fields in inverterData:`, Object.keys(inverterData));
                        }
                    });
                }
                return kpiData;
            })
            .filter(Boolean);

        let sampleLabel: string;
        if (rawData.length > 0) {
            sampleLabel = rawData[0].label;
        } else {
            // Include plantName, inverterId, mpptId, AND pvId in the sample label
            sampleLabel = `${plantName} - ${inverterId} _ ${mpptId} _ ${pvId}`;
        }

        return this.fillMissingTimeIntervals(rawData, startDate, endDate, resolution, kpis, params, plantName, sampleLabel);
    }
}

