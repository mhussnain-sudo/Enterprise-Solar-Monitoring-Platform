import { Test, TestingModule } from '@nestjs/testing';
import { PlantNameController } from './plantname.controller';

describe('PlantNameController', () => {
  let controller: PlantNameController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PlantNameController],
    }).compile();

    controller = module.get<PlantNameController>(PlantNameController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
