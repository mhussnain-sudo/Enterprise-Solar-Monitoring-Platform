import { IsString } from 'class-validator';

export class PlantNameDto {
  @IsString({ message: 'Plant name must be a string' })
  stationName: string;
}
