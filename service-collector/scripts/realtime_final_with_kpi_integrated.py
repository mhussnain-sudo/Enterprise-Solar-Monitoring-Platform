import requests
import time
from datetime import datetime, timezone, timedelta
from pymongo import MongoClient, UpdateOne
from concurrent.futures import ThreadPoolExecutor, as_completed
from collections import defaultdict
import random
import re
import logging
import math
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
import pandas as pd
import warnings
from datetime import datetime, timezone, timedelta
import sys
import traceback
import pytz
import os
import threading
warnings.filterwarnings("ignore")

# Ensure local scripts are importable (for KPI combine module)
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.append(SCRIPT_DIR)


import logging
import sys
import os
from datetime import datetime
import pytz

PAKISTAN_TZ = pytz.timezone("Asia/Karachi")
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))

def setup_logging():
    """Setup logging - only runs in main process, not in child processes"""
    import multiprocessing
    
    # Only setup in main process
    if multiprocessing.current_process().name != 'MainProcess':
        return
    
    # Simple logging setup (Console only)
    logging.basicConfig(
        level=logging.INFO,
        format='%(asctime)s [%(levelname)s] %(message)s',
        datefmt='%H:%M:%S',
        handlers=[
            logging.StreamHandler(sys.stdout)
        ]
    )
    
    logging.info("="*80)
    logging.info("� CONSOLE LOGGING INITIALIZED")
    logging.info("="*80 + "\n")

from emi_document_cloner import clone_emi_documents

# =============================
# --- Logging Setup ---
# =============================

# =============================
# --- MongoDB Setup ---
# =============================
# MONGO_URI = "mongodb://localhost:27017/"
MONGO_URI = "mongodb://localhost:27017/"

client = MongoClient(
    MONGO_URI,
    maxPoolSize=100,
    serverSelectionTimeoutMS=30000,
    socketTimeoutMS=120000,
    connectTimeoutMS=30000,
)

ADMIN_DB = "shams_admin"
MAPPING_COL = "mapping"
# =============================
# --- API Configuration ---
# =============================
login_url = "https://sg5.fusionsolar.huawei.com/thirdData/login"
station_list_url = "https://sg5.fusionsolar.huawei.com/thirdData/stations"
dev_list_url = "https://sg5.fusionsolar.huawei.com/thirdData/getDevList"
realtime_url = "https://sg5.fusionsolar.huawei.com/thirdData/getDevRealKpi"

ACCOUNTS = [
    {"userName": "yoo", "systemCode": "123"},
    {"userName": "tooo", "systemCode": "123"},
]

# =============================
# --- Device Type Configuration (Based on Huawei API Documentation) ---
# =============================

plant_sn_dict = {
    "Sanofi Aventis Pakistan limited": "EM001022C5794415",
    "Coca Cola Faisalabad": "EM00102357653748",
    "Dandot Cement Khewra": "EM00102315156833",
    "Metro DHA": "EM00102010033173",
    "Brighto Chemicals Faisalabad": "EM00102357653748",
    "Brighto Paints Lahore": "EM00102010033173",
    "GCU Chemistry Block": "EM00102010033173",
    "GCU Post Graduate Block": "EM00102010033173",
    "Tripack Shell roof": "EM001022C5780439",
    "Tripack Solar warehouse Mount": "EM001022C5780439",
    "Tripack Solar Ground Mount": "EM001022C5780439",
    "Tripack Solar PEB Shed 1": "EM001022C5780439",
    "CoCa Cola Multan": "EM00102225592848",
    "MDLZTANG": "EM00102225592833",
    "Coca_Cola_Hattar_1MWp": "EM00102245161545",
    "MDLZCONFY": "EM00102225592833",
    "United Autos near Lahore": "EM001021A0146288",
    "Office Complex Packages ": "EM00102010033173",
    "Shifa International Hospital ISB": "EM00102225592850",
    "Bike Parking and IGI Building Packages Mall": "EM00102010033173",
    "Hyundai Nishat Motor Plant": "EM00102357653748",
    "Al-Maalik Building": "EM02310QHU00KA000005",
    "Metro Store - Ravi": "EM00102010033173",
    "Metro Multan": "EM00102225592848",
    "Maxim Agri Pvt Ltd": "EM011020100331170140",
    "Packages Mall": "EM00102010033173"
}

# =============================
# POWER SENSOR MAPPING (from DB)
# =============================
# Loaded at startup from shams_admin.power_sensor_mapping
# Dict: { plant_name (str) -> { sn (str) -> full_device_type (str) } }
# Only includes devices with Device Status == 'Running'.
def _load_power_sensor_dict():
    """Load Power Sensor SNs + full Device Type per plant.
    Returns: dict[plant_name] = { sn: full_device_type }
    e.g. { 'Coca Cola Faisalabad': { 'AM01102357653748': 'Power Sensor(Export+import meter)' } }
    """
    result = {}
    try:
        _admin_client = MongoClient(MONGO_URI)
        cursor = _admin_client["shams_admin"]["power_sensor_mapping"].find(
            {"Device Status": "Running"},
            {"Plant": 1, "sn": 1, "Device Type": 1, "_id": 0}
        )
        for doc in cursor:
            plant = str(doc.get("Plant", "")).strip()
            sn = str(doc.get("sn", "")).strip()
            dtype = str(doc.get("Device Type", "Power Sensor")).strip()
            if plant and sn and sn.lower() not in ("", "--", "\t--"):
                result.setdefault(plant, {})[sn] = dtype
        logging.info(f"✅ Loaded power_sensor_dict for {len(result)} plants")
    except Exception as e:
        logging.error(f"❌ Failed to load power_sensor_mapping: {e}")
    return result

power_sensor_dict = _load_power_sensor_dict()
logging.info(f"📋 power_sensor_dict loaded: {power_sensor_dict if power_sensor_dict else '⚠️ EMPTY — check shams_admin.power_sensor_mapping collection!'}")


# ✅ SUPPORTED - Real-time data available (minimum 5-minute collection interval)
SUPPORTED_DEVICE_TYPES = {
    1: "String Inverter",
    10: "EMI",
    17: "Grid Meter",
    # 38: "Residential Inverter", # x
    # 39: "Battery", # X
    # 41: "ESS", # X
    47: "Power Sensor",
    # 60001: "Mains",
    # 60003: "Genset",
    # 60043: "SSU Group",
    # 60044: "SSU",
    # 60092: "Power Converter",
    # 60014: "Lithium Battery Rack",
    # 60010: "AC Output Power Distribution",
}

