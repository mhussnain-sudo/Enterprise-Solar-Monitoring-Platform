import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type GTHourDocument = GTHourly & Document;

@Schema({ collection: 'HR_GT_IL_PRD' })
export class GTHourly {
  @Prop({ type: String })
  Day_Hour: string;

  @Prop({ type: String })
  sn: string;

  @Prop({ type: Number })
  temperature: number;
}

export const GTHourSchema = SchemaFactory.createForClass(GTHourly);
