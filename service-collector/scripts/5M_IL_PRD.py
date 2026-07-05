from pymongo import MongoClient
import pandas as pd
from datetime import datetime, date, timedelta, timezone
from zoneinfo import ZoneInfo
import re
import warnings
import time

warnings.filterwarnings("ignore")

# -----------------------------
# MongoDB Connection
# -----------------------------
MONGO_URI = "mongodb://localhost:27017/"

def create_mongo_client():
    return MongoClient(
        MONGO_URI,
        # Fast failure (don’t hang pipeline)
        serverSelectionTimeoutMS=10000,
        connectTimeoutMS=10000,
        # IMPORTANT: allow long batch inserts
        socketTimeoutMS=None,
        # Pooling tuned for single ETL script
        maxPoolSize=20,
        minPoolSize=2,
        waitQueueTimeoutMS=10000,

        # Reliability
        retryWrites=True,
        retryReads=True,

        # Observability
        appName="SHAMS_Daily_ETL",

        # Cleanup idle sockets
        maxIdleTimeMS=300000  # 5 minutes
    )

client = create_mongo_client()
all_dbs = client.list_database_names()


# -----------------------------
# Connection Health Check
# -----------------------------
def ensure_connection_alive(client, max_retries=3):
    """
    Ensure MongoDB connection is alive by pinging the server.
    Reconnect if necessary.
    """
    for attempt in range(max_retries):
        try:
            client.admin.command({"ping": 1})
            return True
        except Exception as e:
            print(f"⚠️ Connection check failed (attempt {attempt + 1}/{max_retries}): {e}")
            if attempt < max_retries - 1:
                time.sleep(2 ** attempt)  # Exponential backoff
            else:
                print(f"❌ Connection failed after {max_retries} attempts")
                return False
    return False

