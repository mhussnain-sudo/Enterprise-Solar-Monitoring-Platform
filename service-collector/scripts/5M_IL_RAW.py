import requests
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from pymongo import MongoClient, WriteConcern, UpdateOne
from pymongo.errors import BulkWriteError
from concurrent.futures import ThreadPoolExecutor, as_completed
from collections import defaultdict
import random
import re
import logging

# --- Logging Setup ---
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)

# --- Helpers ---
def get_timestamp_in_ms(dt):
    return int(dt.timestamp() * 1000)

def enforce_delay(last_request_time, delay_seconds=60, is_same_devtype=True):
    if not is_same_devtype:
        current_time = datetime.now()
        time_diff = (current_time - last_request_time).total_seconds()
        if time_diff < delay_seconds:
            wait_time = delay_seconds - time_diff
            logging.warning(f"Waiting {wait_time:.2f} seconds to respect API limit...")
            time.sleep(wait_time)
        return datetime.now()
    return last_request_time

def chunk_device_info_list(device_info_list, chunk_size):
    for i in range(0, len(device_info_list), chunk_size):
        yield device_info_list[i : i + chunk_size]

def chunked(iterable, size):
    for i in range(0, len(iterable), size):
        yield iterable[i:i+size]

def sanitize_db_name(name):
    return re.sub(r"\W+", "_", name.strip())

# ---- Dedupe + index helpers ----
def dedupe_dev_collect(coll, chunk=5000):
    """
    One-time cleanup: keep one doc per (devId, collectTime), delete the rest.
    Uses the collection with default (acknowledged) write concern.
    """
    pipeline = [
        {"$group": {
            "_id": {"devId": "$devId", "collectTime": "$collectTime"},
            "ids": {"$addToSet": "$_id"},
            "count": {"$sum": 1}
        }},
        {"$match": {"count": {"$gt": 1}}}
    ]
    dup_cursor = coll.aggregate(pipeline, allowDiskUse=True)

    total_deleted = 0
    for g in dup_cursor:
        ids = g["ids"]
        to_delete = ids[1:]  # keep one, delete the rest
        for i in range(0, len(to_delete), chunk):
            batch = to_delete[i:i+chunk]
            res = coll.delete_many({"_id": {"$in": batch}})
            total_deleted += res.deleted_count
    if total_deleted:
        logging.info(f"🧹 De-duplicated {total_deleted} docs in {coll.full_name}")

def ensure_indexes(db):
    """
    Ensure a unique index on (devId, collectTime).
    If duplicates exist, dedupe once and retry.
    Use the default collection (w=1) for index & cleanup.
    """
    coll = db["FM_ILOD_RAW"]  # default write concern (acknowledged)
    try:
        coll.create_index([("devId", 1), ("collectTime", 1)], unique=True, background=True)
    except Exception as e:
        msg = str(e)
        logging.warning(f"Index creation warning for {db.name}.FM_ILOD_RAW: {msg}")
        if "E11000" in msg or "DuplicateKey" in msg:
            logging.info(f"🔎 Duplicates found in {db.name}.FM_ILOD_RAW — running one-time cleanup…")
            dedupe_dev_collect(coll)
            # retry
            coll.create_index([("devId", 1), ("collectTime", 1)], unique=True, background=True)
            logging.info(f"✅ Unique index created after cleanup for {db.name}.FM_ILOD_RAW")
        else:
            raise

# --- MongoDB setup (tuned client) ---
client = MongoClient(
    "mongodb://localhost:27017/",
    maxPoolSize=100,
    serverSelectionTimeoutMS=30000,
    socketTimeoutMS=120000,
    connectTimeoutMS=30000,
)

# --- API URLs and Login ---
login_url = "https://sg5.fusionsolar.huawei.com/thirdData/login"
station_list_url = "https://sg5.fusionsolar.huawei.com/thirdData/getStationList"
dev_list_url = "https://sg5.fusionsolar.huawei.com/thirdData/getDevList"
dev_history_url = "https://sg5.fusionsolar.huawei.com/thirdData/getDevHistoryKpi"

