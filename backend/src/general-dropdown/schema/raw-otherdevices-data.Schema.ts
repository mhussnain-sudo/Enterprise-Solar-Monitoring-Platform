import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ collection: 'FM_OD_PRD' })
export class RawOtherDevicesData {
    @Prop({ type: Types.ObjectId })
    _id: Types.ObjectId;

    @Prop({ required: true })
    sn: string;

    @Prop({ required: true, type: Number })
    devId: number;

    @Prop({ required: true, type: Number })
    collectTime: number;

    @Prop({ required: true })
    timestamp: string;

    @Prop({ required: true })
    Strings: string;

    @Prop({ required: true, type: Number })
    active_cap: number;

    @Prop({ required: true, type: Number })
    power_factor: number;

    @Prop({ required: true, type: Number })
    a_i: number;

    @Prop({ required: true, type: Number })
    c_i: number;

    @Prop({ required: true, type: Number })
    b_i: number;

    @Prop({ required: true, type: Number })
    reverse_reactive_valley: number;

    @Prop({ required: true, type: Number })
    positive_reactive_peak: number;

    @Prop({ required: true, type: Number })
    reverse_reactive_peak: number;

    @Prop({ required: true, type: Number })
    reverse_active_peak: number;

    @Prop({ required: true, type: Number })
    positive_active_peak: number;

    @Prop({ required: true, type: Number })
    a_u: number;

    @Prop({ required: true, type: Number })
    reactive_power: number;

    @Prop({ required: true, type: Number })
    c_u: number;

    @Prop({ required: true, type: Number })
    total_apparent_power: number;

    @Prop({ required: true, type: Number })
    bc_u: number;

    @Prop({ required: true, type: Number })
    b_u: number;

    @Prop({ required: true, type: Number })
    reverse_active_cap: number;

    @Prop({ required: true, type: Number })
    reverse_reactive_power: number;

    @Prop({ required: true, type: Number })
    positive_reactive_top: number;

    @Prop({ required: true, type: Number })
    active_power_b: number;

    @Prop({ required: true, type: Number })
    active_power_a: number;

    @Prop({ required: true, type: Number })
    positive_active_top: number;

    @Prop({ required: true, type: Number })
    reverse_reactive_cap: number;

    @Prop({ required: true, type: Number })
    positive_active_power: number;

    @Prop({ required: true, type: Number })
    positive_active_valley: number;

    @Prop({ required: true, type: Number })
    reverse_reactive_top: number;

    @Prop({ required: true, type: Number })
    reverse_active_power: number;

    @Prop({ required: true, type: Number })
    reverse_active_top: number;

    @Prop({ required: true, type: Number })
    reactive_power_a: number;

    @Prop({ required: true, type: Number })
    forward_reactive_cap: number;

    @Prop({ required: true, type: Number })
    reactive_power_b: number;

    @Prop({ required: true, type: Number })
    reactive_power_c: number;

    @Prop({ required: true, type: Number })
    reverse_active_valley: number;

    @Prop({ required: true, type: Number })
    active_power: number;

    @Prop({ required: true, type: Number })
    ab_u: number;

    @Prop({ required: true, type: Number })
    ca_u: number;

    @Prop({ required: true, type: Number })
    positive_reactive_power: number;

    @Prop({ required: true, type: Number })
    active_power_c: number;

    @Prop({ required: true, type: Number })
    grid_frequency: number;

    @Prop({ required: true, type: Number })
    positive_reactive_valley: number;

    @Prop({ required: true, type: Number })
    radiant_line: number;

    @Prop({ required: true, type: Number })
    horiz_radiant_total: number;

    @Prop({ required: true, type: Number })
    horiz_radiant_line: number;

    @Prop({ required: true, type: Number })
    temperature: number;

    @Prop({ required: true, type: Number })
    wind_speed: number;

    @Prop({ required: true, type: Number })
    wind_direction: number;

    @Prop({ required: true, type: Number })
    radiant_total: number;

    @Prop({ required: true, type: Number })
    pv_temperature: number;

    @Prop({ required: true })
    Day: string;

    @Prop({ required: true, type: Number })
    Hour: number;

    @Prop({ required: true })
    Day_Hour: string;

    @Prop({ required: true })
    Plant: string;

    @Prop({ required: true })
    'Device Type': string;

    @Prop({ required: true })
    Province: string;

    @Prop({ required: true })
    City: string;

    @Prop({ required: true })
    'Plant Capacity': string;

    @Prop({ required: true, type: Number })
    Latitude: number;

    @Prop({ required: true, type: Number })
    Longitude: number;
}

@Schema({ collection: 'FM_OD_PRD_Real' })
export class RawOtherDevicesRealTimeData {
    @Prop({ type: Types.ObjectId })
    _id: Types.ObjectId;

    @Prop({ required: true })
    sn: string;

