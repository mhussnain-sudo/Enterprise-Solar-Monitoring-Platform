from pymongo import MongoClient, UpdateOne
from pymongo.errors import BulkWriteError
from datetime import datetime, timedelta, timezone
import logging

# ========================================
# CONFIGURATION - SET YOUR DATE RANGE HERE
    # ========================================
START_DATE = "2026-07-01"  
END_DATE = "2025-08-31"    
# ========================================

# ------------------ Logging ------------------ #
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# ------------------ MongoDB Connection ------------------ #
client = MongoClient("mongodb://localhost:27017/")

# Mapping collection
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

    # Compute inverter totals and convert pv_list to dict for fast lookup
    for sn, plants in mapping_dict.items():
        for plant, mppts in plants.items():
            total_inverter_capacity = sum(
                mppt_data["total"] for mppt_data in mppts.values() if isinstance(mppt_data, dict)
            )
            mppts["__total__"] = total_inverter_capacity
            
            # Convert pv_list to dictionary for O(1) lookup
            for mppt_id, mppt_data in mppts.items():
                if isinstance(mppt_data, dict) and "pv_list" in mppt_data:
                    pv_dict = {pv["pvId"]: pv["pv_Capacity"] for pv in mppt_data["pv_list"]}
                    mppt_data["pv_dict"] = pv_dict

    logger.info(f"✅ Loaded mapping for {len(mapping_dict)} SNs")
    return mapping_dict


