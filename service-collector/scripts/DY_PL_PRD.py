from pymongo import MongoClient
import pandas as pd

# MongoDB connection
client = MongoClient("mongodb://localhost:27017/")  # Update if needed

# Tags to aggregate
tags = [
    "dischargeCap",
    "radiation_intensity",
    "inverter_power",
    "inverterYield",
    "power_profit",
    "theory_power",
    "PVYield",
    "ongrid_power",
    "chargeCap",
    "selfProvide"
]

def process_database(db_name):
    source_collection = client[db_name]["HR_PL_PRD"]
    destination_collection = client[db_name]["DY_PL_PRD"]

    print(f"🔄 Processing database: {db_name}")

    # Get last processed date to avoid reprocessing
    last_entry = destination_collection.find_one(sort=[("timestamp", -1)], projection={"timestamp": 1, "stationCode": 1})
    last_date = pd.to_datetime(last_entry["timestamp"]).date() if last_entry else None

    # Query to get only new data
    query = {}
    if last_date:
        query["collectTime"] = {"$gte": int(pd.Timestamp(last_date).timestamp() * 1000)}

    raw_data = list(source_collection.find(query))
    if not raw_data:
        print(f"⚠️ No new records in {db_name}")
        return

    # Prepare records
    records = []
    for doc in raw_data:
        collect_time = doc["collectTime"]
        if isinstance(collect_time, dict) and "$numberLong" in collect_time:
            collect_time = int(collect_time["$numberLong"])
        date = pd.to_datetime(collect_time, unit="ms").date()

        row = {
            "stationCode": doc["stationCode"],
            "date": date,
            "Plant": doc.get("Plant"),
            "City": doc.get("City"),
            "Province": doc.get("Province"),
            "Plant Capacity": doc.get("Plant Capacity"),
            **{tag: doc.get("dataItemMap", {}).get(tag, 0) for tag in tags}
        }
        records.append(row)

    # Convert to DataFrame
    df = pd.DataFrame(records)
    for tag in tags:
        df[tag] = pd.to_numeric(df[tag], errors="coerce").fillna(0)

    # Group by daily station-level
    grouped = df.groupby(
        ["stationCode", "Plant", "City", "Province", "Plant Capacity", "date"]
    )[tags].sum().reset_index()

    # Prepare for Mongo insert
    existing_keys = set(
        (doc["timestamp"], doc["stationCode"]) 
        for doc in destination_collection.find({}, {"timestamp": 1, "stationCode": 1})
    )

    final_docs = []
    for _, row in grouped.iterrows():
        doc = {
            "stationCode": row["stationCode"],
            "Plant": row["Plant"],
            "City": row["City"],
            "Province": row["Province"],
            "Plant Capacity": row["Plant Capacity"],
            "timestamp": str(row["date"]),
            "dataItemMap": {tag: row[tag] for tag in tags}
        }
        if (doc["timestamp"], doc["stationCode"]) not in existing_keys:
            final_docs.append(doc)

    # Insert
    if final_docs:
        destination_collection.insert_many(final_docs)
        print(f"✅ Inserted {len(final_docs)} new daily records into {db_name}.DY_PL_PRD")
    else:
        print(f"⏩ No new records to insert in {db_name}.")

def main():
    # Filter for only dynamic station DBs (e.g., shams_*)
    for db_name in client.list_database_names():
        if db_name.startswith("shams_"):
            try:
                if "HR_PL_PRD" in client[db_name].list_collection_names():
                    process_database(db_name)
            except Exception as e:
                print(f"❌ Error processing {db_name}: {e}")

if __name__ == "__main__":
    main()
