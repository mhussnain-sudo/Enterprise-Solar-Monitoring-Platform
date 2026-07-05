from pymongo import MongoClient, ReplaceOne
import pandas as pd
import time

# ============ CONFIGURATION ============
BATCH_SIZE = 1000  # Number of records to insert per batch

# Connect to MongoDB
client = MongoClient("mongodb://localhost:27017/")

def merge_collections_for_plant(db_name):
    db = client[db_name]

    string_col = db["DY_IL_PRD"]
    plant_col = db["DY_PL_PRD"]
    merged_col = db["DY_IL_PL_PRD"]

    print(f"\n🔄 Merging for: {db_name}")
    start_time = time.time()

    # Load all plant-level data into a dict by date
    plant_data = list(plant_col.find({}))
    plant_map = {}
    for doc in plant_data:
        ts = str(doc.get("timestamp")).strip()
        if ts:
            plant_map[ts] = {
                "data": doc.get("dataItemMap", {}),
                "City": doc.get("City", None)
            }

    # Load all string-level data
    string_data = list(string_col.find({}))

    merged_docs = []

    for doc in string_data:
        try:
            date_str = pd.to_datetime(doc["Day"]).strftime("%Y-%m-%d")
        except Exception as e:
            print(f"⚠️ Error parsing Day: {doc.get('Day')} | Error: {e}")
            continue

        plant_metrics = plant_map.get(date_str, {}).get("data", {})
        city_value = plant_map.get(date_str, {}).get("City")

        # Build merged map from string + plant
        combined_map = {
            "i": float(doc.get("i", 0)),
            "u": float(doc.get("u", 0)),
            "P_abd": float(doc.get("P_abd", 0)),
            "Province": doc.get("Province"),
            "Latitude": doc.get("Latitude", 0),
            "Longitude": doc.get("Longitude", 0),
            "Plant Capacity": doc.get("Plant Capacity"),
            "Plant": doc.get("Plant"),
            "sn": doc.get("sn"),
            "MPPT": doc.get("MPPT"),
            "Strings": doc.get("Strings"),
            "Watt/String": doc.get("Watt/String")
        }

        # Add plant metrics if not already present
        for k, v in plant_metrics.items():
            if k not in combined_map:
                combined_map[k] = v

        # Assign City
        if city_value:
            combined_map["City"] = city_value
        elif "Faisalabad" in doc.get("Plant", ""):
            combined_map["City"] = "Faisalabad"

        # Build merged document with composite _id to prevent duplicates
        merged_doc = {
            "_id": {
                "stationCode": doc.get("sn"),
                "timestamp": date_str,
                "Strings": doc.get("Strings")
            },
            "stationCode": doc.get("sn"),
            "timestamp": date_str,
            "dataItemMap": combined_map
        }

        merged_docs.append(merged_doc)

    if merged_docs:
        # Insert in batches with upsert to prevent duplicates
        total_inserted = 0
        total_updated = 0
        batch_num = 0
        
        for i in range(0, len(merged_docs), BATCH_SIZE):
            batch = merged_docs[i:i + BATCH_SIZE]
            operations = []
            
            for doc in batch:
                filter_query = {"_id": doc["_id"]}
                operations.append(ReplaceOne(filter_query, doc, upsert=True))
            
            # Execute bulk write
            bulk_result = merged_col.bulk_write(operations, ordered=False)
            total_inserted += bulk_result.upserted_count
            total_updated += bulk_result.modified_count
            batch_num += 1
            print(f"  📦 Batch {batch_num}: {bulk_result.upserted_count} inserted, {bulk_result.modified_count} updated")
        
        elapsed = time.time() - start_time
        print(f"✅ {db_name}: {total_inserted} inserted, {total_updated} updated ({len(merged_docs)} total) in {elapsed:.2f}s")
    else:
        print(f"⏩ {db_name}: No records to insert")

def main():
    for db_name in client.list_database_names():
        if db_name.startswith("shams_") and {"DY_IL_PRD", "DY_PL_PRD"}.issubset(set(client[db_name].list_collection_names())):
            try:
                merge_collections_for_plant(db_name)
            except Exception as e:
                print(f"❌ {db_name} error: {e}")

if __name__ == "__main__":
    main()
