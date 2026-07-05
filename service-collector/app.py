import os
import re
import sys                  # coded by sadiq
import time
import pyodbc
import joblib
import optuna
import logging
import threading
import numpy as np
import pandas as pd
from flask_cors import CORS
import plotly.express as px
from dtaidistance import dtw
from pymongo import MongoClient
from sklearn.cluster import KMeans
from collections import defaultdict
from datetime import datetime, timedelta
from sklearn.mixture import GaussianMixture
from sklearn.metrics import silhouette_score
from dateutil.parser import parse as parse_date
from sklearn.preprocessing import StandardScaler
from flask import Flask, request, jsonify, Response
from concurrent.futures import ThreadPoolExecutor, as_completed

from scripts.realtime_final_with_kpi_integrated import main

# Add the alarm directory to the system path so its internal imports work                        # coded by sadiq
alarm_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "AlarmsEnterprise Solar Monitoring PlatformLive")     # coded by sadiq
if alarm_path not in sys.path:                                                                  # coded by sadiq
    sys.path.append(alarm_path)                                                                 # coded by sadiq
# Now you can safely import the main function                                                   # coded by sadiq
from main import main as run_alarms                                                             # coded by sadiq
from api import get_latest_alarms_logic  # coded by sadiq # Combined logic into Flask

app = Flask(__name__)
CORS(app)
CORS(app, resources={r"/": {"origins": ""}})


client = MongoClient("mongodb://localhost:27017/")

# app.py


from fetch_data import (
    fetch_plant_data,
    fetch_inverter_data,
    fetch_mppt_data,
    fetch_string_data,
    get_plant_names,
)

DB_CONNECTION_STRING = os.getenv(
    "DB_CONNECTION_STRING", "mongodb://localhost:27017/"
)
# DB_CONNECTION_STRING = os.getenv("DB_CONNECTION_STRING", "mongodb://localhost:27017/")

# ----------------- Logging -----------------
logging.basicConfig(
    level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s"
)
logger = logging.getLogger("availability_api")


# ----------------- Core Calculation -----------------
# ----------------- Core Calculation -----------------
# ----------------- Core Calculation -----------------
def calculate_availability(
    df: pd.DataFrame,
    level: str,
    formula: str = "A",
    irradiance_threshold: float = 50.0,  # W/m²
    power_threshold: float = 0.0,
    start_date: str = None,
    end_date: str = None,
) -> pd.DataFrame:
    """
    Compute availability by day (and id columns per level).
    - formula "A": availability = sum(Num) / sum(Den)
    - formula "B": availability = sum(Act_Wt) / sum(Pot_Wt)

    Pads missing dates with 'Data Unavailable'.
    """

    if df.empty:
        return pd.DataFrame()

    df = df.copy()

    # --- Resolve power column dynamically ---
    if level == "plant":
        power_candidates = [
            "dataItemMap.inverter_power",
            "inverter_power",
            "dataItemMap_inverter_power",
        ]
    elif level == "inverter":
        power_candidates = ["InverterPower", "inverter_power"]
    elif level == "mppt":
        power_candidates = ["mppt_Power"]
    else:  # string
        power_candidates = ["P_abd"]

    power_col = next((c for c in power_candidates if c in df.columns), None)
    if power_col is None:
        power_col = "power_fallback"
        df[power_col] = 0.0
        logger.warning(f"No power column found. Created {power_col} with 0s.")

    # --- Resolve irradiance column dynamically ---
    rad_candidates = [
        "dataItemMap.radiation_intensity",
        "dataItemMap_radiation_intensity",
        "radiation_intensity",
        "irradiance",
        "GHI",
    ]
    rad_col = next((c for c in rad_candidates if c in df.columns), None)
    if rad_col is None:
        rad_col = "irradiance_fallback"
        df[rad_col] = 0.0
        logger.warning(f"No Irradiance column found. Created {rad_col} with 0s.")

    # ID columns per level
    id_col = (
        "sn"
        if level == "inverter"
        else (
            ["sn", "mpptId"]
            if level == "mppt"
            else ["sn", "MPPT", "Strings"] if level == "string" else None
        )
    )

    # --- Safe timestamp normalization ---
    if "timestamp" in df.columns:
        df["timestamp"] = pd.to_datetime(df["timestamp"], errors="coerce")
    elif "Day_Hour" in df.columns:
        df["timestamp"] = pd.to_datetime(df["Day_Hour"], errors="coerce")
    else:
        df["timestamp"] = pd.NaT  # fallback if nothing available

    df["Date"] = pd.to_datetime(df["timestamp"].dt.date, errors="coerce")

    # --- String-level filtering: only active strings ---
    if level == "string":
        watt_str_candidates = [
            "Watt/String",
            "WattPerString",
            "Watt_per_String",
            "WattPerStr",
        ]
        use_watt_col = next((c for c in watt_str_candidates if c in df.columns), None)

        if use_watt_col is not None:
            df[use_watt_col] = pd.to_numeric(df[use_watt_col], errors="coerce")
            active_mask = (
                df.groupby(["sn", "MPPT", "Strings"])[use_watt_col].transform("max") > 0
            )
            df = df[active_mask]
        else:
            active_mask = (
                df.groupby(["sn", "MPPT", "Strings"])[power_col].transform("max") > 0
            )
            df = df[active_mask]

        if df.empty:
            return pd.DataFrame()

    # --- Auto-convert irradiance to W/m² if needed ---
    rad_max = df[rad_col].max(skipna=True)
    if pd.notna(rad_max) and rad_max <= 5:  # very likely in kW/m²
        logger.info(f"Converting {rad_col} from kW/m² → W/m²")
        df[rad_col] = df[rad_col] * 1000

    # Masks
    rad_ok = df[rad_col] > irradiance_threshold
    pow_ok = df[power_col] > power_threshold

    # Numerators / Denominators
    df["Num"] = (rad_ok & pow_ok).astype(int)
    df["Den"] = rad_ok.astype(int)

    # Weighted numerators / denominators
    df["Act_Wt"] = np.where(rad_ok & pow_ok, df[rad_col], 0.0)
    df["Pot_Wt"] = np.where(rad_ok, df[rad_col], 0.0)

    # Flags for "Data Unavailable"
    df["ValidRadPoints"] = (~df[rad_col].isnull()).astype(int)
    df["NonZeroRadPoints"] = (df[rad_col] > 0).astype(int)

    # Grouping
    group_cols = ["Date"]
    if id_col:
        group_cols.extend(id_col if isinstance(id_col, list) else [id_col])
    if "Plant" in df.columns:
        group_cols.append("Plant")

    daily = (
        df.groupby(group_cols, dropna=False)
        .agg(
            {
                "Num": "sum",
                "Den": "sum",
                "Act_Wt": "sum",
                "Pot_Wt": "sum",
                "ValidRadPoints": "sum",
                "NonZeroRadPoints": "sum",
            }
        )
        .reset_index()
    )

    # --- pad missing dates per group ---
    if start_date is None:
        start_date = df["Date"].min()
    else:
        start_date = pd.to_datetime(start_date).date()

    if end_date is None:
        end_date = df["Date"].max()
    else:
        end_date = pd.to_datetime(end_date).date()

    full_range = pd.date_range(start=start_date, end=end_date, freq="D")

    result_list = []
    for keys, subdf in daily.groupby([c for c in group_cols if c != "Date"]):
        subdf = subdf.set_index("Date").reindex(full_range)
        subdf = subdf.reset_index().rename(columns={"index": "Date"})
        # fill missing group columns
        if isinstance(keys, tuple):
            for i, c in enumerate([c for c in group_cols if c != "Date"]):
                subdf[c] = keys[i]
        else:
            subdf[[c for c in group_cols if c != "Date"]] = keys
        # mark missing as unavailable
        subdf = subdf.fillna(
            {
                "Num": 0,
                "Den": 0,
                "Act_Wt": 0,
                "Pot_Wt": 0,
                "ValidRadPoints": 0,
                "NonZeroRadPoints": 0,
            }
        )
        result_list.append(subdf)

    daily = pd.concat(result_list, ignore_index=True)

    # "Data Unavailable" condition
    unavailable_cond = (
        (daily["ValidRadPoints"] == 0)
        | (daily["NonZeroRadPoints"] == 0)
        | (daily["Pot_Wt"] == 0)
    )

    # Availability calculation
    if formula == "A":
        daily["Availability"] = np.where(
            unavailable_cond,
            "Irradiance Unavailable",
            np.round((daily["Num"] / daily["Den"].replace(0, np.nan)) * 100, 2).fillna(
                0
            ),
        )
    else:
        daily["Availability"] = np.where(
            unavailable_cond,
            "Irradiance Unavailable",
            np.round(
                (daily["Act_Wt"] / daily["Pot_Wt"].replace(0, np.nan)) * 100, 2
            ).fillna(0),
        )

    return daily


# ----------------- Data Fetch Dispatcher -----------------
def fetch_level_df(
    level: str,
    connection_string: str,
    plant: str,
    inverter_sn: str,
    mppt_id: str,
    string_id: str,
    start_date: str,
    end_date: str,
) -> pd.DataFrame:
    if level == "plant":
        return fetch_plant_data(connection_string, plant, start_date, end_date)
    if level == "inverter":
        return fetch_inverter_data(
            connection_string, plant, inverter_sn, start_date, end_date
        )
    if level == "mppt":
        return fetch_mppt_data(
            connection_string, plant, inverter_sn, mppt_id, start_date, end_date
        )
    if level == "string":
        return fetch_string_data(
            connection_string,
            plant,
            inverter_sn,
            mppt_id,
            string_id,
            start_date,
            end_date,
        )
    return pd.DataFrame()


# ----------------- Routes -----------------
@app.get("/health")
def health():
    return jsonify({"status": "ok", "time": datetime.utcnow().isoformat() + "Z"})

@app.route("/custom-alarms", methods=["GET"])  # coded by sadiq
def custom_alarms():
    """
    New endpoint that calls the logic previously in FastAPI's api.py
    """
    try:
        result = get_latest_alarms_logic()
        return jsonify(result)
    except Exception as e:
        logger.error(f"Error in custom-alarms: {e}")
        return jsonify({"status": "error", "message": str(e)}), 500



def create_dummy_df(plant, level, start_date, end_date, formula):
    try:
        s_date = pd.to_datetime(start_date).date() if start_date else datetime.now().date()
        e_date = pd.to_datetime(end_date).date() if end_date else datetime.now().date()
        dates = pd.date_range(s_date, e_date, freq='D')

        plant_clean = plant.strip()
        parts = re.split(r'[\s\-_]+', plant_clean)
        flexible_pattern = r'[\s\-_]*'.join([re.escape(p) for p in parts if p])

        devices = []
        try:
            mapping_col = client["shams_admin"]["mapping"]
            query_filter = {"Plant": {"$regex": f"^{flexible_pattern}$", "$options": "i"}}
            projection = {
                "sn": 1,
                "MPPT": 1,
                "String Configured": 1,
                "Plant": 1,
                "Watt/String Configured": 1,   # ✅ added to projection
                "_id": 0
            }
            devices = list(mapping_col.find(query_filter, projection))
        except Exception as e:
            logger.error(f"Error fetching mapping for {plant}: {e}")

        # ✅ Filter out unconfigured strings BEFORE deduplication
        # Keep only devices where Watt/String Configured exists and is > 0
        if devices:
            filtered_devices = []
            for d in devices:
                watt_string = d.get('Watt/String Configured', 0)
                try:
                    # Cast to float to handle both int "0" and string "0"
                    if float(watt_string) > 0:
                        filtered_devices.append(d)
                except (ValueError, TypeError):
                    # If value is missing or not numeric, skip it (treat as unconfigured)
                    logger.warning(f"Invalid Watt/String Configured value '{watt_string}' for device {d.get('sn')} in {plant}, skipping.")
                    continue

            devices = filtered_devices
            logger.info(f"[{plant}] {len(devices)} configured strings after Watt/String filter.")

        # --- Deduplicate devices ---
        if devices:
            if level == 'inverter':
                processed_devices = pd.DataFrame(
                    [{'sn': sn} for sn in {d.get('sn') for d in devices if d.get('sn')}]
                )
            elif level == 'mppt':
                seen, rows = set(), []
                for d in devices:
                    sig = (d.get('sn'), d.get('MPPT'))
                    if all(sig) and sig not in seen:
                        seen.add(sig)
                        rows.append({'sn': sig[0], 'mpptId': sig[1]})
                processed_devices = pd.DataFrame(rows)
            else:  # string
                seen, rows = set(), []
                for d in devices:
                    sig = (d.get('sn'), d.get('MPPT'), d.get('String Configured'))
                    if d.get('sn') and sig not in seen:
                        seen.add(sig)
                        rows.append({'sn': sig[0], 'MPPT': sig[1], 'Strings': sig[2]})
                processed_devices = pd.DataFrame(rows)
        else:
            # Fallback — no configured devices found after filter
            logger.warning(f"No configured strings (Watt/String > 0) found for {plant}, falling back to single N/A row.")
            if level == 'inverter':
                processed_devices = pd.DataFrame([{'sn': 'N/A'}])
            elif level == 'mppt':
                processed_devices = pd.DataFrame([{'sn': 'N/A', 'mpptId': 'N/A'}])
            else:
                processed_devices = pd.DataFrame([{'sn': 'N/A', 'MPPT': 'N/A', 'Strings': 'N/A'}])

        # Vectorized cross join
        processed_devices['_key'] = 1
        dates_df = pd.DataFrame({'Date': dates, '_key': 1})
        final_df = dates_df.merge(processed_devices, on='_key').drop(columns='_key')

        final_df['Plant'] = plant
        final_df['Availability'] = 'Irradiance Unavailable'
        final_df['ValidRadPoints'] = 0
        final_df['NonZeroRadPoints'] = 0
        final_df['Num'] = 0
        final_df['Den'] = 0
        final_df['Act_Wt'] = 0.0
        final_df['Pot_Wt'] = 0.0

        return final_df

    except Exception as e:
        logger.error(f"Error creating dummy DF: {e}")
        return pd.DataFrame()


def process_single_plant(
    plant,
    level,
    connection_string,
    inverter_sn,
    mppt_id,
    string_id,
    start_date,
    end_date,
    formula,
    irradiance_threshold,
    power_threshold,
):
    start = time.perf_counter()

    plant_display = plant.replace("_", " ")
    logger.info(f"Processing plant: {plant_display}")

    df = fetch_level_df(
        level,
        connection_string,
        plant,
        inverter_sn,
        mppt_id,
        string_id,
        start_date,
        end_date,
    )

    if df.empty:
        logger.info(f"[SKIP] {plant_display} → no data (returning zero-filled)")
        return create_dummy_df(plant, level, start_date, end_date, formula)

    daily = calculate_availability(
        df, level, formula, irradiance_threshold, power_threshold
    )

    if daily.empty:
        logger.info(f"[SKIP] {plant_display} → no availability output (returning zero-filled)")
        return create_dummy_df(plant, level, start_date, end_date, formula)

    if "Plant" not in daily.columns:
        daily.insert(0, "Plant", plant_display)

    elapsed = time.perf_counter() - start
    logger.info(f"Completed {plant_display} in {elapsed:.2f}s")

    return daily


