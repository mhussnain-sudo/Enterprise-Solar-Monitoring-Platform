import { IsString } from 'class-validator';

export class SolarfusionAlarmRequestDto {
  @IsString()
  startDate: string; // e.g. "2023-06-01T00:00:00"

  @IsString()
  endDate: string; // e.g. "2023-06-02T00:00:00"
}