# ❌ NOT SUPPORTED - API doesn't support real-time data for these types
UNSUPPORTED_DEVICE_TYPES = {
    2: "Unknown (causes rate limits)",
    62: "Not documented",
    63: "Not documented",
    23023: "Grid meter (PowerMeterCN)",
    23048: "Battery pack",
    45578: "Charging connector",
    45577: "AC charger",
    32778: "Meter",
    37890: "Lithium battery",
    23041: "Air conditioner of the battery cabin",
    8214: "M device controller",
    32769: "Site unit",
    33330: "Digital power supply",
    23047: "Battery rack",
    23039: "PCS",
    23072: "Smart switch",
    23045: "Energy storage system (ESS - old type)",
    23046: "DCDC-bidirectional DC conversion",
    23310: "Third-party smart transformer station (STS)",
    36867: "Combined cabinet",
    23053: "STS",
    23071: "SmartGuard",
    23076: "HEMS meter",
    23059: "SmartLogger",
    23063: "Third-party inverter",
    32791: "Genset",
    23068: "Single-stage inverter",
    23075: "SmartDG",
}

# =============================
# --- Session Management ---
# =============================
HEARTBEAT_INTERVAL = 300  # 5 minutes between heartbeats (same as cycle)
last_heartbeat_time = 0
relogin_timestamps = {}
MAX_RELOGINS_PER_MINUTE = 1  # Reduce relogin attempts

# =============================
# --- Downstream Processing ---
# =============================
KPI_MIGRATION_DELAY_SECONDS = 4  # Wait before running KPI combine script

# =============================
# --- Global Cache ---
# =============================
cached_devices = []
last_devlist_fetch = 0
DEVICE_CACHE_EXPIRY = 86400  # 24 hours

cached_stations = []
last_station_fetch = 0
STATION_CACHE_EXPIRY = 86400  # 24 hours

# Global persistent sessions
global_sessions = []
session_start_time = 0
SESSION_LIFETIME = 1500  # 25 minutes

# Pakistan timezone

# KPI Migration thread tracking
kpi_migration_thread = None