# --------------------------------------------------
# AVAILABILITY API
# --------------------------------------------------
@app.post("/availability")
def availability():
    payload = request.get_json(silent=True) or {}

    level = payload.get("level")
    if level not in {"plant", "inverter", "mppt", "string"}:
        return jsonify({"error": "Invalid level"}), 400

    start_date = payload.get("start_date")
    end_date = payload.get("end_date")

    plant_name = payload.get("plant_name", "all")
    inverter_sn = payload.get("inverter_sn", "all")
    mppt_id = payload.get("mppt_id", "all")
    string_id = payload.get("string_id", "all")


    connection_string = payload.get(
        "connection_string", DB_CONNECTION_STRING
    )

    formula = payload.get("formula", "A")
    irradiance_threshold = float(payload.get("irradiance_threshold", 50))
    power_threshold = float(payload.get("power_threshold", 0.0))

    # --------------------------------------------------
    # Resolve plants
    # --------------------------------------------------
    if isinstance(plant_name, str) and plant_name.lower() == "all":
        plants = get_plant_names(connection_string)
    else:
        # Clean plant names: remove hyphens and extra spaces/underscores
        plants = []
        for p in plant_name.split(","):
            if p.strip():
                # Remove spaces and hyphens, then clean up any double underscores
                cleaned = p.strip().replace(" ", "_").replace("-", "_")
                # Remove consecutive underscores
                while "__" in cleaned:
                    cleaned = cleaned.replace("__", "_")
                plants.append(cleaned)

    # 🔥 IMPORTANT FIX: remove accidental "all"
    plants = [p for p in plants if p.lower() != "all"]
    print("This is the plant db name")
    print(plants)

    if not plants:
        return jsonify({"error": "No plants found"}), 404

    # **MODIFIED: Generate date range for empty data case**
    date_range = pd.date_range(start=start_date, end=end_date, freq="D")

    # --------------------------------------------------
    # PARALLEL EXECUTION
    # --------------------------------------------------
    all_dfs = []

    with ThreadPoolExecutor(max_workers=4) as executor:
        futures = {
            executor.submit(
                process_single_plant,
                plant,
                level,
                connection_string,
                inverter_sn,
                mppt_id,
                string_id,
                start_date,
                end_date,
                formula,
                irradiance_threshold,
                power_threshold,
            ): plant
            for plant in plants
        }

        for future in as_completed(futures):
            try:
                result = future.result()
                if result is not None and not result.empty:
                    all_dfs.append(result)
            except Exception as e:
                plant = futures[future]
                logger.error(f"Error processing plant {plant}: {e}")

    # **MODIFIED: If no data found, return structure with "Data Unavailable"**
    if not all_dfs:
        # Create dummy dataframe with "Data Unavailable" for all dates
        dummy_data = []
        
        for date in date_range:
            # Base row structure matching real data format
            row = {
                "Date": date,  # Keep as datetime object, will be serialized properly
                "Plant": plants[0].replace("_", " ").replace("-", " ") if plants else "No Data",
            }
            
            # Add formula-specific columns FIRST (to match column order)
            if formula == "A":
                row["Num"] = 0
                row["Den"] = 0
            else:  # Formula B
                row["Act_Wt"] = 0.0
                row["Pot_Wt"] = 0.0
            
            # Add level-specific columns
            if level == "inverter":
                row["sn"] = "N/A"
            elif level == "mppt":
                row["sn"] = "N/A"
                row["mpptId"] = "N/A"
            elif level == "string":
                row["sn"] = "N/A"
                row["MPPT"] = "N/A"
                row["Strings"] = "N/A"
            
            # Add tracking fields (matching real data response)
            row["NonZeroRadPoints"] = 0
            row["ValidRadPoints"] = 0
            
            # Availability comes LAST
            row["Availability"] = "Irradiance Unavailable"
            
            dummy_data.append(row)
        
        final_df = pd.DataFrame(dummy_data)
        
        # Reorder columns to match expected format
        if level == "plant":
            if formula == "A":
                column_order = ["Date", "Plant", "Num", "Den", "NonZeroRadPoints", "ValidRadPoints", "Availability"]
            else:
                column_order = ["Date", "Plant", "Act_Wt", "Pot_Wt", "NonZeroRadPoints", "ValidRadPoints", "Availability"]
        elif level == "inverter":
            if formula == "A":
                column_order = ["Date", "Plant", "sn", "Num", "Den", "NonZeroRadPoints", "ValidRadPoints", "Availability"]
            else:
                column_order = ["Date", "Plant", "sn", "Act_Wt", "Pot_Wt", "NonZeroRadPoints", "ValidRadPoints", "Availability"]
        elif level == "mppt":
            if formula == "A":
                column_order = ["Date", "Plant", "sn", "mpptId", "Num", "Den", "NonZeroRadPoints", "ValidRadPoints", "Availability"]
            else:
                column_order = ["Date", "Plant", "sn", "mpptId", "Act_Wt", "Pot_Wt", "NonZeroRadPoints", "ValidRadPoints", "Availability"]
        elif level == "string":
            if formula == "A":
                column_order = ["Date", "Plant", "sn", "MPPT", "Strings", "Num", "Den", "NonZeroRadPoints", "ValidRadPoints", "Availability"]
            else:
                column_order = ["Date", "Plant", "sn", "MPPT", "Strings", "Act_Wt", "Pot_Wt", "NonZeroRadPoints", "ValidRadPoints", "Availability"]
        
        final_df = final_df[column_order]
        
        return jsonify(
            {
                "shape": list(final_df.shape),
                "columns": final_df.columns.tolist(),
                "data": final_df.to_dict(orient="records"),
            }
        )

    # --------------------------------------------------
    # Safe concat (FutureWarning FIX)
    # --------------------------------------------------
    all_dfs = [df for df in all_dfs if not df.empty]

    final_df = (
        pd.concat(all_dfs, ignore_index=True)
        if all_dfs
        else pd.DataFrame()
    )

    return jsonify(
        {
            "shape": list(final_df.shape),
            "columns": final_df.columns.tolist(),
            "data": final_df.to_dict(orient="records"),
        }
    )

# --------------------------------------------------
# HOME
# --------------------------------------------------
@app.route("/")
def home():
    return jsonify({"message": "Welcome to the Enterprise Solar Monitoring Platform Backend API!"})


# --------------------------------------------------
# PREPROCESS & PREDICT (WARNING FIXED)
# --------------------------------------------------
def preprocess_and_predict(data, plant):
    model_path = f"model/shams_{plant}.joblib"
    model_bundle = joblib.load(model_path)

    model = model_bundle["model"]
    scaler = model_bundle["scaler"]
    feature_columns = model_bundle["features"]

    data["timestamp"] = pd.to_datetime(data["timestamp"], errors="coerce")
    data["day_of_year"] = data["timestamp"].dt.dayofyear
    data["dayofyear_sin"] = np.sin(2 * np.pi * data["day_of_year"] / 365)
    data["dayofyear_cos"] = np.cos(2 * np.pi * data["day_of_year"] / 365)

    if (
        "radiation_intensity" in data.columns
        and "dataItemMap_radiation_intensity" not in data.columns
    ):
        data["dataItemMap_radiation_intensity"] = data["radiation_intensity"]

    data["dataItemMap_radiation_intensity"] = pd.to_numeric(
        data["dataItemMap_radiation_intensity"], errors="coerce"
    )

    data["power_per_irradiance"] = (
        data["dataItemMap_inverter_power"]
        / data["dataItemMap_radiation_intensity"]
    )

    # ✅ FutureWarning FIX
    data = (
        data.replace([np.inf, -np.inf], np.nan)
        .fillna(0)
        .infer_objects(copy=False)
    )

    X = data[feature_columns]
    X_scaled = scaler.transform(X)
    data["Predicted Power"] = model.predict(X_scaled)

    data.loc[
        data["dataItemMap_radiation_intensity"] <= 0.05,
        "Predicted Power",
    ] = 0

    return data


@app.route("/calculate_suppression", methods=["POST"])
def calculate_suppression():
    try:
        payload = request.get_json()
        if not payload:
            raise ValueError("❌ Payload is missing or invalid.")

        raw_start_date = payload.get("start_date")
        raw_end_date = payload.get("end_date")
        plant = payload.get("stationCode")
        tarrif = float(payload.get("tarrif", 0))
        option = payload.get("option")

        if not raw_start_date or not raw_end_date or not plant:
            raise ValueError("❌ Required fields: start_date, end_date, stationCode")
        if option not in [1, 2]:
            raise ValueError("❌ 'option' must be 1 (daily) or 2 (monthly).")

        start_date = parse_date(raw_start_date).date()
        end_date = parse_date(raw_end_date).date()
        start_ts = pd.Timestamp(start_date) - pd.Timedelta(days=1)
        end_ts = pd.Timestamp(end_date)

        sanitized_plant = re.sub(r"\s*-\s*", "_", plant.strip()).replace(" ", "_")
        db = client[f"shams_{sanitized_plant}"]
        collection = db["HR_PL_PRD"]

        mongo_data = list(
            collection.find(
                {
                    "timestamp": {
                        "$gte": start_ts.strftime("%Y-%m-%dT%H:%M:%S"),
                        "$lt": end_ts.strftime("%Y-%m-%dT%H:%M:%S"),
                    },
                    "Plant": plant,
                }
            )
        )

        if not mongo_data:
            raise ValueError("❌ No data found in the specified range.")

        # === Prepare DataFrame ===
        data = []
        for record in mongo_data:
            data.append(
                {
                    "timestamp": record.get("timestamp"),
                    "dataItemMap_inverter_power": record["dataItemMap"].get(
                        "inverter_power", 0
                    ),
                    "dataItemMap_radiation_intensity": record["dataItemMap"].get(
                        "radiation_intensity", 0
                    ),
                }
            )

        df = pd.DataFrame(data)
        df["timestamp"] = pd.to_datetime(df["timestamp"], errors="coerce")
        df.dropna(subset=["timestamp"], inplace=True)
        df["Date"] = df["timestamp"].dt.date

        # === Predict ===
        processed_df = preprocess_and_predict(df.copy(), sanitized_plant)
        processed_df["Difference"] = (
            processed_df["Predicted Power"] - processed_df["dataItemMap_inverter_power"]
        )

        # === Daily Aggregation ===
        df_daily = (
            processed_df.groupby("Date")
            .agg(
                {
                    "Difference": "sum",
                    "dataItemMap_inverter_power": "sum",
                    "Predicted Power": "sum",
                }
            )
            .reset_index()
        )

        df_daily["Power Ratio (%)"] = (
            df_daily["dataItemMap_inverter_power"]
            / df_daily["Predicted Power"].replace(0, np.nan)
        ) * 100

        df_daily["MAE"] = np.abs(
            df_daily["Predicted Power"] - df_daily["dataItemMap_inverter_power"]
        )
        df_daily["MAPE"] = (
            df_daily["MAE"] / df_daily["dataItemMap_inverter_power"].replace(0, np.nan)
        ) * 100
        df_daily.dropna(subset=["MAPE"], inplace=True)

        # === GMM Anomaly Detection ===
        if len(df_daily) < 2:
            df_daily["mae anomaly"] = False
            median_mae = df_daily["MAE"].median()
        else:
            X_mae = df_daily[["MAE"]].values
            scaler = StandardScaler()
            X_scaled_mae = scaler.fit_transform(X_mae)

            def objective(trial):
                n = trial.suggest_int("n_components", 2, 2)
                cov = trial.suggest_categorical(
                    "covariance_type", ["full", "diag", "tied", "spherical"]
                )
                gmm = GaussianMixture(
                    n_components=n, covariance_type=cov, random_state=42
                )
                gmm.fit(X_scaled_mae)
                return gmm.bic(X_scaled_mae)

            study = optuna.create_study(direction="minimize")
            study.optimize(objective, n_trials=50)
            best = study.best_params

            gmm = GaussianMixture(
                n_components=best["n_components"],
                covariance_type=best["covariance_type"],
                random_state=42,
            )
            gmm.fit(X_scaled_mae)
            log_likelihood = gmm.score_samples(X_scaled_mae)
            threshold = np.median(log_likelihood)
            df_daily["mae anomaly"] = log_likelihood < threshold
            median_mae = df_daily.loc[~df_daily["mae anomaly"], "MAE"].median()

        # === Suppression & Cost ===
        df_daily["Suppression"] = (
            df_daily["Predicted Power"] - df_daily["dataItemMap_inverter_power"]
        ).clip(lower=0)
        df_daily["Suppression Cost"] = df_daily["Suppression"].round() * tarrif
        suppression_threshold = df_daily["Suppression"].quantile(0.95)
        df_daily["significant_suppression"] = (
            df_daily["Suppression"] > suppression_threshold
        )

        # === Output ===
        if option == 1:
            df_daily = df_daily.round(
                {
                    "Suppression": 0,
                    "Suppression Cost": 0,
                    "Predicted Power": 0,
                    "dataItemMap_inverter_power": 0,
                }
            )
            result = df_daily[
                ["Date", "Suppression", "Suppression Cost", "significant_suppression"]
            ].to_dict(orient="records")

        elif option == 2:
            df_daily["Date"] = pd.to_datetime(df_daily["Date"])
            df_daily["YearMonth"] = df_daily["Date"].dt.to_period("M")
            df_monthly = (
                df_daily.groupby("YearMonth")["Suppression"].sum().reset_index()
            )
            df_monthly["YearMonth"] = df_monthly["YearMonth"].dt.strftime("%b %Y")

            # Ensure full coverage
            all_months = pd.date_range(
                start=start_ts.replace(day=1), end=end_ts, freq="MS"
            ).to_period("M")
            all_months_df = pd.DataFrame(
                {"YearMonth": all_months.strftime("%b %Y"), "Suppression": 0}
            )
            df_complete = pd.merge(
                all_months_df, df_monthly, on="YearMonth", how="left"
            )
            df_complete["Suppression"] = df_complete["Suppression_y"].fillna(0)
            df_complete["Cost"] = df_complete["Suppression"] * tarrif

            result = df_complete[["YearMonth", "Suppression", "Cost"]].to_dict(
                orient="records"
            )

        return jsonify(result)

    except Exception as e:
        return jsonify({"error": str(e)}), 400

