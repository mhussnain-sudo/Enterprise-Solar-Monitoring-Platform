/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { PlantName } from './schema/plStatic.schema';
import { Model } from 'mongoose';
import { DbService } from 'src/db/db.service';
@Injectable()
export class PlantNameService {
  private readonly logger = new Logger(PlantNameService.name);
  private readonly excludedNames = ['Al-Maalik Building']; 
  constructor(
    @InjectModel(PlantName.name)
    private readonly plantNameModel: Model<PlantName>,
    private readonly dynamicMongoose: DbService,
  ) { }

  async findAll(): Promise<string[]> {
    try {
      // Fetch all unique stationName values from the default connection
      const stationNames = await this.plantNameModel.distinct('stationName',{
        stationName: { $nin: this.excludedNames }
      });
      // stationNames.push('All');
      return stationNames;
    } catch (error) {
      this.logger.error(error.message);
      throw error;
    }
  }
  async findAlldashboard(): Promise<string[]> {
    try {
      // Fetch all unique stationName values from the default connection
      const stationNames = await this.plantNameModel.distinct('stationName',{
        stationName: { $nin: this.excludedNames }
      });
      stationNames.push('All');
      return stationNames;
    } catch (error) {
      this.logger.error(error.message);
      throw error;
    }
  }
  async filteredAll(): Promise<string[]> {
    console.log('api hit');
    try {
      const stationNames = await this.plantNameModel.distinct('stationName',{
        stationName: { $nin: this.excludedNames }
      });
      console.log('Fetched stationNames:', stationNames);

      const matchingStationNames: string[] = [];

      for (const name of stationNames) {
        console.log('Original station name:', name);

        const transformedName = name
          .replace(/[- ]/g, '_')
          .replace(/[^a-zA-Z0-9_]/g, '');
        console.log('Transformed DB name:', transformedName);

        try {
          const connection = this.dynamicMongoose.getConnection(
            `${transformedName}`,
          );

          // SAFETY CHECK: Ensure connection is ready
          if (connection.readyState !== 1) {
            console.log(`Waiting for connection: ${transformedName}`);
            await new Promise((resolve) => connection.once('open', resolve));
          }

          // SAFETY CHECK: Verify native db exists
          if (!connection.db) {
            throw new Error(`Native db not available for: ${transformedName}`);
          }

          const db = connection.db;
          const collections = await db.listCollections().toArray();
          console.log(
            `Collections in ${transformedName}:`,
            collections.map((c) => c.name),
          );

          const hasFM_OD_PRD = collections.some(
            (col) => col.name === 'FM_OD_PRD',
          );
          if (hasFM_OD_PRD) {
            console.log(`✅ Found FM_OD_PRD in ${transformedName}`);
            matchingStationNames.push(name);
          } else {
            console.log(`❌ FM_OD_PRD not found in ${transformedName}`);
          }
        } catch (innerError) {
          console.error(`Error processing ${name}:`, innerError.message);
        }
      }
      matchingStationNames.push('all');
      console.log('Matching station names:', matchingStationNames);
      return matchingStationNames;
    } catch (error) {
      this.logger.error(error.message);
      throw error;
    }
  }
  
}
