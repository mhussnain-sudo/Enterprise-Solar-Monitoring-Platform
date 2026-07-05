import { IsInt, IsString } from 'class-validator';

export class DashCostDto {
  @IsInt()
  option: number;
  @IsString()
  plant: string;
}
