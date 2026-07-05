import requests
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from datetime import datetime, timedelta
from pymongo import MongoClient
import re
import logging

# === Logging Setup ===
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')

# === Helpers ===
def get_timestamp_in_ms(dt):
    return int(dt.timestamp() * 1000)

def convert_ms_to_readable(ms_timestamp):
    dt_utc = datetime.fromtimestamp(ms_timestamp / 1000, tz=timezone.utc)
    dt_karachi = dt_utc.astimezone(ZoneInfo("Asia/Karachi"))
    return dt_karachi.strftime('%Y-%m-%d %H:%M:%S')

def clean_name(name):
    return re.sub(r'\W+', '_', name.strip())

def update_api_call_summary(db_client, company, api_name, status):
    db = db_client["shams_admin"]
    summary_collection = db["HR_PL_api_logs"]
    count = summary_collection.count_documents({"company": company, "api_name": api_name})
    dt_karachi = datetime.now(timezone.utc).astimezone(ZoneInfo("Asia/Karachi"))
    summary_collection.insert_one({
        "company": company,
        "api_name": api_name,
        "api_count": count + 1,
        "status": status,
        "Time": dt_karachi.strftime('%Y-%m-%d %H:%M:%S')
    })

# === MongoDB Setup ===
client = MongoClient("mongodb://localhost:27017/")
static_db = client["shams_admin"]
static_collection = static_db["PL_Static"]

# === Credentials (move to .env in production) ===
users = [
    {"company": "shams", "username": "helloworld", "password": "yoo"}
]
# users = [
#     {"company": "shams", "username": "helloworld", "password": "yooo"}
# ]
# users = [
#     {"company": "shams", "username": "helloworld", "password": "yoooo"}
# ]

# === API URLs ===
login_url = "https://sg5.fusionsolar.huawei.com/thirdData/login"
station_list_url = "https://sg5.fusionsolar.huawei.com/thirdData/getStationList"
hourly_data_url = "https://sg5.fusionsolar.huawei.com/thirdData/getKpiStationHour"
# === Target Time ===
# Yesterday in Asia/Karachi timezone
yesterday = datetime.now(ZoneInfo("Asia/Karachi")) - timedelta(days=1)

# Specific datetime (start of yesterday)
specific_datetime = datetime(
    yesterday.year, yesterday.month, yesterday.day, 0, 0, 0, tzinfo=ZoneInfo("Asia/Karachi")
)

# Convert to milliseconds
collect_time = get_timestamp_in_ms(specific_datetime)

print(f"📅 Collecting data for {specific_datetime} ({collect_time})")


# === Main Loop ===
for user in users:
    company = user['company']
    session = requests.Session()
    headers = {'Content-Type': 'application/json'}
    login_payload = {"userName": user['username'], "systemCode": user['password']}

    logging.info(f"🔁 Processing company: {company}")

    try:
        login_resp = session.post(login_url, json=login_payload, headers=headers, timeout=10)
        login_status = "success" if login_resp.status_code == 200 else "fail"
        update_api_call_summary(client, company, "login", login_status)

        if login_resp.status_code != 200:
            logging.error(f"❌ Login failed for {company}: {login_resp.text}")
            continue

        logging.info("✅ Login successful")

        token = session.cookies.get_dict().get('XSRF-TOKEN')
        if not token:
            logging.error("❌ XSRF-TOKEN not found.")
            continue
        headers['XSRF-TOKEN'] = token

        station_resp = session.post(station_list_url, headers=headers, timeout=10)
        station_status = "success" if station_resp.status_code == 200 else "fail"
        update_api_call_summary(client, company, "stationList", station_status)

        if station_resp.status_code != 200:
            logging.error("❌ Failed to get station list")
            continue

        try:
            station_data = station_resp.json()
        except Exception:
            logging.error("❌ Invalid JSON in station list response")
            continue

        station_info = {
            st['stationCode']: {
                "stationName": st['stationName'],
                "capacity": st['capacity']
            } for st in station_data.get('data', [])
        }

        if not station_info:
            logging.warning("⚠️ No stations found.")
            continue

        station_codes_str = ",".join(station_info.keys())
        hourly_payload = {"stationCodes": station_codes_str, "collectTime": collect_time}
        hourly_resp = session.post(hourly_data_url, json=hourly_payload, headers=headers, timeout=15)
        hourly_status = "success" if hourly_resp.status_code == 200 else "fail"
        update_api_call_summary(client, company, "hourlyData", hourly_status)

        if hourly_resp.status_code != 200:
            logging.error("❌ Hourly data fetch failed.")
            continue

        try:
            hourly_data = hourly_resp.json().get('data', [])
        except Exception:
            logging.error("❌ Invalid JSON in hourly data response")
            continue

        if not hourly_data:
            logging.warning("⚠️ No hourly data found.")
            continue

        for entry in hourly_data:
            station_code = entry['stationCode']
            station = station_info.get(station_code, {})
            station_name = clean_name(station.get("stationName", "Unknown"))
            city = province = "Unknown"

            static_info = static_collection.find_one({"stationCode": station_code})
            if static_info:
                city = static_info.get("City", "Unknown")
                province = static_info.get("Province", "Unknown")

            db_name = f"{company}_{station_name}"
            collection = client[db_name]["HR_PL_PRD"]
            collection.create_index([("stationCode", 1), ("collectTime", 1)], unique=True)

            document = {
                "stationCode": station_code,
                "collectTime": entry["collectTime"],
                "timestamp": convert_ms_to_readable(entry["collectTime"]),
                "Plant": station.get("stationName", "Unknown"),
                "Plant Capacity": station.get("capacity", "Unknown"),
                "City": city,
                "Province": province,
                "dataItemMap": entry.get("dataItemMap", {})
            }

            if not collection.find_one({"stationCode": station_code, "collectTime": entry["collectTime"]}):
                collection.insert_one(document)
                logging.info(f"💾 Inserted data into `{db_name}`.")
            else:
                logging.info(f"⏩ Document already exists for stationCode: {station_code}")

    except Exception as e:
        logging.exception(f"❌ Exception occurred for {company}: {e}")