@app.route("/calculate_suppression_comparison", methods=["POST"])
def calculate_suppression_comparison():
    try:
        payload = request.get_json()
        if not payload:
            raise ValueError("Payload is missing")

        raw_start_date = payload.get("startDate")
        raw_end_date = payload.get("endDate")
        resolution = payload.get("resolution")
        primary = payload.get("primary", {})
        plant_list = primary.get("plant", [])

        secondary = payload.get("secondary", {})
        sec_plant_list = secondary.get("plant", [])

        # Updated validation - require at least startDate and endDate
        if not raw_start_date or not raw_end_date:
            raise ValueError("Required fields: startDate and endDate")

        # At least one plant list must have data
        if not plant_list and not sec_plant_list:
            raise ValueError(
                "At least one plant must be selected in primary or secondary"
            )

        start_date = parse_date(raw_start_date).date()
        end_date = parse_date(raw_end_date).date()
        start_ts = pd.Timestamp(start_date) - pd.Timedelta(days=1)
        end_ts = pd.Timestamp(end_date)

        all_results = []

        # Helper function to process plants (eliminates duplication)
        def process_plant_list(plants, plant_type):
            """Process a list of plants and append results"""
            for plant in plants:
                sanitized_plant = re.sub(r"\s*-\s*", "_", plant.strip()).replace(
                    " ", "_"
                )
                db = client[f"shams_{sanitized_plant}"]
                collection = db["HR_PL_PRD"]

                # --- Fetch data from MongoDB ---
                mongo_data = list(
                    collection.find(
                        {
                            "timestamp": {
                                "$gte": start_ts.strftime("%Y-%m-%dT%H:%M:%S"),
                                "$lt": end_ts.strftime("%Y-%m-%dT%H:%M:%S"),
                            },
                            "Plant": plant,
                        }
                    )
                )

                if not mongo_data:
                    logger.warning(f"No data found for plant: {plant}")
                    continue

                # --- Convert Mongo data to DataFrame ---
                data = []
                for record in mongo_data:
                    data.append(
                        {
                            "timestamp": record.get("timestamp"),
                            "dataItemMap_inverter_power": record["dataItemMap"].get(
                                "inverter_power", 0
                            ),
                            "dataItemMap_radiation_intensity": record[
                                "dataItemMap"
                            ].get("radiation_intensity", 0),
                        }
                    )

                df = pd.DataFrame(data)
                df["timestamp"] = pd.to_datetime(df["timestamp"], errors="coerce")
                df.dropna(subset=["timestamp"], inplace=True)

                # Remove timezone info if present to avoid grouping issues
                if df["timestamp"].dt.tz is not None:
                    df["timestamp"] = df["timestamp"].dt.tz_localize(None)

                df["timestamp"] = df["timestamp"].dt.floor("H")

                # --- Prediction & Suppression calculation with error handling ---
                try:
                    processed_df = preprocess_and_predict(df.copy(), sanitized_plant)
                except FileNotFoundError as e:
                    logger.warning(f"Model not found for {plant}: {e}")
                    continue  # Skip this plant and continue with others
                except Exception as e:
                    logger.error(f"Error processing {plant}: {e}")
                    continue  # Skip this plant and continue with others

                processed_df["Suppression"] = (
                    processed_df["Predicted Power"]
                    - processed_df["dataItemMap_inverter_power"]
                ).clip(lower=0)

                processed_df["Predicted_Power"] = processed_df["Predicted Power"].clip(
                    lower=0
                )

                # --- Derived time columns ---
                processed_df["Date"] = processed_df["timestamp"].dt.date
                processed_df["WeekStart"] = processed_df["timestamp"] - pd.to_timedelta(
                    processed_df["timestamp"].dt.weekday, unit="D"
                )
                processed_df["YearMonth"] = (
                    processed_df["timestamp"].dt.to_period("M").astype(str)
                )
                processed_df["Year"] = processed_df["timestamp"].dt.year

                # --- Resolution-specific aggregation ---
                if resolution == "hour":
                    grouped = processed_df.groupby("timestamp", as_index=False).agg(
                        Suppression=("Suppression", "sum"),
                        PredictedPower=("Predicted_Power", "sum"),
                    )
                    grouped["Label"] = grouped["timestamp"].dt.strftime(
                        "%Y-%m-%d %H:%M:%S"
                    )
                    grouped.drop(columns=["timestamp"], inplace=True)

                elif resolution == "day":
                    grouped = processed_df.groupby("Date", as_index=False).agg(
                        Suppression=("Suppression", "sum"),
                        PredictedPower=("Predicted_Power", "sum"),
                    )
                    grouped["Label"] = grouped["Date"].astype(str)
                    grouped.drop(columns=["Date"], inplace=True)

                elif resolution == "week":
                    # Use the year from the Thursday of each week (ISO standard)
                    processed_df["WeekStart"] = processed_df["timestamp"] - pd.to_timedelta(
                        processed_df["timestamp"].dt.weekday, unit="D"
                    )
                    
                    grouped = processed_df.groupby("WeekStart", as_index=False).agg(
                        Suppression=("Suppression", "sum"),
                        PredictedPower=("Predicted_Power", "sum"),
                    )
                    
                    # Calculate ISO week and year correctly
                    iso_calendar = grouped["WeekStart"].dt.isocalendar()
                    grouped["WeekNumber"] = iso_calendar.week
                    grouped["Year"] = iso_calendar.year  # This gives the correct ISO year
                    
                    # Sort by WeekStart BEFORE creating labels
                    grouped = grouped.sort_values("WeekStart").reset_index(drop=True)
                    
                    grouped["Label"] = (
                        "W"
                        + grouped["WeekNumber"].astype(str)
                        + " "
                        + grouped["Year"].astype(str)
                    )
                    grouped.drop(columns=["WeekStart", "WeekNumber", "Year"], inplace=True)

                elif resolution == "month":
                    grouped = processed_df.groupby("YearMonth", as_index=False).agg(
                        Suppression=("Suppression", "sum"),
                        PredictedPower=("Predicted_Power", "sum"),
                    )
                    grouped["Label"] = pd.to_datetime(grouped["YearMonth"]).dt.strftime(
                        "%b %Y"
                    )
                    grouped.drop(columns=["YearMonth"], inplace=True)

                elif resolution == "quarter":
                    # Compute Year and Quarter
                    q = processed_df["timestamp"].dt.quarter
                    y = processed_df["timestamp"].dt.year
                    processed_df["QuarterLabel"] = (
                        "Q" + q.astype(str) + " " + y.astype(str)
                    )
                    grouped = processed_df.groupby("QuarterLabel", as_index=False).agg(
                        Suppression=("Suppression", "sum"),
                        PredictedPower=("Predicted_Power", "sum"),
                    )
                    grouped["Label"] = grouped["QuarterLabel"]
                    grouped.drop(columns=["QuarterLabel"], inplace=True)

                elif resolution == "halfyear":
                    # Create half-year label (H1 or H2)
                    processed_df["HalfYear"] = processed_df["timestamp"].dt.month.apply(
                        lambda m: "H1" if m <= 6 else "H2"
                    )
                    processed_df["HalfYearLabel"] = (
                        processed_df["HalfYear"]
                        + " "
                        + processed_df["timestamp"].dt.year.astype(str)
                    )
                    grouped = processed_df.groupby("HalfYearLabel", as_index=False).agg(
                        Suppression=("Suppression", "sum"),
                        PredictedPower=("Predicted_Power", "sum"),
                    )
                    grouped["Label"] = grouped["HalfYearLabel"]
                    grouped.drop(columns=["HalfYearLabel"], inplace=True)

                elif resolution == "year":
                    grouped = processed_df.groupby("Year", as_index=False).agg(
                        Suppression=("Suppression", "sum"),
                        PredictedPower=("Predicted_Power", "sum"),
                    )
                    grouped["Label"] = grouped["Year"].astype(str)
                    grouped.drop(columns=["Year"], inplace=True)

                else:
                    raise ValueError(f"Invalid resolution: {resolution}")

                grouped["Plant"] = plant
                grouped["PlantType"] = plant_type
                grouped = grouped.round({"Suppression": 0, "PredictedPower": 0})
                all_results.append(grouped)

        # Process secondary plants first
        if sec_plant_list:
            process_plant_list(sec_plant_list, "secondary")

        # Process primary plants
        if plant_list:
            process_plant_list(plant_list, "primary")

        # **MODIFIED: Generate date labels helper function**
        def generate_date_labels(resolution, start_date, end_date, start_ts, end_ts):
            """Generate date labels based on resolution"""
            date_range = pd.date_range(start=start_date, end=end_date, freq="D")
            
            if resolution == "hour":
                return pd.date_range(start=start_ts, end=end_ts, freq="H").strftime("%Y-%m-%d %H:%M:%S").tolist()
            elif resolution == "day":
                return [d.strftime("%Y-%m-%d") for d in date_range]
            elif resolution == "week":
                weeks = date_range.to_period("W")
                return [f"W{w.week} {w.year}" for w in weeks.unique()]
            elif resolution == "month":
                return date_range.to_period("M").strftime("%b %Y").unique().tolist()
            elif resolution == "quarter":
                quarters = date_range.to_period("Q")
                return [f"Q{q.quarter} {q.year}" for q in quarters.unique()]
            elif resolution == "halfyear":
                halfyears = date_range.to_frame(index=False)
                halfyears['HY'] = halfyears[0].apply(lambda d: "H1" if d.month <= 6 else "H2")
                halfyears['Year'] = halfyears[0].dt.year
                return [f"{hy} {y}" for hy, y in halfyears[['HY', 'Year']].drop_duplicates().values]
            elif resolution == "year":
                return date_range.year.unique().astype(str).tolist()
            else:
                return []

        # **MODIFIED: If NO data at all, return zeros for all plants**
        if not all_results:
            labels = generate_date_labels(resolution, start_date, end_date, start_ts, end_ts)
            
            # Create zero-filled response for all requested plants
            response = {"primary": {}, "secondary": {}}
            
            for plant in plant_list:
                response["primary"][plant] = [
                    {"Label": label, "Suppression": 0, "PredictedPower": 0}
                    for label in labels
                ]
            
            for plant in sec_plant_list:
                response["secondary"][plant] = [
                    {"Label": label, "Suppression": 0, "PredictedPower": 0}
                    for label in labels
                ]
            
            return jsonify(response), 200

        # --- Combine and ensure correct aggregation per Plant + Label ---
        final_df = pd.concat(all_results, ignore_index=True)
        
        final_df = final_df.groupby(
            ["Plant", "PlantType", "Label"], as_index=False
        ).agg(
            Suppression=("Suppression", "sum"), PredictedPower=("PredictedPower", "sum")
        )

        if resolution == "week":
            # Extract year and week number for proper sorting
            final_df['SortKey'] = final_df['Label'].str.extract(r'W(\d+) (\d+)').apply(
                lambda x: int(x[1]) * 100 + int(x[0]), axis=1
            )
        elif resolution == "quarter":
            # Extract quarter and year for sorting (Q1 2025 -> 20251)
            final_df['SortKey'] = final_df['Label'].str.extract(r'Q(\d+) (\d+)').apply(
                lambda x: int(x[1]) * 10 + int(x[0]), axis=1
            )
        elif resolution == "halfyear":
            # Extract half-year and year (H1 2025 -> 20251, H2 2025 -> 20252)
            final_df['SortKey'] = final_df['Label'].str.extract(r'H(\d+) (\d+)').apply(
                lambda x: int(x[1]) * 10 + int(x[0]), axis=1
            )
        elif resolution == "month":
            # Convert "Jan 2025" back to datetime for sorting
            final_df['SortKey'] = pd.to_datetime(final_df['Label'], format='%b %Y')
        elif resolution == "day":
            final_df['SortKey'] = pd.to_datetime(final_df['Label'])
        elif resolution == "hour":
            final_df['SortKey'] = pd.to_datetime(final_df['Label'])
        elif resolution == "year":
            final_df['SortKey'] = final_df['Label'].astype(int)

        # Sort by Plant and SortKey
        final_df = final_df.sort_values(['Plant', 'SortKey'])
        final_df = final_df.drop(columns=['SortKey'])

        final_df = final_df.round({"Suppression": 0})

        # --- Separate primary and secondary data ---
        primary_df = final_df[final_df["PlantType"] == "primary"].drop(
            columns=["PlantType"]
        )
        secondary_df = final_df[final_df["PlantType"] == "secondary"].drop(
            columns=["PlantType"]
        )

        # --- Build nested response structure ---
        response = {"primary": {}, "secondary": {}}

        # Helper to group by Plant
        def build_grouped_dict(df, section):
            grouped = {}
            for plant, data in df.groupby("Plant"):
                grouped[plant] = data[
                    ["Label", "Suppression", "PredictedPower"]
                ].to_dict(orient="records")
            response[section] = grouped

        # Build for both
        if not primary_df.empty:
            build_grouped_dict(primary_df, "primary")

        if not secondary_df.empty:
            build_grouped_dict(secondary_df, "secondary")

        # **MODIFIED: Fill in zeros for plants that were requested but have no data**
        labels = generate_date_labels(resolution, start_date, end_date, start_ts, end_ts)

        # Add zeros for plants that were requested but not in results
        for plant in plant_list:
            if plant not in response["primary"]:
                response["primary"][plant] = [
                    {"Label": label, "Suppression": 0, "PredictedPower": 0}
                    for label in labels
                ]

        for plant in sec_plant_list:
            if plant not in response["secondary"]:
                response["secondary"][plant] = [
                    {"Label": label, "Suppression": 0, "PredictedPower": 0}
                    for label in labels
                ]

        return jsonify(response), 200

    except Exception as e:
        return jsonify({"error": str(e)}), 400

