from pymongo import MongoClient, ReplaceOne
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import time

# ============ CONFIGURATION ============
# Set the target date to process (None = yesterday, or specify like "2025-12-07")
TARGET_DATE = None  # Change this to process a specific date, e.g., "2025-12-08"
BATCH_SIZE = 2000   # Number of records to insert per batch (increased for better performance)

# MongoDB connection
client = MongoClient("mongodb://localhost:27017/")

# Calculate target date using Pakistan timezone
if TARGET_DATE is None:
    pakistan_tz = ZoneInfo("Asia/Karachi")
    now_pkt = datetime.now(pakistan_tz)
    target_date = (now_pkt - timedelta(days=1)).strftime("%Y-%m-%d")
else:
    target_date = TARGET_DATE

print(f"🗓️  Processing data for: {target_date}\n")

# Loop through all databases
for db_name in client.list_database_names():
    if not db_name.startswith("shams_") or db_name == "shams_admin":
        continue

    db = client[db_name]

    if "FM_IL_PRD" not in db.list_collection_names():
        print(f"⏩ Skipping {db_name} — FM_IL_PRD not found.")
        continue

    source_collection = db["FM_IL_PRD"]
    target_collection = db["HR_IL_PRD"]

    # Create index on Day_Hour for faster queries (if not exists)
    try:
        source_collection.create_index("Day_Hour")
    except:
        pass  # Index might already exist

    print(f"⚙️  Processing {db_name}...")
    start_time = time.time()

    # Match records for the target date only
    # Day_Hour format is "2025-12-08 18" (hourly), so we match using regex
    match_stage = {
        "$match": {
            "Day_Hour": {
                "$regex": f"^{target_date} "
            },
            "Strings": {"$ne": "General Tags"}
        }
    }

    pipeline = [
        match_stage,
        {
            "$addFields": {
                "P_abd": {"$divide": [{"$multiply": ["$u", "$i"]}, 1000]},
                "Day_Tag": {"$dateFromString": {"dateString": {"$substr": ["$Day_Hour", 0, 10]}}}
            }
        },
        {
            "$group": {
                "_id": {
                    "Province": "$Province",
                    "Latitude": "$Latitude",
                    "Longitude": "$Longitude",
                    "Plant Capacity": "$Plant Capacity",
                    "Plant": "$Plant",
                    "sn": "$sn",
                    "MPPT": "$MPPT",
                    "Strings": "$Strings",
                    "Watt/String": "$Watt/String",
                    "Day_Hour": "$Day_Hour",
                },
                "i": {"$avg": "$i"},
                "u": {"$avg": "$u"},
                "P_abd": {"$avg": "$P_abd"},
                "String_Configured": {"$max": "$String Configured"}
            }
        },
        {
            "$project": {
                "Province": "$_id.Province",
                "Latitude": "$_id.Latitude",
                "Longitude": "$_id.Longitude",
                "Plant Capacity": "$_id.Plant Capacity",
                "Plant": "$_id.Plant",
                "sn": "$_id.sn",
                "MPPT": "$_id.MPPT",
                "Strings": "$_id.Strings",
                "Watt/String": "$_id.Watt/String",
                "Day_Hour": "$_id.Day_Hour",
                "Day_Tag": 1,
                "i": 1,
                "u": 1,
                "P_abd": 1,
                "String_Configured": {
                    "$cond": {"if": {"$eq": ["$String_Configured", 1]}, "then": 1, "else": None}
                }
            }
        }
    ]


    # Use cursor with allowDiskUse for large datasets (don't load all into memory)
    cursor = source_collection.aggregate(pipeline, allowDiskUse=True)
    
    # Process in batches using cursor
    total_processed = 0
    total_inserted = 0
    total_updated = 0
    batch_num = 0
    operations = []
    
    for doc in cursor:
        # The _id is the composite key from the grouping stage
        filter_query = {"_id": doc["_id"]}
        operations.append(ReplaceOne(filter_query, doc, upsert=True))
        
        # Execute batch when it reaches BATCH_SIZE
        if len(operations) >= BATCH_SIZE:
            batch_num += 1
            bulk_result = target_collection.bulk_write(operations, ordered=False)
            total_processed += len(operations)
            total_inserted += bulk_result.upserted_count
            total_updated += bulk_result.modified_count
            print(f"  📦 Batch {batch_num}: {bulk_result.upserted_count} inserted, {bulk_result.modified_count} updated")
            operations = []  # Reset for next batch
    
    # Process remaining operations
    if operations:
        batch_num += 1
        bulk_result = target_collection.bulk_write(operations, ordered=False)
        total_processed += len(operations)
        total_inserted += bulk_result.upserted_count
        total_updated += bulk_result.modified_count
        print(f"  📦 Batch {batch_num}: {bulk_result.upserted_count} inserted, {bulk_result.modified_count} updated")
    
    elapsed = time.time() - start_time
    if total_processed > 0:
        print(f"✅ {db_name}: {total_inserted} inserted, {total_updated} updated ({total_processed} total) in {elapsed:.2f}s\n")
    else:
        print(f"⚠️ No data found for {target_date} in {db_name}\n")

print("🏁 All databases processed.")

