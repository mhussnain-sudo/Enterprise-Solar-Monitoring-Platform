import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
export type PlantNameDocument = PlantName & Document;
@Schema({ collection: 'PL_Static', timestamps: true }) // Setting collection name
export class PlantName {
  @Prop({ type: String })
  stationName: string;
}
export const PlantNameSchema = SchemaFactory.createForClass(PlantName);
