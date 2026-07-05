# -*- coding: utf-8 -*-
"""
Optimized script to map radiation intensity from plant-level to string-level collection.

Features:
- Date-specific processing with configurable TARGET_DATE
- Upsert operations to prevent duplicates and update existing records
- Vectorized Pandas operations for performance
- Batch processing with configurable batch size
- Progress bars using tqdm for visibility
- ANSI highlight for plant names
"""

import pandas as pd
from pymongo import MongoClient, ReplaceOne
import argparse
from tqdm import tqdm
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

# ANSI codes
HIGHLIGHT = "\033[47;30m"
RESET = "\033[0m"

def create_id(row):
    """Composite _id for uniqueness"""
    return {
        "Province": row.get("Province", 0),
        "Latitude": row.get("Latitude", 0),
        "Longitude": row.get("Longitude", 0),
        "Plant Capacity": row.get("Plant Capacity", 0),
        "Plant": row.get("Plant", 0),
        "sn": row.get("sn", ""),
        "MPPT": row.get("MPPT", 0),
        "Strings": row.get("Strings", ""),
        "Watt/String": row.get("Watt/String", 0),
        "Day_Hour": row.get("Day_Hour", "")
    }

def map_intensity_for_plant(client, db_name, plant_name, target_collection="HR_IL_PRD_IN",
                            batch_size=1000, target_date=None):
    """
    Map radiation intensity for one plant database for a specific date.
    Uses upsert to update existing records or insert new ones.
    """
    try:
        db = client[db_name]
        col_string = db["HR_IL_PRD"]
        col_plant = db["HR_PL_PRD"]
        col_target = db[target_collection]

        print(f"⚙️  Processing {HIGHLIGHT}{plant_name}{RESET} for date: {target_date}")

        # --- String-level data for target date ---
        string_query = {"Day_Hour": {"$regex": f"^{target_date} "}}
        
        total_string = col_string.count_documents(string_query)
        if total_string == 0:
            print(f"  ⚠️ No string data in {HIGHLIGHT}{plant_name}{RESET} for {target_date}. Skipping.")
            return

        string_docs = []
        print(f"  📥 Loading {total_string} string-level records...")
        for i in tqdm(range(0, total_string, batch_size), desc="  String Data"):
            batch = list(col_string.find(string_query, {"_id": 0}).skip(i).limit(batch_size))
            string_docs.extend(batch)
        
        df_string = pd.DataFrame(string_docs)
        df_string["Day_Hour"] = df_string["Day_Hour"].astype(str)

        # --- Plant-level data for target date ---
        unique_day_hours = df_string["Day_Hour"].unique()
        plant_query = {}
        if len(unique_day_hours) > 0:
            min_ts = f"{target_date} 00:00:00"
            max_ts = f"{target_date} 23:59:59"
            plant_query = {"timestamp": {"$gte": min_ts, "$lte": max_ts}}

        total_plant = col_plant.count_documents(plant_query)
        if total_plant == 0:
            print(f"  ⚠️ No plant-level data in {HIGHLIGHT}{plant_name}{RESET} for {target_date}. Using null radiation_intensity.")
            df_plant = pd.DataFrame(columns=["Day_Hour", "radiation_intensity"])
        else:
            plant_docs = []
            print(f"  📥 Loading {total_plant} plant-level records...")
            for i in tqdm(range(0, total_plant, batch_size), desc="  Plant Data"):
                batch = list(col_plant.find(
                    plant_query,
                    {"_id": 0, "timestamp": 1, "dataItemMap.radiation_intensity": 1}
                ).skip(i).limit(batch_size))
                plant_docs.extend(batch)

            df_plant = pd.json_normalize(plant_docs)
            if 'dataItemMap.radiation_intensity' in df_plant.columns:
                df_plant = df_plant.rename(columns={'dataItemMap.radiation_intensity': 'radiation_intensity'})
            else:
                df_plant['radiation_intensity'] = None

            # Parse timestamps and align with Day_Hour
            dt_plant = pd.to_datetime(df_plant["timestamp"], errors='coerce')
            df_plant["Day_Hour"] = dt_plant.dt.strftime("%Y-%m-%d %H")

        # --- Merge ---
        print(f"  🔄 Merging data for {HIGHLIGHT}{plant_name}{RESET}...")
        df_merged = df_string.merge(df_plant[["Day_Hour", "radiation_intensity"]], on="Day_Hour", how="left")

        # --- ID creation ---
        print(f"  🛠️ Creating _id fields for {HIGHLIGHT}{plant_name}{RESET}...")
        df_merged['_id'] = list(tqdm(df_merged.apply(create_id, axis=1), total=len(df_merged), desc="  ID Creation"))

        # --- Upsert with batch processing ---
        docs_to_upsert = df_merged.to_dict('records')
        if docs_to_upsert:
            print(f"  📤 Upserting {len(docs_to_upsert)} docs for {HIGHLIGHT}{plant_name}{RESET}...")
            
            total_inserted = 0
            total_updated = 0
            batch_num = 0
            
            for i in tqdm(range(0, len(docs_to_upsert), batch_size), desc="  Upserting"):
                batch = docs_to_upsert[i:i + batch_size]
                operations = []
                
                for doc in batch:
                    filter_query = {"_id": doc["_id"]}
                    operations.append(ReplaceOne(filter_query, doc, upsert=True))
                
                # Execute bulk write
                bulk_result = col_target.bulk_write(operations, ordered=False)
                total_inserted += bulk_result.upserted_count
                total_updated += bulk_result.modified_count
                batch_num += 1
            
            print(f"✅ {HIGHLIGHT}{plant_name}{RESET}: {total_inserted} inserted, {total_updated} updated ({len(docs_to_upsert)} total)\n")
        else:
            print(f"  ⚠️ No data to upsert for {HIGHLIGHT}{plant_name}{RESET}\n")

    except Exception as e:
        print(f"  ❌ Error processing {HIGHLIGHT}{plant_name}{RESET} ({db_name}): {str(e)}\n")