    @Prop({ required: true, type: Number })
    devId: number;

    @Prop({ required: true, type: Number })
    collectTime: number;

    @Prop({ required: true })
    timestamp: string;

    @Prop({ required: true })
    Strings: string;

    @Prop({ required: true, type: Number })
    active_cap: number;

    @Prop({ required: true, type: Number })
    power_factor: number;

    @Prop({ required: true, type: Number })
    a_i: number;

    @Prop({ required: true, type: Number })
    c_i: number;

    @Prop({ required: true, type: Number })
    b_i: number;

    @Prop({ required: true, type: Number })
    reverse_reactive_valley: number;

    @Prop({ required: true, type: Number })
    positive_reactive_peak: number;

    @Prop({ required: true, type: Number })
    reverse_reactive_peak: number;

    @Prop({ required: true, type: Number })
    reverse_active_peak: number;

    @Prop({ required: true, type: Number })
    positive_active_peak: number;

    @Prop({ required: true, type: Number })
    a_u: number;

    @Prop({ required: true, type: Number })
    reactive_power: number;

    @Prop({ required: true, type: Number })
    c_u: number;

    @Prop({ required: true, type: Number })
    total_apparent_power: number;

    @Prop({ required: true, type: Number })
    bc_u: number;

    @Prop({ required: true, type: Number })
    b_u: number;

    @Prop({ required: true, type: Number })
    reverse_active_cap: number;

    @Prop({ required: true, type: Number })
    reverse_reactive_power: number;

    @Prop({ required: true, type: Number })
    positive_reactive_top: number;

    @Prop({ required: true, type: Number })
    active_power_b: number;

    @Prop({ required: true, type: Number })
    active_power_a: number;

    @Prop({ required: true, type: Number })
    positive_active_top: number;

    @Prop({ required: true, type: Number })
    reverse_reactive_cap: number;

    @Prop({ required: true, type: Number })
    positive_active_power: number;

    @Prop({ required: true, type: Number })
    positive_active_valley: number;

    @Prop({ required: true, type: Number })
    reverse_reactive_top: number;

    @Prop({ required: true, type: Number })
    reverse_active_power: number;

    @Prop({ required: true, type: Number })
    reverse_active_top: number;

    @Prop({ required: true, type: Number })
    reactive_power_a: number;

    @Prop({ required: true, type: Number })
    forward_reactive_cap: number;

    @Prop({ required: true, type: Number })
    reactive_power_b: number;

    @Prop({ required: true, type: Number })
    reactive_power_c: number;

    @Prop({ required: true, type: Number })
    reverse_active_valley: number;

    @Prop({ required: true, type: Number })
    active_power: number;

    @Prop({ required: true, type: Number })
    ab_u: number;

    @Prop({ required: true, type: Number })
    ca_u: number;

    @Prop({ required: true, type: Number })
    positive_reactive_power: number;

    @Prop({ required: true, type: Number })
    active_power_c: number;

    @Prop({ required: true, type: Number })
    grid_frequency: number;

    @Prop({ required: true, type: Number })
    positive_reactive_valley: number;

    @Prop({ required: true, type: Number })
    radiant_line: number;

    @Prop({ required: true, type: Number })
    horiz_radiant_total: number;

    @Prop({ required: true, type: Number })
    horiz_radiant_line: number;

    @Prop({ required: true, type: Number })
    temperature: number;

    @Prop({ required: true, type: Number })
    wind_speed: number;

    @Prop({ required: true, type: Number })
    wind_direction: number;

    @Prop({ required: true, type: Number })
    radiant_total: number;

    @Prop({ required: true, type: Number })
    pv_temperature: number;

    @Prop({ required: true })
    Day: string;

    @Prop({ required: true, type: Number })
    Hour: number;

    @Prop({ required: true })
    Day_Hour: string;

    @Prop({ required: true })
    Plant: string;

    @Prop({ required: true })
    'Device Type': string;

    @Prop({ required: true })
    Province: string;

    @Prop({ required: true })
    City: string;

    @Prop({ required: true })
    'Plant Capacity': string;

    @Prop({ required: true, type: Number })
    Latitude: number;

    @Prop({ required: true, type: Number })
    Longitude: number;
}

export type RawOtherDevicesDataDocument = RawOtherDevicesData & Document;
export const RawOtherDevicesDataSchema = SchemaFactory.createForClass(RawOtherDevicesData);

export type RawOtherDevicesRealTimeDataDocument = RawOtherDevicesRealTimeData & Document;
export const RawOtherDevicesRealTimeDataSchema = SchemaFactory.createForClass(RawOtherDevicesRealTimeData);

export const RawOtherDevicesDataCollectionName = 'FM_OD_PRD';
export const RawOtherDevicesRealTimeDataCollectionName = 'FM_OD_PRD_Real';