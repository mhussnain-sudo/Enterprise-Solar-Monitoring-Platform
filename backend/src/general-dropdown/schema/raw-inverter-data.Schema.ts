import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ collection: 'FM_IL_PRD' })
export class RawInverterData {
  @Prop({ required: true, type: Number })
  devId: number;

  @Prop({ required: true, type: Number })
  collectTime: number;

  @Prop({ required: true, type: Object })
  dataItemMap: Record<string, any>;

  @Prop({ required: true })
  sn: string;

  @Prop({ required: true })
  stationCode: string;

  @Prop({ required: true })
  Plant: string;
}

@Schema({ collection: 'FM_IL_PRD_Real' })
export class RawInverterRealTimeData {
  @Prop({ required: true, type: Number })
  devId: number;

  @Prop({ required: true, type: Number })
  collectTime: number;

  @Prop({ required: true, type: Object })
  dataItemMap: Record<string, any>;

  @Prop({ required: true })
  sn: string;

  @Prop({ required: true })
  stationCode: string;

  @Prop({ required: true })
  Plant: string;
}

export type RawInverterDataDocument = RawInverterData & Document;
export const RawInverterDataSchema =
  SchemaFactory.createForClass(RawInverterData);

export type RawInverterRealTimeDataDocument = RawInverterRealTimeData &
  Document;
export const RawInverterRealTimeDataSchema = SchemaFactory.createForClass(
  RawInverterRealTimeData,
);

export const RawInverterDataCollectionName = 'FM_IL_PRD';
export const RawInverterRealTimeDataCollectionName = 'FM_IL_PRD_Real';
