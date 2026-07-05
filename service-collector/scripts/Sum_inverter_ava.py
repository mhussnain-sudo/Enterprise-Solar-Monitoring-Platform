from pymongo import MongoClient, UpdateOne
from pymongo.errors import BulkWriteError
from datetime import datetime, timedelta
import logging


# ------------------ Logging ------------------ #
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# ------------------ MongoDB Connection ------------------ #
client = MongoClient("mongodb://localhost:27017/")

# Mapping + Target Migration DB
mapping_collection = client["shams_admin"]["mapping"]
migration = client["shams_admin"]["ALL_HR_ILMP_PRD_AVAIL"]

# Load Mapping 
def load_mapping():
    """Load mapping collection into nested dict."""
    mapping_dict = {}
    cursor = mapping_collection.find({})
    for doc in cursor:
        sn = str(doc.get("sn", "")).strip()
        plant = str(doc.get("Plant", "")).strip().lower()
        mppt = str(doc.get("MPPT", "")).strip()
        watt_str = str(doc.get("Watt/String", "0")).replace(",", "").strip()
        

        try:
            watt_value = float(watt_str)
        except:
            watt_value = 0

        mapping_dict.setdefault(sn, {}).setdefault(plant, {}).setdefault(mppt, 0)
        mapping_dict[sn][plant][mppt] += watt_value
        mapping_dict[sn][plant].setdefault("__total__", 0)
        mapping_dict[sn][plant]["__total__"] += watt_value

    logger.info(f"Loaded mapping for {len(mapping_dict)} SNs")
    return mapping_dict


# ------------------ Migrate One Plant DB ------------------ #
def migrate_db(db_name, batch_size=5000):
    logger.info(f"Processing DB: {db_name}")
    raw_collection = client[db_name]["HR_IL_PRD"]

    mapping_dict = load_mapping()
    
    three_days_ago = (datetime.now() - timedelta(days=2)).strftime("%Y-%m-%d")
    logger.info(f"Processing only records newer than {three_days_ago}")


    pipeline = [
        # only last 7 days 
        {
            "$match": {
                "MPPT": {"$nin": ["", 0, None]},
                "Day_Hour": {"$gte": three_days_ago},
            }
        },
        {
            "$group": {
                "_id": {"sn": "$sn", "day_hour": "$Day_Hour", "MPPT": "$MPPT"},
                "mppt_power_sum": {"$sum": "$P_abd"},
            }
        },
        {
            "$group": {
                "_id": {"sn": "$_id.sn", "day_hour": "$_id.day_hour"},
                "InverterPower": {"$sum": "$mppt_power_sum"},
                "mppts": {
                    "$push": {
                        "mpptId": "$_id.MPPT",
                        "mppt_Power": "$mppt_power_sum",
                    }
                },
            }
        },
        # Radiation lookup
        {
            "$lookup": {
                "from": "HR_PL_PRD",
                "let": {"ts": {"$concat": ["$_id.day_hour", ':00:00']}},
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
                            "Plant": 1,
                        }
                    },
                    {"$limit": 1},
                ],
                "as": "radiation_data",
            }
        },
        {
            "$addFields": {
                "radiation_intensity": {
                    "$ifNull": [{"$first": "$radiation_data.radiation_intensity"}, 0]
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
                "sn": "$_id.sn",
            }
        },
        {"$unset": ["_id", "radiation_data"]},
    ]

    logger.info("Running aggregation pipeline...")
    cursor = raw_collection.aggregate(pipeline, allowDiskUse=True, batchSize=batch_size)

    ops = []
    total = 0
    for doc in cursor:
        sn = str(doc.get("sn")).strip()
        plant = str(doc.get("Plant", "")).strip().lower()

        mppts = doc.get("mppts", [])
        mppts.sort(key=lambda x: int("".join(filter(str.isdigit, str(x["mpptId"]))) or 0))

        # Attach capacities
        inverter_capacity = 0
        for m in mppts:
            mppt_id = str(m["mpptId"]).strip()
            mppt_capacity = mapping_dict.get(sn, {}).get(plant, {}).get(mppt_id, 0)
            m["mppt_Capacity"] = mppt_capacity
            inverter_capacity += mppt_capacity

        doc["mppts"] = mppts
        doc["InverterCapacity"] = mapping_dict.get(sn, {}).get(plant, {}).get(
            "__total__", inverter_capacity
        )

        ops.append(
            UpdateOne(
                {"sn": doc["sn"], "timestamp": doc["timestamp"], "Plant": doc["Plant"]},
                {"$set": doc},
                upsert=True,
            )
        )

        if len(ops) >= batch_size:
            migration.bulk_write(ops, ordered=False)
            total += len(ops)
            logger.info(f"Bulk wrote {len(ops)} docs (Total {total})")
            ops = []

    if ops:
        migration.bulk_write(ops, ordered=False)
        total += len(ops)
        logger.info(f"Final bulk wrote {len(ops)} docs (Total {total})")

    logger.info(f"✅ Finished {db_name}. Total processed: {total}")


# ------------------ Main: Run for all plants ------------------ #
def migrate_all():
    all_dbs = client.list_database_names()
    plant_dbs = [
        db
        for db in all_dbs
        if db.startswith("shams_")
        and db not in {"shams_admin", "admin", "config", "local"}
    ]

    logger.info(f"Found {len(plant_dbs)} plant DBs: {plant_dbs}")

    for db_name in plant_dbs:
        migrate_db(db_name)


if __name__ == "__main__":
    migrate_all()
