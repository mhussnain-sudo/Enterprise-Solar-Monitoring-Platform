import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type SankeyDataDocument = SankeyData & Document;

@Schema({ collection: 'DY_IL_PRD' })
export class SankeyData {
  @Prop({ required: true })
  Day: string;

  @Prop({ required: true })
  Plant: string;

  @Prop()
  sn?: string;

  @Prop()
  MPPT?: string;

  @Prop()
  Strings?: string;

  @Prop()
  P_abd?: number;

  @Prop()
  i?: number;

  @Prop()
  u?: number;

  @Prop()
  Province?: string;

  @Prop()
  Latitude?: number;

  @Prop()
  Longitude?: number;

  @Prop()
  'Plant Capacity'?: string;

  @Prop()
  'Watt/String'?: string;
}

export const SankeyDataSchema = SchemaFactory.createForClass(SankeyData);