headers = {"Content-Type": "application/json"}
login_payload = {"userName": "helloworld", "systemCode": "yooo"}
# login_payload = {"userName": "hello", "systemCode": "wooo"}
# login_payload = {"userName": "helloworld", "systemCode": "wooo"}
# login_payload = {"userName": "hola", "systemCode": "qqqqq"}
# login_payload = {"userName": "humbligi", "systemCode": "yooooo"}
# Shared HTTP session with connection pooling & retries
session = requests.Session()
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

adapter = HTTPAdapter(
    pool_connections=50,
    pool_maxsize=50,
    max_retries=Retry(
        total=3, backoff_factor=0.5,
        status_forcelist=[429, 500, 502, 503, 504]
    )
)
session.mount("https://", adapter)
session.mount("http://", adapter)

response = session.post(login_url, json=login_payload, headers=headers)
if response.status_code != 200:
    logging.error(f"Login failed: {response.status_code} - {response.text}")
    raise SystemExit(1)

logging.info("✅ Login successful")
cookies = session.cookies.get_dict()
token = cookies.get("XSRF-TOKEN")
if not token:
    logging.error("❌ Error: Token not found in cookies.")
    raise SystemExit(1)
headers["XSRF-TOKEN"] = token

# --- API Call + Retry ---
api_call_count = 0

def retry_request(session, url, payload, headers, retries=5, delay=5):
    global api_call_count
    for attempt in range(retries):
        try:
            api_call_count += 1
            resp = session.post(url, json=payload, headers=headers)
            if resp.status_code == 200:
                try:
                    json_data = resp.json()
                except Exception as e:
                    logging.error(f"❌ JSON decode error: {e}")
                    time.sleep(delay)
                    continue

                message = json_data.get("message")
                if ("error" in json_data) or (message and "limit" in message.lower()):
                    logging.warning(f"⚠️ API responded with error: {json_data}")
                    time.sleep(delay * 2)
                    continue
                return resp

            elif resp.status_code == 429:
                logging.warning("⚠️ Rate limit hit (429). Waiting 60s before retrying...")
                time.sleep(60)
            else:
                logging.warning(
                    f"Attempt {attempt+1}: Status {resp.status_code} - Retrying..."
                )
                time.sleep(delay + random.uniform(0, 2))
        except requests.RequestException as e:
            logging.warning(f"Attempt {attempt+1}: Request failed - {e}")
            time.sleep(delay + random.uniform(0, 2))
    logging.error("❌ All retries failed.")
    return None

# --- Fetch all plants ---
station_list_response = retry_request(session, station_list_url, {}, headers)
if not station_list_response:
    logging.error("❌ Failed to fetch station list after retries.")
    raise SystemExit(1)
station_list_data = station_list_response.json()

plants = [
    (plant["stationCode"], plant["stationName"])
    for plant in station_list_data.get("data", [])
]
logging.info(f"🌱 Total plants found: {len(plants)}")
plant_name_map = {code: name for code, name in plants}

# --- Date range ---
# --- Date range (default = yesterday) ---
# Yesterday in Asia/Karachi timezone
# tz = ZoneInfo("Asia/Karachi")
# yesterday = datetime.now(tz) - timedelta(days=1)

# # Specific start and end of that day
# start_time = datetime(yesterday.year, yesterday.month, yesterday.day, 0, 0, 0, tzinfo=tz)
# end_time   = datetime(yesterday.year, yesterday.month, yesterday.day, 23, 59, 59, tzinfo=tz)

# start_time_ms = get_timestamp_in_ms(start_time)
# end_time_ms   = get_timestamp_in_ms(end_time)
# logging.info(f"📅 Fetching data for {start_time} to {end_time}")



# --- Date range (fixed for accurate UTC timestamps) ---
from datetime import timezone

tz = ZoneInfo("Asia/Karachi")

# Get yesterday's local date (e.g., 31 Oct if run on 1 Nov)
yesterday_local = datetime.now(tz) - timedelta(days=1)

