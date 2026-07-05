import { Test, TestingModule } from '@nestjs/testing';
import { SolarfusionAlarmsService } from './solarfusion-alarms.service';

describe('SolarfusionAlarmsService', () => {
  let service: SolarfusionAlarmsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [SolarfusionAlarmsService],
    }).compile();

    service = module.get<SolarfusionAlarmsService>(SolarfusionAlarmsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
