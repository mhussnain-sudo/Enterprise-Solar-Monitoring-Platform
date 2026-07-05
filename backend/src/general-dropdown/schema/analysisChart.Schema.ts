import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

// PV Level Schema
@Schema({ _id: false })
export class PvData {
    @Prop({ required: true })
    pvId: string;

    @Prop({ required: true })
    pv_P_abd: number;

    @Prop({ required: true })
    pv_Capacity: number;

    @Prop({ required: true })
    specific_yield_PV: number;

    @Prop({ required: true })
    PR_PV: number;

    @Prop({ required: true })
    Deviation_PV: number;

    @Prop({ required: true })
    Deviation_SY_PV_inverter: number;
}

// MPPT Level Schema
@Schema({ _id: false })
export class MpptData {
    @Prop({ required: true })
    mpptId: string;

    @Prop({ required: true })
    mppt_P_abd: number;

    @Prop({ type: [PvData], required: true })
    pvs: PvData[];

    @Prop({ required: true })
    mppt_Capacity: number;

    @Prop({ required: true })
    specific_yield_MPPT: number;

    @Prop({ required: true })
    PR_MPPT: number;

    @Prop({ required: true })
    Deviation_MPPT: number;

    @Prop({ required: true })
    Deviation_SY_MPPT: number;
}

// SN (Serial Number/Inverter) Level Schema
@Schema({ _id: false })
export class SnData {
    @Prop({ required: true })
    snid: string;

    @Prop({ required: true })
    Inverter_P_abd: number;

    @Prop({ type: [MpptData], required: true })
    mppts: MpptData[];

    @Prop({ required: true })
    Inverter_capacity: number;

    @Prop({ required: true })
    specific_yield_SN: number;

    @Prop({ required: true })
    PR_SN: number;

    @Prop({ required: true })
    Deviation_SN: number;

    @Prop({ required: true })
    Deviation_SY_SN: number;
}

// Main Plant Data Schema - REMOVED hardcoded collection name
@Schema({ timestamps: true })
export class AnalysisChartData extends Document {
    @Prop({ type: Date, required: true, index: true })
    timestamp: Date;

    @Prop({ required: true, index: true })
    Plant: string;

    @Prop({ required: true })
    Day_Hour: string;

    @Prop({ required: true })
    Deviation_PL: number;

    @Prop({ required: true })
    PR_PL: number;

    @Prop({ required: true })
    Plant_P_abd: number;

    @Prop({ required: true })
    Plant_capacity: number;

    @Prop({ required: true })
    radiation_intensity: number;

    @Prop({ type: [SnData], required: true })
    sns: SnData[];

    @Prop({ required: true })
    specific_yield_PL: number;
}

export type AnalysisChartDataDocument = AnalysisChartData & Document;
export const AnalysisChartDataSchema = SchemaFactory.createForClass(AnalysisChartData);

// Create indexes
AnalysisChartDataSchema.index({ Plant: 1, timestamp: 1 });
AnalysisChartDataSchema.index({ "sns.snid": 1 });