# Define start and end in local Pakistan time
start_local = datetime(yesterday_local.year, yesterday_local.month, yesterday_local.day, 0, 0, 0, tzinfo=tz)
end_local   = datetime(yesterday_local.year, yesterday_local.month, yesterday_local.day, 23, 59, 59, tzinfo=tz)

# Convert to UTC before computing timestamps (Huawei API expects UTC ms)
start_utc = start_local.astimezone(timezone.utc)
end_utc   = end_local.astimezone(timezone.utc)

# Generate timestamps in milliseconds
start_time_ms = int(start_utc.timestamp() * 1000)
end_time_ms   = int(end_utc.timestamp() * 1000)

logging.info(f"📅 Fetching data for local window: {start_local} → {end_local}")
logging.info(f"🌍 UTC sent to API: {start_utc} → {end_utc}")



# --- Fetch devices for all stations (single call) ---
all_station_codes = [code for code, _ in plants]
station_codes_str = ",".join(all_station_codes)

logging.info("Fetching devices for all stations in one API call...")
dev_list_payload = {"stationCodes": station_codes_str}
dev_list_response = retry_request(session, dev_list_url, dev_list_payload, headers)
if not dev_list_response:
    logging.error("❌ Failed to fetch device list for all stations")
    raise SystemExit(1)

try:
    all_devices = dev_list_response.json().get("data", [])
    if not isinstance(all_devices, list):
        logging.error("❌ Unexpected format for device list")
        raise SystemExit(1)
except Exception as e:
    logging.error(f"❌ JSON parse error for device list: {e}")
    raise SystemExit(1)

logging.info(f"✅ Total devices fetched: {len(all_devices)}")

# --- Group devices by devTypeId and stationCode ---
global_device_map = defaultdict(list)
for device in all_devices:
    if not isinstance(device, dict):
        continue
    dev_type = device.get("devTypeId")
    station_code = device.get("stationCode")
    if dev_type is None or station_code is None:
        continue
    global_device_map[dev_type].append((device, station_code))

# --- Batch processor for device history data ---
def process_device_batch(batch, dev_type):
    device_ids = [str(d[0]["id"]) for d in batch]
    payload = {
        "devIds": ",".join(device_ids),
        "devTypeId": dev_type,
        "startTime": start_time_ms,
        "endTime": end_time_ms,
    }

    response = retry_request(session, dev_history_url, payload, headers)
    batch_data = []
    if response and response.status_code == 200:
        try:
            data_json = response.json()
        except Exception as e:
            logging.error(f"❌ JSON decode error in batch data: {e}")
            return batch_data

        if data_json.get("success") and data_json.get("data"):
            for entry in data_json["data"]:
                dev_id = entry.get("devId")
                match = next(
                    (
                        (dev, plant_code)
                        for dev, plant_code in batch
                        if dev["id"] == dev_id
                    ),
                    (None, None),
                )
            # NOTE: Some responses may return devId as string/int; ensure matching works
                if match[0]:
                    entry["sn"] = match[0].get("esnCode", "Unknown")
                    entry["stationCode"] = match[1]
                    entry["Plant"] = plant_name_map.get(match[1], "Unknown")
                    batch_data.append(entry)
            logging.info(f"📦 Fetched {len(batch_data)} records for batch {device_ids}")
        else:
            logging.warning(f"⚠️ No data returned for batch {device_ids}")
    else:
        logging.error(f"❌ Failed to fetch batch {device_ids}")
    return batch_data

# --- Process all devTypeId batches globally ---
all_device_data = defaultdict(list)
last_request_time = datetime.now() - timedelta(seconds=60)

for dev_type, device_info_list in global_device_map.items():
    logging.info(
        f"\n🔄 Processing devTypeId: {dev_type} (Total devices: {len(device_info_list)})"
    )
    batches = list(chunk_device_info_list(device_info_list, 10))
    with ThreadPoolExecutor(max_workers=5) as executor:
        future_to_batch = {
            executor.submit(process_device_batch, batch, dev_type): batch
            for batch in batches
        }
        for future in as_completed(future_to_batch):
            batch_result = future.result()
            for record in batch_result:
                plant_name = sanitize_db_name(record.get("Plant", "unknown"))
                all_device_data[plant_name].append(record)
    last_request_time = enforce_delay(last_request_time, is_same_devtype=False)

