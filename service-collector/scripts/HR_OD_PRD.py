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

tags_to_divide_and_average = [
    "active_power", "active_power_a", "active_power_b", "active_power_c"
]

tags_to_average = [
    "a_i", "a_u", "ab_u", "active_cap", "b_i", "b_u", "bc_u", "c_i", "c_u", "ca_u",
    "forward_reactive_cap", "grid_frequency", "positive_active_peak",
    "positive_active_power", "positive_active_top", "positive_active_valley",
    "positive_reactive_peak", "positive_reactive_power", "positive_reactive_top",
    "positive_reactive_valley", "power_factor", "reactive_power",
    "reactive_power_a", "reactive_power_b", "reactive_power_c",
    "reverse_active_cap", "reverse_active_peak", "reverse_active_power",
    "reverse_active_top", "reverse_active_valley", "reverse_reactive_cap",
    "reverse_reactive_peak", "reverse_reactive_power", "reverse_reactive_top",
    "reverse_reactive_valley", "total_apparent_power"
]

def get_numeric_fields(doc):
    return [
        k for k, v in doc.items()
        if isinstance(v, (int, float)) and k not in ["Latitude", "Longitude"]
    ]

def process_device_type(source, target, db_name, device_type, target_date, pipeline_stages):
    """Process a specific device type with upsert and batch processing"""
    
    # Use cursor with allowDiskUse for large datasets
    cursor = source.aggregate(pipeline_stages, allowDiskUse=True)
    
    # Process in batches using cursor
    total_processed = 0
    total_inserted = 0
    total_updated = 0
    batch_num = 0
    operations = []
    
    for doc in cursor:
        # Create filter based on the _id if it exists, otherwise use unique fields
        if "_id" in doc and doc["_id"] != 0:
            filter_query = {"_id": doc["_id"]}
        else:
            # Use composite key from grouping fields
            filter_query = {
                "sn": doc.get("sn"),
                "Plant": doc.get("Plant"),
                "Day_Hour": doc.get("Day_Hour"),
                "Device Type": doc.get("Device Type")
            }
        
        operations.append(ReplaceOne(filter_query, doc, upsert=True))
        
        # Execute batch when it reaches BATCH_SIZE
        if len(operations) >= BATCH_SIZE:
            batch_num += 1
            bulk_result = target.bulk_write(operations, ordered=False)
            total_processed += len(operations)
            total_inserted += bulk_result.upserted_count
            total_updated += bulk_result.modified_count
            print(f"  📦 Batch {batch_num}: {bulk_result.upserted_count} inserted, {bulk_result.modified_count} updated")
            operations = []  # Reset for next batch
    
    # Process remaining operations
    if operations:
        batch_num += 1
        bulk_result = target.bulk_write(operations, ordered=False)
        total_processed += len(operations)
        total_inserted += bulk_result.upserted_count
        total_updated += bulk_result.modified_count
        print(f"  📦 Batch {batch_num}: {bulk_result.upserted_count} inserted, {bulk_result.modified_count} updated")
    
    return total_processed, total_inserted, total_updated

for db_name in client.list_database_names():
    if not db_name.startswith("shams_") or db_name == "shams_admin":
        continue

    db = client[db_name]
    if "FM_OD_PRD" not in db.list_collection_names():
        print(f"⏩ Skipping {db_name} — 'FM_OD_PRD' not found.")
        continue

    source = db["FM_OD_PRD"]
    target = db["HR_OD_PRD"]

    # Create index on Day_Hour for faster queries
    try:
        source.create_index("Day_Hour")
    except:
        pass  # Index might already exist

    print(f"⚙️  Processing {db_name}...")
    db_start_time = time.time()

    # ==== POWER SENSOR ====
    match_power = {
        "Device Type": "Power Sensor(Export+import meter)",
        "Day_Hour": {"$regex": f"^{target_date} "}
    }

    set_power = {
        **{tag: {"$divide": [{"$multiply": [f"${tag}", -1]}, 1000]} for tag in tags_to_divide_and_average}
    }

    group_power = {
        "_id": {
            "sn": "$sn", "Plant": "$Plant", "Province": "$Province",
            "Day_Hour": "$Day_Hour", "Latitude": "$Latitude", "Longitude": "$Longitude",
            "Day": "$Day", "Device Type": "$Device Type"
        },
        **{tag: {"$avg": f"${tag}"} for tag in tags_to_divide_and_average},
        **{tag: {"$avg": f"${tag}"} for tag in tags_to_average}
    }

    project_power = {
        "sn": "$_id.sn", "Plant": "$_id.Plant", "Province": "$_id.Province",
        "Day_Hour": "$_id.Day_Hour", "Latitude": "$_id.Latitude", "Longitude": "$_id.Longitude",
        "Day": "$_id.Day", "Device Type": "$_id.Device Type",
        **{tag: 1 for tag in tags_to_divide_and_average},
        **{tag: 1 for tag in tags_to_average}
    }

    try:
        print(f"  🔌 Processing Power Sensor...")
        pipeline_power = [
            {"$match": match_power},
            {"$set": set_power},
            {"$group": group_power},
            {"$project": project_power}
        ]
        
        total, inserted, updated = process_device_type(source, target, db_name, "Power Sensor", target_date, pipeline_power)
        
        if total > 0:
            print(f"  ✅ Power Sensor: {inserted} inserted, {updated} updated ({total} total)")
        else:
            print(f"  ⚠️ Power Sensor: No data found for {target_date}")
    except Exception as e:
        print(f"  ❌ Power Sensor: {e}")

    # ==== EMI ====
    match_emi = {
        "Device Type": "EMI",
        "Day_Hour": {"$regex": f"^{target_date} "}
    }

    sample_emi = source.find_one({"Device Type": "EMI"})
    if sample_emi:
        numeric_fields = get_numeric_fields(sample_emi)

        group_emi = {
            "_id": {
                "sn": "$sn", "Plant": "$Plant", "Province": "$Province",
                "Day_Hour": "$Day_Hour", "Latitude": "$Latitude", "Longitude": "$Longitude",
                "Day": "$Day", "Device Type": "$Device Type"
            },
            **{field: {"$avg": f"${field}"} for field in numeric_fields}
        }

        project_emi = {
            "sn": "$_id.sn", "Plant": "$_id.Plant", "Province": "$_id.Province",
            "Day_Hour": "$_id.Day_Hour", "Latitude": "$_id.Latitude", "Longitude": "$_id.Longitude",
            "Day": "$_id.Day", "Device Type": "$_id.Device Type",
            **{field: 1 for field in numeric_fields}
        }

        try:
            print(f"  📡 Processing EMI...")
            pipeline_emi = [
                {"$match": match_emi},
                {"$group": group_emi},
                {"$project": project_emi}
            ]
            
            total, inserted, updated = process_device_type(source, target, db_name, "EMI", target_date, pipeline_emi)
            
            if total > 0:
                print(f"  ✅ EMI: {inserted} inserted, {updated} updated ({total} total)")
            else:
                print(f"  ⚠️ EMI: No data found for {target_date}")
        except Exception as e:
            print(f"  ❌ EMI: {e}")

    db_elapsed = time.time() - db_start_time
    print(f"✅ {db_name} completed in {db_elapsed:.2f}s\n")

print("🏁 All done. HR_OD_PRD updated for all relevant databases.")