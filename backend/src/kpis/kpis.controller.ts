import { Body, Controller, Post } from '@nestjs/common';
import { KpisService } from './kpis.service';
import { kpisDto } from './dto/kpis.dto';
@Controller('kpis')
export class KpisController {
  constructor(private readonly kpisService: KpisService) {}

  @Post('/kpis')
  async kpi(@Body() dto: kpisDto) {
    return this.kpisService.kpi(dto);
  }
}