# -----------------------------
# Batch Insert Helper with Retry - WITH DELAY
# -----------------------------
def batch_insert_with_retry(collection, documents, batch_size=5000, max_retries=3, delay_between_batches=1):
    """
    Insert documents in ACTUAL batches with retry logic and delay to prevent database overload.
    """
    total_inserted = 0
    total_docs = len(documents)
    total_batches = (total_docs + batch_size - 1) // batch_size
    
    print(f"   📦 Starting batch insert: {total_docs} documents in {total_batches} batches of {batch_size}")
    
    # ⚡ Loop through documents in batches with delay
    for i in range(0, total_docs, batch_size):
        batch = documents[i:i+batch_size]
        batch_num = (i // batch_size) + 1
        retry_count = 0
        
        while retry_count < max_retries:
            try:
                # Insert THIS batch only
                result = collection.insert_many(batch, ordered=False)
                inserted_count = len(result.inserted_ids)
                total_inserted += inserted_count
                print(f"   ✅ Batch {batch_num}/{total_batches}: Inserted {inserted_count} documents")
                break  # Success, move to next batch
            except Exception as e:
                retry_count += 1
                if retry_count >= max_retries:
                    print(f"   ❌ Failed to insert batch {batch_num} after {max_retries} retries: {e}")
                    raise  # Re-raise after max retries
                else:
                    wait_time = 2 ** retry_count  # Exponential backoff: 2, 4, 8 seconds
                    print(f"   ⚠️ Batch {batch_num} failed, retrying in {wait_time}s... (attempt {retry_count}/{max_retries})")
                    time.sleep(wait_time)
        
        # ⏸️ Delay between batches to prevent overload (except for last batch)
        if batch_num < total_batches:
            time.sleep(delay_between_batches)
    
    return total_inserted

# -----------------------------
# Create Indexes for Performance
# -----------------------------
# def ensure_indexes(db, collection_name):
    """
    Create indexes on Day field to optimize duplicate checks.
    """
    try:
        print(f"✅ Created index on 'Day' field in {collection_name}")
    except Exception as e:
        print(f"⚠️ Index creation warning for {collection_name}: {e}")

# -----------------------------
# Load mapping from shams_admin
# -----------------------------
mapping_db = client["shams_admin"]
mapping_collection = mapping_db["mapping"]
mapping_docs = list(mapping_collection.find())
mapping_df = pd.DataFrame(mapping_docs)

# Rename column if needed
if "String Real Time" in mapping_df.columns:
    mapping_df.rename(columns={"String Real Time": "Strings"}, inplace=True)

# -----------------------------
# Normalize PV strings
# -----------------------------
def normalize_and_validate_pv_name(pv_name):
    if not isinstance(pv_name, str):
        return None
    pv = pv_name.lower().strip()
    return pv if re.match(r"^pv\d+$", pv) else None

if "Strings" in mapping_df.columns:
    mapping_df["Strings"] = mapping_df["Strings"].apply(normalize_and_validate_pv_name)
else:
    print("❌ ERROR: 'String Real Time' column is missing.")
    exit()

# -----------------------------
# Normalize plant names
# -----------------------------
def normalize_plant_name(name):
    if not isinstance(name, str):
        return ""
    name = name.strip().lower()
    name = re.sub(r"[_]", " ", name)
    name = re.sub(r"[-–—]", "", name)
    name = re.sub(r"\s+", " ", name)
    return name

mapping_df["Plant_normalized"] = mapping_df["Plant"].apply(normalize_plant_name)

# -----------------------------
# EMI Sharing Map (Hard-coded)
# -----------------------------
emi_share_map = {
     "coca cola faisalabad": ["brighto chemicals faisalabad","hyundai nishat motor plant"],
     "packages mall": ["brighto paints lahore","gcu chemistry block","gcu post graduate block","office complex packages","bike parking and igi building packages mall","metro store ravi","metro dha"],
     "mdlzconfy":["mdlztang"],
     "tripack shell roof":["tripack solar warehouse mount","tripack solar ground mount","tripack solar peb shed 1"],
     "coca cola multan":["metro multan"]
}

# -----------------------------
# EMI Duplication Function
# -----------------------------
def duplicate_emi_data(source_db, target_db, source_plant_name, target_plant_name, target_plant_normalized, start_ts, end_ts):
    """
    Duplicate EMI data from source plant to target plant with proper validation and metadata.
    """
    try:
        src_col = client[source_db]["FM_OD_PRD"]
        tgt_col = client[target_db]["FM_OD_PRD"]

        # Fetch EMI rows from source
        emi_rows = list(src_col.find({
            "Device Type": "EMI",
            "collectTime": {"$gte": start_ts, "$lte": end_ts}
        }))

        if not emi_rows:
            print(f"⚠️ No EMI data found to duplicate from {source_db}.FM_OD_PRD")
            return

        # Prevent duplicates by Day - use find_one instead of count_documents
        first_doc = emi_rows[0]
        if "Day" in first_doc:
            day_val = first_doc["Day"]
            exists = tgt_col.find_one(
                {
                    "Device Type": "EMI",
                    "Day": day_val,
                    "SharedFrom Station": source_plant_name
                },
                {"_id": 1}  # Only return _id field
            )
            if exists:
                print(f"⛔ EMI already exists in {target_db} for {day_val} from {source_plant_name}, skipping.")
                return
        
        # Fetch target plant metadata from mapping
        target_metadata = {}
        try:
            target_mapping = mapping_df[mapping_df["Plant_normalized"] == target_plant_normalized]
            if not target_mapping.empty:
                # Get first row metadata (all rows for same plant should have same metadata)
                first_row = target_mapping.iloc[0]
                target_metadata = {
                    "Province": first_row.get("Province", ""),
                    "City": first_row.get("City", ""),
                    "Latitude": first_row.get("Latitude", 0),
                    "Longitude": first_row.get("Longitude", 0),
                    "Plant Capacity": first_row.get("Plant Capacity", 0)
                }
                print(f"📍 Target metadata: {target_metadata.get('City', 'N/A')}, {target_metadata.get('Province', 'N/A')}")
            else:
                print(f"⚠️ No metadata found for target plant '{target_plant_normalized}' in mapping")
        except Exception as meta_err:
            print(f"⚠️ Error fetching target metadata: {meta_err}")

        # Update each document with target plant info and metadata
        for doc in emi_rows:
            doc.pop("_id", None)
            doc["Plant"] = target_plant_name
            doc["SharedFrom Station"] = source_plant_name
            
            # Update metadata fields if available
            if target_metadata:
                doc.update(target_metadata)
            
            # Add tracking fields
            doc["_database"] = target_db
            doc["_collection"] = "FM_OD_PRD"

        # Insert with error handling and batching
        try:
            total_inserted = batch_insert_with_retry(tgt_col, emi_rows, batch_size=5000)
            print(f"✅ Duplicated {total_inserted} EMI docs → {target_db}.FM_OD_PRD")
        except Exception as insert_err:
            print(f"❌ Failed to insert EMI data into {target_db}: {insert_err}")
            
    except Exception as e:
        print(f"❌ Error in duplicate_emi_data for {source_db} → {target_db}: {e}")

# -----------------------------
# Timestamp Converter
# -----------------------------
def convert_ms_to_readable(ms):
    dt_utc = datetime.fromtimestamp(ms / 1000, tz=timezone.utc)
    dt_pkt = dt_utc.astimezone(ZoneInfo("Asia/Karachi"))
    return dt_pkt.strftime("%Y-%m-%d %H:%M:%S")

# -----------------------------
# Target Time (Yesterday)
# -----------------------------
tz = ZoneInfo("Asia/Karachi")
yesterday_local = datetime.now(tz) - timedelta(days=1)
start_local = datetime(yesterday_local.year, yesterday_local.month, yesterday_local.day, 0, 0, 0, tzinfo=tz)
end_local   = datetime(yesterday_local.year, yesterday_local.month, yesterday_local.day, 23, 59, 59, tzinfo=tz)
start_utc = start_local.astimezone(timezone.utc)
end_utc   = end_local.astimezone(timezone.utc)
start_ts = int(start_utc.timestamp() * 1000)
end_ts   = int(end_utc.timestamp() * 1000)

print("📅 Target Date (Local PKT):", yesterday_local.date())
print("🕒 Start (PKT):", start_local)
print("🕒 End (PKT):", end_local)
print("🌍 Start (UTC Sent):", start_utc)
print("🌍 End (UTC Sent):", end_utc)

# -----------------------------
# Process each shams_ database
# -----------------------------
for db_name in all_dbs:
    if not db_name.startswith("shams_") or db_name == "shams_admin":
        continue

    # Check connection health before processing each plant
    if not ensure_connection_alive(client):
        print("❌ Connection lost, attempting to reconnect...")

        try:
            print("🔁 Reconnecting MongoDB...")
            try:
                client.close()
            except Exception:
                pass

            client = create_mongo_client()
            print("✅ MongoDB reconnected successfully")

        except Exception as reconnect_err:
            print(f"❌ Failed to reconnect: {reconnect_err}")
            break



    db = client[db_name]
    if "FM_ILOD_RAW" not in db.list_collection_names():
        print(f"⏩ Skipping {db_name} — FM_ILOD_RAW not found.")
        continue

    print(f"🔄 Processing: {db_name}")
    plant_name_normalized = normalize_plant_name(db_name.replace("shams_", "").replace("_", " "))

    plant_mapping = mapping_df[mapping_df["Plant_normalized"] == plant_name_normalized].copy()
    if plant_mapping.empty or "Strings" not in plant_mapping.columns:
        print(f"⚠️ Skipping {plant_name_normalized} — No valid mapping data.")
        continue

    raw_docs = list(db["FM_ILOD_RAW"].find({"collectTime": {"$gte": start_ts, "$lte": end_ts}}))
    if not raw_docs:
        print(f"⚠️ No data found for {yesterday_local.date()} in {db_name}.FM_ILOD_RAW")
        continue

    processed_inverter_rows = []
    processed_non_inverter_rows = []

    for doc in raw_docs:
        sn = doc.get("sn")
        devId = doc.get("devId")
        collectTime = doc.get("collectTime")
        data_map = doc.get("dataItemMap", {})
        timestamp_human = convert_ms_to_readable(collectTime)

        device_type = None
        if "Device Type" in plant_mapping.columns:
            matched_row = plant_mapping[plant_mapping["sn"] == sn]
            if not matched_row.empty:
                device_type = matched_row.iloc[0]["Device Type"]

        if device_type == "Inverter":
            pv_rows = {}
            general_tags = {}

            for key, value in data_map.items():
                parts = key.split("_")
                pv = None
                suffix = None

                for i, part in enumerate(parts):
                    if normalize_and_validate_pv_name(part):
                        pv = normalize_and_validate_pv_name(part)
                        suffix = "_".join(parts[i + 1 :])
                        break

                if pv and suffix:
                    if pv not in pv_rows:
                        pv_rows[pv] = {
                            "sn": sn,
                            "devId": devId,
                            "collectTime": collectTime,
                            "timestamp": timestamp_human,
                            "Strings": pv,
                        }
                    pv_rows[pv][suffix] = value
                else:
                    general_tags[key] = value

            processed_inverter_rows.extend(pv_rows.values())

            if general_tags:
                general_row = {
                    "sn": sn,
                    "devId": devId,
                    "collectTime": collectTime,
                    "timestamp": timestamp_human,
                    "Strings": "General Tags",
                }
                general_row.update(general_tags)
                processed_inverter_rows.append(general_row)
        else:
            flat_row = {
                "sn": sn,
                "devId": devId,
                "collectTime": collectTime,
                "timestamp": timestamp_human,
                "Strings": "NA",
            }
            flat_row.update(data_map)
            processed_non_inverter_rows.append(flat_row)

    # -----------------------------
    # Process and insert function - FIXED VERSION
    # -----------------------------
    def process_and_insert(data_rows, collection_name, is_inverter=True):
        if not data_rows:
            return

        # ⚡ STEP 1: Create minimal DataFrame to check date
        temp_df = pd.DataFrame(data_rows)
        temp_df["Day"] = pd.to_datetime(temp_df["timestamp"]).dt.date
        
        # ⚡ STEP 2: Validate unique days
        unique_days = temp_df["Day"].unique()
        if len(unique_days) != 1:
            print(f"❌ Error: Multiple dates in data: {unique_days}. Skipping {collection_name}")
            return

        target_day_dt = unique_days[0].strftime("%Y-%m-%d")
        
        # ⚡ STEP 3: Check if data exists - EXIT if found
        # ensure_indexes(db, collection_name)
        
        try:
            already_exists = db[collection_name].find_one(
                {"Day": target_day_dt}, 
                {"_id": 1}
            )
            if already_exists:
                print(f"⛔ SKIPPED — Data for {target_day_dt} already exists in {db_name}.{collection_name}")
                return  # ✅ EXIT immediately
        except Exception as check_err:
            print(f"⚠️ Duplicate check failed: {check_err}")
            if not ensure_connection_alive(client):
                print(f"❌ Cannot verify duplicates, skipping {collection_name}")
                return
            try:
                already_exists = db[collection_name].find_one({"Day": target_day_dt}, {"_id": 1})
                if already_exists:
                    print(f"⛔ SKIPPED — Data for {target_day_dt} already exists in {db_name}.{collection_name}")
                    return
            except Exception as retry_err:
                print(f"❌ Duplicate check failed again: {retry_err}, skipping")
                return

        # ⚡ STEP 4: Only process if no duplicates found
        df = temp_df
        df["Hour"] = pd.to_datetime(df["timestamp"]).dt.hour
        df["Day_Hour"] = df["Day"].astype(str) + " " + df["Hour"].astype(str)

        try:
            if is_inverter:
                merge_columns = [
                    "Plant", "sn", "Strings", "MPPT", "Watt/String", "Device Type",
                    "Province", "City", "Latitude", "Longitude", "String Configured",
                    "Plant Capacity"
                ]
            else:
                merge_columns = [
                    "Plant", "sn", "Device Type", "Province", "City",
                    "Plant Capacity", "Latitude", "Longitude"
                ]

            df = pd.merge(
                df,
                plant_mapping[merge_columns],
                on=["sn"] if not is_inverter else ["sn", "Strings"],
                how="left",
            )
        except Exception as e:
            print(f"❌ Merge failed for {collection_name}: {e}")
            return

        if is_inverter:
            if "String Configured" in df.columns:
                df["String Configured"] = df.apply(
                    lambda row: 1 if str(row["Strings"]).startswith("pv") and pd.notna(row["String Configured"]) 
                    else (0 if str(row["Strings"]).startswith("pv") else None),
                    axis=1,
                )
            else:
                df["String Configured"] = None

        # Fix: Only fill numeric columns with 0 to avoid TypeError on string columns
        numeric_cols = df.select_dtypes(include=['number']).columns
        df[numeric_cols] = df[numeric_cols].fillna(0)
        df = df.infer_objects()
        final_data = df.to_dict(orient="records")

        for record in final_data:
            for key, value in record.items():
                if isinstance(value, date) and key == "Day":
                    record[key] = value.strftime("%Y-%m-%d")

        # ⚡ STEP 5: Insert in batches
        try:
            print(f"📝 Inserting data for {target_day_dt} into {db_name}.{collection_name}")
            total_inserted = batch_insert_with_retry(db[collection_name], final_data, batch_size=5000)
            print(f"✅ Total inserted: {total_inserted} rows into {collection_name}")
        except Exception as e:
            print(f"❌ Failed to insert into {collection_name}: {e}")

    process_and_insert(processed_inverter_rows, "FM_IL_PRD", is_inverter=True)
    process_and_insert(processed_non_inverter_rows, "FM_OD_PRD", is_inverter=False)
    
    # -----------------------------
    # Duplicate EMI documents if configured
    # -----------------------------
    try:
        plant_display = db_name.replace("shams_", "").replace("_", " ")
        targets = emi_share_map.get(plant_name_normalized, [])
        
        if targets:
            print(f"\n🔄 EMI Sharing configured for {plant_name_normalized} → {len(targets)} target(s)")
        
        for tgt in targets:
            target_db_name = f"shams_{tgt.replace(' ', '_')}"
            target_db_name_actual = next((d for d in all_dbs if d.lower() == target_db_name.lower()), None)
            
            if not target_db_name_actual:
                print(f"⚠️ Target database for '{tgt}' does not exist (expected: {target_db_name}), skipping EMI duplication")
                continue
            
            if target_db_name_actual != target_db_name:
                print(f"📝 Adjusting target DB name case: using existing '{target_db_name_actual}'")

            target_display_name = None
            try:
                match = mapping_df[mapping_df["Plant_normalized"] == tgt]
                if not match.empty and "Plant" in match.columns:
                    target_display_name = match.iloc[0]["Plant"]
            except Exception:
                target_display_name = None

            if not target_display_name:
                target_display_name = " ".join([w.capitalize() for w in tgt.split()])

            print(f"🔁 Duplicating EMI from {db_name} → {target_db_name_actual} (Plant: {target_display_name}) for window {start_local.date()}...")
            duplicate_emi_data(db_name, target_db_name_actual, plant_display, target_display_name, tgt, start_ts, end_ts)
    except Exception as e:
        print(f"⚠️ EMI duplication error for {db_name}: {e}")

client.close()
print("🏁 All plant processing completed.")