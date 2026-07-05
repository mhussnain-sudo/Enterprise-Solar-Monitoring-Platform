import { Schema, Prop, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ collection: 'HR_IL_PRD' })
export class StringHour extends Document {
  @Prop({ required: true })
  Day_Hour: string;
  @Prop({ required: true })
  Plant: string;

  @Prop({ required: true })
  P_abd: number;
}

export const StringHourSchema = SchemaFactory.createForClass(StringHour);
