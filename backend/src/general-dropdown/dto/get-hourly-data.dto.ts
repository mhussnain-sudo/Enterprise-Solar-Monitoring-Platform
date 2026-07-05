import {
    IsArray,
    ArrayNotEmpty,
    IsString,
    IsBoolean,
    ValidateNested,
    IsOptional,
    ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ComparePlantGroupDto {
    @IsString()
    plant: string; // plant name

    @IsArray()
    @ArrayNotEmpty()
    @IsString({ each: true })
    ids: string[]; // all IDs belonging to this plant
}

export class CompareItemDto {
    @IsArray()
    @ArrayNotEmpty()
    @ValidateNested({ each: true })
    @Type(() => ComparePlantGroupDto)
    plants: ComparePlantGroupDto[]; // each group = one plant and its IDs

    @IsArray()
    @IsString({ each: true })
    @ValidateIf(o => o.params !== undefined && o.params !== null) // Only validate if params exists
    params: string[]; // parameters to compare - now optional
}

export class CompareHourlyDataDto {
    @IsOptional()
    @IsString()
    startDate?: string;

    @IsOptional()
    @IsString()
    endDate?: string;

    @IsOptional()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => CompareItemDto)
    primary?: CompareItemDto[];

    @IsOptional()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => CompareItemDto)
    secondary?: CompareItemDto[];

    @IsOptional()
    @IsString()
    resolution?: string;

    @IsOptional()
    @IsBoolean()
    kpitoggle?: boolean

    @IsString()
    @IsOptional()
    timezone?: string
}