import { Schema, Prop, SchemaFactory } from "@nestjs/mongoose";
import { Document } from "mongoose";

@Schema({ collection: "HR_IL_PRD" })
export class StringHour extends Document {
  @Prop({ required: true })
  Day_Hour: string;

  @Prop({ required: true })
  Plant: string;

  @Prop()
  sn: string; // Inverter Serial Number

  @Prop()
  MPPT: string;

  @Prop()
  Strings: string;

  @Prop()
  P_abd: number;
  @Prop()
  i?: number; // ✅ Added Current
  @Prop()
  u?: number; // ✅ Added Voltage
}

export const StringHourSchema = SchemaFactory.createForClass(StringHour);
