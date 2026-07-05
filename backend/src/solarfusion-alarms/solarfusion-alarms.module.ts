import { Module } from '@nestjs/common';
import { SolarfusionAlarmsController } from './solarfusion-alarms.controller';
import { SolarfusionAlarmsService } from './solarfusion-alarms.service';

@Module({
  controllers: [SolarfusionAlarmsController],
  providers: [SolarfusionAlarmsService]
})
export class SolarfusionAlarmsModule {}
