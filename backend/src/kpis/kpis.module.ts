import { forwardRef, Module } from '@nestjs/common';
import { KpisController } from './kpis.controller';
import { KpisService } from './kpis.service';
import { AppModule } from 'src/app.module';
import { DbModule } from 'src/db/db.module';
import { MongooseModule } from '@nestjs/mongoose';
import {
  PlantName,
  PlantNameSchema,
} from 'src/plantname/schema/plStatic.schema';
import {
  FinalFormatRecord,
  FinalFormatSchema,
  RadiationData,
  RadiationDataSchema,
} from './schema/kpis.Schema';
@Module({
  imports: [
    forwardRef(() => AppModule),
    DbModule,
    MongooseModule.forFeature([
      { name: PlantName.name, schema: PlantNameSchema },
      { name: FinalFormatRecord.name, schema: FinalFormatSchema }, // <-- Add this
      { name: RadiationData.name, schema: RadiationDataSchema },
    ]),
  ],
  controllers: [KpisController],
  providers: [KpisService],
  exports: [KpisService],
})
export class KpisModule {}
