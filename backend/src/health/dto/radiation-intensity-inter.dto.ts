import { IsNotEmpty, IsString, IsIn } from 'class-validator';

export class RadiationIntensityInterDto {
  @IsNotEmpty()
  @IsString()
  date: string;

  @IsNotEmpty()
  @IsString()
  plant1: string;

  @IsNotEmpty()
  @IsString()
  plant2: string;

  @IsNotEmpty()
  @IsIn([1, 2])
  option: number;
}
