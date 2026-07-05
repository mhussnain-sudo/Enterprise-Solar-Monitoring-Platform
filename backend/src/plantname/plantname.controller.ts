/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-unsafe-call */
import { Controller, Get } from '@nestjs/common';
import { PlantNameService } from './plantname.service';
@Controller('plantname')
export class PlantNameController {
  constructor(private readonly plantNameService: PlantNameService) { }

  @Get('allplantslist')
  async findAll(): Promise<any[]> {
    return await this.plantNameService.findAll();
  }
   @Get('allplantslistdashboard')
  async findAlldashboard(): Promise<any[]> {
    return await this.plantNameService.findAlldashboard();
  }
  @Get('filteredplantslist')
  async filteredAll(): Promise<any[]> {
    return await this.plantNameService.filteredAll();
  }
}
