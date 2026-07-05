from pymongo import MongoClient, UpdateOne
from pymongo.errors import BulkWriteError
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
import logging
from multiprocessing import Pool, cpu_count

# ========================================
# CONFIGURATION - SET YOUR DATE RANGE HERE
# ========================================
START_DATE = "2026-02-17"  
END_DATE = "2026-02-18"    
# ========================================

# ------------------ Logging ------------------ #
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# ------------------ MongoDB Connection ------------------ #
# Note: Client is created per-process to avoid fork issues
def get_client():
    """Get MongoDB client - creates new connection per process."""
    return MongoClient("mongodb://localhost:27017/")

# Global client for main process
client = None
mapping_collection = None

def init_client():
    """Initialize MongoDB client for current process."""
    global client, mapping_collection
    client = get_client()
    mapping_collection = client["shams_admin"]["mapping"]


# ------------------ KPI Helper Functions ------------------ #
def safe_div(a, b):
    """Safe division to avoid ZeroDivisionError."""
    try:
        return float(a) / float(b) if b else 0.0
    except (ValueError, TypeError, ZeroDivisionError):
        return 0.0


def safe_specific_yield(power, capacity):
    """Specific Yield = Power / Capacity"""
    return safe_div(power, capacity)


def safe_performance_ratio(power, capacity, irradiance):
    """Performance Ratio = (Power / (Irradiance * Capacity))"""
    try:
        if irradiance and capacity:
            return (float(power) / (float(irradiance) * float(capacity)))
        return 0.0
    except (ValueError, TypeError, ZeroDivisionError):
        return 0.0


def safe_deviation(power, capacity, irradiance):
    """Deviation = (Σ Power / (Capacity * Σ Irradiance)) - 1"""
    try:
        if irradiance and capacity:
            return (float(power) / (float(capacity) * float(irradiance))) - 1
        return 0.0
    except (ValueError, TypeError, ZeroDivisionError):
        return 0.0


def calculate_kpis_in_memory(doc):
    """Calculate KPIs at all levels (Plant, SN, MPPT, PV) in memory.
    Includes Deviation_SY_SN, Deviation_SY_MPPT, and Deviation_SY_PV_inverter.
    """

    radiation = doc.get("radiation_intensity", 0)

    # ---- Plant level KPIs ----
    plant_pabd = doc.get("Plant_P_abd", 0)
    plant_cap = doc.get("Plant_capacity", 0)
    doc["specific_yield_PL"] = safe_specific_yield(plant_pabd, plant_cap)
    doc["PR_PL"] = safe_performance_ratio(plant_pabd, plant_cap, radiation)
    doc["Deviation_PL"] = safe_deviation(plant_pabd, plant_cap, radiation)

    # ---- SN Level KPIs ----
    for sn in doc.get("sns", []):
        sn_pabd = sn.get("Inverter_P_abd", 0)
        sn_cap = sn.get("Inverter_capacity", 0)

        sn["specific_yield_SN"] = safe_specific_yield(sn_pabd, sn_cap)
        sn["PR_SN"] = safe_performance_ratio(sn_pabd, sn_cap, radiation)
        sn["Deviation_SN"] = safe_deviation(sn_pabd, sn_cap, radiation)

        # ---- MPPT & PV Level KPIs ----
        for mppt in sn.get("mppts", []):
            mppt_pabd = mppt.get("mppt_P_abd", 0)
            mppt_cap = mppt.get("mppt_Capacity", 0)

            mppt["specific_yield_MPPT"] = safe_specific_yield(mppt_pabd, mppt_cap)
            mppt["PR_MPPT"] = safe_performance_ratio(mppt_pabd, mppt_cap, radiation)
            mppt["Deviation_MPPT"] = safe_deviation(mppt_pabd, mppt_cap, radiation)

            for pv in mppt.get("pvs", []):
                pv_pabd = pv.get("pv_P_abd", 0)
                pv_cap = pv.get("pv_Capacity", 0)

                pv["specific_yield_PV"] = safe_specific_yield(pv_pabd, pv_cap)
                pv["PR_PV"] = safe_performance_ratio(pv_pabd, pv_cap, radiation)
                pv["Deviation_PV"] = safe_deviation(pv_pabd, pv_cap, radiation)

        # ================================================================= #
        # 🧮 SY Deviation Calculations
        # ----------------------------------------------------------------- #
        # ---- MPPT Level (baseline per inverter) ----
        mppt_yields = [m.get("specific_yield_MPPT", 0) for m in sn.get("mppts", []) if m.get("mppt_Capacity", 0) > 0]
        baseline_mppt = sum(mppt_yields) / len(mppt_yields) if mppt_yields else 0

        for mppt in sn.get("mppts", []):
            sy_mppt = mppt.get("specific_yield_MPPT", 0)
            mppt["Deviation_SY_MPPT"] = safe_div((sy_mppt - baseline_mppt), baseline_mppt)

        # ---- PV Level (baseline per inverter: all PVs under this inverter) ----
        inverter_pv_yields = []
        for mppt in sn.get("mppts", []):
            for pv in mppt.get("pvs", []):
                if pv.get("pv_Capacity", 0) > 0:
                    inverter_pv_yields.append(pv.get("specific_yield_PV", 0))

        baseline_pv_inverter = sum(inverter_pv_yields) / len(inverter_pv_yields) if inverter_pv_yields else 0

        for mppt in sn.get("mppts", []):
            for pv in mppt.get("pvs", []):
                pv_sy = pv.get("specific_yield_PV", 0)
                pv["Deviation_SY_PV_inverter"] = safe_div((pv_sy - baseline_pv_inverter), baseline_pv_inverter)

    # ---- Inverter (SN) Level deviation across plant ----
    inverter_yields = [sn.get("specific_yield_SN", 0) for sn in doc.get("sns", []) if sn.get("Inverter_capacity", 0) > 0]
    baseline_inverter = sum(inverter_yields) / len(inverter_yields) if inverter_yields else 0

    for sn in doc.get("sns", []):
        sy = sn.get("specific_yield_SN", 0)
        sn["Deviation_SY_SN"] = safe_div((sy - baseline_inverter), baseline_inverter)

    return doc



