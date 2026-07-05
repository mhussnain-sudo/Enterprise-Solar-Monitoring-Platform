import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GeneralDropdownService } from './general-dropdown.service';
import { GeneralDropdownController } from './general-dropdown.controller';
import {
    RawInverterData,
    RawInverterDataSchema,
} from './schema/raw-inverter-data.Schema';
import { DbModule } from 'src/db/db.module';
import { AppModule } from 'src/app.module';
import {
    PlantName,
    PlantNameSchema,
} from 'src/plantname/schema/plStatic.schema';
import {
    MappingSheetData,
    MappingSheetDataSchema,
} from './schema/plStaticMapping.Schema';
import { AnalysisChartDataSchema, AnalysisChartData } from './schema/analysisChart.Schema'; 
import { RawOtherDevicesData,RawOtherDevicesDataSchema } from './schema/raw-otherdevices-data.Schema';
import { HRPLPRD, HRPLPRDSchema } from './schema/hourly-plant-data.Schema';
import { DYPLPRD, DYPLPRDSchema } from './schema/day-plant-data.Schema';
@Module({
    imports: [
        forwardRef(() => AppModule),
        DbModule,
        MongooseModule.forFeature([
            { name: RawInverterData.name, schema: RawInverterDataSchema },
            { name: RawOtherDevicesData.name, schema: RawOtherDevicesDataSchema }, 
            { name: MappingSheetData.name, schema: MappingSheetDataSchema },
            { name: PlantName.name, schema: PlantNameSchema },
            { name: AnalysisChartData.name, schema: AnalysisChartDataSchema },
            { name: HRPLPRD.name, schema: HRPLPRDSchema },
            { name: DYPLPRD.name, schema: DYPLPRDSchema }, 
        ]),
    ],
    providers: [GeneralDropdownService],
    controllers: [GeneralDropdownController],
    exports: [MongooseModule],
})
export class GeneralDropdownModule { }
