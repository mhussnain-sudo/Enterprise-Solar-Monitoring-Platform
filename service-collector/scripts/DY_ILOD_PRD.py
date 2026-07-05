from pymongo import MongoClient, ReplaceOne
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import time

# ============ CONFIGURATION ============
# Set the target date to process (None = yesterday, or specify like "2025-12-07")
TARGET_DATE = None  # Change this to process a specific date, e.g., "2025-12-08"
BATCH_SIZE_IL = 200   # Number of records to insert per batch for DY_IL_PRD
BATCH_SIZE_OD = 500   # Number of records to insert per batch for DY_OD_PRD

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

# ============ DY_OD_PRD CONFIGURATION ============
# Tags to sum for Power Sensor
tags_to_sum_power = [
    "active_power", "active_power_a", "active_power_b", "active_power_c", 
    "a_i", "a_u", "ab_u", "active_cap", "b_i", "b_u", "bc_u", "c_i", "c_u", 
    "ca_u", "forward_reactive_cap", "grid_frequency", "positive_active_peak", 
    "positive_active_power", "positive_active_top", "positive_active_valley", 
    "positive_reactive_peak", "positive_reactive_power", "positive_reactive_top", 
    "positive_reactive_valley", "power_factor", "reactive_power", 
    "reactive_power_a", "reactive_power_b", "reactive_power_c", 
    "reverse_active_cap", "reverse_active_peak", "reverse_active_power", 
    "reverse_active_top", "reverse_active_valley", "reverse_reactive_cap", 
    "reverse_reactive_peak", "reverse_reactive_power", "reverse_reactive_top", 
    "reverse_reactive_valley", "total_apparent_power"
]

# EMI tags
emi_sum_fields = [
    "radiant_line", "horiz_radiant_total", "horiz_radiant_line", "radiant_total"
]

emi_avg_fields = [
    "temperature", "wind_speed", "wind_direction", "pv_temperature"
]

# ============ PROCESSING FUNCTIONS ============

