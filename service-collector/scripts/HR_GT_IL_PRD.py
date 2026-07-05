from pymongo import MongoClient, ReplaceOne
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import time

# ============ CONFIGURATION ============
# Set the target date to process (None = yesterday, or specify like "2025-12-07")
TARGET_DATE = None  # Change this to process a specific date, e.g., "2025-12-08"
BATCH_SIZE = 200   # Number of records to insert per batch

# MongoDB connection
client = MongoClient("mongodb://localhost:27017/")

# Calculate target date
if TARGET_DATE is None:
    pakistan_tz = ZoneInfo("Asia/Karachi")
    now_pkt = datetime.now(pakistan_tz)
    target_date = (now_pkt - timedelta(days=1)).strftime("%Y-%m-%d")
else:
    target_date = TARGET_DATE

print(f"🗓️  Processing data for: {target_date}\n")

# Loop through each shams_* database
for db_name in client.list_database_names():
    if not db_name.startswith("shams_") or db_name == "shams_admin":
        continue

    db = client[db_name]

    # Ensure source collection exists
    if "FM_IL_PRD" not in db.list_collection_names():
        print(f"⏩ Skipping {db_name} — 'FM_IL_PRD' not found.")
        continue

    source_collection = db["FM_IL_PRD"]
    target_collection = db["HR_GT_IL_PRD"]

    # Create index on Day_Hour for faster queries
    try:
        source_collection.create_index("Day_Hour")
    except:
        pass  # Index might already exist

    print(f"⚙️  Processing {db_name}...")
    start_time = time.time()

    # Debug: Check if data exists for this date
    sample_count = source_collection.count_documents({
        "Day_Hour": {"$regex": f"^{target_date} "},
        "Strings": "General Tags"
    })
    print(f"  📊 Found {sample_count} General Tags records matching {target_date}")
    
    # Show sample Day_Hour values for debugging
    if sample_count == 0:
        # Check what dates are available
        sample_docs = list(source_collection.find({"Strings": "General Tags"}, {"Day_Hour": 1}).limit(5))
        if sample_docs:
            sample_hours = [doc.get("Day_Hour", "N/A") for doc in sample_docs]
            print(f"  ℹ️  Sample Day_Hour values in collection: {sample_hours}")

    # Match records for the target date only (General Tags only)
    match_stage = {
        "$match": {
            "Day_Hour": {"$regex": f"^{target_date} "},
            "Strings": "General Tags"
        }
    }

    # Aggregation pipeline
    pipeline = [
        match_stage,
        {
            "$addFields": {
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
                "a_i": {"$avg": "$a_i"},
                "a_u": {"$avg": "$a_u"},
                "b_i": {"$avg": "$b_i"},
                "b_u": {"$avg": "$b_u"},
                "c_i": {"$avg": "$c_i"},
                "c_u": {"$avg": "$c_u"},
                "ab_u": {"$avg": "$ab_u"},
                "bc_u": {"$avg": "$bc_u"},
                "ca_u": {"$avg": "$ca_u"},
                "active_power": {"$avg": "$active_power"},
                "temperature": {"$avg": "$temperature"},
                "efficiency": {"$avg": "$efficiency"},
                "elec_freq": {"$avg": "$elec_freq"},
                "power_factor": {"$avg": "$power_factor"},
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
                "a_i": 1,
                "a_u": 1,
                "b_i": 1,
                "b_u": 1,
                "c_i": 1,
                "c_u": 1,
                "ab_u": 1,
                "bc_u": 1,
                "ca_u": 1,
                "active_power": 1,
                "temperature": 1,
                "efficiency": 1,
                "elec_freq": 1,
                "power_factor": 1,
                "String_Configured": {
                    "$cond": {"if": {"$eq": ["$String_Configured", 1]}, "then": 1, "else": None}
                }
            }
        }
    ]

    try:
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
            print(f"⚠️ No General Tags data found for {target_date} in {db_name}\n")
    except Exception as e:
        print(f"❌ {db_name}: Aggregation error — {e}\n")

print("🏁 Hourly GT aggregation complete for all databases.")