# ------------------ Load Mapping ------------------ #
def load_mapping():
    """Load mapping collection into nested dict: sn -> plant -> mppt -> pv -> watt."""
    global mapping_collection
    if mapping_collection is None:
        init_client()
    mapping_dict = {}
    cursor = mapping_collection.find({})

    for doc in cursor:
        sn = str(doc.get("sn", "")).strip().lower()
        plant = str(doc.get("Plant", "")).strip().lower()
        mppt = str(doc.get("MPPT", "")).strip().lower()
        pv = str(doc.get("String Configured", "")).strip().lower()

        watt_str = str(doc.get("Watt/String", "0")).replace(",", "").strip()
        try:
            pv_capacity = float(watt_str)
        except ValueError:
            pv_capacity = 0.0

        if not sn or not plant or not mppt or not pv:
            continue

        sn_map = mapping_dict.setdefault(sn, {})
        plant_map = sn_map.setdefault(plant, {})
        mppt_map = plant_map.setdefault(mppt, {"pv_list": [], "total": 0})

        mppt_map["pv_list"].append({"pvId": pv, "pv_Capacity": pv_capacity})
        mppt_map["total"] += pv_capacity

    # Compute inverter totals
    for sn, plants in mapping_dict.items():
        for plant, mppts in plants.items():
            total_inverter_capacity = sum(
                mppt_data["total"] for mppt_data in mppts.values() if isinstance(mppt_data, dict)
            )
            mppts["__total__"] = total_inverter_capacity

    logger.info(f"✅ Loaded mapping for {len(mapping_dict)} SNs")
    return mapping_dict


