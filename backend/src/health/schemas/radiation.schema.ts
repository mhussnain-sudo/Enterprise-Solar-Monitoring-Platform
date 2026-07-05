import { Schema, Prop, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ collection: 'HR_PL_PRD' })
export class RadiationData extends Document {
  @Prop({ required: true })
  Plant: string;

  @Prop({ required: true })
  timestamp: string;

  @Prop({ required: true })
  collectTime: Number;

  @Prop({ type: Object, default: {} })
  dataItemMap: {
    radiation_intensity?: number;
    inverter_power: Number;
  };
}

export const RadiationDataSchema = SchemaFactory.createForClass(RadiationData);
