import { forwardRef, Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { AppModule } from 'src/app.module';
import { DbModule } from 'src/db/db.module';
import {
  PlantName,
  PlantNameSchema,
} from 'src/production/schemas/plStatic.schema';
import { MongooseModule } from '@nestjs/mongoose';

@Module({
  imports: [
    forwardRef(() => AppModule),
    DbModule,
    MongooseModule.forFeature([
      { name: PlantName.name, schema: PlantNameSchema },
    ]),
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
  exports: [DashboardService],
})
export class DashboardModule {}