@app.route("/calculate_dash_suppression", methods=["POST"])
def calculate_dash_suppression():
    try:
        payload = request.get_json()
        start_date = payload.get("start_date")
        end_date = payload.get("end_date")
        station_code = payload.get("stationCode")
        tarrif = payload.get("tarrif", 0)
        option = payload.get("option")

        if not all([start_date, end_date, station_code]):
            return jsonify({"error": "Missing required parameters."})

        start_date = datetime.strptime(start_date, "%Y-%m-%d")
        end_date = datetime.strptime(end_date, "%Y-%m-%d")
        sanitized_plant = re.sub(r"\s*-\s*", "_", station_code.strip()).replace(
            " ", "_"
        )
        sanitized_plant = sanitized_plant.replace(" ", "_")

        # Step 1: MongoDB Data Pull
        client = MongoClient("mongodb://localhost:27017/")
        # client = MongoClient("mongodb://localhost:27017/")
        db = client[f"shams_{sanitized_plant}"]
        collection = db["HR_PL_PRD"]

        records = list(
            collection.find(
                {
                    "timestamp": {
                        "$gte": start_date.strftime("%Y-%m-%dT00:00:00"),
                        "$lte": end_date.strftime("%Y-%m-%dT23:59:59"),
                    },
                    "Plant": station_code,
                }
            )
        )

        if not records:
            return jsonify({"error": "No data found in the specified range."})

        # Step 2: Format DataFrame
        df = pd.DataFrame(
            [
                {
                    "timestamp": rec.get("timestamp"),
                    "Plant Capacity": rec.get("Plant Capacity", 1),
                    "dataItemMap_inverter_power": rec.get("dataItemMap", {}).get(
                        "inverter_power", 0
                    ),
                    "dataItemMap_theory_power": rec.get("dataItemMap", {}).get(
                        "theory_power", 1
                    ),
                    "dataItemMap_PVYield": rec.get("dataItemMap", {}).get("PVYield", 0),
                    "dataItemMap_inverterYield": rec.get("dataItemMap", {}).get(
                        "inverterYield", 0
                    ),
                    "dataItemMap_selfProvide": rec.get("dataItemMap", {}).get(
                        "selfProvide", 0
                    ),
                    "dataItemMap_radiation_intensity": rec.get("dataItemMap", {}).get(
                        "radiation_intensity", 0
                    ),
                }
                for rec in records
            ]
        )

        df["timestamp"] = pd.to_datetime(df["timestamp"], errors="coerce")
        df.dropna(subset=["timestamp"], inplace=True)
        df["Date"] = df["timestamp"].dt.date
        df["day_of_year"] = df["timestamp"].dt.dayofyear
        df["power_per_irradiance"] = (
            df["dataItemMap_inverter_power"] / df["dataItemMap_radiation_intensity"]
        )
        df["dayofyear_sin"] = np.sin(2 * np.pi * df["day_of_year"] / 365)
        df["dayofyear_cos"] = np.cos(2 * np.pi * df["day_of_year"] / 365)

        # Step 3: Feature Engineering (as per your model)
        df["capacity_gap"] = df["Plant Capacity"] - df["dataItemMap_inverter_power"]
        df["capacity_utilization"] = (
            df["dataItemMap_inverter_power"] / df["Plant Capacity"]
        )
        df["power_norm"] = (
            df["dataItemMap_inverter_power"] / df["dataItemMap_theory_power"]
        )

        df.replace([np.inf, -np.inf], np.nan, inplace=True)
        df.fillna(0, inplace=True)

        # Step 4: Load Model Bundle & Predict
        model_path = f"model/shams_{sanitized_plant}.joblib"
        model_bundle = joblib.load(model_path)

        model = model_bundle["model"]
        scaler = model_bundle["scaler"]
        feature_columns = model_bundle["features"]

        X = df[feature_columns]
        X_scaled = scaler.transform(X)
        df["Predicted Power"] = model.predict(X_scaled)

        # Step 5: Daily Aggregation
        df_daily = (
            df.groupby("Date")
            .agg({"Predicted Power": "sum", "dataItemMap_inverter_power": "sum"})
            .reset_index()
        )

        df_daily["Difference"] = (
            df_daily["Predicted Power"] - df_daily["dataItemMap_inverter_power"]
        )
        df_daily["MAE"] = np.abs(df_daily["Difference"])
        df_daily["MAPE"] = (
            df_daily["MAE"]
            / df_daily["dataItemMap_inverter_power"].replace(0, np.nan)
            * 100
        )
        df_daily.dropna(subset=["MAPE"], inplace=True)

        # Step 6: GMM Anomaly Detection
        X_mae = df_daily[["MAE"]].values
        scaler_mae = StandardScaler()
        X_scaled_mae = scaler_mae.fit_transform(X_mae)

        def objective(trial):
            gmm = GaussianMixture(
                n_components=trial.suggest_int("n_components", 2, 2),
                covariance_type=trial.suggest_categorical(
                    "covariance_type", ["full", "diag", "tied", "spherical"]
                ),
                random_state=42,
            )
            gmm.fit(X_scaled_mae)
            return gmm.bic(X_scaled_mae)

        study = optuna.create_study(direction="minimize")
        study.optimize(objective, n_trials=100)

        best_params = study.best_params
        gmm = GaussianMixture(
            n_components=best_params["n_components"],
            covariance_type=best_params["covariance_type"],
            random_state=42,
        )
        gmm.fit(X_scaled_mae)
        log_likelihood = gmm.score_samples(X_scaled_mae)
        threshold = np.median(log_likelihood)
        df_daily["mae anomaly"] = log_likelihood < threshold

        # Step 7: Suppression Calculation
        median_mae = df_daily.loc[~df_daily["mae anomaly"], "MAE"].median()
        df_daily["Suppression"] = (
            df_daily["Predicted Power"]
            - df_daily["dataItemMap_inverter_power"]
            - median_mae
        ).clip(lower=0)

        df_daily["Suppression Cost"] = df_daily["Suppression"].round() * tarrif
        suppression_threshold = df_daily["Suppression"].quantile(0.95)
        df_daily["significant_suppression"] = (
            df_daily["Suppression"] > suppression_threshold
        )

        # Step 8: Response Based on Option
        if option == 1:
            # Daily Last 2 Days
            days = [datetime.now().date() - timedelta(days=i) for i in [1, 2]]
            result = []
            for d in sorted(days):
                row = df_daily[df_daily["Date"] == d]
                result.append(
                    {
                        "Date": str(d),
                        "Suppression": (
                            float(row["Suppression"].values[0]) if not row.empty else 0
                        ),
                        "Suppression Cost": (
                            float(row["Suppression Cost"].values[0])
                            if not row.empty
                            else 0
                        ),
                    }
                )
            return jsonify(result)

        elif option == 2:
            # Monthly
            df_daily["YearMonth"] = pd.to_datetime(df_daily["Date"]).dt.to_period("M")
            summary = df_daily.groupby("YearMonth")["Suppression"].sum().reset_index()
            current = datetime.now().strftime("%Y-%m")
            last = (datetime.now().replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
            current_val = summary[summary["YearMonth"].astype(str) == current][
                "Suppression"
            ].sum()
            last_val = summary[summary["YearMonth"].astype(str) == last][
                "Suppression"
            ].sum()
            return jsonify(
                [
                    {
                        "Month": datetime.strptime(last, "%Y-%m").strftime("%B %Y"),
                        "Suppression": float(last_val),
                    },
                    {
                        "Month": datetime.strptime(current, "%Y-%m").strftime("%B %Y"),
                        "Suppression": float(current_val),
                    },
                ]
            )

        elif option == 3:
            # Yearly
            df_daily["Year"] = pd.to_datetime(df_daily["Date"]).dt.year
            summary = df_daily.groupby("Year")["Suppression"].sum().reset_index()
            current = datetime.now().year
            last = current - 1
            current_val = summary[summary["Year"] == current]["Suppression"].sum()
            last_val = summary[summary["Year"] == last]["Suppression"].sum()
            return jsonify(
                [
                    {"Year": last, "Suppression": float(last_val)},
                    {"Year": current, "Suppression": float(current_val)},
                ]
            )

        else:
            return jsonify(
                {
                    "error": "Invalid option. Must be 1 (daily), 2 (monthly), or 3 (yearly)."
                }
            )

    except Exception as e:
        return jsonify({"error": str(e)})


@app.route("/process", methods=["POST"])
def process_file():
    try:
        payload = request.get_json()
        option = payload.get("option")
        start_date = payload.get("start_date")
        end_date = payload.get("end_date")
        plant = payload.get("plant")

        if not start_date or not end_date:
            return jsonify(
                {"status": "error", "message": "Start and end dates are required"}
            )
        if not plant:
            return jsonify({"status": "error", "message": "Plant is required"})

        # Date parsing and DB
        end_date = pd.to_datetime(end_date)
        start_date = pd.Timestamp(start_date) - pd.Timedelta(days=1)

        sanitized_plant = re.sub(r"\s*-\s*", "_", plant.strip()).replace(" ", "_")
        db = client[f"shams_{sanitized_plant}"]
        collection = db["HR_PL_PRD"]

        cursor = collection.find(
            {
                "timestamp": {
                    "$gte": start_date.strftime("%Y-%m-%dT%H:%M:%S"),
                    "$lte": end_date.strftime("%Y-%m-%dT%H:%M:%S"),
                },
                "Plant": plant,
            },
            {
                "timestamp": 1,
                "dataItemMap": 1,
                "Plant": 1,
                "Plant Capacity": 1,
                "_id": 0,
            },
        )
        df = pd.json_normalize(list(cursor), sep="_")
        if df.empty:
            return jsonify(
                {
                    "status": "error",
                    "message": "No data found for the given date range and plant",
                }
            )

        # Flatten fields
        df["timestamp"] = df["timestamp"]
        df["inverter_power"] = df["dataItemMap_inverter_power"]
        df["radiation_intensity"] = df["dataItemMap_radiation_intensity"]
        df["inverter_power"] = pd.to_numeric(
            df["inverter_power"], errors="coerce"
        ).round(2)
        df["radiation_intensity"] = pd.to_numeric(
            df["radiation_intensity"], errors="coerce"
        ).round(2)

        if option == 1:
            # Per-point (hourly) lines: add suppression per timestamp
            processed_data = preprocess_and_predict(df, sanitized_plant)
            processed_data = processed_data.drop_duplicates(subset=["timestamp"])

            processed_data["Suppression"] = (
                processed_data["Predicted Power"] - processed_data["inverter_power"]
            ).clip(lower=0)

            # Include suppression alongside each point
            plot_data = (
                processed_data[
                    [
                        "timestamp",
                        "inverter_power",
                        "Predicted Power",
                        "radiation_intensity",
                        "Suppression",
                    ]
                ]
                .rename(columns={"Suppression": "suppression"})
                .to_dict("records")
            )

            return jsonify({"status": "success", "plot_data": plot_data})

        elif option == 2:
            # Daily aggregates (keep, but standardize key name -> "suppression")
            processed_data = preprocess_and_predict(df, sanitized_plant)
            processed_data["Date"] = pd.to_datetime(processed_data["timestamp"]).dt.date
            processed_data["Difference"] = (
                processed_data["Predicted Power"] - processed_data["inverter_power"]
            )

            df_daily = (
                processed_data.groupby("Date")
                .agg(
                    {
                        "Difference": "sum",
                        "inverter_power": "sum",
                        "Predicted Power": "sum",
                        "radiation_intensity": "sum",
                    }
                )
                .reset_index()
            )

            df_daily["Color Label"] = np.where(
                df_daily["Difference"] > 0,
                "Predicted > Generated",
                np.where(df_daily["Difference"] < 0, "Generated > Predicted", "Equal"),
            )

            df_daily["suppression"] = (
                df_daily["Predicted Power"] - df_daily["inverter_power"]
            ).clip(lower=0)

            chart_data = {
                "dates": df_daily["Date"].astype(str).tolist(),
                "difference": df_daily["Difference"].tolist(),
                "inverter_power": df_daily["inverter_power"].tolist(),
                "predicted_power": df_daily["Predicted Power"].tolist(),
                "radiation_intensity": df_daily["radiation_intensity"].tolist(),
                "color_label": df_daily["Color Label"].tolist(),
                "suppression": df_daily["suppression"].tolist(),
            }

            return jsonify({"status": "success", "chart_data": chart_data})

        else:
            return jsonify({"status": "error", "message": "Invalid option provided"})

    except Exception as e:
        return jsonify({"status": "error", "message": str(e)})


@app.route("/combined_dash_data", methods=["POST"])
def combined_dash_data():
    try:
        # Parse request payload
        payload = request.get_json()
        option = payload.get("option")

        if option not in [1, 2, 3]:
            return (
                jsonify({"error": "Invalid option. Valid options are 1, 2, and 3."}),
                400,
            )

        # Initialize response structure
        response = {}

        # Define date range based on the option
        today = pd.Timestamp.today()
        if option == 1:  # Yesterday
            target_day = today - pd.Timedelta(days=1)
            start_date = target_day.replace(
                hour=0, minute=0, second=0, microsecond=0
            ).strftime("%Y-%m-%d %H:%M:%S")
            end_date = target_day.replace(
                hour=23, minute=59, second=59, microsecond=999999
            ).strftime("%Y-%m-%d %H:%M:%S")
        elif option == 2:  # This month
            start_date = today.replace(day=1).strftime("%Y-%m-%d")
            end_date = today.strftime("%Y-%m-%d")
        elif option == 3:  # This year
            start_date = today.replace(month=1, day=1).strftime("%Y-%m-%d")
            end_date = today.strftime("%Y-%m-%d")

        # MongoDB Query for suppression data
        query = {
            "timestamp": {"$gte": start_date, "$lte": end_date},
            "stationCode": "NE=53278269",
        }
        cursor = collection.find(
            query, {"timestamp": 1, "dataItemMap": 1, "stationCode": 1, "_id": 0}
        )
        df = pd.json_normalize(list(cursor), sep="_")

        # Debug: Check data fetched
        print("Fetched Data:")
        print(df.head())

        # Validate the data
        if df.empty:
            return jsonify({"error": "No data found for the given query"}), 404

        # Data preprocessing
        df["timestamp"] = pd.to_datetime(df["timestamp"], errors="coerce")
        df["inverter_power"] = df.get("dataItemMap_inverter_power", np.nan).fillna(0)
        df["radiation_intensity"] = df.get(
            "dataItemMap_radiation_intensity", np.nan
        ).fillna(0)

        # Predict 'Predicted Power'
        processed_data = preprocess_and_predict(df)
        processed_data["Predicted Power"] = processed_data.get(
            "Predicted Power", np.nan
        ).fillna(0)

        # Calculate MAE
        processed_data["MAE"] = np.abs(
            processed_data["Predicted Power"] - processed_data["inverter_power"]
        )

        # Calculate Median MAE
        median_mae = processed_data["MAE"].median()

        # Suppression Calculation
        processed_data["Suppression"] = (
            processed_data["Predicted Power"]
            - processed_data["inverter_power"]
            - median_mae
        ).clip(lower=0)

        # Debug: Check suppression values
        print("Processed Data with Suppression:")
        print(
            processed_data[
                ["timestamp", "Predicted Power", "inverter_power", "Suppression", "MAE"]
            ].head()
        )

        # Calculate total suppression
        total_suppression = processed_data["Suppression"].sum()
        response["suppression"] = total_suppression

        # Fetch stat data
        if option == 1:  # Yesterday
            yesterday = datetime.now() - timedelta(days=1)
            yesterday_str = yesterday.strftime("%Y-%m-%d")
            pipeline = [
                {"$match": {"Day_Hour": {"$regex": f"^{yesterday_str}"}}},
                {"$group": {"_id": None, "active_power_sum": {"$sum": "$P_abd"}}},
            ]
            results = list(device_hour_collection.aggregate(pipeline))
            kw = round(results[0]["active_power_sum"], 2) if results else 0
            capacity = 2400
        elif option == 2:  # This month
            now = datetime.now()
            first_day_current_month = datetime(now.year, now.month, 1)
            pipeline = [
                {
                    "$match": {
                        "Day": {"$gte": first_day_current_month.strftime("%Y-%m-%d")}
                    }
                },
                {
                    "$group": {
                        "_id": {"month": {"$substr": ["$Day", 0, 7]}},
                        "active_power_sum": {"$sum": "$P_abd"},
                        "unique_days": {"$addToSet": "$Day"},
                    }
                },
            ]
            results = list(device_day_collection.aggregate(pipeline))
            kw = round(results[0]["active_power_sum"], 2) if results else 0
            unique_days_count = len(results[0]["unique_days"]) if results else 0
            capacity = unique_days_count * 2400
        elif option == 3:  # This year
            current_year = datetime.now().year
            pipeline = [
                {"$match": {"Day": {"$regex": f"^{current_year}"}}},
                {
                    "$group": {
                        "_id": {"year": {"$substr": ["$Day", 0, 4]}},
                        "active_power_sum": {"$sum": "$P_abd"},
                        "unique_days": {"$addToSet": "$Day"},
                    }
                },
            ]
            results = list(device_day_collection.aggregate(pipeline))
            kw = round(results[0]["active_power_sum"], 2) if results else 0
            unique_days_count = len(results[0]["unique_days"]) if results else 0
            capacity = unique_days_count * 2400

        predictedco2 = round(capacity * 0.56, 2)
        actualco2 = round(kw * 0.56, 2)

        # Add stat data to response
        response.update(
            {
                "kw": round(kw),
                "capacity": round(capacity),
                "predictedco2": round(predictedco2),
                "actualco2": round(actualco2),
            }
        )

        return jsonify(response)

    except Exception as e:
        print(f"Error: {str(e)}")
        return jsonify({"status": "error", "message": str(e)})


@app.route("/power_ratio", methods=["POST"])
def power_ratio():
    try:
        # === Step 1: Parse payload ===
        payload = request.get_json()
        start_date = payload.get("start_date")
        end_date = payload.get("end_date")
        plant = payload.get("plant")

        if not all([start_date, end_date, plant]):
            return jsonify(
                {"status": "error", "message": "Missing start_date, end_date, or plant"}
            )

        # Ensure end_date includes full day
        end_date_dt = datetime.strptime(end_date, "%Y-%m-%d") + timedelta(days=1)
        end_date = end_date_dt.strftime("%Y-%m-%d")

        # === Step 2: Connect to MongoDB ===
        sanitized_plant = re.sub(r"\s*-\s*", "_", plant.strip()).replace(" ", "_")
        db = client[f"shams_{sanitized_plant}"]
        collection = db["HR_PL_PRD"]

        query = {"timestamp": {"$gte": start_date, "$lte": end_date}, "Plant": plant}

        # === Step 3: Fetch relevant fields only ===
        cursor = collection.find(
            query,
            {
                "timestamp": 1,
                "dataItemMap.inverter_power": 1,
                "dataItemMap.radiation_intensity": 1,
                "_id": 0,
            },
        )

        df = pd.json_normalize(list(cursor), sep="_")

        if df.empty:
            return jsonify(
                {"status": "error", "message": "No data found for the given range."}
            )

        # === Step 4: Prepare Data ===
        df["timestamp"] = pd.to_datetime(df["timestamp"], errors="coerce")
        df.dropna(subset=["timestamp"], inplace=True)
        df["Date"] = df["timestamp"].dt.date

        df["inverter_power"] = pd.to_numeric(
            df["dataItemMap_inverter_power"], errors="coerce"
        )
        df["dataItemMap_radiation_intensity"] = pd.to_numeric(
            df["dataItemMap_radiation_intensity"], errors="coerce"
        )

        # === Step 5: Prediction ===
        processed_data = preprocess_and_predict(df.copy(), sanitized_plant)

        # === Step 6: Daily Aggregation ===
        df_daily = (
            processed_data.groupby("Date")
            .agg({"inverter_power": "sum", "Predicted Power": "sum"})
            .reset_index()
        )
        # print("📅 Daily inverter_power:")
        # print(df_daily)

        # Avoid division by zero, but allow 0/0 to be 0
        df_daily["Power Ratio (%)"] = np.where(
            df_daily["Predicted Power"] == 0,
            0,
            (df_daily["inverter_power"] / df_daily["Predicted Power"]) * 100,
        )
        df_daily.replace([np.inf, -np.inf], 0, inplace=True)

        return jsonify(
            {
                "status": "success",
                "data": {
                    "dates": df_daily["Date"].astype(str).tolist(),
                    "power_ratios": df_daily["Power Ratio (%)"].round(2).tolist(),
                },
            }
        )

    except Exception as e:
        return jsonify({"status": "error", "message": str(e)})


@app.route("/mae_mape", methods=["POST"])
def mae_mape():
    try:
        # Get the request payload
        payload = request.get_json()
        start_date = payload.get("start_date")
        end_date = payload.get("end_date")

        # Fetch data from MongoDB
        query = {"timestamp": {"$gte": start_date, "$lte": end_date}}
        cursor = collection.find(query, {"timestamp": 1, "dataItemMap": 1, "_id": 0})
        df = pd.json_normalize(list(cursor), sep="_")

        # Extract required fields from dataItemMap
        df["timestamp"] = df["timestamp"]
        df["inverter_power"] = df["dataItemMap_inverter_power"]
        df["radiation_intensity"] = df["dataItemMap_radiation_intensity"]
        df["inverter_power"] = df["inverter_power"].round(
            2
        )  # Round to 2 decimal places
        df["radiation_intensity"] = df["radiation_intensity"].round(2)

        # Convert timestamp to datetime
        df["timestamp"] = pd.to_datetime(
            df["timestamp"], format="%Y-%m-%d %H:%M:%S", errors="coerce"
        )

        # Preprocess and predict to add 'Predicted Power' column
        processed_data = preprocess_and_predict(df)

        # Aggregate daily data
        df_daily = (
            processed_data.groupby("Date")
            .agg({"inverter_power": "sum", "Predicted Power": "sum"})
            .reset_index()
        )

        df_daily["MAE"] = abs(df_daily["Predicted Power"] - df_daily["inverter_power"])
        df_daily["MAPE"] = (
            abs(df_daily["Predicted Power"] - df_daily["inverter_power"])
            / df_daily["inverter_power"]
        ) * 100

        # Prepare output data
        response_data = {
            "dates": df_daily["Date"].astype(str).tolist(),
            "mae": df_daily["MAE"].tolist(),
            "mape": df_daily["MAPE"].tolist(),
        }

        return jsonify({"status": "success", "data": response_data})

    except Exception as e:
        return jsonify({"status": "error", "message": str(e)})


@app.route("/score_vs_suppression", methods=["POST"])
def score_vs_suppression():
    try:
        # Get the request payload
        payload = request.get_json()
        start_date = payload.get("start_date")
        end_date = payload.get("end_date")
        plant = payload.get("plant")
        tarrif = payload.get("tarrif")
        start_date = pd.to_datetime(start_date).strftime("%Y-%m-%d %H:%M:%S")
        end_date = pd.to_datetime(end_date).strftime("%Y-%m-%d %H:%M:%S")

        # Fetch data from MongoDB
        query = {
            "timestamp": {"$gte": start_date, "$lte": end_date},
            "stationCode": plant,
        }
        cursor = collection.find(
            query, {"timestamp": 1, "dataItemMap": 1, "stationCode": 1, "_id": 0}
        )
        df = pd.json_normalize(list(cursor), sep="_")

        # Validate fetched dataddd
        if df.empty:
            return jsonify(
                {"status": "error", "message": "No data found for the given query"}
            )

        # Extract required fields
        df["timestamp"] = pd.to_datetime(df["timestamp"], errors="coerce")
        df["inverter_power"] = df["dataItemMap_inverter_power"]
        df["radiation_intensity"] = df["dataItemMap_radiation_intensity"]
        df["inverter_power"] = df["inverter_power"].round(
            2
        )  # Round to 2 decimal places
        df["radiation_intensity"] = df["radiation_intensity"].round(2)

        # Preprocess and predict 'Predicted Power'
        processed_data = preprocess_and_predict(df)
        processed_data["MAE"] = np.abs(
            processed_data["Predicted Power"] - processed_data["inverter_power"]
        )

        # Normalize MAE values for GMM
        X = processed_data["MAE"].values.reshape(-1, 1)
        scaler = StandardScaler()
        X_scaled = scaler.fit_transform(X)

        # Optimize GMM with Optuna
        def objective(trial, X_scaled):
            n_components = trial.suggest_int("n_components", 2, 2)
            covariance_type = trial.suggest_categorical(
                "covariance_type", ["full", "tied", "diag", "spherical"]
            )
            gmm_model = GaussianMixture(
                n_components=n_components,
                covariance_type=covariance_type,
                random_state=42,
            )
            gmm_model.fit(X_scaled)
            return gmm_model.bic(X_scaled)

        study = optuna.create_study(direction="minimize")
        study.optimize(lambda trial: objective(trial, X_scaled), n_trials=150)

        # Fit the GMM with best parameters
        best_params = study.best_params
        gmm_model = GaussianMixture(
            n_components=best_params["n_components"],
            covariance_type=best_params["covariance_type"],
            random_state=42,
        )
        gmm_model.fit(X_scaled)

        # Detect anomalies using log-likelihood
        log_likelihood = gmm_model.score_samples(X_scaled)

        def optimize_threshold(log_likelihood):
            thresholds = np.linspace(
                np.min(log_likelihood), np.max(log_likelihood), 1000
            )
            best_threshold = thresholds[
                np.argmin(np.abs(thresholds - np.median(log_likelihood)))
            ]  # Choose threshold around median
            return best_threshold

        best_threshold = optimize_threshold(log_likelihood)
        relaxation_factor = 1.0
        processed_data["is_anomaly"] = log_likelihood < (
            best_threshold * relaxation_factor
        )
        filter_dates = processed_data.loc[
            processed_data["is_anomaly"] == True, "Date"
        ].tolist()
        filter_dates = pd.to_datetime(
            filter_dates
        )  # Ensure filter_dates is a datetime64[ns] series
        processed_data["Date"] = pd.to_datetime(
            processed_data["Date"]
        )  # Ensure df_daily['Date'] is in datetime64[ns] format
        df_new = processed_data[~processed_data["Date"].isin(filter_dates)]
        # filtered_data = processed_data[~processed_data['Date'].isin(filter_dates)]

        # Calculate median MAE
        median_mae = df_new["MAE"].median()
        processed_data["Median MAE"] = median_mae
        processed_data["Suppression"] = (
            processed_data["Predicted Power"]
            - processed_data["inverter_power"]
            - median_mae
        ).clip(lower=0)

        # Aggregate daily data
        df_daily = (
            processed_data.groupby(processed_data["timestamp"].dt.date)
            .agg({"Suppression": "sum", "MAE": "mean"})
            .reset_index()
        )
        df_daily.rename(columns={"timestamp": "Date"}, inplace=True)
        df_daily["tarrif"] = tarrif
        # Prepare chart data in the desired format
        chart_data = {
            "dates": df_daily["Date"].astype(str).tolist(),
            "total_suppression": df_daily["Suppression"].fillna(0).tolist(),
            "loss": (
                df_daily["tarrif"] * df_daily["Suppression"].fillna(0)
            ).tolist(),  # Convert Series to list
        }

        return jsonify({"status": "success", "chart_data": chart_data})

    except Exception as e:
        return jsonify({"status": "error", "message": str(e)})


@app.route("/chart_data", methods=["POST"])
def get_chart_data():
    try:
        # === Step 1: Parse Request Payload ===
        payload = request.get_json()
        datelist = payload.get("date")
        top_n = payload.get("top_n", 3)
        plant = payload.get("plant")

        if not all([datelist, plant]):
            return jsonify({"status": "error", "message": "Missing date or plant"})

        input_date = pd.to_datetime(datelist).date()

        # === Step 2: Sanitize Plant Name & Connect to DB ===
        sanitized_plant = re.sub(r"\s*-\s*", "_", plant.strip()).replace(" ", "_")
        db = client[f"shams_{sanitized_plant}"]
        collection = db["HR_PL_PRD"]

        # === Step 3: Query Required Fields Only ===
        cursor = collection.find(
            {"Plant": plant},
            {
                "timestamp": 1,
                "dataItemMap.inverter_power": 1,
                "dataItemMap.radiation_intensity": 1,
                "Plant": 1,
                "_id": 0,
            },
        )

        df = pd.json_normalize(list(cursor), sep="_")

        if df.empty:
            return jsonify(
                {"status": "error", "message": "No data found for the specified plant."}
            )

        # === Step 4: Clean & Prepare Data ===
        df["timestamp"] = pd.to_datetime(df["timestamp"], errors="coerce")
        df["inverter_power"] = pd.to_numeric(
            df["dataItemMap_inverter_power"], errors="coerce"
        )
        df["radiation_intensity"] = pd.to_numeric(
            df["dataItemMap_radiation_intensity"], errors="coerce"
        )

        df.dropna(
            subset=["timestamp", "inverter_power", "radiation_intensity"], inplace=True
        )

        df["Date"] = df["timestamp"].dt.date
        df["Hour"] = df["timestamp"].dt.hour

        df["inverter_power"] = df["inverter_power"].round(2)
        df["radiation_intensity"] = df["radiation_intensity"].round(2)

        # === Step 5: Prediction ===
        processed_data = preprocess_and_predict(df.copy(), sanitized_plant)

        # === Step 6: Group by Day ===
        grouped = processed_data.groupby("Date")

        if input_date not in grouped.groups:
            return jsonify(
                {"status": "error", "message": f"Date {datelist} not found in dataset."}
            )

        input_day_data = grouped.get_group(input_date).sort_values("Hour")
        target_series = input_day_data["radiation_intensity"].values

        if len(target_series) < 12:
            return jsonify(
                {
                    "status": "error",
                    "message": "Too little data for input date (min 12 hourly values required).",
                }
            )

        # === Step 7: Build Radiation Series Dictionary ===
        radiation_series = {}
        for date, group in grouped:
            sorted_group = group.sort_values("Hour")
            series = sorted_group["radiation_intensity"].values
            if len(series) >= 12:
                radiation_series[date] = series

        # === Step 8: DTW Distance Calculation ===
        distances = {}
        for date, series in radiation_series.items():
            if date == input_date or len(series) != len(target_series):
                continue
            try:
                dist = dtw.distance(target_series, series)
                distances[date] = dist
            except:
                continue

        if not distances:
            return jsonify(
                {
                    "status": "error",
                    "message": "No comparable days found with similar hourly resolution.",
                }
            )

        max_score = max(distances.values())
        normalized_scores = {
            k: round(1 - (v / max_score), 4) for k, v in distances.items()
        }

        # === Step 9: Select Top-N Similar Days ===
        similar_dates = sorted(distances, key=distances.get)[:top_n]

        # === Step 10: Build Response ===
        chart_data = {
            "radiation_intensity": [],
            "generated_power": [],
            "predicted_power": [],
        }

        for date in [input_date] + similar_dates:
            daily_data = grouped.get_group(date).sort_values("Hour")
            score = normalized_scores.get(date, 1.0 if date == input_date else 0.0)

            chart_data["radiation_intensity"].append(
                {
                    "date": str(date),
                    "score": score,
                    "hours": daily_data["Hour"].tolist(),
                    "values": daily_data["radiation_intensity"].tolist(),
                }
            )
            chart_data["generated_power"].append(
                {
                    "date": str(date),
                    "score": score,
                    "hours": daily_data["Hour"].tolist(),
                    "values": daily_data["inverter_power"].tolist(),
                }
            )
            chart_data["predicted_power"].append(
                {
                    "date": str(date),
                    "score": score,
                    "hours": daily_data["Hour"].tolist(),
                    "values": daily_data["Predicted Power"].tolist(),
                }
            )

        return jsonify({"status": "success", "chart_data": chart_data})

    except Exception as e:
        return jsonify({"status": "error", "message": str(e)})


def process_and_cluster_data(start_date, end_date, plant, max_clusters=10):
    try:
        # Fetch data from MongoDB collection
        query = {
            "timestamp": {"$gte": start_date, "$lte": end_date},
            "dataItemMap.Plant": plant,
        }
        sanitized_plant = re.sub(r"\s*-\s*", "_", plant.strip()).replace(" ", "_")
        sanitized_plant = sanitized_plant.replace(" ", "_")
        db_name = f"shams_{sanitized_plant}"
        db = client[db_name]
        collction_db = db["DY_IL_PL_PRD"]
        cursor = collction_db.find(query)
        data = list(cursor)
        if not data:
            return {"message": "No data found for the given date range"}, 404

        # Convert data to a DataFrame
        df = pd.json_normalize(data)

        # Extract necessary fields from the `dataItemMap` column

        df["P_abd"] = df["dataItemMap.P_abd"]
        df["Plant"] = df["dataItemMap.Plant"]
        df["sn"] = df["dataItemMap.sn"]
        df["MPPT"] = df["dataItemMap.MPPT"]
        df["Strings"] = df["dataItemMap.Strings"]
        df["Watt/String"] = df["dataItemMap.Watt/String"]
        df["Day"] = df["timestamp"]
        df["dischargeCap"] = df["dataItemMap.dischargeCap"]
        df["radiation_intensity"] = df["dataItemMap.radiation_intensity"]

        # Convert timestamp string to datetime
        df["timestamp"] = pd.to_datetime(df["timestamp"], errors="coerce")

        # Filter data by date range
        df = df[
            (df["timestamp"] >= pd.to_datetime(start_date))
            & (df["timestamp"] <= pd.to_datetime(end_date))
        ]

        if df.empty:
            return {"message": "No data found for the given date range"}, 404

        # Calculate Perf_score
        df["P_abd"] = pd.to_numeric(df["P_abd"], errors="coerce")
        df["Watt/String"] = pd.to_numeric(df["Watt/String"], errors="coerce")
        df["radiation_intensity"] = pd.to_numeric(
            df["radiation_intensity"], errors="coerce"
        )

        # Drop rows with missing or invalid values
        df = df.dropna(subset=["P_abd", "Watt/String", "radiation_intensity"])

        # Now safely calculate
        df["Perf_score"] = (
            df["P_abd"] / (df["Watt/String"] / 1000) / df["radiation_intensity"]
        )

        df = df.replace([np.inf, -np.inf], np.nan).dropna(subset=["Perf_score"])

        # Normalize Date and Create Key
        df["Date"] = df["timestamp"].dt.normalize().astype(str)
        df["Key"] = (
            df["Plant"] + "-" + df["sn"] + "-" + df["MPPT"] + "-" + df["Strings"]
        )

        # Create a complete date range
        date_range = pd.date_range(start=start_date, end=end_date).normalize()
        date_range_str = date_range.astype(str)

        # Pivot table for clustering
        pivot_df = df.pivot_table(
            index="Key", columns="Date", values="Perf_score"
        ).fillna(0)

        # Ensure all dates are included by reindexing
        pivot_df = pivot_df.reindex(columns=date_range_str, fill_value=0)

        # Determine optimal clusters
        silhouette_scores = []
        for k in range(2, max_clusters + 1):
            model = KMeans(n_clusters=k, random_state=42)
            model.fit(pivot_df)
            silhouette_scores.append(silhouette_score(pivot_df, model.labels_))
        optimal_clusters = range(2, max_clusters + 1)[np.argmax(silhouette_scores)]

        # Perform KMeans clustering
        model = KMeans(n_clusters=optimal_clusters, random_state=42)
        pivot_df["Cluster"] = model.fit_predict(pivot_df)

        # Calculate the mean Perf_score for each cluster
        # Compute mean Perf_score for each cluster per day
        cluster_means = (
            pivot_df.drop(
                columns=["Cluster"]
            )  # Remove the Cluster column for calculations
            .groupby(pivot_df["Cluster"])  # Group by Cluster
            .mean()  # Calculate mean for each date
            .to_dict(orient="index")  # Convert to a dictionary
        )

        # Prepare cluster-wise data points
        cluster_data = pivot_df.reset_index().melt(
            id_vars=["Key", "Cluster"], var_name="Date", value_name="Perf_score"
        )

        clustered_datapoints = (
            cluster_data.groupby("Cluster")[["Key", "Date", "Perf_score"]]
            .apply(lambda x: x.to_dict(orient="records"))
            .to_dict()
        )

        # Prepare response
        response = {
            "optimal_clusters": optimal_clusters,
            "cluster_counts": pivot_df["Cluster"].value_counts().to_dict(),
            "clustered_datapoints": clustered_datapoints,
            "cluster_means": cluster_means,  # Add the cluster means to the response
        }
        return response, 200

    except Exception as e:
        return {"error": str(e)}, 500


@app.route("/cluster", methods=["POST"])
def cluster_api():
    try:
        # Parse JSON payload
        payload = request.get_json()
        start_date = payload.get("start_date")
        end_date = payload.get("end_date")
        plant = payload.get("plant")
        # Input validation
        if not start_date or not end_date:
            return jsonify({"error": "start_date and end_date are required"}), 400

        # Process and return data
        response, status = process_and_cluster_data(start_date, end_date, plant)
        return jsonify(response), status

    except Exception as e:
        return jsonify({"error": str(e)}), 500

# ---------------------------------------------------------------------------
# Helper: build color + text_color fields for a cell response.
# Colors that need black text: red shade, orange, yellow.
# All other colors get white text by default.
# ---------------------------------------------------------------------------
COLORS_WITH_BLACK_TEXT = {"#ffa1a1ff", "orange", "#efd600"}

def make_color_fields(color):
    """Always return {'color': color, 'text_color': ...}.
    Black text for coloured warning cells; white for everything else.
    """
    text_color = "black" if color in COLORS_WITH_BLACK_TEXT else "white"
    return {"color": color, "text_color": text_color}


@app.route("/process_data", methods=["POST"])
def process_data():
    try:
        # local imports (keep function self-contained)
        import re
        import numpy as np
        import pandas as pd
        from flask import request, jsonify

        # ---------- JSON-safe number helper ----------
        def jnum(x, ndigits=None, default=0.0):
            """
            Make numbers JSON-safe (no NaN/Inf), with optional rounding.
            Returns float by default; if ndigits is None, just float(x).
            """
            if x is None:
                return default
            try:
                xf = float(x)
            except Exception:
                return default
            if not np.isfinite(xf):
                return default
            if ndigits is None:
                return xf
            return round(xf, ndigits)

        # ---------- Parsing payload ----------
        payload = request.json or {}
        start_date = payload.get("start_date")
        end_date = payload.get("end_date")
        plant = payload.get("plant")  # e.g., "Metro Store Ravi"
        inverter = payload.get("inverter")  # matches dataItemMap.sn
        mppt = payload.get("mppt")
        string = payload.get("string")

        if not start_date or not end_date:
            return jsonify({"error": "start_date and end_date are required"}), 400

        # Convert start_date and end_date to string in ISO format (day-level)
        start_date = str(pd.to_datetime(start_date).date())
        end_date = str(pd.to_datetime(end_date).date())

        print("This is the Plant Name")
        print(plant)

        # -------- FIX HELPERS (Ravi/Metro Store) --------
        def pick_db_by_prefix(plant_name: str) -> str:
            dbs = client.list_database_names()
            if plant_name:
                sanitized = re.sub(r"\s*-\s*", "_", plant_name.strip())
                sanitized = sanitized.replace(" ", "_")
                base = "shams_" + sanitized
                cands = [db for db in dbs if db == base or db.startswith(base + "_")]
                if cands:
                    return base if base in cands else cands[0]
            fallback = re.sub(r"\s*-\s*", "_", (plant_name or "").strip()).replace(
                " ", "_"
            )
            return "shams_" + fallback

        def plant_display_from_db(db_name: str) -> str:
            return db_name.replace("shams_", "").replace("_", " ").strip()

        # ------------------------------------------------

        # --- Choose the DB by prefix ---
        db_name = pick_db_by_prefix(plant or "")

        print("This is the Database name")
        print(db_name)

        db = client[db_name]
        collction_db = db["DY_IL_PL_PRD"]

        # **NEW: Fetch configured Watt/String values for all strings**
        config_query = {}
        if inverter:
            config_query["dataItemMap.sn"] = inverter
        if mppt:
            config_query["dataItemMap.MPPT"] = mppt
        if string:
            config_query["dataItemMap.Strings"] = string
        
        # Get unique string configurations
        config_projection = {
            "dataItemMap.Plant": 1,
            "dataItemMap.MPPT": 1,
            "dataItemMap.Strings": 1,
            "dataItemMap.sn": 1,
            "dataItemMap.Watt/String": 1,
        }
        
        config_cursor = collction_db.find(config_query, config_projection).limit(1000)
        config_data = list(config_cursor)
        config_df = pd.DataFrame(config_data)
        
        # Build string capacity lookup
        string_capacity = {}
        if not config_df.empty and "dataItemMap" in config_df.columns:
            config_map = pd.json_normalize(config_df["dataItemMap"])
            if all(col in config_map.columns for col in ["sn", "MPPT", "Strings", "Watt/String"]):
                for _, row in config_map.iterrows():
                    key = f"{row['sn']}-{row['MPPT']}-{row['Strings']}"
                    watts = pd.to_numeric(row["Watt/String"], errors="coerce")
                    if pd.notna(watts) and watts > 0:
                        string_capacity[key] = round(watts / 1000.0,2)  # Convert to kW

        # Step 1: Build the query dynamically based on the payload
        query = {"timestamp": {"$gte": start_date, "$lte": end_date}}
        if inverter:
            query["dataItemMap.sn"] = inverter
        if mppt:
            query["dataItemMap.MPPT"] = mppt
        if string:
            query["dataItemMap.Strings"] = string

        # Projection to limit the fields returned
        projection = {
            "timestamp": 1,
            "dataItemMap.Plant": 1,
            "dataItemMap.MPPT": 1,
            "dataItemMap.Strings": 1,
            "dataItemMap.sn": 1,
            "dataItemMap.Watt/String": 1,
            "dataItemMap.P_abd": 1,
            "dataItemMap.i": 1,
            "dataItemMap.u": 1,
            "dataItemMap.radiation_intensity": 1,
            "dataItemMap.String_Configured": 1,  # (optional)
        }

        # Execute the query
        cursor = collction_db.find(query, projection)
        data = list(cursor)

        # **MODIFIED: Generate date range for empty data case**
        all_dates = pd.date_range(start=start_date, end=end_date, freq="D")
        nice_cols = all_dates.strftime("%m/%d/%Y")

        # Step 2: Convert to DataFrame
        df = pd.DataFrame(data)
        

        # **MODIFIED: If no data found, return empty structure with zeros BUT with configured watts**
        if df.empty:
            result = []
            # If we have string capacity info, create rows for each string
            if string_capacity:
                for string_key, watts_kw in string_capacity.items():
                    parts = string_key.split("-")
                    if len(parts) >= 3:
                        sn, mppt_id, string_id = parts[0], parts[1], parts[2]
                        plant_display = plant_display_from_db(db_name)
                        key = f"{plant_display}-{sn}-{mppt_id}-{string_id}"
                        
                        dummy_row = {"Key": key}
                        for date in nice_cols:
                            dummy_row[date] = {
                                "value": 0.0,
                                "power": 0.0,
                                "performance_ratio": 0,
                                "watts_per_string": watts_kw,
                                "z_score": 0.0,
                                **make_color_fields("#ffa1a1ff"),
                            }
                        result.append(dummy_row)
            else:
                # Fallback: single "No Data" row
                dummy_row = {"Key": "No Data"}
                for date in nice_cols:
                    dummy_row[date] = {
                        "value": 0.0,
                        "power": 0.0,
                        "performance_ratio": 0,
                        "watts_per_string": 0,
                        "z_score": 0.0,
                        **make_color_fields("#ffa1a1ff"),
                    }
                result.append(dummy_row)
            
            return jsonify(result), 200

        if "dataItemMap" in df.columns:
            data_map = pd.json_normalize(df["dataItemMap"])
            df = pd.concat([df.drop(columns=["dataItemMap"]), data_map], axis=1)

        required_columns = [
            "timestamp",
            "Plant",
            "MPPT",
            "Strings",
            "sn",
            "Watt/String",
            "P_abd",
            "i",
            "u",
            "radiation_intensity",
        ]
        missing_columns = [col for col in required_columns if col not in df.columns]
        if missing_columns:
            return (
                jsonify({"error": f"Missing columns in data: {missing_columns}"}),
                400,
            )

        # Step 3: Clean and Transform Data
        df.rename(
            columns={
                "timestamp": "Date",
                "Plant": "Plant",
                "MPPT": "MPPT",
                "Strings": "String",
                "sn": "sn",
                "Watt/String": "Watts/String",
                "P_abd": "Power",
                "i": "Current",
                "u": "Voltage",
                "radiation_intensity": "radiation_intensity",
            },
            inplace=True,
        )

        print("this is the complete db name")
        print(plant_display_from_db(db_name))

        # Force Plant name from DB (canonicalize)
        df["Plant"] = plant_display_from_db(db_name)

        selected_columns = [
            "Date",
            "Plant",
            "MPPT",
            "String",
            "sn",
            "Watts/String",
            "Power",
            "Current",
            "Voltage",
            "radiation_intensity",
        ]
        df = df[selected_columns]

        # Date cleanup
        df["Date"] = pd.to_datetime(df["Date"], errors="coerce")
        df = df.dropna(subset=["Date"])

        # Numerics cleanup
        numeric_columns = [
            "radiation_intensity",
            "Watts/String",
            "Power",
            "Current",
            "Voltage",
        ]
        for col in numeric_columns:
            df[col] = pd.to_numeric(df[col], errors="coerce")

        df = df.dropna(subset=["Watts/String", "Power", "Current", "Voltage"])
        df = df[df["Watts/String"] > 0]

        # Keep radiation 0 for missing, but also track availability BEFORE fill
        ri_available_flag = df["radiation_intensity"].notna() & (
            df["radiation_intensity"] > 0
        )
        df["radiation_intensity"] = df["radiation_intensity"].fillna(0)

        # Key
        df["Key"] = df["Plant"] + "-" + df["sn"] + "-" + df["MPPT"] + "-" + df["String"]

        # **NEW: Store the configured Watts/String per key**
        key_watts_map = df.groupby("Key")["Watts/String"].first().to_dict()

        # Perf score (0 if no radiation)
        df["Perf_score"] = np.where(
            df["radiation_intensity"] > 0,
            df["Power"] / (df["Watts/String"] / 1000.0) / df["radiation_intensity"],
            0.0,
        )

        # Replace inf with NaN, then zero
        df.replace([np.inf, -np.inf], np.nan, inplace=True)
        df["Perf_score"] = df["Perf_score"].fillna(0.0)

        # Step 4: Pivots (Perf/Power/Watts) + Irradiance pivot
        perf_pivot = df.pivot_table(
            index="Key", columns="Date", values="Perf_score", aggfunc="mean"
        )
        power_pivot = df.pivot_table(
            index="Key", columns="Date", values="Power", aggfunc="mean"
        )
        watts_pivot = df.pivot_table(
            index="Key", columns="Date", values="Watts/String", aggfunc="mean"
        )
        irrad_pivot = df.pivot_table(
            index="Key", columns="Date", values="radiation_intensity", aggfunc="mean"
        )

        # Ensure *all* dates exist
        perf_pivot = perf_pivot.reindex(columns=all_dates, fill_value=0.0)
        power_pivot = power_pivot.reindex(columns=all_dates, fill_value=0.0)
        watts_pivot = watts_pivot.reindex(columns=all_dates, fill_value=0.0)
        irrad_pivot = irrad_pivot.reindex(columns=all_dates, fill_value=0.0)

        # Extra safety: fill residual NaNs (from aggregation)
        perf_pivot = perf_pivot.fillna(0.0)
        power_pivot = power_pivot.fillna(0.0)
        watts_pivot = watts_pivot.fillna(0.0)
        irrad_pivot = irrad_pivot.fillna(0.0)

        # Nice column labels
        perf_pivot.columns = nice_cols
        power_pivot.columns = nice_cols
        watts_pivot.columns = nice_cols
        irrad_pivot.columns = nice_cols

        # Step 5: z-scores on perf (exclude zeros from mean/std calculation)
        perf_nonzero = perf_pivot.replace(0, np.nan)  # treat zeros as missing for stats only
        mean = perf_nonzero.mean(axis=0)              # mean of non-zero values per column
        std = perf_nonzero.std(axis=0).replace(0, np.nan)  # std of non-zero values per column
        zscore_df = (perf_pivot - mean) / std         # z-score using original values (zeros included)
        zscore_df = zscore_df.fillna(0.0)

        def z_to_color(z):
            if z < -3:
                return "#ffa1a1ff"
            if z < -2:
                return "orange"
            if z < -1:
                return "#efd600"
            return "transparent"

        try:
            color_df = zscore_df.map(z_to_color)  
        except AttributeError:
            color_df = zscore_df.applymap(z_to_color)  

        # Step 6: Build JSON-safe result
        result = []
        for key in perf_pivot.index:
            row = {"Key": key}
            
            # **NEW: Get the configured watts for this key**
            configured_watts_kw = 0
            if key in key_watts_map:
                watts_val = key_watts_map[key]
                if pd.notna(watts_val) and watts_val > 0:
                    configured_watts_kw = round(watts_val / 1000.0,2)
            
            for date in perf_pivot.columns:
                power = (
                    float(power_pivot.loc[key, date])
                    if np.isfinite(power_pivot.loc[key, date])
                    else 0.0
                )
                watts = (
                    float(watts_pivot.loc[key, date])
                    if np.isfinite(watts_pivot.loc[key, date])
                    else 0.0
                )
                irr_val = (
                    float(irrad_pivot.loc[key, date])
                    if np.isfinite(irrad_pivot.loc[key, date])
                    else 0.0
                )

                perf_score = (
                    float(perf_pivot.loc[key, date])
                    if np.isfinite(perf_pivot.loc[key, date])
                    else 0.0
                )
                z_score = (
                    float(zscore_df.loc[key, date])
                    if np.isfinite(zscore_df.loc[key, date])
                    else 0.0
                )
                base_color = z_to_color(z_score)  # default color

                # Decide display text/color
                if irr_val <= 0 and power <= 0:
                    cell_color = "#ffa1a1ff"
                    perf_display = 0
                elif irr_val <= 0 and power > 0:
                    cell_color = "grey"
                    perf_display ="Irradiance Unavailable"
                else:
                    cell_color = base_color
                    perf_display = round(perf_score, 2)

                # **MODIFIED: Always use configured capacity, not zero**
                watts_per_string_safe = configured_watts_kw if configured_watts_kw > 0 else 0

                cell = {
                    "value": jnum(perf_score, 6, 0.0),
                    "power": jnum(power, 2, 0.0),
                    "performance_ratio": (
                        perf_display
                        if isinstance(perf_display, str)
                        else jnum(perf_display, 2, 0.0)
                    ),
                    "watts_per_string": watts_per_string_safe,
                    "z_score": jnum(z_score, 4, 0.0),
                    **make_color_fields(cell_color),
                }

                row[date] = cell
            result.append(row)

        return jsonify(result), 200

    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route("/process_data_inverter", methods=["POST"])
def process_data_inverter():
    try:
        payload = request.json
        start_date = payload.get("start_date")
        end_date = payload.get("end_date")
        plant = payload.get(
            "plant"
        )  # e.g., "Bike Parking and IGI Building Packages Mall"
        inverter = payload.get("inverter")  # full SN or label (optional)
        mppt = payload.get("mppt")
        string = payload.get("string")
        level = payload.get("level", "string")  # "string" or "inverter"

        fill_missing_as_zero = False

        if not start_date or not end_date:
            return jsonify({"error": "start_date and end_date are required"}), 400

        # Dates are strings like "YYYY-MM-DD" in DB (inclusive range OK lexicographically)
        start_date = str(pd.to_datetime(start_date).date())
        end_date = str(pd.to_datetime(end_date).date())

        # ---------- helpers ----------
        def ci_regex(val: str):
            return {"$regex": f"^{re.escape(val)}$", "$options": "i"}

        def list_target_dbs():
            dbs = client.list_database_names()
            if plant:
                sanitized = re.sub(r"\s*-\s*", "_", plant.strip()).replace(" ", "_")
                base = f"shams_{sanitized}"
                cand = [db for db in dbs if db == base or db.startswith(base + "_")]
                if cand:
                    return cand
            return [db for db in dbs if db.startswith("shams_")]

        def plant_display_from_db(db_name: str) -> str:
            return db_name.replace("shams_", "").replace("_", " ").strip()

        # Reusable date filter (strings like "YYYY-MM-DD")
        date_match = {"Day": {"$gte": start_date, "$lte": end_date}}

        # ---------- Build query ----------
        query = dict(date_match)
        if inverter:
            query["sn"] = ci_regex(inverter)

        # **MODIFIED: Generate date range early for empty data case**
        all_cols = pd.date_range(start=start_date, end=end_date, freq="D")
        date_labels = [d.strftime("%m/%d/%Y") for d in all_cols]

        # ---------- Fetch configured Watt/Inverter capacity (optimized) ----------
        inverter_capacity = {}  # Store: {key: watts_kw} where key = "Plant-SN"
        all_inverters = {}  # Store: {sn: plant_name}

        for db_name in list_target_dbs():
            coll = client[db_name]["ALL_DY_IL_PL_PRD_INVA"]
            
            # Fetch both capacity and plant info in ONE query (more efficient)
            capacity_query = {} if not inverter else {"sn": ci_regex(inverter)}
            # Get distinct SNs with their capacity and plant name
            try:
                capacity_docs = coll.aggregate([
                    {"$match": capacity_query},
                    {"$group": {
                        "_id": "$sn",
                        "total_watt_string": {"$first": "$total_watt_string"},
                        "Plant": {"$first": "$Plant"}
                    }}
                ])
                
                for doc in capacity_docs:
                    sn = doc.get("_id")
                    watts = doc.get("total_watt_string")
                    plant_name = doc.get("Plant") or plant_display_from_db(db_name)
                    
                    if sn:
                        # Store plant name
                        if sn not in all_inverters:
                            all_inverters[sn] = plant_name
                        
                        # Store capacity with full key
                        if watts:
                            watts_numeric = pd.to_numeric(watts, errors="coerce")
                            if pd.notna(watts_numeric) and watts_numeric > 0:
                                key = f"{plant_name}-{sn}"
                                inverter_capacity[key] = round(watts_numeric / 1000.0, 2)
            except Exception as e:
                print(f"Error fetching capacity from {db_name}: {e}")
                continue

        # ---------- Fetch data from candidate DBs ----------
        all_data = []
        for db_name in list_target_dbs():
            coll = client[db_name]["ALL_DY_IL_PL_PRD_INVA"]
            docs = list(coll.find(query))
            for d in docs:
                d["_db"] = db_name
            all_data.extend(docs)

        df = pd.DataFrame(all_data)
        
        # **MODIFIED: If no data found but inverters exist, return structure with zeros**
        if df.empty and all_inverters:
            result = []
            for inv_sn, plant_name in sorted(all_inverters.items(), key=lambda x: f"{x[1]}-{x[0]}"):
                key = f"{plant_name}-{inv_sn}"
                # Get configured capacity for this inverter using full key
                configured_capacity = inverter_capacity.get(key, 0.0)
                row = {"Key": key}
                for dlabel in date_labels:
                    row[dlabel] = {
                        "value": 0.0,
                        "power": 0.0,
                        "watts_per_string": configured_capacity,
                        "z_score": 0.0,
                        "performance": 0,
                        **make_color_fields("#ffa1a1ff"),
                    }
                result.append(row)
            return jsonify(result), 200
        elif df.empty:
            # No inverters at all
            result = []
            dummy_row = {"Key": "No Data"}
            for dlabel in date_labels:
                dummy_row[dlabel] = {
                    "value": 0.0,
                    "power": 0.0,
                    "watts_per_string": 0.0,
                    "z_score": 0.0,
                    "performance": 0,
                    **make_color_fields("#ffa1a1ff"),
                }
            result.append(dummy_row)
            return jsonify(result), 200

        # ---------- Flatten & clean ----------
        df = df.rename(
            columns={
                "Day": "Date",
                "sn": "sn",
                "total_P_abd": "Power",
                "total_watt_string": "Watts/String",
                "radiation_intensity": "radiation_intensity",
            }
        )

        df["Date"] = pd.to_datetime(df["Date"], errors="coerce").dt.floor("D")
        df = df.dropna(subset=["Date"])

        # ensure numeric
        for col in ["radiation_intensity", "Watts/String", "Power"]:
            if col in df.columns:
                df[col] = pd.to_numeric(df[col], errors="coerce")

        # keep rows even if irradiance is 0 or NaN (so we can mark "Irradiance Unavailable")
        # but still require power and watts/string to compute anything meaningful
        df = df.dropna(subset=["Watts/String", "Power"])

        # If Plant is missing, derive from DB name as a fallback
        if "Plant" not in df.columns or df["Plant"].isna().all():
            df["Plant"] = df["_db"].map(lambda x: plant_display_from_db(x))

        # ---------- Perf score (safe against 0/NaN irradiance) ----------
        # Perf_score = Power / ((Watts/String)/1000) / irradiance when irradiance>0; else NaN
        df["Perf_score"] = np.where(
            (df["radiation_intensity"].notna()) & (df["radiation_intensity"] > 0),
            df["Power"] / (df["Watts/String"] / 1000.0) / df["radiation_intensity"],
            np.nan,
        )

        # Key = Plant-SN
        df["Key"] = df["Plant"].astype(str) + "-" + df["sn"].astype(str)

        # ---------- Pivots ----------
        perf_pivot = df.pivot_table(
            index="Key", columns="Date", values="Perf_score", aggfunc="mean"
        )
        power_pivot = df.pivot_table(
            index="Key", columns="Date", values="Power", aggfunc="sum"
        )
        watts_pivot = df.pivot_table(
            index="Key", columns="Date", values="Watts/String", aggfunc="sum"
        )
        irr_pivot = df.pivot_table(
            index="Key", columns="Date", values="radiation_intensity", aggfunc="mean"
        )

        perf_pivot = perf_pivot.reindex(columns=all_cols, fill_value=0.0)
        power_pivot = power_pivot.reindex(columns=all_cols, fill_value=0.0)
        watts_pivot = watts_pivot.reindex(columns=all_cols, fill_value=0.0)
        irr_pivot = irr_pivot.reindex(columns=all_cols, fill_value=0.0)

        # **MODIFIED: Fill NaN values with 0**
        perf_pivot = perf_pivot.fillna(0.0)
        power_pivot = power_pivot.fillna(0.0)
        watts_pivot = watts_pivot.fillna(0.0)
        irr_pivot = irr_pivot.fillna(0.0)

        # z-score calculation on performance matrix (column-wise)
        # Exclude zeros from mean/std — only non-zero performance values count
        perf_nonzero = perf_pivot.replace(0, np.nan)         # mask zeros for stats only
        _mean = perf_nonzero.mean(axis=0)                    # mean of non-zero values per column
        _std  = perf_nonzero.std(axis=0, ddof=0).replace(0, np.nan)  # std of non-zero values
        zscore_df = (perf_pivot - _mean) / _std              # z-score using original values (zeros included)
        zscore_df = zscore_df.replace([np.inf, -np.inf], np.nan)
        zscore_df = zscore_df.fillna(0.0)

        perf_display = perf_pivot.copy()

        # Color function for z-scores
        def cell_color(value, z, power_val, irr_val):
            # If both power and irradiance are 0, return red
            if (value == 0 or pd.isna(value)) and (power_val == 0 or pd.isna(power_val)):
                return "#ffa1a1ff"
            # Only apply z-score coloring when there's actual performance data
            if value > 0:
                if pd.isna(z):
                    return "transparent"
                if z < -3:
                    return "#ffa1a1ff"
                if z < -2:
                    return "orange"
                if z < -1:
                    return "#efd600"
                return "transparent"
            return "#ffa1a1ff"

        # Human-readable date labels (already created above)
        rename_map = dict(zip(all_cols, date_labels))
        perf_display = perf_display.rename(columns=rename_map)
        power_pivot = power_pivot.rename(columns=rename_map)
        watts_pivot = watts_pivot.rename(columns=rename_map)
        irr_pivot = irr_pivot.rename(columns=rename_map)
        zscore_df = zscore_df.rename(columns=rename_map)

        # ---------- Prepare JSON Response (union of ALL keys including those without data) ----------
        # Start with all inverters that exist in the system (with correct Plant names)
        all_keys_set = set()
        for inv_sn, plant_name in all_inverters.items():
            all_keys_set.add(f"{plant_name}-{inv_sn}")
        
        # Also add any keys from the actual data
        all_keys_set |= set(df["Key"].astype(str).unique()) if not df.empty else set()
        all_keys_set |= set(map(str, getattr(perf_display, "index", [])))
        all_keys_set |= set(map(str, getattr(power_pivot, "index", [])))
        all_keys_set |= set(map(str, getattr(watts_pivot, "index", [])))
        all_keys_set |= set(map(str, getattr(irr_pivot, "index", [])))
        keys_sorted = sorted(all_keys_set)

        def safe_get(mat, k, c, default=0.0):
            try:
                if (k in getattr(mat, "index", [])) and (
                    c in getattr(mat, "columns", [])
                ):
                    val = mat.at[k, c]
                    return default if pd.isna(val) else val
            except Exception:
                pass
            return default

        result = []
        for key in keys_sorted:
            row = {"Key": key}
            
            # Get configured capacity using the full key
            configured_capacity = inverter_capacity.get(key, 0.0)
            
            for dlabel in date_labels:
                val = safe_get(perf_display, key, dlabel, 0.0)
                pwr = safe_get(power_pivot, key, dlabel, 0.0)
                wts = safe_get(watts_pivot, key, dlabel, 0.0)
                irr = safe_get(irr_pivot, key, dlabel, 0.0)
                z = safe_get(zscore_df, key, dlabel, 0.0)

                # Convert to float for comparison
                val = float(val) if not pd.isna(val) else 0.0
                pwr = float(pwr) if not pd.isna(pwr) else 0.0
                wts = float(wts) if not pd.isna(wts) else 0.0
                irr = float(irr) if not pd.isna(irr) else 0.0
                z = float(z) if not pd.isna(z) else 0.0

                # conditions
                power_zero_or_null = pwr == 0.0
                irr_zero_or_null = irr <= 0.0

                # defaults
                color = cell_color(val, z, pwr, irr)
                performance_field = 0
                value_field = 0.0

                if power_zero_or_null and irr_zero_or_null:
                    # Case 1: power=0 AND irradiance=0 → red, performance 0
                    performance_field = 0
                    value_field = 0.0
                    color = "#ffa1a1ff"
                elif (not power_zero_or_null) and irr_zero_or_null:
                    # Case 2: power>0 BUT irradiance 0 → "Irradiance Unavailable", grey
                    performance_field = "Irradiance Unavailable"
                    value_field = 0.0
                    color = "grey"
                else:
                    # Case 3: irradiance>0 → normal numeric performance
                    performance_field = float(round(val, 2))
                    value_field = float(round(val, 6))
                    # keep z-score based color

                row[dlabel] = {
                    "value": value_field,
                    "power": float(round(pwr, 2)),
                    "watts_per_string": float(round(configured_capacity, 2)),  # Use configured capacity
                    "z_score": float(round(z, 2)),
                    "performance": performance_field,
                    **make_color_fields(color),
                }
            result.append(row)

        return jsonify(result), 200

    except Exception as e:
        return jsonify({"error": str(e)}), 500


# @app.route("/process_data_inverter", methods=["POST"])
# def process_data_inverter():
#     try:
#         import re
#         import numpy as np
#         import pandas as pd
#         from flask import request, jsonify

#         payload = request.json
#         start_date = payload.get("start_date")
#         end_date   = payload.get("end_date")
#         plant      = payload.get("plant")        # e.g., "Metro Store Ravi"
#         inverter   = payload.get("inverter")     # full SN or label (optional)
#         mppt       = payload.get("mppt")
#         string     = payload.get("string")
#         level      = payload.get("level", "string")  # "string" or "inverter"

#         fill_missing_as_zero = False

#         if not start_date or not end_date:
#             return jsonify({"error": "start_date and end_date are required"}), 400

#         # Dates are strings like "YYYY-MM-DD" in DB (inclusive range OK lexicographically)
#         start_date = str(pd.to_datetime(start_date).date())
#         end_date   = str(pd.to_datetime(end_date).date())

#         # ---------- helpers ----------
#         def ci_regex(val: str):
#             # case-insensitive exact match
#             return {"$regex": f"^{re.escape(val)}$", "$options": "i"}

#         def list_target_dbs():
#             """
#             Pick DBs by prefix so a plant like 'Metro Store Ravi' maps to:
#             shams_Metro_Store_Ravi (and any shams_Metro_Store_Ravi_* variants).
#             """
#             dbs = client.list_database_names()
#             if plant:
#                 sanitized = re.sub(r"\s*-\s*", "_", plant.strip()).replace(" ", "_")
#                 base = f"shams_{sanitized}"
#                 cand = [db for db in dbs if db == base or db.startswith(base + "_")]
#                 if cand:
#                     return cand
#             # fallback: all shams_* DBs
#             return [db for db in dbs if db.startswith("shams_")]

#         def plant_display_from_db(db_name: str) -> str:
#             # 'shams_Metro_Store_Ravi' -> 'Metro Store Ravi'
#             return db_name.replace("shams_", "").replace("_", " ").strip()

#         # Reusable date filter (strings like "YYYY-MM-DD")
#         date_match = {"timestamp": {"$gte": start_date, "$lte": end_date}}

#         def build_key_universe(level, inverter_filter=None, mppt_filter=None, string_filter=None):
#             """
#             Universe keys built from DB-derived Plant + distinct sn (and mppt/string),
#             constrained by the SAME date window and filters as the main query.
#             """
#             universe = set()

#             def ci_exact(v):  # exact case-insensitive
#                 return {"$regex": f"^{re.escape(v)}$", "$options": "i"}

#             for db_name in list_target_dbs():
#                 coll = client[db_name]["DY_IL_PL_PRD"]
#                 plant_disp = plant_display_from_db(db_name)

#                 match = dict(date_match)  # start with date bounds
#                 if inverter_filter:
#                     match["dataItemMap.sn"] = ci_exact(inverter_filter)
#                 if mppt_filter:
#                     match["dataItemMap.MPPT"] = ci_exact(mppt_filter)
#                 if string_filter:
#                     match["dataItemMap.Strings"] = ci_exact(string_filter)

#                 if level == "inverter":
#                     sns = coll.distinct("dataItemMap.sn", match)
#                     for sn in sns:
#                         if not sn:
#                             continue
#                         key = f"{plant_disp}-{str(sn).strip()}"
#                         universe.add(key)
#                 else:
#                     pipe = [
#                         {"$match": match},
#                         {"$group": {"_id": {
#                             "sn": "$dataItemMap.sn",
#                             "MPPT": "$dataItemMap.MPPT",
#                             "Strings": "$dataItemMap.Strings"
#                         }}}
#                     ]
#                     for doc in coll.aggregate(pipe, allowDiskUse=True):
#                         _id = doc.get("_id") or {}
#                         sn = str(_id.get("sn", "")).strip()
#                         mp = str(_id.get("MPPT", "")).strip()
#                         st = str(_id.get("Strings", "")).strip()
#                         if sn and mp and st:
#                             universe.add(f"{plant_disp}-{sn}-{mp}-{st}")

#             return sorted(universe)

#         # ---------- Build query (no Plant filter here; we pick DBs by prefix) ----------
#         query = dict(date_match)
#         if inverter:
#             query["dataItemMap.sn"] = ci_regex(inverter)
#         if mppt:
#             query["dataItemMap.MPPT"] = ci_regex(mppt)
#         if string:
#             query["dataItemMap.Strings"] = ci_regex(string)

#         projection = {
#             "timestamp": 1,
#             "dataItemMap.Plant": 1,           # kept for reference (may be 'Metro Store')
#             "dataItemMap.MPPT": 1,
#             "dataItemMap.Strings": 1,
#             "dataItemMap.sn": 1,
#             "dataItemMap.Watt/String": 1,
#             "dataItemMap.P_abd": 1,
#             "dataItemMap.i": 1,
#             "dataItemMap.u": 1,
#             "dataItemMap.radiation_intensity": 1,
#         }

#         # ---------- Fetch data from candidate DBs & tag source DB ----------
#         all_data = []
#         for db_name in list_target_dbs():
#             coll = client[db_name]["DY_IL_PL_PRD"]
#             docs = list(coll.find(query, projection))
#             for d in docs:
#                 d["_db"] = db_name
#             all_data.extend(docs)

#         df = pd.DataFrame(all_data)
#         if df.empty:
#             # fabricate empty table with full universe (now respects date + filters)
#             full_keys = build_key_universe(level, inverter, mppt, string)
#             all_cols = pd.date_range(start=start_date, end=end_date, freq="D")
#             date_labels = [d.strftime("%m/%d/%Y") for d in all_cols]
#             result = []
#             for key in full_keys:
#                 row = {"Key": key}
#                 for dlabel in date_labels:
#                     row[dlabel] = {
#                         "value": 0.0 if fill_missing_as_zero else None,
#                         "power": None,
#                         "watts_per_string": None,
#                         "z_score": None,
#                         "color": "red",
#                     }
#                 result.append(row)
#             return jsonify(result), 200

#         # ---------- Flatten & clean ----------
#         if "dataItemMap" in df.columns:
#             data_map = pd.json_normalize(df["dataItemMap"])
#             df = pd.concat([df.drop(columns=["dataItemMap"]), data_map], axis=1)

#         # Dedup
#         dedup_cols = [c for c in ["timestamp", "sn", "MPPT", "Strings"] if c in df.columns]
#         if dedup_cols:
#             df = df.drop_duplicates(subset=dedup_cols, keep="first")

#         # Rename
#         df = df.rename(columns={
#             "timestamp": "Date",
#             "MPPT": "MPPT",
#             "Strings": "String",
#             "sn": "sn",
#             "Watt/String": "Watts/String",
#             "P_abd": "Power",
#             "i": "Current",
#             "u": "Voltage",
#             "radiation_intensity": "radiation_intensity",
#         })

#         # Force Plant from DB name (e.g., 'Metro Store Ravi')
#         df["Plant"] = df["_db"].apply(plant_display_from_db)

#         # Inverter (display) = full SN
#         df["sn"] = df["sn"].astype(str).str.strip()

#         # Dates & numerics
#         df["Date"] = pd.to_datetime(df["Date"], errors="coerce").dt.floor("D")
#         df = df.dropna(subset=["Date"])

#         for col in ["radiation_intensity", "Watts/String", "Power", "Current", "Voltage"]:
#             if col in df.columns:
#                 df[col] = pd.to_numeric(df[col], errors="coerce")

#         df = df.dropna(subset=["radiation_intensity", "Watts/String", "Power"])
#         df = df[df["radiation_intensity"] > 0]


#         # ---------- Build work ----------
#         if level == "inverter":
#             inv_df = (
#                 df.groupby(["Date", "Plant", "sn"], as_index=False)
#                   .agg(
#                       Power=("Power", "sum"),
#                       **{
#                           "Watts/String": ("Watts/String", "sum"),
#                           "radiation_intensity": ("radiation_intensity", "mean"),
#                       }
#                   )
#             )
#             # Key keeps hyphen format for your UI
#             inv_df["Key"] = inv_df["Plant"].astype(str) + "-" + inv_df["sn"].astype(str)
#             inv_df["Perf_score"] = inv_df["Power"] / (inv_df["Watts/String"] / 1000.0) / inv_df["radiation_intensity"]
#             work = inv_df[["Date", "Plant", "sn", "Power", "Watts/String",
#                            "radiation_intensity", "Perf_score", "Key"]].copy()
#         else:
#             # String level key: Plant-SN-MPPT-String (hyphens kept for UI compatibility)
#             df["Key"] = (
#                 df["Plant"].astype(str) + "-" +
#                 df["sn"].astype(str) + "-" +
#                 df["MPPT"].astype(str).str.strip() + "-" +
#                 df["String"].astype(str).str.strip()
#             )
#             df["Perf_score"] = df["Power"] / (df["Watts/String"] / 1000.0) / df["radiation_intensity"]
#             work = df[["Date", "Plant", "sn", "MPPT", "String", "Power",
#                        "Watts/String", "radiation_intensity", "Perf_score", "Key"]].copy()

#         work = work.replace([np.inf, -np.inf], np.nan).dropna(subset=["Perf_score"])

#         # ---------- Pivots ----------
#         perf_pivot  = work.pivot_table(index="Key", columns="Date",
#                                        values="Perf_score",   aggfunc="mean")
#         power_pivot = work.pivot_table(index="Key", columns="Date",
#                                        values="Power",        aggfunc="sum")
#         watts_pivot = work.pivot_table(index="Key", columns="Date",
#                                        values="Watts/String", aggfunc="sum")

#         # Columns: all selected dates
#         all_cols = pd.date_range(start=start_date, end=end_date, freq="D")
#         perf_pivot  = perf_pivot.reindex(columns=all_cols)
#         power_pivot = power_pivot.reindex(columns=all_cols)
#         watts_pivot = watts_pivot.reindex(columns=all_cols)

#         # Rows: full universe (keys built like we do above) — now respects filters/date
#         full_keys = build_key_universe(level, inverter, mppt, string)
#         perf_pivot  = perf_pivot.reindex(index=full_keys)
#         power_pivot = power_pivot.reindex(index=full_keys)
#         watts_pivot = watts_pivot.reindex(index=full_keys)

#         # z-score (NaN/Inf-safe)
#         zscore_df = (perf_pivot - perf_pivot.mean(axis=0)) / perf_pivot.std(axis=0, ddof=0)
#         zscore_df = zscore_df.replace([np.inf, -np.inf], np.nan)

#         perf_display = perf_pivot.fillna(0.0) if fill_missing_as_zero else perf_pivot.copy()

#         # color function
#         def cell_color(value, z):
#             if pd.isna(z):
#                 return "red"
#             if fill_missing_as_zero and (value == 0 or pd.isna(value)):
#                 return "red"
#             if z < -3:
#                 return "red"
#             if z < -2:
#                 return "orange"
#             if z < -1:
#                 return "#efd600"
#             return "transparent"

#         # Human-readable date labels
#         date_labels = [d.strftime("%m/%d/%Y") for d in all_cols]
#         rename_map = dict(zip(all_cols, date_labels))
#         perf_display = perf_display.rename(columns=rename_map)
#         power_pivot  = power_pivot.rename(columns=rename_map)
#         watts_pivot  = watts_pivot.rename(columns=rename_map)
#         zscore_df    = zscore_df.rename(columns=rename_map)

#         # ---------- JSON ----------
#         result = []
#         for key in perf_display.index:
#             row = {"Key": key}
#             for dlabel in date_labels:
#                 val = perf_display.at[key, dlabel] if dlabel in perf_display.columns else np.nan
#                 pwr = power_pivot.at[key, dlabel]  if dlabel in power_pivot.columns  else np.nan
#                 wts = watts_pivot.at[key, dlabel]  if dlabel in watts_pivot.columns  else np.nan
#                 z   = zscore_df.at[key, dlabel]    if dlabel in zscore_df.columns    else np.nan

#                 row[dlabel] = {
#                     "value": None if pd.isna(val) else float(round(float(val), 6)),
#                     "power": None if pd.isna(pwr) else float(round(float(pwr), 2)),
#                     "watts_per_string": None if pd.isna(wts) else float(round(float(wts) / 1000.0, 3)),
#                     "z_score": None if pd.isna(z) else float(round(float(z), 2)),
#                     "color": cell_color(val, z),
#                 }
#             result.append(row)

#         return jsonify(result), 200

#     except Exception as e:
#         return jsonify({"error": str(e)}), 500


def sum_watt_string(sn):
    try:
        target_date = "2025-1-1"

        # Query MongoDB for the specified 'sn' and exact date
        query = {"dataItemMap.sn": sn, "dataItemMap.Day": target_date}

        # Fetch data from MongoDB
        records = overall_data.find(query)

        # Debugging: Print the records to ensure their structure
        for rec in records:
            print("DEBUG - Record fetched:", rec)

        # Reset the cursor for iteration (if needed)
        records = overall_data.find(query)

        # Calculate the sum of Watt/String
        total_watt_string = sum(
            (
                rec.get("dataItemMap", {}).get("Watt/String", 0)
                if isinstance(rec, dict)
                else 0
            )
            for rec in records
        )

        return {"sn": sn, "date": target_date, "total_watt_string": total_watt_string}

    except Exception as e:
        raise Exception(f"Error calculating sum for sn {sn}: {str(e)}")


def sum_watt_strings(sn, Strings):
    try:
        target_date = "2025-1-1"

        # Query MongoDB for the specified 'sn', 'Strings', and exact date
        query = {
            "dataItemMap.sn": sn,
            "dataItemMap.Strings": Strings,
            "dataItemMap.Day": target_date,
        }

        # Fetch data from MongoDB
        records = overall_data.find(query)

        # Debugging: Print the records to ensure their structure
        for rec in records:
            print("DEBUG - Record fetched:", rec)

        # Reset the cursor for iteration (if needed)
        records = overall_data.find(query)

        # Calculate the sum of Watt/String
        total_watt_string = sum(
            (
                rec.get("dataItemMap", {}).get("Watt/String", 0)
                if isinstance(rec, dict)
                else 0
            )
            for rec in records
        )

        return {
            "sn": sn,
            "Strings": Strings,
            "date": target_date,
            "total_watt_string": total_watt_string,
        }

    except Exception as e:
        raise Exception(
            f"Error calculating sum for sn {sn} and Strings {Strings}: {str(e)}"
        )


def sum_watt_mppt(sn, mppt):
    try:
        target_date = "2025-1-1"

        # Query MongoDB for the specified 'sn', 'Strings', and exact date
        query = {
            "dataItemMap.sn": sn,
            "dataItemMap.MPPT": mppt,
            "dataItemMap.Day": target_date,
        }

        # Fetch data from MongoDB
        records = overall_data.find(query)

        # Debugging: Print the records to ensure their structure
        for rec in records:
            print("DEBUG - Record fetched:", rec)

        # Reset the cursor for iteration (if needed)
        records = overall_data.find(query)

        # Calculate the sum of Watt/String
        total_watt_string = sum(
            (
                rec.get("dataItemMap", {}).get("Watt/String", 0)
                if isinstance(rec, dict)
                else 0
            )
            for rec in records
        )

        return {"sn": sn, "date": target_date, "total_watt_string": total_watt_string}

    except Exception as e:
        raise Exception(f"Error calculating sum for sn {sn} and Strings: {str(e)}")


def get_filtered_data(start_date, end_date):
    # Add time components to cover the entire day
    start_date_str = start_date.strftime("%Y-%m-%d")  # Convert datetime to string
    end_date_str = end_date.strftime("%Y-%m-%d")

    return Plant_Day.find({"timestamp": {"$gte": start_date_str, "$lte": end_date_str}})


if __name__ == "__main__":

    threading.Thread(target=main, daemon=True).start()
    # Existing background alarms script
    threading.Thread(target=run_alarms, daemon=True).start()
    
    # Start the main Flask app
    app.run(host="0.0.0.0", port=8000, debug=True, use_reloader=False)
 