# =============================
# TIMESTAMP HELPERS
# =============================
def normalize_to_5min(ms_timestamp):
    """Normalize timestamp to nearest 5-minute interval"""
    try:
        ts = ms_timestamp // 1000
        dt = datetime.fromtimestamp(ts)
        normalized_minute = (dt.minute // 5) * 5
        normalized = dt.replace(minute=normalized_minute, second=0, microsecond=0)
        return int(normalized.timestamp() * 1000)
    except Exception:
        return ms_timestamp


def ms_to_datetime(ms_timestamp):
    """Convert milliseconds to Pakistan time (for timestamp field)"""
    try:
        ts = normalize_to_5min(ms_timestamp) // 1000
        # Create UTC datetime first, then convert to Pakistan time
        utc_dt = datetime.fromtimestamp(ts, tz=timezone.utc)
        pakistan_dt = utc_dt.astimezone(PAKISTAN_TZ)
        return pakistan_dt.replace(tzinfo=None)  # Remove timezone info for storage
    except Exception as e:
        logging.error(f"Error converting ms to Pakistan time: {e}")
        return None


def ms_to_datetime_UTC(ms_timestamp):
    """Convert milliseconds to UTC time (for timestamp_ttl field)"""
    try:
        ts = normalize_to_5min(ms_timestamp) // 1000
        return datetime.fromtimestamp(ts, tz=timezone.utc)
    except Exception as e:
        logging.error(f"Error converting ms to UTC: {e}")
        return None


def convert_ms_to_readable(ms):
    """Convert milliseconds to readable Pakistan time string"""
    try:
        ts = ms // 1000
        utc_dt = datetime.fromtimestamp(ts, tz=timezone.utc)
        pakistan_dt = utc_dt.astimezone(PAKISTAN_TZ)
        return pakistan_dt.strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        return None


# =============================
# IMPROVED SESSION MANAGEMENT
# =============================

def create_session_with_login(account, max_retries=3):
    """Login with retry logic for rate limiting"""
    for attempt in range(max_retries):
        s = requests.Session()

        # Enable cookie persistence
        s.cookies = requests.cookies.RequestsCookieJar()

        adapter = HTTPAdapter(
            pool_connections=50,
            pool_maxsize=50,
            max_retries=Retry(total=3, backoff_factor=0.5, status_forcelist=[500, 502, 503, 504]),
        )
        s.mount("https://", adapter)
        s.mount("http://", adapter)

        headers = {
            "Content-Type": "application/json",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
        }

        logging.info(f"🔐 Attempt {attempt + 1}/{max_retries}: Logging into FusionSolar API as {account['userName']}...")
        try:
            r = s.post(login_url, json=account, headers=headers, verify=True, timeout=30)

            if r.status_code == 200:
                response_data = r.json()

                # Check for rate limiting
                if response_data.get("failCode") == 407:
                    wait_time = 60 * (attempt + 1)  # 60, 120, 180 seconds
                    logging.warning(f"⏳ Rate limited (407). Waiting {wait_time}s before retry...")
                    time.sleep(wait_time)
                    continue

                if response_data.get("failCode") == 0:
                    # Extract token from cookies
                    token = None
                    for cookie in s.cookies:
                        if 'XSRF-TOKEN' in cookie.name:
                            token = cookie.value
                            break

                    if not token:
                        # Fallback to header
                        token = r.headers.get("XSRF-TOKEN")

                    if not token:
                        logging.error(f"❌ Token not found for {account['userName']}")
                        continue

                    headers["XSRF-TOKEN"] = token
                    logging.info(f"✅ Login successful for {account['userName']}")
                    return s, headers, token
                else:
                    logging.error(f"Login failed for {account['userName']}: {response_data}")
            else:
                logging.error(f"Login failed for {account['userName']}: HTTP {r.status_code}")

        except Exception as e:
            logging.error(f"Exception during login for {account['userName']}: {e}")

        # Wait before retry
        if attempt < max_retries - 1:
            wait_time = 30 * (attempt + 1)
            logging.info(f"⏳ Waiting {wait_time}s before next login attempt...")
            time.sleep(wait_time)

    logging.error(f"❌ All login attempts failed for {account['userName']}")
    return None, None, None


def send_heartbeat(session, headers, account):
    """Send a lightweight API call to keep session alive - IMPROVED"""
    try:
        # Use a very lightweight API call
        heartbeat_payload = {"pageNo": 1, "pageSize": 1}
        response = session.post(
            station_list_url,
            json=heartbeat_payload,
            headers=headers,
            verify=True,
            timeout=10
        )

        if response.status_code == 200:
            data = response.json()
            # Check if the response indicates successful authentication
            if data.get("failCode") == 0:
                logging.debug(f"✅ Heartbeat successful for {account['userName']}")
                return True
            else:
                # Log the actual error from API
                logging.warning(
                    f"⚠️ Heartbeat API error for {account['userName']}: {data.get('failCode')} - {data.get('data', 'No details')}")
                return False
        else:
            logging.warning(f"⚠️ Heartbeat HTTP error for {account['userName']}: {response.status_code}")
            return False

    except Exception as e:
        logging.warning(f"⚠️ Heartbeat exception for {account['userName']}: {e}")
        return False


def maintain_sessions():
    """Maintain sessions with smarter heartbeat logic"""
    global last_heartbeat_time, global_sessions, session_start_time

    current_time = time.time()

    # Only send heartbeat every HEARTBEAT_INTERVAL seconds
    if current_time - last_heartbeat_time < HEARTBEAT_INTERVAL:
        return global_sessions

    logging.info("💓 Sending heartbeat to keep sessions alive...")

    refreshed_sessions = []
    sessions_need_refresh = False

    for session, headers, account in global_sessions:
        heartbeat_success = send_heartbeat(session, headers, account)

        if heartbeat_success:
            refreshed_sessions.append((session, headers, account))
            logging.debug(f"✅ Session maintained for {account['userName']}")
        else:
            # Heartbeat failed - session might be expired
            logging.warning(f"🔄 Heartbeat failed for {account['userName']}, session may be expired")
            sessions_need_refresh = True
            # Keep the session for now, we'll refresh before data collection
            refreshed_sessions.append((session, headers, account))

    last_heartbeat_time = current_time

    if sessions_need_refresh:
        logging.info("🔄 Some sessions may need refresh before next data collection")
    else:
        logging.info("✅ All sessions maintained successfully")

    # Check session lifetime and refresh if needed
    if current_time - session_start_time > SESSION_LIFETIME:
        logging.info("⏰ Sessions approaching expiry (25+ min), refreshing all sessions...")
        for s, h, a in global_sessions:
            try:
                s.close()
            except:
                pass
        global_sessions = []
        for acc in ACCOUNTS:
            s, h, t = create_session_with_login(acc)
            if s and h:
                global_sessions.append((s, h, acc))
                logging.info(f"✅ Session refreshed for {acc['userName']}")
        session_start_time = current_time
        last_heartbeat_time = current_time
        return global_sessions

    return refreshed_sessions


def test_session_health(session, headers, account):
    """Test if session is still healthy - IMPROVED with better error handling"""
    try:
        test_payload = {"pageNo": 1, "pageSize": 1}
        response = session.post(
            station_list_url,
            json=test_payload,
            headers=headers,
            verify=True,
            timeout=15
        )

        if response.status_code == 200:
            data = response.json()
            if data.get("failCode") == 0:
                return True, session, headers
            else:
                logging.warning(
                    f"🔄 Session health check failed for {account['userName']}: API error {data.get('failCode')}")

        # Session is unhealthy - try relogin
        logging.warning(f"🔄 Session unhealthy for {account['userName']}, attempting relogin...")
        new_session, new_headers, new_token = relogin_account(account)
        if new_session and new_headers:
            return True, new_session, new_headers
        else:
            return False, session, headers

    except Exception as e:
        logging.warning(f"🔄 Session health check exception for {account['userName']}: {e}, attempting relogin...")
        new_session, new_headers, new_token = relogin_account(account)
        if new_session and new_headers:
            return True, new_session, new_headers
        else:
            return False, session, headers


def relogin_account(account):
    """Relogin with better rate limiting and error handling"""
    username = account['userName']
    current_time = time.time()

    # Check recent relogin attempts with stricter cooldown
    if username in relogin_timestamps:
        recent_logins = [t for t in relogin_timestamps[username] if current_time - t < 300]  # 5 min window

        if len(recent_logins) >= MAX_RELOGINS_PER_MINUTE:
            logging.error(f"❌ Too many relogin attempts for {username}, waiting 120s...")
            time.sleep(120)
            relogin_timestamps[username] = []
        else:
            relogin_timestamps[username] = recent_logins
    else:
        relogin_timestamps[username] = []

    logging.info(f"🔄 Attempting relogin for {username}...")
    time.sleep(5)  # Increased delay before relogin

    try:
        result = create_session_with_login(account)

        if result[0] is not None:
            relogin_timestamps[username].append(current_time)
            logging.info(f"✅ Relogin successful for {username}")
            time.sleep(3)  # Delay after successful relogin
        else:
            logging.error(f"❌ Relogin failed for {username}")

        return result
    except Exception as e:
        logging.error(f"❌ Exception during relogin for {username}: {e}")
        return None, None, None


# =============================
# HELPER FUNCTIONS
# =============================

def chunked(iterable, size):
    for i in range(0, len(iterable), size):
        yield iterable[i:i + size]


def sanitize_db_name(name):
    return re.sub(r"\W+", "_", name.strip())


def save_execution_log(status, api_calls):
    try:
        client["shams_admin"]["FM_ILOD_REALTIME_api_logs"].insert_one({
            "Company": "shams",
            "status": status,
            "api_calls": api_calls,
            "Time": datetime.now(PAKISTAN_TZ),
        })
        logging.info("📝 Execution log saved to MongoDB.")
    except Exception as e:
        logging.error(f"Failed to save log: {e}")


def save_realtime_data(mongo_client, plant_name, records):
    try:
        db = mongo_client[f"shams_{plant_name}"]
        coll = db["FM_ILOD_REALTIME"]

        if records:
            count_inserted = 0
            count_updated = 0

            for rec in records:
                # Normalize collectTime before upserting
                normalized_collect_time = normalize_to_5min(rec["collectTime"])

                result = coll.update_one(
                    {"devId": rec["devId"], "collectTime": normalized_collect_time},
                    {"$set": {**rec, "collectTime": normalized_collect_time}},
                    upsert=True
                )
                if result.matched_count == 0:
                    count_inserted += 1
                else:
                    count_updated += 1

            logging.info(
                f"🔄 Processing: shams_{plant_name}\n"
                f"✅ Upserted {count_inserted}, Updated {count_updated} into shams_{plant_name}.FM_ILOD_REALTIME"
            )

    except Exception as e:
        logging.error(f"Error saving data for {plant_name}: {e}")


def adaptive_retry_request(session, account, url, payload, headers, dev_type, devtype_last_wait, counters, retries=5,
                           delay=5):
    """Modified retry with relogin support and adaptive backoff"""
    if dev_type in devtype_last_wait:
        elapsed = time.time() - devtype_last_wait[dev_type]
        if elapsed < 180:
            wait_remaining = int(180 - elapsed)
            logging.info(f"⏸️ Skipping devType {dev_type} for {wait_remaining}s (cooldown active)")
            return None, session, headers

    for attempt in range(retries):
        try:
            resp = session.post(url, json=payload, headers=headers, verify=True)

            if resp.status_code == 200:
                data = resp.json()

                # Check for session expiry (failCode 305 or 401)
                fail_code = data.get("failCode")
                if fail_code in [305, 401]:
                    logging.warning(f"⚠️ Session expired (failCode {fail_code}) - attempting relogin...")
                    new_session, new_headers, new_token = relogin_account(account)
                    if new_session and new_headers:
                        session = new_session
                        headers = new_headers
                        logging.info("✅ Relogin successful, retrying request...")
                        continue  # Retry with new session
                    else:
                        logging.error("❌ Relogin failed")
                        return None, session, headers

                if data.get("success") and data.get("data"):
                    counters["successful_api_calls"] += 1
                    logging.info(
                        f"✅ API call #{counters['successful_api_calls']} → devTypeId: {payload.get('devTypeId')}")
                    return resp, session, headers

                # Rate limit handling
                if fail_code in [20013, 407]:
                    if dev_type not in devtype_last_wait:
                        logging.warning(
                            f"⚠️ devType {dev_type} hit rate limit (failCode {fail_code}). Cooling down 180s...")
                        devtype_last_wait[dev_type] = time.time()
                    return None, session, headers

                logging.warning(f"⚠️ API responded with: {data}")

            elif resp.status_code == 401:
                logging.warning(f"⚠️ HTTP 401 Unauthorized - attempting relogin...")
                new_session, new_headers, new_token = relogin_account(account)
                if new_session and new_headers:
                    session = new_session
                    headers = new_headers
                    logging.info("✅ Relogin successful, retrying request...")
                    continue
                else:
                    logging.error("❌ Relogin failed")
                    return None, session, headers

            elif resp.status_code == 429:
                if dev_type not in devtype_last_wait:
                    logging.warning(f"⚠️ devType {dev_type} got HTTP 429. Cooling down 180s...")
                    devtype_last_wait[dev_type] = time.time()
                return None, session, headers

            elif resp.status_code == 407:
                logging.warning(f"⚠️ HTTP 407 - Frequency too high, waiting 120 seconds...")
                time.sleep(120)
                continue

            else:
                logging.warning(f"Attempt {attempt + 1}: HTTP {resp.status_code}, retrying...")

            time.sleep(delay + random.uniform(0, 2))

        except requests.RequestException as e:
            logging.warning(f"Attempt {attempt + 1}: Request failed - {e}")
            time.sleep(delay + random.uniform(0, 2))

    logging.error(f"❌ All retries failed for devType {dev_type}")
    return None, session, headers


def process_realtime_batch(session, account, headers, batch, dev_type, devtype_last_wait, counters, plant_name_map):
    dev_ids = [str(d[0]["id"]) for d in batch]
    payload = {"devIds": ",".join(dev_ids), "devTypeId": dev_type}

    time.sleep(2)

    response, session, headers = adaptive_retry_request(
        session, account, realtime_url, payload, headers, dev_type,
        devtype_last_wait, counters
    )

    if not response:
        return [], session, headers

    data_json = response.json()
    data_list = data_json.get("data", [])
    batch_data = []

    current_time_ms = data_json.get("params", {}).get("currentTime") if isinstance(data_json.get("params"),
                                                                                   dict) else None

    for entry in data_list:
        dev_id = entry.get("devId")
        match = next(((dev, plant_code) for dev, plant_code in batch if str(dev["id"]) == str(dev_id)), (None, None))
        if not match[0]:
            continue
        data_map = entry.get("dataItemMap", {}) or {}

        batch_data.append({
            "devId": dev_id,
            "sn": match[0].get("esnCode", "Unknown"),
            "Plant": plant_name_map.get(match[1], "Unknown"),
            "stationCode": match[1],
            "collectTime": current_time_ms,
            "timestamp_ttl": ms_to_datetime_UTC(current_time_ms),  # UTC time
            "dataItemMap": data_map,
        })

    logging.info(f"📡 {len(batch_data)} realtime records fetched for devType {dev_type}")
    return batch_data, session, headers


# =============================
# SCRIPT 1: API DATA COLLECTION
# =============================
def api_data_collection(sessions):
    """SCRIPT 1: Fetch data from API with persistent sessions"""

    logging.info("🚀 SCRIPT 1: Starting API data collection...")

    counters = {"successful_api_calls": 0}
    devtype_last_wait = {}

    # Check if sessions are provided
    if not sessions:
        logging.error("❌ No active sessions, aborting cycle.")
        save_execution_log("failure", 0)
        return False

    main_session, main_headers, main_account = sessions[0]

    # Fetch or use cached stations
    global cached_stations, last_station_fetch
    if time.time() - last_station_fetch > STATION_CACHE_EXPIRY or not cached_stations:
        logging.info("🕐 Station cache expired → Fetching fresh station list...")
        station_payload = {"pageNo": 1}
        station_resp, main_session, main_headers = adaptive_retry_request(
            main_session, main_account, station_list_url, station_payload,
            main_headers, "station", devtype_last_wait, counters
        )
        if not station_resp:
            logging.error("❌ Could not fetch stations.")
            save_execution_log("failure", 0)
            return False
        resp_json = station_resp.json()
        cached_stations = resp_json.get("data", {}).get("list", [])
        last_station_fetch = time.time()
        logging.info(f"✅ Station list refreshed: {len(cached_stations)} stations cached.")
    else:
        logging.info("♻️ Using cached station list.")

    plants = [(p["plantCode"], p["plantName"]) for p in cached_stations]
    plant_name_map = {code: name for code, name in plants}
    logging.info(f"🌱 Total plants found: {len(plants)}")

    # Fetch or use cached devices
    global cached_devices, last_devlist_fetch
    if time.time() - last_devlist_fetch > DEVICE_CACHE_EXPIRY or not cached_devices:
        logging.info("🕐 Device cache expired → Fetching fresh device list...")
        station_codes_str = ",".join([code for code, _ in plants]) if plants else ""
        dev_payload = {"stationCodes": station_codes_str}

        # Retry up to 3 times with 180 second wait between attempts
        max_attempts = 3
        for attempt in range(max_attempts):
            dev_resp, main_session, main_headers = adaptive_retry_request(
                main_session, main_account, dev_list_url, dev_payload,
                main_headers, "device_list", devtype_last_wait, counters
            )

            if dev_resp:
                break  # Success!

            if attempt < max_attempts - 1:
                logging.warning(
                    f"⏳ Device list fetch failed, waiting 180s before retry {attempt + 2}/{max_attempts}...")
                time.sleep(180)
            else:
                logging.error("❌ Could not fetch device list after all retries.")
                # Use cached devices if available, otherwise fail
                if cached_devices:
                    logging.warning("⚠️ Using stale cached device list as fallback")
                    break
                else:
                    save_execution_log("failure", 0)
                    return False

        if dev_resp:
            cached_devices = dev_resp.json().get("data", [])
            last_devlist_fetch = time.time()
            logging.info(f"✅ Device list refreshed: {len(cached_devices)} devices cached.")
    else:
        logging.info("♻️ Using cached device list.")

    all_devices = cached_devices
    logging.info(f"✅ Total devices available: {len(all_devices)}")

    # Map devices by devTypeId (only supported types)
    global_device_map = defaultdict(list)
    for d in all_devices:
        dev_type = d.get("devTypeId")
        station_code = d.get("stationCode")
        if dev_type in SUPPORTED_DEVICE_TYPES and station_code:
            global_device_map[dev_type].append((d, station_code))

    all_realtime_data = defaultdict(list)
    devtype_items = list(global_device_map.items())
    half = len(devtype_items) // 2

    account_assignments = {
        0: dict(devtype_items[:half]),
        1: dict(devtype_items[half:]) if len(sessions) > 1 else {},
    }

    def handle_account(account_index):
        if account_index >= len(sessions):
            return
        session, headers, account = sessions[account_index]
        assigned_types = account_assignments.get(account_index, {})

        for dev_type, dev_list in assigned_types.items():
            batches = list(chunked(dev_list, 100))
            for batch in batches:
                result, updated_session, updated_headers = process_realtime_batch(
                    session, account, headers, batch, dev_type,
                    devtype_last_wait, counters, plant_name_map
                )
                # Update session in case of relogin during processing
                sessions[account_index] = (updated_session, updated_headers, account)
                session, headers = updated_session, updated_headers

                for record in result:
                    plant_name = sanitize_db_name(record.get("Plant", "unknown"))
                    all_realtime_data[plant_name].append(record)

                time.sleep(1)

    # Process accounts sequentially
    for i in range(len(sessions)):
        handle_account(i)
        time.sleep(2)  # Delay between accounts

    # Save data to MongoDB
    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = [pool.submit(save_realtime_data, client, plant, recs) for plant, recs in all_realtime_data.items()]
        for f in as_completed(futures):
            _ = f.result()

    save_execution_log("success", counters["successful_api_calls"])
    logging.info(f"\n✅ SCRIPT 1 COMPLETE - Total API Calls: {counters['successful_api_calls']}\n")
    return True


# =============================
# SCRIPT 2: DATA PROCESSING
# =============================
def convert_ms_to_readable(ms):
    """Convert milliseconds to readable Pakistan time string"""
    try:
        ts = ms // 1000
        utc_dt = datetime.fromtimestamp(ts, tz=timezone.utc)
        pakistan_dt = utc_dt.astimezone(PAKISTAN_TZ)
        return pakistan_dt.strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        return None


def normalize_and_validate_pv_name(pv_name):
    if not isinstance(pv_name, str):
        return None
    pv = pv_name.lower().strip()
    return pv if re.match(r"^pv\d+$", pv) else None


def normalize_plant_name(name):
    if not isinstance(name, str):
        return ""
    name = name.strip().lower()
    name = re.sub(r"_", " ", name)
    name = re.sub(r"[-–—]", "", name)
    name = re.sub(r"\s+", " ", name)
    return name


# def ensure_indexes(db):
#     try:
#         db["FM_IL_PRD_Real"].create_index(
#             [("sn", 1), ("Strings", 1), ("collectTime", 1)],
#             unique=True,
#             name="uniq_sn_strings_collectTime"
#         )
#     except Exception as e:
#         logging.debug(f"Index warning (FM_IL_PRD_Real): {e}")


#     try:
#         db["FM_OD_PRD_Real"].create_index(
#             [("sn", 1), ("collectTime", 1)],
#             unique=True,
#             name="uniq_sn_collectTime"
#         )
#     except Exception as e:
#         logging.debug(f"Index warning (FM_OD_PRD_Real): {e}")


def normalize_to_5min(ms_timestamp):
    try:
        ts = ms_timestamp // 1000
        dt = datetime.fromtimestamp(ts)
        normalized_minute = (dt.minute // 5) * 5
        normalized = dt.replace(minute=normalized_minute, second=0, microsecond=0)
        return int(normalized.timestamp() * 1000)
    except Exception:
        return ms_timestamp


def safe_merge(df, plant_mapping, is_inverter):
    if is_inverter:
        desired = [
            "Plant", "sn", "Strings", "MPPT", "Watt/String", "Device Type",
            "Province", "City", "Latitude", "Longitude", "String Configured",
            "Plant Capacity",
        ]
        on_cols = ["sn", "Strings"]
    else:
        desired = [
            "Plant", "sn", "Device Type", "Province", "City",
            "Plant Capacity", "Latitude", "Longitude",
        ]
        on_cols = ["sn"]

    available = [c for c in desired if c in plant_mapping.columns]
    if not all(c in available for c in on_cols):
        raise ValueError(f"Mapping missing required merge keys: {on_cols}")

    # Remove fields from mapping that already exist in 'df' (except 'on_cols')
    # This prevents duplicating columns into '_x' and '_y' suffixes
    cols_to_merge = [c for c in available if c not in df.columns or c in on_cols]

    merged = pd.merge(df, plant_mapping[cols_to_merge], on=on_cols, how="left")

    # For devices not in the mapping (like Power Sensors), fill missing plant metadata
    # using the plant's overall configuration
    if not plant_mapping.empty:
        common_metadata = ["Plant", "Province", "City", "Latitude", "Longitude", "Plant Capacity"]
        first_row = plant_mapping.iloc[0]
        for col in common_metadata:
            if col in merged.columns and col in first_row:
                merged[col] = merged[col].fillna(first_row[col])

    return merged


def upsert_many(db, collection_name, records, is_inverter=True):
    ops = []
    for r in records:
        if is_inverter:
            key = {"sn": r["sn"], "Strings": r.get("Strings", "NA"), "collectTime": r["collectTime"]}
        else:
            key = {"sn": r["sn"], "collectTime": r["collectTime"]}

        r_no_id = {k: v for k, v in r.items() if k != "_id"}
        ops.append(UpdateOne(key, {"$set": r_no_id}, upsert=True))

    if not ops:
        return

    try:
        res = db[collection_name].bulk_write(ops, ordered=False)
        logging.info(f"✅ {collection_name}: Upserted={len(res.upserted_ids)}, Modified={res.modified_count}")
    except Exception as e:
        logging.error(f"❌ bulk_write failed for {collection_name}: {e}")


def data_processing():
    """SCRIPT 2: Process FM_ILOD_REALTIME data and create aggregated collections"""

    logging.info("🚀 SCRIPT 2: Starting data processing...")

    all_dbs = client.list_database_names()

    # Load mapping
    mapping_db = client[ADMIN_DB]
    mapping_collection = mapping_db[MAPPING_COL]
    mapping_df = pd.DataFrame(list(mapping_collection.find({}, {'_id': 0})))  # Exclude _id

    if "String Real Time" in mapping_df.columns:
        mapping_df.rename(columns={"String Real Time": "Strings"}, inplace=True)

    if "Strings" not in mapping_df.columns:
        logging.error("❌ ERROR: 'Strings' column missing in mapping.")
        return False

    mapping_df["Strings"] = mapping_df["Strings"].apply(normalize_and_validate_pv_name)
    
    # ⚡ IMPORTANT: Create normalized column for filtering, but preserve original Plant column with spaces
    # Do NOT modify the original Plant column - it must keep trailing spaces from MongoDB
    mapping_df["Plant_normalized"] = mapping_df["Plant"].apply(normalize_plant_name)

    for db_name in all_dbs:
        if not re.match(r"^shams_[A-Z][A-Za-z0-9_]*$", db_name) or db_name == "shams_admin":
            continue

        db = client[db_name]
        if "FM_ILOD_REALTIME" not in db.list_collection_names():
            logging.debug(f"⏩ Skipping {db_name} — no FM_ILOD_REALTIME.")
            continue

        logging.info(f"\n🔄 Processing: {db_name}")
        plant_name = db_name.replace("shams_", "").replace("_", " ")
        plant_mapping = mapping_df[mapping_df["Plant_normalized"] == normalize_plant_name(plant_name)]

        if plant_mapping.empty:
            logging.warning(f"⚠️ Skipping {plant_name} — no valid mapping data.")
            continue
        
        # 🔍 DEBUG: Verify Plant column has trailing spaces
        if not plant_mapping.empty:
            sample_plant = plant_mapping["Plant"].iloc[0] if "Plant" in plant_mapping.columns else "N/A"
            logging.debug(f"📋 Plant name from mapping: '{sample_plant}' (length: {len(str(sample_plant))})")


        # Fetch only last 10 minutes of records
        cutoff_time_ms = int(time.time() * 1000) - (10 * 60 * 1000)
        raw_docs = list(db["FM_ILOD_REALTIME"].find({"collectTime": {"$gte": cutoff_time_ms}}))

        if not raw_docs:
            logging.debug(f"⚠️ No recent data (last 10 mins) in {db_name}.FM_ILOD_REALTIME")
            continue

        logging.info(f"📦 {len(raw_docs)} recent records found in last 10 mins for {db_name}")

        inverter_rows, non_inverter_rows = [], []

        for doc in raw_docs:
            sn = doc.get("sn")
            devId = doc.get("devId")
            collectTime_raw = doc.get("collectTime")
            collectTime = normalize_to_5min(collectTime_raw)
            timestamp_dt = ms_to_datetime_UTC(collectTime_raw)
            timestamp_human = convert_ms_to_readable(collectTime)
            data_map = doc.get("dataItemMap", {}) or {}

            matched = plant_mapping[plant_mapping["sn"] == sn]
            device_type = matched.iloc[0]["Device Type"] if not matched.empty else None

            # If not in EMI mapping, check if it's a known Power Sensor SN
            if device_type is None:
                ps_map_for_plant = power_sensor_dict.get(plant_name, {})
                logging.info(f"🔎 SN={sn} not in EMI mapping | power_sensor_dict for '{plant_name}': {list(ps_map_for_plant.keys())}")
                if sn in ps_map_for_plant:
                    device_type = ps_map_for_plant[sn]
                    logging.info(f"✅ SN={sn} matched as Power Sensor → Device Type='{device_type}'")
                else:
                    logging.info(f"⚠️  SN={sn} NOT found in power_sensor_dict for '{plant_name}' → will be tagged Unknown")

            if device_type == "Inverter":
                pv_rows, general_tags = {}, {}
                for key, val in data_map.items():
                    parts = key.split("_")
                    pv, suffix = None, None
                    for i, part in enumerate(parts):
                        pv_cand = normalize_and_validate_pv_name(part)
                        if pv_cand:
                            pv, suffix = pv_cand, "_".join(parts[i + 1:])
                            break
                    if pv and suffix:
                        if pv not in pv_rows:
                            pv_rows[pv] = {
                                "sn": sn, "devId": devId, "collectTime": collectTime,
                                "timestamp": timestamp_human, "timestamp_ttl": timestamp_dt, "Strings": pv
                            }
                        pv_rows[pv][suffix] = val
                    else:
                        general_tags[key] = val

                inverter_rows.extend(pv_rows.values())
                if general_tags:
                    row = {"sn": sn, "devId": devId, "collectTime": collectTime,
                           "timestamp": timestamp_human, "timestamp_ttl": timestamp_dt, "Strings": "General Tags"}
                    row.update(general_tags)
                    inverter_rows.append(row)
            else:
                flat = {"sn": sn, "devId": devId, "collectTime": collectTime,
                        "timestamp": timestamp_human, "timestamp_ttl": timestamp_dt,
                        "Strings": "NA", "Device Type": device_type or "Unknown"}

                flat.update(data_map)
                # ✅ FIX: Add unique identifier to EMI documents and skip empty ones
                if device_type == "EMI":
                    # Only save EMI documents with actual radiation data
                    if "radiant_line" in data_map and data_map.get("radiant_line", 0) != 0:
                        flat["emi_data_source"] = "PRIMARY"
                        non_inverter_rows.append(flat)
                    else:
                        logging.debug(f"⏩ EMI SN={sn} skipped — no radiant_line data")
                elif device_type and device_type.startswith("Power Sensor"):
                    logging.info(f"⚡ Power Sensor SN={sn} Device Type='{device_type}' → adding to non_inverter_rows")
                    non_inverter_rows.append(flat)
                else:
                    logging.info(f"💾 Other SN={sn} Device Type='{device_type}' → saving normally")
                    non_inverter_rows.append(flat)
        def process_and_upsert(rows, collection_name, is_inverter=True):
            if not rows:
                return
            df = pd.DataFrame(rows)

            df["Day"] = pd.to_datetime(df["timestamp"]).dt.strftime("%Y-%m-%d")
            df["Hour"] = pd.to_datetime(df["timestamp"]).dt.hour
            df["Day_Hour"] = df["Day"] + " " + df["Hour"].astype(str)

            df = safe_merge(df, plant_mapping, is_inverter)
            df = df.fillna(0)

            # ensure_indexes(db)
            upsert_many(db, collection_name, df.to_dict("records"), is_inverter)

        process_and_upsert(inverter_rows, "FM_IL_PRD_Real", True)
        
        # ⚡ FILTER: Save EMI rows by plant_sn_dict AND Power Sensor rows by power_sensor_dict
        if non_inverter_rows:
            original_count = len(non_inverter_rows)

            # Running Power Sensor SNs for this plant (from DB mapping)
            ps_map_for_plant = power_sensor_dict.get(plant_name, {})
            allowed_ps_sns = set(ps_map_for_plant.keys())

            # Expected EMI SN for this plant
            expected_emi_sn = plant_sn_dict.get(plant_name)

            filtered_rows = []
            for row in non_inverter_rows:
                sn = row.get("sn", "")
                device_type = str(row.get("Device Type", ""))
                is_power_sensor = "Power Sensor" in device_type

                if is_power_sensor:
                    # ✅ Allow if SN is in the Running power sensor mapping for this plant
                    if sn in allowed_ps_sns:
                        filtered_rows.append(row)
                    else:
                        logging.debug(f"⛔ Power Sensor SN={sn} not in Running mapping for '{plant_name}', skipping")
                else:
                    # EMI / other non-inverter devices: use plant_sn_dict filter
                    if expected_emi_sn:
                        if sn == expected_emi_sn:
                            filtered_rows.append(row)
                        # else: drop - SN doesn't match expected EMI SN
                    else:
                        # Plant not in plant_sn_dict → keep all non-power-sensor rows
                        filtered_rows.append(row)

            filtered_count = original_count - len(filtered_rows)
            if filtered_count > 0:
                logging.info(f"🔍 Filtered out {filtered_count} devices (kept {len(filtered_rows)} for '{plant_name}')")

            non_inverter_rows = filtered_rows
        process_and_upsert(non_inverter_rows, "FM_OD_PRD_Real", False)

    logging.info("\n✅ SCRIPT 2 COMPLETE - Data processing finished\n")
    return True
# =============================
# SCRIPT 3: EMI DOCUMENT CLONER
# =============================
# EMI cloning functionality is now imported from emi_document_cloner.py
# This reduces code duplication and improves maintainability

# =============================
# SIMPLIFIED MAIN EXECUTION
# =============================


def main():
    """Robust main execution - NEVER CRASHES, only logs errors and continues"""
    global global_sessions, session_start_time
    cycle_count = 0

    # Create initial sessions
    if not global_sessions:
        logging.info("🔐 Creating initial sessions...")
        for acc in ACCOUNTS:
            try:
                s, h, t = create_session_with_login(acc)
                if s and h:
                    global_sessions.append((s, h, acc))
                    logging.info(f"✅ Initial session created for {acc['userName']}")
            except Exception as e:
                logging.error(f"❌ Failed to create initial session for {acc['userName']}: {e}")
        session_start_time = time.time()

    while True:
        cycle_count += 1
        cycle_start = time.time()
        start_dt = datetime.now(PAKISTAN_TZ).strftime("%Y-%m-%d %H:%M:%S")

        logging.info("="*80)
        logging.info(f"🔷  CYCLE {cycle_count} STARTED AT: {start_dt} PKT")
        logging.info("="*80 + "\n")

        # Track what succeeded in this cycle
        script1_success = False
        script2_success = False
        script3_success = False
        kpi_success = False

        try:
            # =============================
            # SESSION MAINTENANCE
            # =============================
            try:
                global_sessions = maintain_sessions()
            except Exception as e:
                logging.error(f"❌ Session maintenance failed: {e}")
                logging.warning("⚠️  Attempting to recreate sessions...")
                traceback.print_exc()

            # If no sessions, try to recreate
            if not global_sessions:
                logging.warning("⚠️  No active sessions, attempting to recreate...")
                try:
                    for acc in ACCOUNTS:
                        s, h, t = create_session_with_login(acc)
                        if s and h:
                            global_sessions.append((s, h, acc))
                            logging.info(f"✅ Session recreated for {acc['userName']}")
                    session_start_time = time.time()
                except Exception as e:
                    logging.error(f"❌ Failed to recreate sessions: {e}")
                    traceback.print_exc()

            # If still no sessions, skip this cycle
            if not global_sessions:
                logging.error("❌ No active sessions available, skipping entire cycle...")
                logging.info("⏭️  Will retry in next cycle\n")
            else:
                # =============================
                # SCRIPT 1: API DATA COLLECTION
                # =============================
                try:
                    logging.info("📡 SCRIPT 1: Starting API data collection...")
                    script1_success = api_data_collection(global_sessions)
                    
                    if script1_success:
                        logging.info("✅ SCRIPT 1: API data collection completed successfully\n")
                    else:
                        logging.error("❌ SCRIPT 1: Failed (returned False)")
                        logging.info("⏭️  Skipping Script 2 and Script 3\n")
                        
                except Exception as e:
                    logging.error(f"❌ SCRIPT 1: Exception occurred: {e}")
                    traceback.print_exc()
                    logging.info("⏭️  Skipping Script 2 and Script 3\n")
                    script1_success = False

                # =============================
                # SCRIPT 2: DATA PROCESSING
                # =============================
                if script1_success:
                    try:
                        logging.info("⏳ Waiting 10 seconds before data processing...\n")
                        time.sleep(10)
                        
                        logging.info("🔧 SCRIPT 2: Starting data processing...")
                        script2_success = data_processing()
                        
                        if script2_success:
                            logging.info("✅ SCRIPT 2: Data processing completed successfully\n")
                        else:
                            logging.error("❌ SCRIPT 2: Failed (returned False)")
                            logging.info("⏭️  Skipping Script 3\n")
                            
                    except Exception as e:
                        logging.error(f"❌ SCRIPT 2: Exception occurred: {e}")
                        traceback.print_exc()
                        logging.info("⏭️  Skipping Script 3\n")
                        script2_success = False

                # =============================
                # SCRIPT 3: EMI DOCUMENT CLONING
                # =============================
                if script2_success:
                    try:
                        logging.info("⏳ Waiting 3 seconds before EMI cloning...\n")
                        time.sleep(3)
                        
                        logging.info("📋 SCRIPT 3: Starting EMI document cloning...")
                        clone_emi_documents(client, time_window_minutes=15)
                        script3_success = True
                        logging.info("✅ SCRIPT 3: EMI cloning completed successfully\n")
                        
                    except Exception as e:
                        logging.error(f"❌ SCRIPT 3: Exception occurred: {e}")
                        traceback.print_exc()
                        logging.warning("⚠️  EMI cloning failed but continuing...\n")
                        script3_success = False

        except KeyboardInterrupt:
            logging.info("\n" + "="*80)
            logging.info("🛑 SCRIPT STOPPED BY USER (Ctrl+C)")
            logging.info("="*80)
            break
            
        except Exception as e:
            logging.error("="*80)
            logging.error(f"❌ CRITICAL ERROR IN MAIN CYCLE: {e}")
            logging.error("="*80)
            traceback.print_exc()
            logging.warning("⚠️  Recovering... will continue to next cycle\n")

        # =============================
        # CYCLE SUMMARY
        # =============================
        cycle_end = time.time()
        duration = cycle_end - cycle_start
        minutes, seconds = divmod(duration, 60)
        end_dt = datetime.now(PAKISTAN_TZ).strftime("%Y-%m-%d %H:%M:%S")

        logging.info("="*80)
        logging.info(f"📊 CYCLE {cycle_count} SUMMARY")
        logging.info("="*80)
        logging.info(f"⏱️  Started:  {start_dt} PKT")
        logging.info(f"⏱️  Ended:    {end_dt} PKT")
        logging.info(f"⏱️  Duration: {int(minutes)} min {int(seconds)} sec")
        logging.info(f"")
        logging.info(f"📈 Status:")
        logging.info(f"   Script 1 (API Collection): {'✅ SUCCESS' if script1_success else '❌ FAILED'}")
        logging.info(f"   Script 2 (Data Processing): {'✅ SUCCESS' if script2_success else '❌ FAILED' if script1_success else '⏭️ SKIPPED'}")
        logging.info(f"   Script 3 (EMI Cloning): {'✅ SUCCESS' if script3_success else '❌ FAILED' if script2_success else '⏭️ SKIPPED'}")
        logging.info("="*80 + "\n")

        # =============================
        # SCRIPT 4: KPI CALCULATION (IN BACKGROUND)
        # =============================
        # Start KPI calculation in background thread if Script 2 succeeded
        kpi_thread = None
        if script2_success:
            def run_kpi_in_background():
                """Run KPI calculation in background thread"""
                nonlocal kpi_success
                try:
                    logging.info("╔" + "═"*78 + "╗")
                    logging.info("║" + " "*20 + "🧮 KPI CALCULATION STARTING (BACKGROUND)" + " "*19 + "║")
                    logging.info("╚" + "═"*78 + "\n")
                    
                    logging.info("📊 Triggering KPI calculation for last 15 minutes of data...")
                    logging.info("📍 Reading from: shams_{plant}.FM_IL_PRD_Real")
                    logging.info("📍 Writing to: shams_{plant}.FM_PL_IL_KPI_PRD_Real")
                    logging.info("⏰ Time range: Last 15 minutes from FM_IL_PRD_Real collection")
                    logging.info("🔄 Running in BACKGROUND during wait period...\n")
                    
                    kpi_start_time = time.time()
                    
                    # Import the KPI calculation module
                    from combine_realtime_KPI_15min import migrate_all
                    
                    # Run KPI calculation with 4 parallel workers
                    logging.info("⚡ Starting parallel KPI processing with 4 workers...\n")
                    migrate_all(max_workers=4)
                    
                    kpi_elapsed = time.time() - kpi_start_time
                    kpi_minutes, kpi_seconds = divmod(kpi_elapsed, 60)
                    
                    logging.info(f"\n╔" + "═"*78 + "╗")
                    logging.info(f"║" + " "*18 + f"✅ KPI CALCULATION COMPLETED" + " "*31 + "║")
                    logging.info(f"║" + f" Duration: {int(kpi_minutes)} min {int(kpi_seconds)} sec".center(78) + "║")
                    logging.info("╚" + "═"*78 + "\n")
                    kpi_success = True
                    
                except ImportError as e:
                    logging.error(f"❌ Failed to import KPI calculation module: {e}")
                    logging.error("💡 Make sure 'combine_realtime_KPI_15min.py' is in the same directory!")
                    logging.warning("⚠️  KPI calculation skipped...\n")
                    kpi_success = False
                    
                except Exception as e:
                    logging.error(f"❌ KPI calculation failed: {e}")
                    traceback.print_exc()
                    logging.warning("⚠️  KPI calculation failed but continuing...\n")
                    kpi_success = False
            
            # Start KPI calculation in background thread
            logging.info("🚀 Starting KPI calculation in BACKGROUND thread...\n")
            kpi_thread = threading.Thread(target=run_kpi_in_background, daemon=True, name="KPI-Calculator")
            kpi_thread.start()
        else:
            logging.info("⏭️  Skipping KPI calculation (Script 2 did not succeed)\n")

        # =============================
        # WAIT FOR NEXT CYCLE
        # =============================
        wait_time = max(300 - duration, 30)  # At least 30 seconds wait
        wait_minutes, wait_seconds = divmod(wait_time, 60)
        
        if wait_minutes > 0:
            logging.info(f"🕒 Waiting {int(wait_minutes)} min {int(wait_seconds)} sec before next cycle...")
        else:
            logging.info(f"🕒 Waiting {int(wait_seconds)} seconds before next cycle...")
        
        if kpi_thread and kpi_thread.is_alive():
            logging.info(f"💡 KPI calculation running in background during wait period...\n")
        else:
            logging.info("")
        
        time.sleep(wait_time)
        
        # Check if KPI thread is still running after wait
        if kpi_thread and kpi_thread.is_alive():
            logging.info("⏳ KPI calculation still running in background, will continue in next cycle...\n")
        
        logging.info("\n" + "🔁"*40)
        logging.info("🔁  PREPARING FOR NEXT CYCLE...")
        logging.info("🔁"*40 + "\n\n")



if __name__ == "__main__":
    # ⏰ TIME RESTRICTION: Only run between 4 AM and 8 PM Pakistan time
    from datetime import datetime
    import pytz
    
    pakistan_tz = pytz.timezone('Asia/Karachi')
    current_time_pkt = datetime.now(pakistan_tz)
    current_hour = current_time_pkt.hour
    
    # Check if current time is between 4 AM (4) and 8 PM (20)
    if not (4 <= current_hour < 20):
        logging.basicConfig(level=logging.INFO)
        logging.info("=" * 80)
        logging.info(f"⏰ SCRIPT SKIPPED - Outside operating hours")
        logging.info(f"📅 Current time (PKT): {current_time_pkt.strftime('%Y-%m-%d %H:%M:%S')}")
        logging.info(f"⏱️  Operating hours: 4:00 AM - 8:00 PM PKT")
        logging.info(f"💤 Script will run again during operating hours")
        logging.info("=" * 80)
        exit(0)
    
    # Initialize logging (only in main process, not in child processes)
    setup_logging()
    
    logging.info("=" * 80)
    logging.info(f"✅ Time check passed - Current time: {current_time_pkt.strftime('%H:%M:%S')} PKT")
    logging.info("=" * 80)
    
    try:
        main()
    finally:
        # Clean shutdown
        logging.info("🧹 Starting cleanup...")

        # Close all API sessions
        session_count = 0
        for s, h, a in global_sessions:
            try:
                s.close()
                session_count += 1
                logging.info(f"✅ Closed session for {a['userName']}")
            except Exception as e:
                logging.warning(f"⚠️ Error closing session for {a.get('userName', 'unknown')}: {e}")

        if session_count > 0:
            logging.info(f"✅ Closed {session_count} API session(s)")

        # Close MongoDB connection
        try:
            client.close()
            logging.info("✅ MongoDB connection closed")
        except Exception as e:
            logging.warning(f"⚠️ Error closing MongoDB: {e}")

        logging.info("=" * 80)
        logging.info("👋 Cleanup complete. Goodbye!")
        logging.info("=" * 80)