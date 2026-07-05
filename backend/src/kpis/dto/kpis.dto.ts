import { IsOptional, IsString, IsArray, ArrayNotEmpty, IsBoolean } from 'class-validator';

export class kpisDto {
    @IsOptional()
    @IsString()
    startDate?: string;

    @IsOptional()
    @IsString()
    endDate?: string;

    @IsOptional()
    @IsString()
    startTime?: string;

    @IsOptional()
    @IsString()
    endTime?: string;

    // Accept a single string or an array of strings
    @IsOptional()
    @IsString({ each: true })
    @IsArray()
    @ArrayNotEmpty()
    plant?: string[];

    @IsOptional()
    @IsString({ each: true })
    @IsArray()
    @ArrayNotEmpty()
    kpiTypes?: string[];

    @IsOptional()
    @IsString()
    resolution?: string;

    @IsOptional()
    @IsBoolean()
    kpitoggle?: boolean

    @IsString()
    @IsOptional()
    timezone?:string
}