# ------------------ PRE-AGGREGATE FM_IL_PRD HOURLY ------------------ #
def pre_aggregate_fm_hourly(db_name):
    """Pre-aggregate FM_IL_PRD data to hourly averages for faster lookups."""
    logger.info(f"⚡ Pre-aggregating FM_IL_PRD hourly data for {db_name}...")
    
    fm_collection = client[db_name]["FM_IL_PRD"]
    hourly_collection = client[db_name]["HR_IL_PRD_DEFAULT"]
    
    pipeline = [
        {
            "$match": {
               "Strings": "General Tags",
                "Day_Hour": {
                    "$gte": START_DATE,
                    "$lt": END_DATE
                }
            }
        },
        {
            "$group": {
                "_id": {
                    "sn": "$sn",
                    "Day_Hour": "$Day_Hour"
                },
                # Average all parameters
                "a_i": {"$avg": "$a_i"},
                "b_i": {"$avg": "$b_i"},
                "c_i": {"$avg": "$c_i"},
                "a_u": {"$avg": "$a_u"},
                "b_u": {"$avg": "$b_u"},
                "c_u": {"$avg": "$c_u"},
                "ab_u": {"$avg": "$ab_u"},
                "bc_u": {"$avg": "$bc_u"},
                "ca_u": {"$avg": "$ca_u"},
                "efficiency": {"$avg": "$efficiency"},
                "temperature": {"$avg": "$temperature"},
                "power_factor": {"$avg": "$power_factor"},
                "active_power": {"$avg": "$active_power"},
                "reactive_power": {"$avg": "$reactive_power"},
                "elec_freq": {"$avg": "$elec_freq"},
                "day_cap": {"$avg": "$day_cap"},
                "mppt_power": {"$avg": "$mppt_power"},
                "inverter_state": {"$avg": "$inverter_state"},
                "mppt_total_cap": {"$avg": "$mppt_total_cap"},
                "mppt_1_cap": {"$avg": "$mppt_1_cap"},
                "mppt_2_cap": {"$avg": "$mppt_2_cap"},
                "mppt_3_cap": {"$avg": "$mppt_3_cap"},
                "mppt_4_cap": {"$avg": "$mppt_4_cap"},
                "mppt_5_cap": {"$avg": "$mppt_5_cap"},
                "mppt_6_cap": {"$avg": "$mppt_6_cap"},
                "mppt_7_cap": {"$avg": "$mppt_7_cap"},
                "mppt_8_cap": {"$avg": "$mppt_8_cap"},
                "mppt_9_cap": {"$avg": "$mppt_9_cap"},
                "mppt_10_cap": {"$avg": "$mppt_10_cap"}
            }
        },
        {
            "$addFields": {
                "sn": "$_id.sn",
                "Day_Hour": "$_id.Day_Hour"
            }
        },
        {"$unset": "_id"}
    ]
    
    cursor = fm_collection.aggregate(pipeline, allowDiskUse=True)
    
    ops = []
    count = 0
    for doc in cursor:
        ops.append(
            UpdateOne(
                {"sn": doc["sn"], "Day_Hour": doc["Day_Hour"]},
                {"$set": doc},
                upsert=True
            )
        )
        
        if len(ops) >= 500:
            try:
                hourly_collection.bulk_write(ops, ordered=False)
                count += len(ops)
                logger.info(f"Pre-aggregated {count} hourly records for {db_name}")
            except BulkWriteError as bwe:
                logger.error(f"Bulk write error in pre-aggregation: {bwe.details}")
            ops = []
    
    # Final batch
    if ops:
        try:
            hourly_collection.bulk_write(ops, ordered=False)
            count += len(ops)
        except BulkWriteError as bwe:
            logger.error(f"Bulk write error in pre-aggregation: {bwe.details}")
    
    logger.info(f"✅ Pre-aggregation complete for {db_name}: {count} hourly records")


