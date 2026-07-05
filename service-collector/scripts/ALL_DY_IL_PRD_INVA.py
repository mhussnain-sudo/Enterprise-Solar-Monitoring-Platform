# === Config ===
from pymongo import MongoClient, UpdateOne
from pymongo.errors import BulkWriteError
from datetime import datetime, date

MONGO_URI = "mongodb://localhost:27017/"   # <- change if needed
ADMIN_DB = "shams_admin"
ADMIN_COLL = "ALL_DY_IL_PL_PRD_INVA"

# Databases to include: those starting with 'shams_' but not the admin db itself
INCLUDE_PREFIX = "shams_"
EXCLUDE_DBS = {ADMIN_DB}

# === Connect ===
client = MongoClient(MONGO_URI)
admin_coll = client[ADMIN_DB][ADMIN_COLL]

# Helpful: create an index for upsert uniqueness in the target
# (If duplicates already exist, this will error—clean once if needed, then re-run.)
admin_coll.create_index(
    [("source_db", 1), ("Plant", 1), ("sn", 1), ("Day", 1)],
    unique=True,
    name="uniq_src_plant_sn_day"
)

def build_pipeline():
    """
    Server-side aggregation with normalization:
    - Normalize Day -> 'YYYY-MM-DD', trim Plant/sn
    - Sum values per (Plant, sn, Day)
    - Lookup radiation_intensity by normalized (Plant, Day)
    """
    return [
        # --- Normalize & convert early ---
        {
            "$addFields": {
                "WattStringNum": {
                    "$convert": {"input": "$Watt/String", "to": "double", "onError": 0.0, "onNull": 0.0}
                },
                "P_abd_num": {
                    "$convert": {"input": "$P_abd", "to": "double", "onError": 0.0, "onNull": 0.0}
                },
                "DayNorm": {
                    "$dateToString": {
                        "format": "%Y-%m-%d",
                        "date": { "$toDate": "$Day" }  # handles BSON Date or parseable string
                    }
                },
                "PlantNorm": { "$trim": { "input": { "$toString": "$Plant" } } },
                "snNorm":    { "$trim": { "input": { "$toString": "$sn" } } },
            }
        },
        {
            "$group": {
                "_id": {
                    "sn":    "$snNorm",
                    "Day":   "$DayNorm",
                    "Plant": "$PlantNorm"
                },
                "total_watt_string": {"$sum": "$WattStringNum"},
                "total_P_abd":       {"$sum": "$P_abd_num"}
            }
        },
        # Lookup using normalized keys from DY_PL_PRD
        {
            "$lookup": {
                "from": "DY_PL_PRD",
                "let": {"plant": "$_id.Plant", "day": "$_id.Day"},
                "pipeline": [
                    {
                        "$addFields": {
                            "DayNorm": {
                                "$dateToString": {
                                    "format": "%Y-%m-%d",
                                    "date": { "$toDate": "$timestamp" }
                                }
                            },
                            "PlantNorm": { "$trim": { "input": { "$toString": "$Plant" } } }
                        }
                    },
                    {
                        "$match": {
                            "$expr": {
                                "$and": [
                                    {"$eq": ["$PlantNorm", "$$plant"]},
                                    {"$eq": ["$DayNorm",   "$$day"]}
                                ]
                            }
                        }
                    },
                    {"$project": {"_id": 0, "radiation_intensity": "$dataItemMap.radiation_intensity"}}
                ],
                "as": "pl"
            }
        },
        {
            "$addFields": {
                "radiation_intensity": {
                    "$ifNull": [{"$arrayElemAt": ["$pl.radiation_intensity", 0]}, None]
                }
            }
        },
        # Store normalized keys as final fields
        {
            "$project": {
                "_id": 0,
                "Plant": "$_id.Plant",
                "sn": "$_id.sn",
                "Day": "$_id.Day",
                "total_watt_string": 1,
                "total_P_abd": 1,
                "radiation_intensity": 1
            }
        }
    ]

