import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ collection: 'FM_IL_PRD' }) 
export class FinalFormatRecord extends Document {
  @Prop()
  timestamp: string;

  @Prop()
  Plant: string;

  @Prop()
  sn: string;

  @Prop()
  MPPT: string;

  @Prop()
  Strings: string;

  @Prop()
  u: number;

  @Prop()
  i: number;
}

@Schema({ collection: 'HR_PL_PRD' })
export class RadiationData extends Document {
  @Prop({ required: true })
  Plant: string;

  @Prop({ required: true })
  timestamp: string;

  @Prop({ type: Object, default: {} })
  dataItemMap: {
    radiation_intensity?: number;
    inverter_power: Number;
  };
}

@Schema({collection:'FM_IL_PRD_Real'})
export class REALTIMERecord extends Document {
    @Prop()
    timestamp: string;

    @Prop()
    Plant: string;

    @Prop()
    sn: string;

    @Prop()
    MPPT: string;

    @Prop()
    Strings: string;

    @Prop()
    u: number;

    @Prop()
    i: number;
}

export const FinalFormatSchema =
    SchemaFactory.createForClass(FinalFormatRecord);
export const REALTIMESchema =
    SchemaFactory.createForClass(REALTIMERecord);
export const RadiationDataSchema = SchemaFactory.createForClass(RadiationData);