# ------------------ Migrate One Plant DB ------------------ #
def migrate_db(db_name, mapping_dict, batch_size=100):
    logger.info(f"🚀 Processing DB: {db_name}")
    
    # Pre-aggregate hourly data first
    pre_aggregate_fm_hourly(db_name)
    
    raw_collection = client[db_name]["HR_IL_PRD"]
    hourly_collection = client[db_name]["HR_IL_PRD_DEFAULT"]
    
    # 💡 Single output collection with both raw data + KPIs
    migration = client[db_name]["HR_AL_HIS_ANALYSIS"]

    logger.info(f"Processing records from {START_DATE} to {END_DATE}")

    # ------------------ OPTIMIZED PIPELINE ------------------ #
    pipeline = [
        {
            "$match": {
                "Day_Hour": {
                    "$gte": START_DATE,
                    "$lt": END_DATE
                },  # ⚡ Filter early using custom date range
                "MPPT": {"$nin": ["", 0, None]},
                "Strings": {"$nin": ["", None, "General Tags", "0", 0]},
            }
        },
        
        # Calculate pv_p_abd from i * u / 1000
        {"$addFields": {"pv_p_abd": {"$divide": [{"$multiply": ["$i", "$u"]}, 1000]}}},
        
        # --- Group per PV (String level) ---
        {
            "$group": {
                "_id": {
                    "sn": "$sn",
                    "day_hour": "$Day_Hour",
                    "MPPT": "$MPPT",
                    "PV": "$Strings",
                },
                "pv_P_abd": {"$sum": "$pv_p_abd"},
                "i": {"$first": "$i"},
                "u": {"$first": "$u"}
            }
        },
        
        # --- Group per MPPT ---
        {
            "$group": {
                "_id": {
                    "sn": "$_id.sn",
                    "day_hour": "$_id.day_hour",
                    "MPPT": "$_id.MPPT",
                },
                "mppt_P_abd": {"$sum": "$pv_P_abd"},
                "pvs": {
                    "$push": {
                        "pvId": "$_id.PV",
                        "pv_P_abd": "$pv_P_abd",
                        "i": "$i",
                        "u": "$u"
                    }
                },
            }
        },
        
        # --- Group per Inverter (SN) ---
        {
            "$group": {
                "_id": {
                    "sn": "$_id.sn",
                    "day_hour": "$_id.day_hour",
                },
                "Inverter_P_abd": {"$sum": "$mppt_P_abd"},
                "mppts": {
                    "$push": {
                        "mpptId": "$_id.MPPT",
                        "mppt_P_abd": "$mppt_P_abd",
                        "pvs": "$pvs",
                    }
                },
            }
        },
        
        # ⚡ FAST LOOKUP: Use pre-aggregated hourly collection
        {
            "$lookup": {
                "from": "HR_IL_PRD_DEFAULT",
                "let": {
                    "sn_var": "$_id.sn",
                    "day_hour_var": "$_id.day_hour"
                },
                "pipeline": [
                    {
                        "$match": {
                            "$expr": {
                                "$and": [
                                    {"$eq": ["$sn", "$$sn_var"]},
                                    {"$eq": ["$Day_Hour", "$$day_hour_var"]}
                                ]
                            }
                        }
                    },
                    {
                "$project": {
                    "_id": 0,
                    "sn": 0,
                    "Day_Hour": 0
                },
            
                    }
                ],
                "as": "hourly_avg_data"
            }
        },
        
        # --- Group per Plant (Final Level) ---
        {
            "$group": {
                "_id": {
                    "day_hour": "$_id.day_hour",
                },
                "Plant_P_abd": {"$sum": "$Inverter_P_abd"},
                "sns": {
                    "$push": {
                        "snid": "$_id.sn",
                        "Inverter_P_abd": "$Inverter_P_abd",
                        "mppts": "$mppts",
                        "hourly_averages": {"$first": "$hourly_avg_data"}
                    }
                },
            }
        },
        
        # --- Radiation Lookup ---
        {
            "$lookup": {
                "from": "HR_PL_PRD",
                "let": {"ts": {"$concat": ["$_id.day_hour", ":00:00"]}},
                "pipeline": [
                    {
                        "$match": {
                            "$expr": {
                                "$eq": [
                                    {
                                        "$dateFromString": {
                                            "dateString": "$timestamp",
                                            "format": "%Y-%m-%d %H:%M:%S",
                                        }
                                    },
                                    {
                                        "$dateFromString": {
                                            "dateString": "$$ts",
                                            "format": "%Y-%m-%d %H:%M:%S",
                                        }
                                    },
                                ]
                            }
                        }
                    },
                    {
                        "$project": {
                            "_id": 0,
                            "radiation_intensity": "$dataItemMap.radiation_intensity",
                            "theory_power": "$dataItemMap.theory_power",
                            "Plant": 1,
                        }
                    },
                    {"$limit": 1},
                ],
                "as": "radiation_data",
            }
        },
        
        # 1. External Production Meter Lookup
        {
            "$lookup": {
                "from": "HR_OD_PRD",
                "let": {"dh": "$_id.day_hour"},
                "pipeline": [
                    {
                        "$match": {
                            "$expr": {
                                "$and": [
                                    {"$eq": ["$Day_Hour", "$$dh"]},
                                    {"$eq": ["$Device Type", "Power Sensor(External production meter)"]},
                                ]
                            }
                        }
                    },
                    {"$project": {"_id": 0, "active_power": 1}},
                ],
                "as": "ext_prod_data",
            }
        },
        # 2. Export/Import Meter Lookup (Wapda)
        {
            "$lookup": {
                "from": "HR_OD_PRD",
                "let": {"dh": "$_id.day_hour"},
                "pipeline": [
                    {
                        "$match": {
                            "$expr": {
                                "$and": [
                                    {"$eq": ["$Day_Hour", "$$dh"]},
                                    {"$eq": ["$Device Type", "Power Sensor(Export+import meter)"]},
                                ]
                            }
                        }
                    },
                    {"$project": {"_id": 0, "active_power": 1}},
                ],
                "as": "wapda_data",
            }
        },
        # 3. Production Meter Lookup
        {
            "$lookup": {
                "from": "HR_OD_PRD",
                "let": {"dh": "$_id.day_hour"},
                "pipeline": [
                    {
                        "$match": {
                            "$expr": {
                                "$and": [
                                    {"$eq": ["$Day_Hour", "$$dh"]},
                                    {"$eq": ["$Device Type", "Power Sensor(Production meter)"]},
                                ]
                            }
                        }
                    },
                    {"$project": {"_id": 0, "active_power": 1}},
                ],
                "as": "prod_data",
            }
        },
        
        # --- Final Shape ---
        {
            "$addFields": {
                "radiation_intensity": {
                    "$ifNull": [{"$first": "$radiation_data.radiation_intensity"}, 0]
                },
                "theory_power": {
                    "$ifNull": [{"$first": "$radiation_data.theory_power"}, 0]
                },
                "external_wapda_power": {
                    "$cond": {
                        "if": {"$gt": [{"$size": "$ext_prod_data"}, 0]},
                        "then": {"$ifNull": [{"$first": "$ext_prod_data.active_power"}, 0]},
                        "else": "N/A"
                    }
                },
                "wapda_power": {
                    "$cond": {
                        "if": {"$gt": [{"$size": "$wapda_data"}, 0]},
                        "then": {"$ifNull": [{"$first": "$wapda_data.active_power"}, 0]},
                        "else": "N/A"
                    }
                },
                "production_wapda_power": {
                    "$cond": {
                        "if": {"$gt": [{"$size": "$prod_data"}, 0]},
                        "then": {"$ifNull": [{"$first": "$prod_data.active_power"}, 0]},
                        "else": "N/A"
                    }
                },
                "Plant": {
                    "$ifNull": [{"$first": "$radiation_data.Plant"}, db_name]
                },
                "timestamp": {
                    "$dateFromString": {
                        "dateString": {"$concat": ["$_id.day_hour", ":00:00"]},
                        "format": "%Y-%m-%d %H:%M:%S",
                    }
                },
                "Day_Hour": "$_id.day_hour",
            }
        },
        {"$unset": ["_id", "radiation_data", "ext_prod_data", "wapda_data", "prod_data"]},
    ]

    # ------------------ Run Aggregation ------------------ #
    logger.info("Running optimized aggregation pipeline...")
    cursor = raw_collection.aggregate(pipeline, allowDiskUse=True, batchSize=batch_size)

    # Cache plant capacities to avoid repeated database queries
    plant_capacity_cache = {}
    for plant_doc in mapping_collection.find({}, {"Plant": 1, "Plant Capacity": 1}):
        plant_name = str(plant_doc.get("Plant", "")).strip().lower()
        try:
            plant_capacity_cache[plant_name] = float(str(plant_doc.get("Plant Capacity", "0")).replace(",", ""))
        except (ValueError, TypeError):
            plant_capacity_cache[plant_name] = 0.0
    logger.info(f"✅ Cached {len(plant_capacity_cache)} plant capacities")

    ops = []
    total = 0
    modified_count = 0
    upserted_count = 0

    for doc in cursor:
        # Keep plant name exactly as it comes from aggregation (preserves trailing spaces from mapping)
        plant_original = str(doc.get("Plant", ""))
        plant_lower = plant_original.strip().lower()  # Only strip for cache lookup
        sns = doc.get("sns", [])

        # Process each inverter (SN)
        for inverter in sns:
            sn = str(inverter.get("snid", "")).strip().lower()
            mppts = inverter.get("mppts", [])
            inverter_capacity = 0

            # 🔥 Merge hourly averaged data into the SN level
            hourly_averages = inverter.get("hourly_averages")
            if hourly_averages:
                if isinstance(hourly_averages, dict):
                    inverter.update(hourly_averages)
                elif isinstance(hourly_averages, list) and len(hourly_averages) > 0:
                    inverter.update(hourly_averages[0])
            
            # Remove the temporary hourly_averages field
            inverter.pop("hourly_averages", None)

            # Sort MPPTs
            mppts.sort(key=lambda x: int("".join(filter(str.isdigit, str(x["mpptId"]))) or 0))

            # Process each MPPT
            for mppt in mppts:
                mppt_id = str(mppt["mpptId"]).strip().lower()
                pvs = mppt.get("pvs", [])
                mppt_capacity = 0

                # Add capacity to each PV from mapping
                for pv in pvs:
                    pv_id = str(pv["pvId"]).strip().lower()
                    pv_capacity = 0

                    # Get capacity from mapping
                    mppt_map = mapping_dict.get(sn, {}).get(plant_lower, {}).get(mppt_id, {})
                    if isinstance(mppt_map, dict) and "pv_list" in mppt_map:
                        for mapped_pv in mppt_map["pv_list"]:
                            if mapped_pv["pvId"].lower() == pv_id:
                                pv_capacity = mapped_pv["pv_Capacity"]
                                break

                    pv_capacity_kw = pv_capacity / 1000
                    pv["pv_Capacity"] = pv_capacity_kw
                    mppt_capacity += pv_capacity_kw

                mppt["mppt_Capacity"] = mppt_capacity
                inverter_capacity += mppt_capacity

            # Add inverter-level data
            inverter["Inverter_capacity"] = inverter_capacity

        # Get Plant capacity from cache (instead of querying database)
        doc["Plant_capacity"] = plant_capacity_cache.get(plant_lower, 0.0)

        doc["sns"] = sns
        doc["Plant"] = plant_original

        # Convert timestamp to UTC datetime
        if isinstance(doc.get("timestamp"), datetime):
            doc["timestamp"] = doc["timestamp"].replace(tzinfo=timezone.utc)
        else:
            try:
                ts = datetime.strptime(str(doc["timestamp"]), "%Y-%m-%d %H:%M:%S")
                doc["timestamp"] = ts.replace(tzinfo=timezone.utc)
            except Exception as e:
                logger.warning(f"⚠️ Failed to parse timestamp {doc.get('timestamp')}: {e}")
                continue

        # ✨ CALCULATE KPIs IN MEMORY ✨
        doc = calculate_kpis_in_memory(doc)

        # Remove _id if exists (can't update _id)
        update_doc = {k: v for k, v in doc.items() if k != "_id"}

        # Upsert to local DB migration collection
        ops.append(
            UpdateOne(
                {
                    "Plant": doc["Plant"],
                    "timestamp": doc["timestamp"]
                },
                {"$set": update_doc},
                upsert=True,
            )
        )

        if len(ops) >= batch_size:
            try:
                result = migration.bulk_write(ops, ordered=False)
                total += len(ops)
                modified_count += result.modified_count
                upserted_count += result.upserted_count
                logger.info(f"Bulk wrote {len(ops)} docs (Total: {total}, Modified: {modified_count}, Upserted: {upserted_count})")
            except BulkWriteError as bwe:
                logger.error(f"Bulk write error: {bwe.details}")
            ops = []

    # Final batch
    if ops:
        try:
            result = migration.bulk_write(ops, ordered=False)
            total += len(ops)
            modified_count += result.modified_count
            upserted_count += result.upserted_count
            logger.info(f"Final bulk wrote {len(ops)} docs (Total: {total}, Modified: {modified_count}, Upserted: {upserted_count})")
        except BulkWriteError as bwe:
            logger.error(f"Bulk write error: {bwe.details}")

    logger.info(f"✅ Finished {db_name}. Total: {total}, Modified: {modified_count}, Upserted: {upserted_count}")