def process_one_db(db_name: str):
    """
    Aggregate one shams_* database and upsert into shams_admin.ALL_DY_IL_PL_PRD_INVA.
    Returns (inserted_count, updated_count).
    """
    db = client[db_name]

    # Skip if required collections are missing
    if "DY_IL_PRD" not in db.list_collection_names() or "DY_PL_PRD" not in db.list_collection_names():
        print(f"[SKIP] {db_name}: missing DY_IL_PRD or DY_PL_PRD")
        return (0, 0)

    pipeline = build_pipeline()
    cursor = db["DY_IL_PRD"].aggregate(pipeline, allowDiskUse=True)

    bulk_ops = []
    inserted_total = 0
    updated_total = 0

    for doc in cursor:
        doc["source_db"] = db_name  # keep provenance

        # --- Defensive normalization (belt & braces) ---
        # Day -> 'YYYY-MM-DD'
        d = doc.get("Day")
        if isinstance(d, (datetime, date)):
            doc["Day"] = d.strftime("%Y-%m-%d")
        else:
            try:
                # strips trailing 'Z' if present and parses
                doc["Day"] = datetime.fromisoformat(str(d).replace("Z", "")).strftime("%Y-%m-%d")
            except Exception:
                # leave as-is if already normalized
                pass

        # Trim Plant/sn
        if "Plant" in doc and isinstance(doc["Plant"], str):
            doc["Plant"] = doc["Plant"].strip()
        if "sn" in doc and isinstance(doc["sn"], str):
            doc["sn"] = doc["sn"].strip()

        bulk_ops.append(
            UpdateOne(
                {"source_db": db_name, "Plant": doc["Plant"], "sn": doc["sn"], "Day": doc["Day"]},
                {"$set": doc},
                upsert=True
            )
        )

        # Periodic flush to avoid huge batches
        if len(bulk_ops) == 1000:
            try:
                result = admin_coll.bulk_write(bulk_ops, ordered=False)
                inserted_total += result.upserted_count
                updated_total += result.modified_count
            except BulkWriteError as e:
                print(f"[{db_name}] Bulk error (partial success):", e.details.get("writeErrors", [])[:3])
            bulk_ops = []

    if bulk_ops:
        try:
            result = admin_coll.bulk_write(bulk_ops, ordered=False)
            inserted_total += result.upserted_count
            updated_total += result.modified_count
        except BulkWriteError as e:
            print(f"[{db_name}] Bulk error (partial success):", e.details.get("writeErrors", [])[:3])

    # --- Print friendly messages ---
    if inserted_total == 0 and updated_total == 0:
        print(f"[INFO] {db_name}: No records inserted (nothing new).")
    elif inserted_total == 0 and updated_total > 0:
        print(f"[INFO] {db_name}: No new inserts, {updated_total} duplicates updated.")
    else:
        print(f"[OK] {db_name}: {inserted_total} new inserts, {updated_total} duplicates updated.")

    return (inserted_total, updated_total)

def main():
    db_names = [
        name for name in client.list_database_names()
        if name.startswith(INCLUDE_PREFIX) and name not in EXCLUDE_DBS
    ]

    total_inserts = 0
    total_updates = 0

    if not db_names:
        print("[WARN] No databases found matching pattern.")
        return

    for db_name in db_names:
        ins, upd = process_one_db(db_name)
        total_inserts += ins
        total_updates += upd

    # --- Final summary ---
    print("\n===== SUMMARY =====")
    if total_inserts == 0 and total_updates == 0:
        print("No records inserted or updated (nothing new across all DBs).")
    elif total_inserts == 0 and total_updates > 0:
        print(f"No new inserts across all DBs; {total_updates} duplicates updated.")
    else:
        print(f"{total_inserts} new inserts, {total_updates} duplicates updated across all DBs.")

if __name__ == "__main__":
    main()
