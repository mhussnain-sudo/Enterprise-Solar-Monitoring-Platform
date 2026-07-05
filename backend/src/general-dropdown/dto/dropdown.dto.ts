import { IsOptional, IsArray, IsString, ArrayNotEmpty } from 'class-validator';

export class DropdownDto {
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true }) // Each element must be a string
  plants?: string[];
}
