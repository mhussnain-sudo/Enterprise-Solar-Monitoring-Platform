import { IsNotEmpty, IsOptional, IsString, IsIn } from 'class-validator';

export class GetHourlyValuesInterDto {
  @IsNotEmpty()
  @IsString()
  date: string;

  @IsOptional() @IsString() plant1?: string;
  @IsOptional() @IsString() inverter1?: string;
  @IsOptional() @IsString() mppt1?: string;
  @IsOptional() @IsString() string1?: string;

  @IsOptional() @IsString() plant2?: string;
  @IsOptional() @IsString() inverter2?: string;
  @IsOptional() @IsString() mppt2?: string;
  @IsOptional() @IsString() string2?: string;


  @IsString()
  @IsIn(["power", "current", "voltage"], {
    message: "Invalid option. Choose from: power, current, voltage",
  })
  option: string;
}
