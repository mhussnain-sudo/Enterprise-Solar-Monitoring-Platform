import { Test, TestingModule } from '@nestjs/testing';
import { SolarfusionAlarmsController } from './solarfusion-alarms.controller';

describe('SolarfusionAlarmsController', () => {
  let controller: SolarfusionAlarmsController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [SolarfusionAlarmsController],
    }).compile();

    controller = module.get<SolarfusionAlarmsController>(SolarfusionAlarmsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