# --- Upsert helper (bulk, unordered, ACKNOWLEDGED) ---
def upsert_records_for_plant(client, plant_name, records, chunk_size=1000):
    """
    Writes per-plant data with ACKNOWLEDGED writes so we can reliably log
    how many new documents were inserted (upserted). Also logs a before/after
    window count to double-check net additions for the requested time window.
    """
    db_name = f"shams_{plant_name}"
    try:
        db = client[db_name]
        logging.info(f"→ Writing to DB: {db_name} / collection: FM_ILOD_RAW (records: {len(records)})")

        # Ensure unique index exists (idempotent, cleans dups if needed)
        ensure_indexes(db)

        # Use acknowledged writes so BulkWriteResult has counts
        coll_ack = db.get_collection("FM_ILOD_RAW", write_concern=WriteConcern(w=1))
        coll_default = db["FM_ILOD_RAW"]  # for counting

        # ---- Optional: before/after window count (same window you fetch)
        try:
            window_filter = {"collectTime": {"$gte": start_time_ms, "$lte": end_time_ms}}
            before_cnt = coll_default.count_documents(window_filter)
        except Exception as e:
            logging.warning(f"{db_name}: window pre-count failed: {e}")
            before_cnt = None

        inserted = 0  # strictly sum of upserted_count from acknowledged bulks

        for batch in chunked(records, chunk_size):
            ops = []
            for r in batch:
                dev_id = r.get("devId")
                ct = r.get("collectTime")
                if dev_id is None or ct is None:
                    continue
                # Only insert if not exists; do not modify existing docs
                ops.append(
                    UpdateOne(
                        {"devId": dev_id, "collectTime": ct},
                        {"$setOnInsert": r},
                        upsert=True
                    )
                )
            if not ops:
                continue

            try:
                res = coll_ack.bulk_write(ops, ordered=False)
                if getattr(res, "acknowledged", False):
                    inserted += (res.upserted_count or 0)
                else:
                    logging.warning(f"{db_name}: bulk_write was unacknowledged; counts unavailable.")
            except BulkWriteError as bwe:
                # Duplicate races can happen with unordered bulk; log summary
                logging.warning(f"{db_name}: BulkWriteError (some ops may be duplicates). details: {bwe.details}")
            except Exception as e:
                logging.error(f"{db_name}: bulk_write failed: {e}")

        # ---- Optional: after window count to cross-check net additions
        try:
            if before_cnt is not None:
                after_cnt = coll_default.count_documents(window_filter)
                delta = after_cnt - before_cnt
                logging.info(
                    f"📊 {db_name} window count: {before_cnt} → {after_cnt} (Δ={delta}); "
                    f"new inserts reported by bulk={inserted}"
                )
            else:
                logging.info(f"✅ Upserted {inserted} new records to DB: {db_name}, Collection: FM_ILOD_RAW")
        except Exception as e:
            logging.info(f"✅ Upserted {inserted} new records to DB: {db_name}, Collection: FM_ILOD_RAW (post-count failed: {e})")

    except Exception as e:
        logging.error(f"❌ Error saving to DB {db_name}: {e}")

# --- Save to MongoDB (parallel per plant) ---
with ThreadPoolExecutor(max_workers=6) as pool:
    futures = []
    for plant_name, records in all_device_data.items():
        futures.append(pool.submit(upsert_records_for_plant, client, plant_name, records, 1000))
    for f in as_completed(futures):
        _ = f.result()

# --- Save execution log to separate logs DB ---
def save_execution_log(status):
    try:
        log_db = client["shams_admin"]
        log_collection = log_db["5M_ILOD_RAW_api_logs"]
        log_collection.insert_one(
            {
                "Company": "shams",
                "status": status,
                "api_calls": api_call_count,
                "Time": datetime.now(),  # PKT assumed
            }
        )
        logging.info("📝 log saved to MongoDB.")
    except Exception as e:
        logging.error(f"❌ Failed to save execution log: {e}")

# --- Summary ---
save_execution_log("success")
