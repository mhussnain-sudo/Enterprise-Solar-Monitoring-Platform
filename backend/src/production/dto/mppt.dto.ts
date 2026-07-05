import { IsNotEmpty, IsString } from 'class-validator';

export class MpptRequestDto {
  @IsString()
  Plant: string;
  @IsNotEmpty()
  @IsString()
  devId: string;
}