def main():
    parser = argparse.ArgumentParser(description="Map radiation intensity for solar plants.")
    parser.add_argument("--plants", nargs='+', help="List of plant names.")
    parser.add_argument("--all", action="store_true", help="Process all 'shams_' databases.")
    parser.add_argument("--connection", default="mongodb://localhost:27017/", help="MongoDB URI.")
    parser.add_argument("--batch_size", type=int, default=1000, help="Batch size.")
    parser.add_argument("--date", type=str, help="Target date to process (YYYY-MM-DD). If not provided, processes yesterday.")
    args = parser.parse_args()

    # Calculate target date
    if args.date:
        target_date = args.date
    else:
       pakistan_tz = ZoneInfo("Asia/Karachi")
       now_pkt = datetime.now(pakistan_tz)
       target_date = (now_pkt - timedelta(days=1)).strftime("%Y-%m-%d")
    
    
    print(f"🗓️  Processing data for: {target_date}\n")

    client = MongoClient(args.connection)

    # Default to processing all plants if no specific plants provided
    if args.plants:
        plant_names = args.plants
    else:
        # Process all plants by default (no --all flag needed)
        plant_dbs = [db for db in client.list_database_names() if db.startswith("shams_") and db != "shams_admin"]
        plant_names = [db.replace("shams_", "").replace("_", " ") for db in plant_dbs]
        print(f"📋 Processing {len(plant_names)} plants: {', '.join([f'{HIGHLIGHT}{p}{RESET}' for p in plant_names])}\n")

    for plant in plant_names:
        db_name = f"shams_{plant.replace(' ', '_')}"
        map_intensity_for_plant(
            client,
            db_name,
            plant,
            batch_size=args.batch_size,
            target_date=target_date
        )

    print("🏁 All plants processed.")

if __name__ == "__main__":
    main()
