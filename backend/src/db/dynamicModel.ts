// filepath: src/common/dynamic-model.util.ts
import { Connection, Model, Schema } from 'mongoose';

export function getDynamicModel<T>(
    connection: Connection,
    name: string,
    schema: Schema,
    collectionName?: string,
): Model<T> {
    // ✅ Stable unique name per collection
    const uniqueModelName = `${name}_${collectionName}`;

    // This will naturally handle caching without conflicts
    return connection.model<T>(uniqueModelName, schema, collectionName);
}