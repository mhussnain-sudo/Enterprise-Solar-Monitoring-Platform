/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable prefer-const */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SankeyRequestDto } from './dto/inverter_mppt.dto';
import { SankeyRecord, SankeyRecordSchema } from './schemas/overall.schema';
import { SankeyData, SankeyDataSchema } from './schemas/sankey-data.schema';
import { PlantName } from './schemas/plStatic.schema';
import { SankeyDataDto } from './dto/sankey_data.dto';
import { SankeyDto } from './dto/sankey.dto';
import { PlantDayRecord, PlantDaySchema } from './schemas/plant_day.schema'; // ✅ Corrected schema
import { DbService } from 'src/db/db.service';
import { getDynamicModel } from 'src/db/dynamicModel';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
@Injectable()
export class ProductionService {
  constructor(
    private readonly dynamicMongoose: DbService,
    @InjectModel(PlantName.name)
    private readonly plantNameModel: Model<PlantName>,
  ) {}

  async getSankeyData(payload: SankeyRequestDto): Promise<any> {
    try {
      const { Plant, devId, startDate, endDate } = payload;

      // Normalize plant name for connection
      const transformedPlantName = Plant.trim()
        .replace(/[-\s]+/g, '_')
        .replace(/[^a-zA-Z0-9_]/g, '');

      const connection =
        this.dynamicMongoose.getConnection(transformedPlantName);
      const sankeyModel = getDynamicModel<SankeyRecord>(
        connection,
        SankeyRecord.name,
        SankeyRecordSchema,
        'DY_IL_PL_PRD',
      );

      // Setup start and end
      const startDateStr = new Date(startDate).toISOString().split('T')[0];
      const endDateStr = new Date(endDate).toISOString().split('T')[0];

      // Query MongoDB – support both Date and String timestamps
      const records = await sankeyModel.find({
        'dataItemMap.Plant': Plant,
        'dataItemMap.sn': devId,
        timestamp: { $gte: startDateStr, $lte: endDateStr },
      });

      console.log(
        `Fetched ${records.length} records for device ${devId} between ${startDateStr} and ${endDateStr}`,
      );

      // Step 1: Keep latest record per PV per day
      const latestPV: Record<string, { timestamp: Date; P_abd: number }> = {};

      records.forEach((record) => {
        const dataMap = record.dataItemMap || {};
        const sn = dataMap.sn || 'Unknown';
        const mppt = dataMap.MPPT || 'Unknown';
        const string = dataMap.Strings || 'Unknown';
        const P_abd = dataMap.P_abd || 0;

        const ts = new Date(record.timestamp);
        if (!sn || !mppt || !string || string === 'General Tags') return;

        const dayKey = ts.toISOString().split('T')[0]; // YYYY-MM-DD
        const key = `${dayKey}|${sn}|${mppt}|${string}`;

        if (!latestPV[key] || ts > latestPV[key].timestamp) {
          latestPV[key] = { timestamp: ts, P_abd };
        }
      });

      // Step 2: Merge daily PV data into PV-level totals
      const mergedPV: Record<string, number> = {};
      Object.entries(latestPV).forEach(([key, { P_abd }]) => {
        const [, sn, mppt, string] = key.split('|'); // ignore dayKey
        const pvKey = `${sn}|${mppt}|${string}`;
        if (!mergedPV[pvKey]) mergedPV[pvKey] = 0;
        mergedPV[pvKey] += P_abd;
      });

      // Step 3: Aggregate into MPPT and inverter sums
      const mpptSums: Record<string, Record<string, number>> = {};
      const pvSums: Record<string, Record<string, number>> = {};

      Object.entries(mergedPV).forEach(([pvKey, value]) => {
        const [sn, mppt, string] = pvKey.split('|');

        // MPPT sums
        if (!mpptSums[sn]) mpptSums[sn] = {};
        if (!mpptSums[sn][mppt]) mpptSums[sn][mppt] = 0;
        mpptSums[sn][mppt] += value;

        // PV sums
        const mpptKey = `${sn}|${mppt}`;
        if (!pvSums[mpptKey]) pvSums[mpptKey] = {};
        pvSums[mpptKey][string] = value;
      });

      // Step 4: Build Sankey Data: Device → MPPT, MPPT → PV
      const sankeyData: { source: string; target: string; value: number }[] =
        [];

      // Device → MPPT
      Object.entries(mpptSums).forEach(([sn, mpptObj]) => {
        const deviceTotal = Object.values(mpptObj).reduce((a, b) => a + b, 0);
        Object.entries(mpptObj).forEach(([mppt, value]) => {
          sankeyData.push({
            source: `[bold]Device ${sn}\n${Math.round(deviceTotal)} Kwh`,
            target: `[bold]${mppt}\n${Math.round(value)} Kwh`,
            value: Math.round(value),
          });
        });
      });

      // MPPT → PV
      Object.entries(pvSums).forEach(([mpptKey, pvObj]) => {
        const [sn, mppt] = mpptKey.split('|');
        Object.entries(pvObj).forEach(([string, value]) => {
          sankeyData.push({
            source: `[bold]${mppt}\n${Math.round(mpptSums[sn][mppt])} Kwh`,
            target: `[bold]${string}\n${Math.round(value)} Kwh`,
            value: Math.round(value),
          });
        });
      });

      return sankeyData;
    } catch (error) {
      console.error('Error:', error);
      throw new Error(`Error processing request: ${error.message}`);
    }
  }

