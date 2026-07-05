import { forwardRef, Module } from '@nestjs/common';
import { ProductionService } from './production.service';
import { Production_inverterController } from './production.controller';
import { AppModule } from 'src/app.module';
import { DbModule } from 'src/db/db.module';
import { PlantName, PlantNameSchema } from './schemas/plStatic.schema';
import { MongooseModule } from '@nestjs/mongoose';
@Module({
  imports: [
    forwardRef(() => AppModule),
    DbModule,
    MongooseModule.forFeature([
      { name: PlantName.name, schema: PlantNameSchema },
    ]),
  ],
  controllers: [Production_inverterController],
  providers: [ProductionService],
  exports: [ProductionService],
})
export class ProductionModule { }
