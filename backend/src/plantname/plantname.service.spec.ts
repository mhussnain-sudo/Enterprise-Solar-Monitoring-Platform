import { Test, TestingModule } from '@nestjs/testing';
import { PlantNameService } from './plantname.service';

describe('PlantNameService', () => {
  let service: PlantNameService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PlantNameService],
    }).compile();

    service = module.get<PlantNameService>(PlantNameService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