  async getMppt(devId: string, Plant: string): Promise<any> {
    try {
      if (!devId) {
        throw new Error('devId is required');
      }
      const transformedPlantName = Plant.trim()
        .replace(/[-\s]+/g, '_') // Replace spaces/hyphens with a single underscore
        .replace(/[^a-zA-Z0-9_]/g, '');
      const connection = this.dynamicMongoose.getConnection(
        `${transformedPlantName}`,
      );
      // Use dynamic models
      const sankeyModel = getDynamicModel<SankeyRecord>(
        connection,
        SankeyRecord.name,
        SankeyRecordSchema,
        'DY_IL_PL_PRD',
      );
      const pipeline = [
        { $match: { 'dataItemMap.sn': devId } },
        { $match: { 'dataItemMap.MPPT': { $exists: true, $ne: null } } },
        { $match: { 'dataItemMap.MPPT': { $type: 'string' } } },
        { $group: { _id: '$dataItemMap.MPPT' } },
        { $project: { _id: 0, value: '$_id', label: '$_id' } },
      ];

      const results = await sankeyModel.aggregate(pipeline);
      return results;
    } catch (error) {
      throw new Error(`Error fetching MPPT data: ${error.message}`);
    }
  }

  async getDevices(station: string): Promise<any> {
    try {
      const transformedPlantName = station
        .trim()
        .replace(/[-\s]+/g, '_') // Replace spaces/hyphens with a single underscore
        .replace(/[^a-zA-Z0-9_]/g, '');
      const connection = this.dynamicMongoose.getConnection(
        `${transformedPlantName}`,
      );
      // Use dynamic models
      const sankeyModel = getDynamicModel<SankeyRecord>(
        connection,
        SankeyRecord.name,
        SankeyRecordSchema,
        'DY_IL_PL_PRD',
      );
      const pipeline = [
        { $match: { 'dataItemMap.Plant': station } },
        { $group: { _id: '$dataItemMap.sn' } },
        { $project: { _id: 0, value: '$_id', label: '$_id' } },
      ];

      const results = await sankeyModel.aggregate(pipeline);
      return results;
    } catch (error) {
      throw new Error(`Error fetching MPPT data: ${error.message}`);
    }
  }
  async generateSankeyData(dto: SankeyDataDto) {
    const { Plant, startDate, endDate } = dto;

    if (!Plant || !startDate || !endDate) {
      throw new Error('Plant, startDate, and endDate are required.');
    }

    const transformedPlantName = Plant.trim()
      .replace(/[-\s]+/g, '_')
      .replace(/[^a-zA-Z0-9_]/g, '');
    const connection = this.dynamicMongoose.getConnection(
      `${transformedPlantName}`,
    );
    const sankeyDataModel = getDynamicModel<any>(
      connection,
      'SankeyData',
      SankeyDataSchema,
      'DY_IL_PRD',
    );

    // Query MongoDB for the specified plant and date range
    const plantData: any[] = await sankeyDataModel
      .find({
        Plant,
        Day: { $gte: startDate, $lte: endDate },
      })
      .exec();

    console.log('Total records fetched:', plantData.length);

    // Aggregate sums: Plant → Inverter (sn) → MPPT → String
    const stringSums: Record<
      string,
      Record<string, Record<string, number>>
    > = {};
    const mpptSums: Record<string, Record<string, number>> = {};
    const inverterSums: Record<string, number> = {};

    plantData.forEach((record: any) => {
      const sn = record.sn;
      const mppt = record.MPPT || 'Unknown';
      const string = record.Strings || 'Unknown';
      const P_abd = record.P_abd || 0;

      if (!sn || string === 'General Tags') return;

      if (!stringSums[sn]) stringSums[sn] = {};
      if (!stringSums[sn][mppt]) stringSums[sn][mppt] = {};
      if (!stringSums[sn][mppt][string]) stringSums[sn][mppt][string] = 0;

      // Sum all P_abd
      stringSums[sn][mppt][string] += P_abd;
    });

    console.log('String sums:', JSON.stringify(stringSums, null, 2));

    // MPPT sums
    Object.entries(stringSums).forEach(([sn, mpptObj]) => {
      mpptSums[sn] = {};
      Object.entries(mpptObj).forEach(([mppt, stringObj]) => {
        mpptSums[sn][mppt] = Object.values(stringObj).reduce(
          (a, b) => a + b,
          0,
        );
      });
    });

    console.log('MPPT sums:', JSON.stringify(mpptSums, null, 2));

    // Inverter sums
    Object.entries(mpptSums).forEach(([sn, mpptObj]) => {
      inverterSums[sn] = Object.values(mpptObj).reduce((a, b) => a + b, 0);
    });

    console.log('Inverter sums:', JSON.stringify(inverterSums, null, 2));

    // Plant total
    const totalValue = Object.values(inverterSums).reduce((a, b) => a + b, 0);
    console.log('Plant total value:', totalValue);

    // Build Sankey links: Plant → Inverter
    const sankeyData = [
      {
        source: `[bold]${Plant}\n${Math.round(totalValue)} Kwh`,
        target: `[bold]Sub Plant\n${Math.round(totalValue)} Kwh`,
        value: Math.round(totalValue),
      },
    ];

    Object.entries(inverterSums).forEach(([sn, value]) => {
      sankeyData.push({
        source: `[bold]Sub Plant\n${Math.round(totalValue)} Kwh`,
        target: `[bold]${sn}\n${Math.round(value)} Kwh`,
        value: Math.round(value),
      });
    });

    console.log('Sankey Data:', JSON.stringify(sankeyData, null, 2));

    return sankeyData;
  }