def process_dy_il_prd(db, db_name, target_date):
    """Process DY_IL_PRD collection from HR_IL_PRD"""
    if "HR_IL_PRD" not in db.list_collection_names():
        print(f"  ⏩ Skipping DY_IL_PRD — HR_IL_PRD not found.")
        return

    source_collection = db["HR_IL_PRD"]
    target_collection = db["DY_IL_PRD"]

    # Create index on Day_Hour for faster queries
    try:
        source_collection.create_index("Day_Hour")
    except:
        pass  # Index might already exist

    print(f"  ⚙️  Processing DY_IL_PRD...")
    start_time = time.time()

    # Match records for the target date only
    # Day_Hour format is "2025-12-08 18" (hourly), so we match using regex
    match_stage = {
        "$match": {
            "Day_Hour": {"$regex": f"^{target_date} "},
            "String_Configured": 1
        }
    }

    # Aggregation pipeline
    pipeline = [
        match_stage,
        {
            "$addFields": {
                "Day": {"$substr": ["$Day_Hour", 0, 10]}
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
                    "Day": "$Day"
                },
                "i": {"$sum": "$i"},
                "u": {"$avg": "$u"},
                "P_abd": {"$sum": "$P_abd"}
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
                "Day": "$_id.Day",
                "i": 1,
                "u": 1,
                "P_abd": 1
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
            if len(operations) >= BATCH_SIZE_IL:
                batch_num += 1
                bulk_result = target_collection.bulk_write(operations, ordered=False)
                total_processed += len(operations)
                total_inserted += bulk_result.upserted_count
                total_updated += bulk_result.modified_count
                print(f"    📦 Batch {batch_num}: {bulk_result.upserted_count} inserted, {bulk_result.modified_count} updated")
                operations = []  # Reset for next batch
        
        # Process remaining operations
        if operations:
            batch_num += 1
            bulk_result = target_collection.bulk_write(operations, ordered=False)
            total_processed += len(operations)
            total_inserted += bulk_result.upserted_count
            total_updated += bulk_result.modified_count
            print(f"    📦 Batch {batch_num}: {bulk_result.upserted_count} inserted, {bulk_result.modified_count} updated")
        
        elapsed = time.time() - start_time
        if total_processed > 0:
            print(f"  ✅ DY_IL_PRD: {total_inserted} inserted, {total_updated} updated ({total_processed} total) in {elapsed:.2f}s")
        else:
            print(f"  ⚠️ DY_IL_PRD: No data found for {target_date}")
    except Exception as e:
        print(f"  ❌ DY_IL_PRD: Error — {e}")


def process_dy_od_prd(db, db_name, target_date):
    """Process DY_OD_PRD collection from HR_OD_PRD"""
    if "HR_OD_PRD" not in db.list_collection_names():
        print(f"  ⏩ Skipping DY_OD_PRD — HR_OD_PRD not found.")
        return

    source = db["HR_OD_PRD"]
    target = db["DY_OD_PRD"]

    print(f"  ⚙️  Processing DY_OD_PRD...")

    # Get last inserted Day in target collection
    last_entry = target.find_one(sort=[("Day", -1)], projection={"Day": 1})
    start_time_filter = last_entry["Day"] if last_entry else None

    # ========== POWER SENSOR PIPELINE ==========
    match_power = {
        "Device Type": "Power Sensor(Export+import meter)",
        "Day": {"$gt": start_time_filter} if start_time_filter else {"$exists": True}
    }

    group_power = {
        "_id": {
            "sn": "$sn", "Plant": "$Plant", "Province": "$Province", 
            "Latitude": "$Latitude", "Longitude": "$Longitude", 
            "Day": "$Day", "Device Type": "$Device Type"
        },
        **{tag: {"$sum": f"${tag}"} for tag in tags_to_sum_power}
    }

    project_power = {
        "_id": 0,
        "sn": "$_id.sn", "Plant": "$_id.Plant", "Province": "$_id.Province",
        "Latitude": "$_id.Latitude", "Longitude": "$_id.Longitude", 
        "Day": "$_id.Day", "Device Type": "$_id.Device Type",
        **{tag: 1 for tag in tags_to_sum_power}
    }

    try:
        print(f"    🔌 Processing Power Sensor...")
        power_result = list(source.aggregate([
            {"$match": match_power},
            {"$group": group_power},
            {"$project": project_power}
        ]))

        if power_result:
            target.insert_many(power_result, ordered=False)
            print(f"    ✅ Power Sensor: {len(power_result)} records inserted")
        else:
            print(f"    ⚠️ Power Sensor: No new data")
    except Exception as e:
        print(f"    ❌ Power Sensor: Error — {e}")

    # ========== EMI PIPELINE ==========
    match_emi = {
        "Device Type": "EMI",
        "Day": {"$gt": start_time_filter} if start_time_filter else {"$exists": True}
    }

    group_emi = {
        "_id": {
            "sn": "$sn", "Plant": "$Plant", "Province": "$Province", 
            "Latitude": "$Latitude", "Longitude": "$Longitude", 
            "Day": "$Day", "Device Type": "$Device Type", "devId": "$devId"
        },
        **{field: {"$sum": f"${field}"} for field in emi_sum_fields},
        **{field: {"$avg": f"${field}"} for field in emi_avg_fields}
    }

    project_emi = {
        "_id": 0,
        "sn": "$_id.sn", "Plant": "$_id.Plant", "Province": "$_id.Province",
        "Latitude": "$_id.Latitude", "Longitude": "$_id.Longitude", 
        "Day": "$_id.Day", "Device Type": "$_id.Device Type", "devId": "$_id.devId",
        **{field: 1 for field in emi_sum_fields + emi_avg_fields}
    }

    try:
        print(f"    📡 Processing EMI...")
        emi_result = list(source.aggregate([
            {"$match": match_emi},
            {"$group": group_emi},
            {"$project": project_emi}
        ]))

        if emi_result:
            target.insert_many(emi_result, ordered=False)
            print(f"    ✅ EMI: {len(emi_result)} records inserted")
        else:
            print(f"    ⚠️ EMI: No new data")
    except Exception as e:
        print(f"    ❌ EMI: Error — {e}")

    print(f"  ✅ DY_OD_PRD processing completed")


# ============ MAIN PROCESSING LOOP ============
all_dbs = client.list_database_names()
for db_name in all_dbs:
    if not db_name.startswith("shams_") or db_name == "shams_admin":
        continue

    db = client[db_name]
    
    # Check if at least one required collection exists
    has_hr_il = "HR_IL_PRD" in db.list_collection_names()
    has_hr_od = "HR_OD_PRD" in db.list_collection_names()
    
    if not has_hr_il and not has_hr_od:
        print(f"⏩ Skipping {db_name} — Neither HR_IL_PRD nor HR_OD_PRD found.")
        continue

    print(f"🔄 Processing: {db_name}")
    db_start_time = time.time()

    # Process DY_IL_PRD
    if has_hr_il:
        process_dy_il_prd(db, db_name, target_date)
    
    # Process DY_OD_PRD
    if has_hr_od:
        process_dy_od_prd(db, db_name, target_date)

    db_elapsed = time.time() - db_start_time
    print(f"✅ {db_name} completed in {db_elapsed:.2f}s\n")

print("🏁 Daily aggregation from HR → DY completed for all databases.")
