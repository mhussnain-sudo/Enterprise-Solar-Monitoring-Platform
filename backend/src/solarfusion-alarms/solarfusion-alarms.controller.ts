import { Controller, Get } from '@nestjs/common';
import { SolarfusionAlarmsService } from './solarfusion-alarms.service';

@Controller('solarfusion-alarms')
export class SolarfusionAlarmsController {
  constructor(private readonly fusionSolarService: SolarfusionAlarmsService) {}

  @Get()
  async getAlarms() {
    const data = await this.fusionSolarService.fetchAlarms();
    return data;
  }
}