  // ✅ This was previously misplaced, now correctly closes the class

  async SankeyData(payload: SankeyDto): Promise<any> {
    const { options, start_date, end_date } = payload;

    if (
      !options ||
      options.length === 0 ||
      !options.every((opt) => opt >= 1 && opt <= 5)
    ) {
      throw new BadRequestException(
        'Invalid options. Each must be between 1 and 5.',
      );
    }

    const startDateStr = new Date(start_date).toISOString().split('T')[0];
    const endDateStr = new Date(end_date).toISOString().split('T')[0];

    const plantMapping = await this.plantNameModel.find().lean();
    if (!plantMapping || plantMapping.length === 0) {
      throw new NotFoundException('No plants found in the static data.');
    }

    const nationwide_totals = {
      province_totals: {} as Record<string, number>,
      city_totals: {} as Record<string, number>,
      plant_totals: {} as Record<
        string,
        { city: string; province: string; value: number }
      >,
    };

    for (const plant of plantMapping) {
      const plantName = plant.stationName;
       // ✅ Skip this plant entirely
  if (plantName === 'Al-Maalik Building') {
    console.log(`Skipping plant: ${plantName}`);
    continue;
  }
      const transformedPlantName = plantName
        .trim()
        .replace(/[-\s]+/g, '_') // Replace spaces/hyphens with a single underscore
        .replace(/[^a-zA-Z0-9_]/g, '');

      const connection =
        this.dynamicMongoose.getConnection(transformedPlantName);
      const plantDayModel = getDynamicModel<PlantDayRecord>(
        connection,
        PlantDayRecord.name,
        PlantDaySchema,
        'DY_PL_PRD',
      );

      const data = await plantDayModel
        .find({
          timestamp: { $gte: startDateStr, $lte: endDateStr },
        })
        .lean();

      if (!data || data.length === 0) continue;

      for (const record of data) {
        const province = record.Province || 'Unknown';
        const city = record.City || 'Unknown';
        const plant = record.Plant || 'Unknown';
        const power = record.dataItemMap?.inverter_power || 0;

        // Province
        nationwide_totals.province_totals[province] =
          (nationwide_totals.province_totals[province] || 0) + power;

        // City
        nationwide_totals.city_totals[city] =
          (nationwide_totals.city_totals[city] || 0) + power;

        // Plant
        if (!nationwide_totals.plant_totals[plant]) {
          nationwide_totals.plant_totals[plant] = { city, province, value: 0 };
        }
        nationwide_totals.plant_totals[plant].value += power;
      }
    }

    // Now create sankey links from global aggregated totals
    const sankey_data: { source: string; target: string; value: number }[] = [];

    const overall_total = Object.values(nationwide_totals.province_totals)
      .reduce((a, b) => a + b, 0)
      .toFixed(2);

    // Nationwide → Province
    if (options.includes(1) && options.includes(2)) {
      for (const province in nationwide_totals.province_totals) {
        sankey_data.push({
          source: `[bold]Nationwide\n${overall_total} Kwh`,
          target: `[bold]${province}\n${nationwide_totals.province_totals[province].toFixed(2)} Kwh`,
          value: Number(nationwide_totals.province_totals[province].toFixed(2)),
        });
      }
    }

    // Province → Plant
    if (options.includes(1) && options.includes(2) && options.includes(5)) {
      for (const plant in nationwide_totals.plant_totals) {
        const { province, value } = nationwide_totals.plant_totals[plant];
        sankey_data.push({
          source: `[bold]${province}\n${nationwide_totals.province_totals[province].toFixed(2)} Kwh`,
          target: `[bold]${plant}\n${value.toFixed(2)} Kwh`,
          value: Number(value.toFixed(2)),
        });
      }
    }

    // Province → City
    if (options.includes(1) && options.includes(2) && options.includes(3)) {
      for (const city in nationwide_totals.city_totals) {
        const province =
          Object.values(nationwide_totals.plant_totals).find(
            (p) => p.city === city,
          )?.province || 'Unknown';
        sankey_data.push({
          source: `[bold]${province}\n${nationwide_totals.province_totals[province].toFixed(2)} Kwh`,
          target: `[bold]${city}\n${nationwide_totals.city_totals[city].toFixed(2)} Kwh`,
          value: Number(nationwide_totals.city_totals[city].toFixed(2)),
        });
      }
    }

    // Nationwide → City
    if (options.includes(1) && options.includes(3) && options.includes(5)) {
      for (const city in nationwide_totals.city_totals) {
        sankey_data.push({
          source: `[bold]Nationwide\n${overall_total} Kwh`,
          target: `[bold]${city}\n${nationwide_totals.city_totals[city].toFixed(2)} Kwh`,
          value: Number(nationwide_totals.city_totals[city].toFixed(2)),
        });
      }
    }

    // City → Plant
    if (options.includes(1) && options.includes(3) && options.includes(5)) {
      for (const plant in nationwide_totals.plant_totals) {
        const { city, value } = nationwide_totals.plant_totals[plant];
        sankey_data.push({
          source: `[bold]${city}\n${nationwide_totals.city_totals[city].toFixed(2)} Kwh`,
          target: `[bold]${plant}\n${value.toFixed(2)} Kwh`,
          value: Number(value.toFixed(2)),
        });
      }
    }
    // --- Step 1: Build Hierarchy Map, Values, and Levels ---
    const hierarchyMap: Record<string, string | null> = {};
    const nodeValues: Record<string, number> = {};
    const nodeLevels: Record<string, number> = {};

    // --- Clean Labels ---
    const cleanLabel = (label: string): string =>
      label
        .replace(/\[bold\]/g, '')
        .replace(/\n.*?Kwh/g, '')
        .trim();

    sankey_data.forEach((link) => {
      hierarchyMap[link.target] = link.source;
      if (!(link.source in hierarchyMap)) {
        hierarchyMap[link.source] = null;
      }

      nodeValues[link.source] = nodeValues[link.source] || link.value;
      nodeValues[link.target] = link.value;

      // Dynamically assign levels
      const cleanSource = cleanLabel(link.source);
      const cleanTarget = cleanLabel(link.target);

      if (!nodeLevels[cleanSource]) {
        if (cleanSource === 'Nationwide') nodeLevels[cleanSource] = 0;
        else if (link.source.includes('Kwh') && !link.source.includes('→'))
          nodeLevels[cleanSource] = 1;
        else nodeLevels[cleanSource] = 2;
      }

      if (!nodeLevels[cleanTarget]) {
        if (cleanTarget === 'Nationwide') nodeLevels[cleanTarget] = 0;
        else if (link.target.includes('Kwh') && !link.target.includes('→'))
          nodeLevels[cleanTarget] = 1;
        else nodeLevels[cleanTarget] = 2;
      }
    });

    // --- Sort: Level ASC → Value DESC → Label ASC ---
    sankey_data.sort((a, b) => {
      const levelA = nodeLevels[cleanLabel(a.source)] ?? 99;
      const levelB = nodeLevels[cleanLabel(b.source)] ?? 99;

      if (levelA !== levelB) return levelA - levelB;

      const valueA = nodeValues[a.source] || 0;
      const valueB = nodeValues[b.source] || 0;
      if (valueA !== valueB) return valueB - valueA;

      return cleanLabel(a.source).localeCompare(cleanLabel(b.source));
    });

    return sankey_data;
  }
}
