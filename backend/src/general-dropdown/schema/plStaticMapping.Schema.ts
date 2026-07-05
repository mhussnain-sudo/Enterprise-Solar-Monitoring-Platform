import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ collection: 'mapping' })
export class MappingSheetData {
  @Prop({ required: true })
  GridConnectionDate: string; // "28-Nov-22"

  @Prop({ required: true })
  DeviceStatus: string; // "Running"

  @Prop({ required: true })
  DeviceName: string; // "ES2250064009"

  @Prop({ required: true })
  Plant: string; // "Coca_Cola_Hattar_1MWp"

  @Prop({ required: true })
  DeviceType: string; // "Inverter"

  @Prop()
  SoftwareVersion: string; // "V500R023C00SPC150"

  @Prop({ required: true })
  sn: string; // "ES2250064009"

  @Prop()
  SuperiorEquipment: string; // "Logger-1"

  @Prop()
  CommunicationDevice: string; // "Logger-1"

  @Prop()
  Model: string; // "SUN2000-100KTL-INM0"

  @Prop()
  SIMCardNumber: string; // "--"

  @Prop()
  CommissionedBy: string; // "M_Umer"

  @Prop()
  IPAddress: string; // "--"

  @Prop()
  DeviceNumber: string; // "NE=50432750"

  @Prop()
  SOH: string; // "--"

  @Prop()
  StringRealTime: string; // "PV5"

  @Prop()
  MPPT: string; // "MPPT3"

 @Prop()
  'Watt/String': string;

  @Prop()
  'Watt/Panel Configured': string;

  @Prop()
  'Watt/String Configured': string;

  @Prop()
  'String Configured': string;

  @Prop()
  Province: string; // "Punjab"

  @Prop()
  City: string; // "Haripur"

  @Prop()
  PlantCapacity: string; // "995.5"
}

export type MappingSheetDataDocument = MappingSheetData & Document;
export const MappingSheetDataSchema =
  SchemaFactory.createForClass(MappingSheetData);

export const MappingSheetDataCollectionName = 'mapping';