# ------------------ Process Single Plant (for parallel execution) ------------------ #
def process_single_plant(db_name):
    """Wrapper function for parallel processing."""
    try:
        # ✅ Each process creates its own MongoDB client (fork-safe)
        init_client()
        # Note: mapping_dict should be passed, but for now load it per process
        mapping_dict = load_mapping()
        migrate_db(db_name, mapping_dict)
    except Exception as e:
        logger.error(f"❌ Error processing {db_name}: {e}")


# ------------------ Run for All Plants (Sequential) ------------------ #
def migrate_all():
    # ✅ Initialize client for main process
    init_client()
    
    all_dbs = client.list_database_names()
    # custom_array_of_dbs = ['shams_Office_Complex_Packages']
    plant_dbs = [
        db
        for db in all_dbs
        if db.startswith("shams_")
        and db not in {"shams_admin", "admin", "config", "local"}
    ]

    logger.info(f"Found {len(plant_dbs)} plant DBs: {plant_dbs}")
    
    # Load mapping ONCE for all databases
    logger.info("📥 Loading mapping data...")
    mapping_dict = load_mapping()
    
    # Process databases sequentially
    logger.info(f"🔄 Processing databases sequentially for date range: {START_DATE} to {END_DATE}")
    for db_name in plant_dbs:
        migrate_db(db_name, mapping_dict)


if __name__ == "__main__":
    logger.info(f"⚡ Starting HISTORICAL HR aggregation + KPI calculations...")
    logger.info(f"📅 Date range: {START_DATE} to {END_DATE}")
    migrate_all()
    logger.info("✅ All plants completed successfully!")
