import { forwardRef, Module } from '@nestjs/common';
import { PlantNameController } from './plantname.controller';
import { PlantNameService } from './plantname.service';
import { MongooseModule } from '@nestjs/mongoose';
import { PlantName, PlantNameSchema } from './schema/plStatic.schema';
import { AppModule } from 'src/app.module';
import { DbModule } from 'src/db/db.module';
@Module({
  imports: [
    forwardRef(() => AppModule),
    DbModule,
    MongooseModule.forFeature([
      { name: PlantName.name, schema: PlantNameSchema },
    ]),
  ],
  controllers: [PlantNameController],
  providers: [PlantNameService],
})
export class PlantNameModule { }
