// schemas/power-production.schema.ts
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

class DataItemMap {
    @Prop({ type: Number, default: null })
    dischargeCap: number | null;

    @Prop({ type: Number, default: null })
    radiation_intensity: number | null;

    @Prop({ type: Number, default: null })
    inverter_power: number | null;

    @Prop({ type: Number, default: null })
    inverterYield: number | null;

    @Prop({ type: Number, default: null })
    power_profit: number | null;

    @Prop({ type: Number, default: null })
    theory_power: number | null;

    @Prop({ type: Number, default: null })
    PVYield: number | null;

    @Prop({ type: Number, default: null })
    ongrid_power: number | null;

    @Prop({ type: Number, default: null })
    chargeCap: number | null;

    @Prop({ type: Number, default: null })
    selfProvide: number | null;
}

const DataItemMapSchema = SchemaFactory.createForClass(DataItemMap);

@Schema({ collection: 'HR_PL_PRD' })
export class HRPLPRD extends Document {
    @Prop({ required: true })
    stationCode: string;

    @Prop({ required: true, type: Number })
    collectTime: number;

    @Prop({ required: true })
    timestamp: string;

    @Prop({ required: true })
    Plant: string;

    @Prop({ required: true, type: Number })
    'Plant Capacity': number; // Use quotes for field names with spaces

    @Prop({ required: true })
    City: string;

    @Prop({ required: true })
    Province: string;

    @Prop({ type: DataItemMapSchema, required: true })
    dataItemMap: DataItemMap;

    @Prop()
    _database: string;

    @Prop()
    _collection: string;
}

export const HRPLPRDSchema = SchemaFactory.createForClass(HRPLPRD);