# ------------------ Migrate One Plant DB ------------------ #
def migrate_db(db_name, mapping_dict, batch_size=50):
    logger.info(f"🚀 Processing DB: {db_name}")
    raw_collection = client[db_name]["FM_IL_PRD"]
    
    # 💡 Single output collection with both raw data + KPIs
    migration = client[db_name]["FM_AL_HIS_ANALYSIS"]

    # Use START_DATE and END_DATE from configuration
    logger.info(f"Processing records from {START_DATE} to {END_DATE}")

    # ⚡ OPTIMIZATION: Pre-fetch General Tags data to avoid $lookup in main pipeline
    general_tags_pipeline = [
        {
            "$match": {
                "Strings": "General Tags",
                "Day": {
                    "$gte": START_DATE,
                    "$lt": END_DATE
                }
            }
        },
        {
            "$group": {
                "_id": {"sn": "$sn", "timestamp": "$timestamp"},
                "a_i": {"$first": "$a_i"},
                "b_i": {"$first": "$b_i"},
                "c_i": {"$first": "$c_i"},
                "a_u": {"$first": "$a_u"},
                "b_u": {"$first": "$b_u"},
                "c_u": {"$first": "$c_u"},
                "ab_u": {"$first": "$ab_u"},
                "bc_u": {"$first": "$bc_u"},
                "ca_u": {"$first": "$ca_u"},
                "efficiency": {"$first": "$efficiency"},
                "temperature": {"$first": "$temperature"},
                "power_factor": {"$first": "$power_factor"},
                "active_power": {"$first": "$active_power"},
                "reactive_power": {"$first": "$reactive_power"},
                "elec_freq": {"$first": "$elec_freq"},
                "day_cap": {"$first": "$day_cap"},
                "mppt_power": {"$first": "$mppt_power"},
                "inverter_state": {"$first": "$inverter_state"},
                "mppt_total_cap": {"$first": "$mppt_total_cap"},
                "mppt_1_cap": {"$first": "$mppt_1_cap"},
                "mppt_2_cap": {"$first": "$mppt_2_cap"},
                "mppt_3_cap": {"$first": "$mppt_3_cap"},
                "mppt_4_cap": {"$first": "$mppt_4_cap"},
                "mppt_5_cap": {"$first": "$mppt_5_cap"},
                "mppt_6_cap": {"$first": "$mppt_6_cap"},
                "mppt_7_cap": {"$first": "$mppt_7_cap"},
                "mppt_8_cap": {"$first": "$mppt_8_cap"},
                "mppt_9_cap": {"$first": "$mppt_9_cap"},
                "mppt_10_cap": {"$first": "$mppt_10_cap"}
            }
        }
    ]
    
    general_tags_cursor = raw_collection.aggregate(general_tags_pipeline, allowDiskUse=True)
    general_tags_dict = {}
    for doc in general_tags_cursor:
        key = (str(doc["_id"]["sn"]).strip().lower(), doc["_id"]["timestamp"])
        general_tags_dict[key] = {k: v for k, v in doc.items() if k != "_id"}
    
    logger.info(f"✅ Pre-fetched {len(general_tags_dict)} General Tags records")

    # ------------------ AGGREGATION PIPELINE ------------------ #
    pipeline = [
        {
            "$match": {
                "Strings": {"$nin": ["", None, "General Tags", "0", 0]},
                "MPPT": {"$nin": ["", None, "0", 0]},
                "Plant": {"$nin": ["", None, "0", 0]},
                "Day": {
                    "$gte": START_DATE,
                    "$lt": END_DATE
                },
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
                "i": {"$first": "$i"},
                "u": {"$first": "$u"}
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
                        "i": "$i",
                        "u": "$u"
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
                        "mppts": "$mppts"
                    }
                },
            }
        },
        
        # Radiation Lookup
        {
            "$lookup": {
                "from": "HR_PL_PRD",
                "let": {
                    "plantName": "$_id.Plant",
                    "hourStr": {
                        "$concat": [
                            {"$substr": ["$_id.Day_Hour", 0, 11]},
                            {
                                "$cond": {
                                    "if": {
                                        "$lt": [
                                            {
                                                "$strLenCP": {
                                                    "$arrayElemAt": [
                                                        {"$split": ["$_id.Day_Hour", " "]},
                                                        1,
                                                    ]
                                                }
                                            },
                                            2,
                                        ]
                                    },
                                    "then": {
                                        "$concat": [
                                            "0",
                                            {"$arrayElemAt": [{"$split": ["$_id.Day_Hour", " "]}, 1]},
                                        ]
                                    },
                                    "else": {
                                        "$arrayElemAt": [{"$split": ["$_id.Day_Hour", " "]}, 1]
                                    },
                                }
                            },
                            ":00:00",
                        ]
                    },
                },
                "pipeline": [
                    {
                        "$match": {
                            "$expr": {
                                "$and": [
                                    {"$eq": ["$Plant", "$$plantName"]},
                                    {"$eq": ["$timestamp", "$$hourStr"]},
                                ]
                            }
                        }
                    },
                    {"$project": {"_id": 0, "radiation_intensity": "$dataItemMap.radiation_intensity"}},
                ],
                "as": "radiation_data",
            }
        },
        
        # 1. External Production Meter Lookup
        {
            "$lookup": {
                "from": "FM_OD_PRD",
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
                "from": "FM_OD_PRD",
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
                "from": "FM_OD_PRD",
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
                "radiation_intensity": {"$ifNull": [{"$first": "$radiation_data.radiation_intensity"}, 0]},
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

    # ------------------ Run Aggregation ------------------ #
    logger.info("Running aggregation pipeline...")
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

        # Add capacities from mapping AND merge general_tags data
        for inverter in sns:
            sn = str(inverter.get("snid", "")).strip().lower()
            timestamp = doc.get("timestamp")
            mppts = inverter.get("mppts", [])
            inverter_capacity = 0

            # ⚡ Merge General Tags data from pre-fetched dict (O(1) lookup)
            lookup_key = (sn, timestamp)
            if lookup_key in general_tags_dict:
                general_tags_data = general_tags_dict[lookup_key]
                inverter.update(general_tags_data)

            for mppt in mppts:
                mppt_id = str(mppt["mpptId"]).strip().lower()
                pvs = mppt.get("pvs", [])
                mppt_capacity = 0

                for pv in pvs:
                    pv_id = str(pv["pvId"]).strip().lower()
                    pv_capacity = 0

                    mppt_map = mapping_dict.get(sn, {}).get(plant_lower, {}).get(mppt_id, {})
                    if isinstance(mppt_map, dict) and "pv_dict" in mppt_map:
                        # O(1) dictionary lookup instead of O(n) list search
                        pv_capacity = mppt_map["pv_dict"].get(pv_id, 0)

                    pv_capacity_kw = pv_capacity / 1000
                    pv["pv_Capacity"] = pv_capacity_kw
                    mppt_capacity += pv_capacity_kw

                mppt["mppt_Capacity"] = mppt_capacity
                inverter_capacity += mppt_capacity

            inverter["Inverter_capacity"] = inverter_capacity

        # Get Plant capacity from cache (instead of querying database)
        doc["Plant_capacity"] = plant_capacity_cache.get(plant_lower, 0.0)

        doc["sns"] = sns
        doc["Plant"] = plant_original

        # Parse timestamp
        try:
            ts = datetime.strptime(doc["timestamp"], "%Y-%m-%d %H:%M:%S")
            doc["timestamp"] = ts.replace(tzinfo=timezone.utc)
        except Exception as e:
            logger.warning(f"⚠️ Failed to parse timestamp {doc.get('timestamp')}: {e}")
            continue

        # ✨ CALCULATE KPIs IN MEMORY ✨
        doc = calculate_kpis_in_memory(doc)

        # Remove _id if exists (can't update _id)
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


# ------------------ Run for All Plants ------------------ #
def migrate_all():
    all_dbs = client.list_database_names()
    # custom_array_of_dbs = ['shams_Hyundai_Nishat_Motor_Plant', 'shams_MDLZCONFY', 'shams_MDLZTANG', 'shams_Maxim_Agri_Pvt_Ltd', 'shams_Metro_DHA', 'shams_Metro_Multan', 'shams_Metro_Store_Ravi', 'shams_Office_Complex_Packages', 'shams_Packages_Mall', 'shams_Sanofi_Aventis_Pakistan_limited', 'shams_Shifa_International_Hospital_ISB', 'shams_Tripack_Shell_roof', 'shams_Tripack_Solar_Ground_Mount', 'shams_Tripack_Solar_PEB_Shed_1', 'shams_Tripack_Solar_warehouse_Mount', 'shams_United_Autos_near_Lahore', 'shams_all']
    # custom_array_of_dbs = ['shams_Tripack_Shell_roof', 'shams_Tripack_Solar_Ground_Mount', 'shams_Tripack_Solar_PEB_Shed_1', 'shams_Tripack_Solar_warehouse_Mount', 'shams_United_Autos_near_Lahore']
    # custom_array_of_dbs = ['shams_Hyundai_Nishat_Motor_Plant', 'shams_MDLZCONFY', 'shams_MDLZTANG', 'shams_Maxim_Agri_Pvt_Ltd', 'shams_Metro_DHA', 'shams_Metro_Multan', 'shams_Metro_Store_Ravi', 'shams_Packages_Mall', 'shams_Sanofi_Aventis_Pakistan_limited', 'shams_Shifa_International_Hospital_ISB', 'shams_Tripack_Shell_roof', 'shams_Tripack_Solar_Ground_Mount', 'shams_Tripack_Solar_PEB_Shed_1', 'shams_Tripack_Solar_warehouse_Mount', 'shams_United_Autos_near_Lahore']
    plant_dbs = [
        db for db in all_dbs    
        if db.startswith("shams_") 
        and db not in {"shams_admin", "admin", "config", "local"}
    ]

    logger.info(f"Found {len(plant_dbs)} plant DBs: {plant_dbs}")

    # Load mapping ONCE for all databases
    logger.info("📥 Loading mapping data...")
    mapping_dict = load_mapping()

    for db_name in plant_dbs:
        migrate_db(db_name, mapping_dict)


if __name__ == "__main__":
    logger.info("Starting FM aggregation + KPI calculations...")
    migrate_all()
    logger.info("✅ All plants completed successfully!")