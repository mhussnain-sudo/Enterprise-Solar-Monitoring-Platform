from pymongo import MongoClient, UpdateOne
from pymongo.errors import BulkWriteError
from datetime import datetime, timedelta, timezone
import logging
import os
import time
from concurrent.futures import ProcessPoolExecutor, as_completed

# ------------------ Logging ------------------ #
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# ------------------ MongoDB Connection ------------------ #
MONGO_URI = "mongodb://localhost:27017/"
# MONGO_URI = "mongodb://localhost:27017/"

def get_mongo_client():
    """Create a new MongoDB client for each process."""
    return MongoClient(MONGO_URI)


# ------------------ Helper: Format Time Duration ------------------ #
def format_duration(seconds):
    """Format duration in human-readable format."""
    if seconds < 1:
        return f"{seconds*1000:.0f}ms"
    elif seconds < 60:
        return f"{seconds:.2f}s"
    else:
        mins = int(seconds // 60)
        secs = seconds % 60
        return f"{mins}m {secs:.1f}s"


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

    #---- SN Level KPIs ----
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
def load_mapping(pid):
    """Load mapping collection into nested dict: sn -> plant -> mppt -> pv -> watt."""
    logger.debug(f"📥 [PID:{pid}] Loading mapping data from MongoDB...")
    start_time = time.time()
    
    client = get_mongo_client()
    mapping_collection = client["shams_admin"]["mapping"]
    mapping_dict = {}
    
    logger.debug(f"🔍 [PID:{pid}] Fetching all mapping documents...")
    cursor = mapping_collection.find({})

    count = 0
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
        count += 1

    # Compute inverter totals and convert pv_list to dict for fast lookup
    for sn, plants in mapping_dict.items():
        for plant, mppts in plants.items():
            total_inverter_capacity = sum(
                mppt_data["total"] for mppt_data in mppts.values() if isinstance(mppt_data, dict)
            )
            mppts["__total__"] = total_inverter_capacity
            
            # ⚡ OPTIMIZATION: Convert pv_list to dictionary for O(1) lookup
            for mppt_id, mppt_data in mppts.items():
                if isinstance(mppt_data, dict) and "pv_list" in mppt_data:
                    pv_dict = {pv["pvId"]: pv["pv_Capacity"] for pv in mppt_data["pv_list"]}
                    mppt_data["pv_dict"] = pv_dict

    elapsed = time.time() - start_time
    logger.debug(f"✅ [PID:{pid}] Loaded mapping for {len(mapping_dict)} SNs in {format_duration(elapsed)}")
    client.close()
    return mapping_dict


# ------------------ Get Timestamps for Last 10 Minutes ------------------ #
def get_timestamps_last_15min(client, db_name, pid):
    """Get all unique timestamps from the last 10 minutes."""
    logger.debug(f"🕐 [PID:{pid}] [{db_name}] Fetching timestamps for last 10 minutes from FM_IL_PRD_Real...")
    start_time = time.time()
    
    raw_collection = client[db_name]["FM_IL_PRD_Real"]
    
    # Calculate 15-minute window
    end_time = datetime.now(timezone.utc)
    start_time_15min = end_time - timedelta(minutes=10)
    
    logger.debug(f"📅 [PID:{pid}] [{db_name}] Time range:")
    logger.debug(f"   Start: {start_time_15min.strftime('%Y-%m-%d %H:%M:%S')} UTC")
    logger.debug(f"   End:   {end_time.strftime('%Y-%m-%d %H:%M:%S')} UTC")
    
    # Get distinct Day_Hour values in the last 15 minutes
    pipeline = [
        {
            "$match": {
                "timestamp_ttl": {
                    "$gte": start_time_15min,
                    "$lte": end_time
                },
                "Day_Hour": {"$exists": True}
            }
        },
        {
            "$group": {
                "_id": "$Day_Hour"
            }
        },
        {
            "$sort": {"_id": -1}
        }
    ]
    
    day_hours = [doc["_id"] for doc in raw_collection.aggregate(pipeline)]
    
    elapsed = time.time() - start_time
    
    if day_hours:
        logger.debug(f"✅ [PID:{pid}] [{db_name}] Found {len(day_hours)} unique timestamps in last 10 min - Took {format_duration(elapsed)}")
        for dh in day_hours:
            logger.debug(f"   • {dh}")
        return day_hours
    else:
        logger.warning(f"⚠️  [PID:{pid}] [{db_name}] No documents found in last 10 minutes! - Took {format_duration(elapsed)}")
        return []


# ------------------ Migrate One Plant DB ------------------ #
def migrate_db(db_name, batch_size=50):
    """Process a single plant DB for last 10 minutes of data."""
    # Start timing this plant
    plant_start_time = time.time()
    
    # Get process ID for logging
    pid = os.getpid()
    
    logger.debug(f"\n{'='*80}")
    logger.debug(f"🚀 [PID:{pid}] ━━━ STARTING: {db_name} ━━━")
    logger.debug(f"{'='*80}")
   
    # Create a new MongoDB client for this process
    logger.debug(f"🔌 [PID:{pid}] [{db_name}] Creating MongoDB client...")
    client = get_mongo_client()
    logger.debug(f"✅ [PID:{pid}] [{db_name}] MongoDB client created")
    
    logger.debug(f"📂 [PID:{pid}] [{db_name}] Accessing collections...")
    raw_collection = client[db_name]["FM_IL_PRD_Real"]
    migration = client[db_name]["FM_AL_LIVE_ANALYSIS"]
    logger.debug(f"✅ [PID:{pid}] [{db_name}] Collections accessed")

    # Create unique index
    logger.debug(f"🔑 [PID:{pid}] [{db_name}] Creating/verifying unique index...")
    try:
        migration.create_index(
            [("Plant", 1), ("timestamp", 1)],
            unique=True,
            name="unique_plant_timestamp"
        )
        logger.debug(f"✅ [PID:{pid}] [{db_name}] Unique index created/verified")
    except Exception as e:
        logger.debug(f"ℹ️  [PID:{pid}] [{db_name}] Index note: {e}")

    logger.debug(f"📖 [PID:{pid}] [{db_name}] Loading mapping data...")
    mapping_dict = load_mapping(pid)
    logger.debug(f"✅ [PID:{pid}] [{db_name}] Mapping data loaded")
    
    mapping_collection = client["shams_admin"]["mapping"]

    # Get all timestamps from last 15 minutes
    day_hours = get_timestamps_last_15min(client, db_name, pid)
    
    if not day_hours:
        logger.warning(f"⚠️  [PID:{pid}] [{db_name}] No data found in last 10 minutes, skipping...")
        client.close()
        elapsed = time.time() - plant_start_time
        return {"db_name": db_name, "total": 0, "modified": 0, "upserted": 0, "duration": elapsed}

    logger.debug(f"🔍 [PID:{pid}] [{db_name}] Processing {len(day_hours)} timestamps from last 15 minutes")

    # Process each timestamp
    total = 0
    modified_count = 0
    upserted_count = 0
    
    # Cache plant capacities to avoid repeated database queries
    plant_capacity_cache = {}
    for plant_doc in mapping_collection.find({}, {"Plant": 1, "Plant Capacity": 1}):
        plant_name = str(plant_doc.get("Plant", "")).strip().lower()
        try:
            plant_capacity_cache[plant_name] = float(str(plant_doc.get("Plant Capacity", "0")).replace(",", ""))
        except (ValueError, TypeError):
            plant_capacity_cache[plant_name] = 0.0
    logger.debug(f"✅ [PID:{pid}] [{db_name}] Cached {len(plant_capacity_cache)} plant capacities")
    
    # ⚡ CRITICAL OPTIMIZATION: Run aggregation ONCE for all timestamps instead of per-timestamp loop
    logger.debug(f"\n{'='*80}")
    logger.debug(f"� [PID:{pid}] [{db_name}] Running consolidated aggregation for {len(day_hours)} timestamps")
    logger.debug(f"{'='*80}\n")
    
    # ------------------ AGGREGATION PIPELINE (ALL TIMESTAMPS) ------------------ #
    pipeline = [
        {
            "$match": {
                "Strings": {"$nin": ["", None, "General Tags", "0", 0]},
                "MPPT": {"$nin": ["", None, "0", 0]},
                "Plant": {"$nin": ["", None, "0", 0]},
                "Day_Hour": {"$in": day_hours},  # ⚡ Match ALL timestamps at once
            }
        },
            {"$addFields": {"pv_p_abd": {"$divide": [{"$multiply": ["$i", "$u"]}, 1000]}}},
            
            # Group per PV
            {
                "$group": {
                    "_id": {
                        "Plant": "$Plant",
                        "sn": "$sn",
                        "MPPT": "$MPPT",
                        "PV": "$Strings",
                        "timestamp": "$timestamp",
                        "Day_Hour": "$Day_Hour",
                    },
                    "pv_P_abd": {"$sum": "$pv_p_abd"},
                    "i":{"$first":"$i"},
                    "u":{"$first":"$u"}
                }
            },
            
            # Group per MPPT
            {
                "$group": {
                    "_id": {
                        "Plant": "$_id.Plant",
                        "sn": "$_id.sn",
                        "MPPT": "$_id.MPPT",
                        "timestamp": "$_id.timestamp",
                        "Day_Hour": "$_id.Day_Hour",
                    },
                    "mppt_P_abd": {"$sum": "$pv_P_abd"},
                    "pvs": {
                        "$push": {
                            "pvId": "$_id.PV",
                            "pv_P_abd": "$pv_P_abd",
                            "i":"$i",
                            "u":"$u"
                        }
                    },
                }
            },
            
            # Group per Inverter (SN)
            {
                "$group": {
                    "_id": {
                        "Plant": "$_id.Plant",
                        "sn": "$_id.sn",
                        "timestamp": "$_id.timestamp",
                        "Day_Hour": "$_id.Day_Hour",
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
            
            # self lookup
            {
                "$lookup": {
                    "from": "FM_IL_PRD_Real",
                    "let": {"sn_var": "$_id.sn", "ts_var": "$_id.timestamp"},
                    "pipeline": [
                        {
                            "$match": {
                                "$expr": {
                                    "$and": [
                                        {"$eq": ["$sn", "$$sn_var"]},
                                        {"$eq": ["$timestamp", "$$ts_var"]},
                                        {"$eq": ["$Strings", "General Tags"]},
                                    ]
                                },
                            }
                        },
                        {
                            "$project": {
                                "_id": 0,
                                "a_i": 1,
                                "b_i": 1,
                                "c_i": 1,
                                "a_u": 1,
                                "b_u": 1,
                                "c_u": 1,
                                "ab_u": 1,
                                "bc_u": 1,
                                "ca_u": 1,
                                "efficiency": 1,
                                "temperature": 1,
                                "power_factor": 1,
                                "active_power": 1,
                                "reactive_power": 1,
                                "elec_freq": 1,
                                "day_cap": 1,
                                "mppt_power": 1,
                                "inverter_state": 1,
                                "mppt_total_cap": 1,
                                "mppt_1_cap": 1,
                                "mppt_2_cap": 1,
                                "mppt_3_cap": 1,
                                "mppt_4_cap": 1,
                                "mppt_5_cap": 1,
                                "mppt_6_cap": 1,
                                "mppt_7_cap": 1,
                                "mppt_8_cap": 1,
                                "mppt_9_cap": 1,
                                "mppt_10_cap": 1,
                            }
                        },
                    ],
                    "as": "general_tags_data",
                }
            },
            # Group per Plant
            {
                "$group": {
                    "_id": {
                        "Plant": "$_id.Plant",
                        "timestamp": "$_id.timestamp",
                        "Day_Hour": "$_id.Day_Hour",
                    },
                    "Plant_P_abd": {"$sum": "$Inverter_P_abd"},
                    "sns": {
                        "$push": {
                            "snid": "$_id.sn",
                            "Inverter_P_abd": "$Inverter_P_abd",
                            "mppts": "$mppts",
                            "general_tags": {"$first": "$general_tags_data"},
                        }
                    },
                }
            },
            # Radiation Lookup from FM_OD_PRD_Real (EMI devices only)
            {
                "$lookup": {
                    "from": "FM_OD_PRD_Real",
                    "let": {"plantName": "$_id.Plant", "ts": "$_id.timestamp"},
                    "pipeline": [
                        {
                            "$match": {
                                "$expr": {
                                    "$and": [
                                        {"$eq": ["$Plant", "$$plantName"]},
                                        {
                                            "$eq": ["$timestamp", "$$ts"]
                                        },  # ✅ Exact timestamp match
                                        {
                                            "$eq": ["$Device Type", "EMI"]
                                        }, 
                                        {
                                            "$in": [
                                                "$emi_data_source",
                                                ["PRIMARY", "CLONED_PRIMARY"]
                                            ]
                                        }, # ✅ Only EMI devices
                                    ]
                                }
                            }
                        },
                        {
                            "$project": {
                                "_id": 0,
                                "radiation_intensity": {
                                    "$divide": ["$radiant_line", 1000] 
                                },
                            }
                        },
                    ],
                    "as": "radiation_data",
                }
            },

            # 1. External Production Meter Lookup
            {
                "$lookup": {
                    "from": "FM_OD_PRD_Real",
                    "let": {"plantName": "$_id.Plant", "ts": "$_id.timestamp"},
                    "pipeline": [
                        {
                            "$match": {
                                "$expr": {
                                    "$and": [
                                        {"$eq": ["$Plant", "$$plantName"]},
                                        {"$eq": ["$timestamp", "$$ts"]},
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
                    "from": "FM_OD_PRD_Real",
                    "let": {"plantName": "$_id.Plant", "ts": "$_id.timestamp"},
                    "pipeline": [
                        {
                            "$match": {
                                "$expr": {
                                    "$and": [
                                        {"$eq": ["$Plant", "$$plantName"]},
                                        {"$eq": ["$timestamp", "$$ts"]},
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
                    "from": "FM_OD_PRD_Real",
                    "let": {"plantName": "$_id.Plant", "ts": "$_id.timestamp"},
                    "pipeline": [
                        {
                            "$match": {
                                "$expr": {
                                    "$and": [
                                        {"$eq": ["$Plant", "$$plantName"]},
                                        {"$eq": ["$timestamp", "$$ts"]},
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
            # Final shape
            {
                "$addFields": {
                    "radiation_intensity": {
                        "$ifNull": [{"$first": "$radiation_data.radiation_intensity"}, 0]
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
                    "Plant": "$_id.Plant",
                    "timestamp": "$_id.timestamp",
                    "Day_Hour": "$_id.Day_Hour",
                }
            },
            {"$unset": ["_id", "radiation_data", "ext_prod_data", "wapda_data", "prod_data"]},
            
    ]

    # ------------------ Run Aggregation ONCE ------------------ #
    logger.debug(f"⚙️  [PID:{pid}] [{db_name}] Running MongoDB aggregation pipeline for ALL timestamps...")
    agg_start_time = time.time()
    cursor = raw_collection.aggregate(pipeline, allowDiskUse=True, batchSize=batch_size)
    agg_elapsed = time.time() - agg_start_time
    logger.debug(f"✅ [PID:{pid}] [{db_name}] Aggregation query executed in {format_duration(agg_elapsed)}")

    # ⚡ Group results by timestamp (Day_Hour)
    logger.debug(f"📦 [PID:{pid}] [{db_name}] Grouping results by timestamp...")
    docs_by_timestamp = {}
    total_docs_fetched = 0

    for doc in cursor:
        total_docs_fetched += 1
        day_hour = doc.get("Day_Hour")
        if day_hour not in docs_by_timestamp:
            docs_by_timestamp[day_hour] = []
        docs_by_timestamp[day_hour].append(doc)

    logger.debug(f"✅ [PID:{pid}] [{db_name}] Fetched {total_docs_fetched} documents across {len(docs_by_timestamp)} timestamps")

    # ------------------ Process Each Timestamp's Documents ------------------ #
    ops = []

    for idx, latest_day_hour in enumerate(day_hours, 1):
        docs_for_timestamp = docs_by_timestamp.get(latest_day_hour, [])
        
        if not docs_for_timestamp:
            logger.debug(f"⚠️  [PID:{pid}] [{db_name}] No documents for timestamp {idx}/{len(day_hours)}: {latest_day_hour}")
            continue
        
        logger.debug(f"\n{'─'*60}")
        logger.debug(f"📊 [PID:{pid}] [{db_name}] Processing {len(docs_for_timestamp)} document(s) for timestamp {idx}/{len(day_hours)}: {latest_day_hour}")
        logger.debug(f"{'─'*60}")
        
        doc_count = 0
        for doc in docs_for_timestamp:
            doc_count += 1
            logger.debug(f"\n📄 [PID:{pid}] [{db_name}] Processing document {doc_count}/{len(docs_for_timestamp)} for {latest_day_hour}...")
            
            plant_original = doc.get("Plant", "")
            logger.debug(f"🏭 [PID:{pid}] [{db_name}] Plant: {plant_original}")

            # Enrich SNs
            logger.debug(f"🔧 [PID:{pid}] [{db_name}] Enriching {len(doc.get('sns', []))} inverters with mapping data...")
            sns = []
            for sn_doc in doc.get("sns", []):
                snid = str(sn_doc.get("snid", "")).strip().lower()
                # Only strip for mapping lookup, preserve original plant name with spaces
                plant_norm = plant_original.strip().lower()

                sn_doc["Inverter_capacity"] = 0.0
                if snid in mapping_dict and plant_norm in mapping_dict[snid]:
                    sn_doc["Inverter_capacity"] = mapping_dict[snid][plant_norm].get("__total__", 0.0) / 1000

                for mppt_doc in sn_doc.get("mppts", []):
                    mppt_id = str(mppt_doc.get("mpptId", "")).strip().lower()
                    mppt_doc["mppt_Capacity"] = 0.0

                    if (snid in mapping_dict and 
                        plant_norm in mapping_dict[snid] and 
                        mppt_id in mapping_dict[snid][plant_norm]):
                        mppt_doc["mppt_Capacity"] = mapping_dict[snid][plant_norm][mppt_id]["total"] / 1000

                    for pv_doc in mppt_doc.get("pvs", []):
                        pv_id = str(pv_doc.get("pvId", "")).strip().lower()
                        pv_doc["pv_Capacity"] = 0.0

                        if (snid in mapping_dict and 
                            plant_norm in mapping_dict[snid] and 
                            mppt_id in mapping_dict[snid][plant_norm]):
                            # ⚡ OPTIMIZATION: O(1) dictionary lookup instead of O(n) list iteration
                            pv_dict = mapping_dict[snid][plant_norm][mppt_id].get("pv_dict", {})
                            pv_capacity_watts = pv_dict.get(pv_id, 0)
                            pv_doc["pv_Capacity"] = pv_capacity_watts / 1000

                sns.append(sn_doc)

            logger.debug(f"✅ [PID:{pid}] [{db_name}] Inverter enrichment complete")

            # Get Plant capacity from cache (instead of querying database)
            plant_original_lower = plant_original.strip().lower()
            doc["Plant_capacity"] = plant_capacity_cache.get(plant_original_lower, 0.0)
            logger.debug(f"✅ [PID:{pid}] [{db_name}] Plant capacity: {doc['Plant_capacity']} kW")

            doc["sns"] = sns
            doc["Plant"] = plant_original

            # Parse timestamp
            logger.debug(f"🕐 [PID:{pid}] [{db_name}] Parsing timestamp: {doc.get('timestamp')}")
            try:
                ts = datetime.strptime(doc["timestamp"], "%Y-%m-%d %H:%M:%S")
                doc["timestamp"] = ts.replace(tzinfo=timezone.utc)
                logger.debug(f"✅ [PID:{pid}] [{db_name}] Timestamp parsed successfully")
            except Exception as e:
                logger.warning(f"⚠️  [PID:{pid}] [{db_name}] Failed to parse timestamp: {e}")
                continue

            # ✨ CALCULATE KPIs IN MEMORY ✨
            logger.debug(f"🧮 [PID:{pid}] [{db_name}] Calculating KPIs (Plant, Inverter, MPPT, PV levels)...")
            kpi_start = time.time()
            doc = calculate_kpis_in_memory(doc)
            kpi_elapsed = time.time() - kpi_start
            logger.debug(f"✅ [PID:{pid}] [{db_name}] KPI calculations completed in {format_duration(kpi_elapsed)}")

            # Remove _id if exists
            logger.debug(f"📝 [PID:{pid}] [{db_name}] Preparing upsert operation...")
            update_doc = {k: v for k, v in doc.items() if k != "_id"}

            # Upsert with Plant + timestamp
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
            logger.debug(f"✅ [PID:{pid}] [{db_name}] Document prepared for upsert")

        # Process documents for this timestamp
        if ops:
            logger.debug(f"💾 [PID:{pid}] [{db_name}] Writing {len(ops)} document(s) for {latest_day_hour} to MongoDB...")
            write_start = time.time()
            try:
                result = migration.bulk_write(ops, ordered=False)
                total += len(ops)
                modified_count += result.modified_count
                upserted_count += result.upserted_count
                write_elapsed = time.time() - write_start
                logger.debug(f"✅ [PID:{pid}] [{db_name}] Bulk write successful in {format_duration(write_elapsed)}!")
                logger.debug(f"📊 [PID:{pid}] [{db_name}] Modified: {result.modified_count}, Upserted: {result.upserted_count}")
            except BulkWriteError as bwe:
                logger.error(f"❌ [PID:{pid}] [{db_name}] Bulk write error: {bwe.details}")
            ops = []  # Reset for next timestamp
        else:
            logger.warning(f"⚠️  [PID:{pid}] [{db_name}] No documents to process for {latest_day_hour}")

    # Calculate total time for this plant
    plant_elapsed = time.time() - plant_start_time
    
    logger.debug(f"\n{'='*80}")
    logger.debug(f"✅ [PID:{pid}] 🎉 COMPLETED: {db_name}")
    logger.debug(f"📊 [PID:{pid}] Stats - Total: {total}, Modified: {modified_count}, Upserted: {upserted_count}")
    logger.debug(f"⏱️  [PID:{pid}] ⏱️  TOTAL TIME FOR {db_name}: {format_duration(plant_elapsed)}")
    logger.debug(f"{'='*80}\n")
    
    # Close the client connection for this process
    logger.debug(f"🔌 [PID:{pid}] [{db_name}] Closing MongoDB client...")
    client.close()
    logger.debug(f"✅ [PID:{pid}] [{db_name}] MongoDB client closed\n")
    
    return {"db_name": db_name, "total": total, "modified": modified_count, "upserted": upserted_count, "duration": plant_elapsed}


# ------------------ Run for All Plants IN PARALLEL ------------------ #
def migrate_all(max_workers=None):
    """Process all plants in parallel using ProcessPoolExecutor.
    
    Args:
        max_workers: Maximum number of parallel processes. 
                    If None, defaults to number of CPU cores.
    """
    # Start timing the entire batch
    batch_start_time = time.time()
    
    # Get client to list databases
    logger.debug("🔌 Connecting to MongoDB to list databases...")
    client = get_mongo_client()
    all_dbs = client.list_database_names()
    plant_dbs = [
        db for db in all_dbs 
        if db.startswith("shams_") 
        and db not in {"shams_admin", "admin", "config", "local"}
    ]
    client.close()

    logger.debug(f"\n{'='*80}")
    logger.info(f"🔥 Found {len(plant_dbs)} plant DBs to process")
    logger.debug(f"📋 Plant list: {plant_dbs}")
    logger.debug(f"🚀 Processing plants in PARALLEL with max_workers={max_workers or 'CPU_COUNT'}")
    logger.debug(f"⏰ Fetching LAST 10 MINUTES of data for each plant")
    logger.debug(f"{'='*80}\n")

    # Process plants in parallel
    logger.debug("⚡ Submitting all plant processing tasks to process pool...")
    results = []
    with ProcessPoolExecutor(max_workers=max_workers) as executor:
        # Submit all tasks
        future_to_db = {executor.submit(migrate_db, db_name): db_name for db_name in plant_dbs}
        logger.debug(f"✅ Submitted {len(future_to_db)} tasks to process pool\n")
        
        # Process completed tasks as they finish
        logger.debug("⏳ Waiting for tasks to complete...\n")
        completed = 0
        for future in as_completed(future_to_db):
            db_name = future_to_db[future]
            completed += 1
            try:
                result = future.result()
                results.append(result)
                logger.debug(f"🎉 [{completed}/{len(plant_dbs)}] ✅ {result['db_name']} completed successfully!")
                logger.debug(f"   📊 Stats: Total={result['total']}, Modified={result['modified']}, Upserted={result['upserted']}")
                logger.debug(f"   ⏱️  Duration: {format_duration(result['duration'])}\n")
            except Exception as exc:
                logger.error(f"❌ [{completed}/{len(plant_dbs)}] {db_name} failed with exception: {exc}\n")
    
    # Calculate total batch time
    batch_elapsed = time.time() - batch_start_time
    
    # Summary
    logger.debug("\n" + "="*80)
    logger.info("📊 PARALLEL PROCESSING SUMMARY (LAST 10 MINUTES)")
    logger.debug("="*80)
    total_processed = sum(r['total'] for r in results)
    total_modified = sum(r['modified'] for r in results)
    total_upserted = sum(r['upserted'] for r in results)
    total_duration = sum(r['duration'] for r in results)
    avg_duration = total_duration / len(results) if results else 0
    
    logger.info(f"✅ Total DBs processed: {len(results)}/{len(plant_dbs)}")
    logger.debug(f"📄 Total documents: {total_processed}")
    logger.debug(f"🔄 Total modified: {total_modified}")
    logger.debug(f"➕ Total upserted: {total_upserted}")
    logger.debug(f"⏱️  ⏱️  TOTAL WALL-CLOCK TIME: {format_duration(batch_elapsed)}")
    logger.debug(f"⏱️  Combined CPU time (all processes): {format_duration(total_duration)}")
    logger.debug(f"⏱️  Average time per plant: {format_duration(avg_duration)}")
    logger.debug(f"🚀 Speedup factor: {total_duration/batch_elapsed:.2f}x (vs serial execution)")
    logger.info("="*80 + "\n")


if __name__ == "__main__":
    # ⏰ TIME RESTRICTION: Only run between 4 AM and 8 PM Pakistan time
    from datetime import datetime
    import pytz
    
    pakistan_tz = pytz.timezone('Asia/Karachi')
    current_time_pkt = datetime.now(pakistan_tz)
    current_hour = current_time_pkt.hour
    
    # Check if current time is between 4 AM (4) and 8 PM (20)
    if not (4 <= current_hour < 20):
        logger.info("=" * 80)
        logger.info(f"⏰ SCRIPT SKIPPED - Outside operating hours")
        logger.info(f"📅 Current time (PKT): {current_time_pkt.strftime('%Y-%m-%d %H:%M:%S')}")
        logger.info(f"⏱️  Operating hours: 4:00 AM - 8:00 PM PKT")
        logger.info(f"💤 Script will run again during operating hours")
        logger.info("=" * 80)
        exit(0)
    
    logger.info("=" * 80)
    logger.info(f"✅ Time check passed - Current time: {current_time_pkt.strftime('%H:%M:%S')} PKT")
    logger.info("=" * 80)
    
    import multiprocessing
    # Required for Windows to work with ProcessPoolExecutor
    multiprocessing.freeze_support()
    
    # Start timing the entire program
    program_start_time = time.time()
    
    logger.debug("🌟 Starting PARALLEL FM aggregation + KPI calculations for LAST 10 MINUTES...")
    logger.debug(f"💻 System: Windows with ProcessPoolExecutor\n")
    
    # You can adjust max_workers here:
    # - None = use all CPU cores
    # - 4 = use 4 parallel processes
    # - etc.
    migrate_all(max_workers=3)
    
    # Calculate total program time
    program_elapsed = time.time() - program_start_time
    
    logger.debug(f"\n⏱️  ⏱️  ⏱️  TOTAL PROGRAM EXECUTION TIME: {format_duration(program_elapsed)}")
    logger.info("\n✅ All plants completed successfully in PARALLEL for last 10 minutes!")