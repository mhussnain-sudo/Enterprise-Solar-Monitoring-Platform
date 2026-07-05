import pandas as pd
from pymongo import MongoClient
from datetime import datetime
import logging
from functools import lru_cache

logging.basicConfig(level=logging.INFO)

# ---------------------------------------------------------
# Mongo Client (Connection Pooling)
# ---------------------------------------------------------
@lru_cache(maxsize=1)
def get_mongo_client(connection_string):
    return MongoClient(
        connection_string,
        maxPoolSize=20,
        minPoolSize=5,
        serverSelectionTimeoutMS=5000
    )

# ---------------------------------------------------------
# Helpers
# ---------------------------------------------------------
def get_plant_name_variations(plant_name):
    """
    Generate all possible variations of a plant name for MongoDB queries.
    Handles: underscores, spaces, dashes, and trailing spaces.
    Matches the sanitization logic: re.sub(r"\\s*-\\s*", "_", plant.strip()).replace(" ", "_")
    
    Examples:
    - 'Metro_Store_Ravi' → ['Metro_Store_Ravi', 'Metro Store Ravi', 'Metro Store - Ravi']
    - 'Office_Complex_Packages' → ['Office_Complex_Packages', 'Office Complex Packages', 'Office Complex Packages ']
    """
    if not plant_name:
        return []
    
    import re
    variations = set()
    
    # Add original (stripped)
    original = plant_name.strip()
    variations.add(original)
    
    # Add version with spaces instead of underscores
    with_spaces = original.replace('_', ' ')
    variations.add(with_spaces)
    
    # Add version with underscores instead of spaces
    with_underscores = original.replace(' ', '_')
    variations.add(with_underscores)
    
    # Add sanitized version (matches app.py logic: dashes with spaces → underscores)
    sanitized = re.sub(r"\s*-\s*", "_", original).replace(" ", "_")
    variations.add(sanitized)
    
    # Add reverse sanitized: convert last underscore to dash with spaces
    # e.g., 'Metro_Store_Ravi' → 'Metro Store - Ravi'
    if '_' in original and original.count('_') >= 2:
        # Find the position that makes most sense for a dash
        # Usually it's before the last word
        parts = original.split('_')
        # Try: 'First Second - Last' format
        if len(parts) >= 2:
            dash_version = ' '.join(parts[:-1]) + ' - ' + parts[-1]
            variations.add(dash_version)
    
    # Add version with trailing space (common MongoDB storage issue)
    variations.add(with_spaces + ' ')
    
    return list(variations)




def flatten_json(data, parent_key='', sep='.'):
    """Flatten nested JSON/dict, handling lists and dicts."""
    items = {}
    for key, value in data.items():
        new_key = f"{parent_key}{sep}{key}" if parent_key else key
        if isinstance(value, dict):
            items.update(flatten_json(value, new_key, sep))
        elif isinstance(value, list):
            for i, item in enumerate(value):
                items.update(flatten_json({f"{new_key}[{i}]": item}, '', sep))
        else:
            items[new_key] = value
    return items

def build_timestamp_query(start_date, end_date, field, string_format=False):
    if not start_date or not end_date:
        return {}

    start_dt = datetime.strptime(start_date, '%Y-%m-%d')
    end_dt = datetime.strptime(end_date, '%Y-%m-%d').replace(hour=23, minute=59, second=59)

    if string_format:
        return {
            field: {
                '$gte': start_dt.strftime('%Y-%m-%d %H:%M:%S'),
                '$lte': end_dt.strftime('%Y-%m-%d %H:%M:%S')
            }
        }
    else:
        return {
            field: {
                '$gte': start_dt,
                '$lte': end_dt
            }
        }

def get_plant_names(connection_string):
    """Retrieve filtered list of plant names from shams_* DBs."""
    try:
        client = get_mongo_client(connection_string)
        return [
            db.replace('shams_', '')
            for db in client.list_database_names()
            if db.startswith('shams_') and db not in ('shams_admin', 'shams_','shams_Al_Maalik_Building','shams_Butt_Sb_home')
        ]
    except Exception as e:
        logging.error(f"Error retrieving plant names: {e}")
        return []

def resolve_db_list(connection_string, plant_name):
    if plant_name is None or (isinstance(plant_name, str) and plant_name.lower() == 'all'):
        return [f"shams_{p}" for p in get_plant_names(connection_string)]
    elif isinstance(plant_name, list):
        return [f"shams_{p}" for p in plant_name]
    return [f"shams_{plant_name}"]

# ---------------------------------------------------------
# Plant Level
# ---------------------------------------------------------
def fetch_plant_data(connection_string, plant_name=None, start_date=None, end_date=None):
    try:
        client = get_mongo_client(connection_string)
        query = build_timestamp_query(start_date, end_date, 'timestamp', string_format=True)

        dataframes = []
        db_list = resolve_db_list(connection_string, plant_name)
        collection_name = 'HR_PL_PRD'

        for db_name in db_list:
            db = client[db_name]
            if collection_name not in db.list_collection_names():
                logging.info(f"[SKIP] {db_name}.{collection_name} not found")
                continue

            docs = list(db[collection_name].find(query, {'_id': 0}))
            if not docs:
                logging.info(f"[SKIP] {db_name}.{collection_name} → no records")
                continue

            flattened = [
                flatten_json(doc) | {'Plant': db_name.replace('shams_', '')}
                for doc in docs
            ]
            dataframes.append(pd.DataFrame(flattened))

        return pd.concat(dataframes, ignore_index=True) if dataframes else pd.DataFrame()
    except Exception as e:
        logging.error(f"Error fetching plant data: {e}")
        return pd.DataFrame()

# ---------------------------------------------------------
# Inverter Level
# ---------------------------------------------------------
def fetch_inverter_data(connection_string, plant_name=None, inverter_sn=None, start_date=None, end_date=None):
    try:
        client = get_mongo_client(connection_string)
        query = build_timestamp_query(start_date, end_date, 'timestamp')

        db = client['shams_admin']
        collection_name = 'ALL_HR_ILMP_PRD_AVAIL'
        if collection_name not in db.list_collection_names():
            logging.warning(f"{collection_name} not found in shams_admin")
            return pd.DataFrame()

        if plant_name:
            query['Plant'] = {'$in': get_plant_name_variations(plant_name)}
        if inverter_sn and inverter_sn.lower() != 'all':
            query['sn'] = {'$in': [sn.strip() for sn in inverter_sn.split(',')]} if ',' in inverter_sn else inverter_sn

        docs = list(db[collection_name].find(query, {'_id': 0}))
        if not docs:
            logging.info("[SKIP] No inverter data found")
            return pd.DataFrame()

        return pd.DataFrame([flatten_json(doc) for doc in docs])
    except Exception as e:
        logging.error(f"Error fetching inverter data: {e}")
        return pd.DataFrame()

# ---------------------------------------------------------
# MPPT Level
# ---------------------------------------------------------
def fetch_mppt_data(connection_string, plant_name=None, inverter_sn=None, mppt_id=None, start_date=None, end_date=None):
    try:
        client = get_mongo_client(connection_string)
        query = build_timestamp_query(start_date, end_date, 'timestamp')

        db = client['shams_admin']
        collection_name = 'ALL_HR_ILMP_PRD_AVAIL'
        if collection_name not in db.list_collection_names():
            logging.warning(f"{collection_name} not found in shams_admin")
            return pd.DataFrame()

        if plant_name:
            query['Plant'] = {'$in': get_plant_name_variations(plant_name)}
        if inverter_sn and inverter_sn.lower() != 'all':
            query['sn'] = {'$in': inverter_sn.split(',')} if ',' in inverter_sn else inverter_sn
        if mppt_id and mppt_id.lower() != 'all':
            query['mppts.mpptId'] = {'$in': mppt_id.split(',')} if ',' in mppt_id else mppt_id

        pipeline = [
            {'$match': query},
            # Optimize: Project only necessary fields *before* unwinding to reduce memory usage
            {'$project': {
                'Plant': 1,
                'sn': 1,
                'timestamp': 1,
                'InverterCapacity': 1,
                'InverterPower': 1,
                'mppts': 1,
                'radiation_intensity': 1
            }},
            {'$unwind': '$mppts'},
            {'$project': {
                '_id': 0,
                'Plant': 1,
                'sn': 1,
                'timestamp': 1,
                'InverterCapacity': 1,
                'InverterPower': 1,
                'mpptId': '$mppts.mpptId',
                'mppt_Power': '$mppts.mppt_Power',
                'mppt_Capacity': '$mppts.mppt_Capacity',
                'radiation_intensity': 1
            }}
        ]

        docs = list(db[collection_name].aggregate(pipeline, allowDiskUse=True))
        return pd.DataFrame(docs) if docs else pd.DataFrame()
    except Exception as e:
        logging.error(f"Error fetching MPPT data: {e}")
        return pd.DataFrame()

# ---------------------------------------------------------
# String Level
# ---------------------------------------------------------
def fetch_string_data(connection_string, plant_name=None, inverter_sn=None, mppt_id=None, string_id=None, start_date=None, end_date=None):
    try:
        client = get_mongo_client(connection_string)
        query = build_timestamp_query(start_date, end_date, 'Day_Hour', string_format=True)

        db_list = resolve_db_list(connection_string, plant_name)
        collection_name = 'HR_IL_PRD_IN'
        
        # Helper function for parallel execution
        def fetch_single_db(db_name):
            try:
                # Create a new client instance or use the pooled one safely
                # Note: PyMongo is thread-safe, so sharing client is fine
                db = client[db_name]
                if collection_name not in db.list_collection_names():
                    return pd.DataFrame()

                q = query.copy()
                if inverter_sn and inverter_sn.lower() != 'all':
                    q['sn'] = {'$in': inverter_sn.split(',')} if ',' in inverter_sn else inverter_sn
                if mppt_id and mppt_id.lower() != 'all':
                    q['MPPT'] = {'$in': mppt_id.split(',')} if ',' in mppt_id else mppt_id
                if string_id and string_id.lower() != 'all':
                    q['Strings'] = {'$in': string_id.split(',')} if ',' in string_id else string_id

                docs = list(db[collection_name].find(q, {'_id': 0}))
                if not docs:
                    return pd.DataFrame()

                df = pd.DataFrame(docs)
                df['Plant'] = db_name.replace('shams_', '')
                return df
            except Exception as e:
                logging.error(f"Error fetching string data from {db_name}: {e}")
                return pd.DataFrame()

        # Execute in parallel
        from concurrent.futures import ThreadPoolExecutor, as_completed
        dataframes = []
        # Limit workers to avoid overwhelming the DB
        with ThreadPoolExecutor(max_workers=10) as executor:
            future_to_db = {executor.submit(fetch_single_db, db): db for db in db_list}
            for future in as_completed(future_to_db):
                try:
                    df = future.result()
                    if not df.empty:
                        dataframes.append(df)
                except Exception as exc:
                    logging.error(f"Db generated an exception: {exc}")

        return pd.concat(dataframes, ignore_index=True) if dataframes else pd.DataFrame()
    except Exception as e:
        logging.error(f"Error fetching string data: {e}")
        return pd.DataFrame()

# ---------------------------------------------------------
# CLI
# ---------------------------------------------------------
if __name__ == '__main__':
    import argparse

    parser = argparse.ArgumentParser(description="Fetch MongoDB data by level.")
    parser.add_argument('--level', required=True, choices=['plant', 'inverter', 'mppt', 'string'])
    parser.add_argument('--plant_name', default='all')
    parser.add_argument('--inverter_sn', default='all')
    parser.add_argument('--mppt_id', default='all')
    parser.add_argument('--string_id', default='all')
    parser.add_argument('--start_date')
    parser.add_argument('--end_date')
    parser.add_argument('--connection_string', default='mongodb://localhost:27023/')
    args = parser.parse_args()

    if args.level == 'plant':
        df = fetch_plant_data(args.connection_string, args.plant_name, args.start_date, args.end_date)
    elif args.level == 'inverter':
        df = fetch_inverter_data(args.connection_string, args.plant_name, args.inverter_sn, args.start_date, args.end_date)
    elif args.level == 'mppt':
        df = fetch_mppt_data(args.connection_string, args.plant_name, args.inverter_sn, args.mppt_id, args.start_date, args.end_date)
    elif args.level == 'string':
        df = fetch_string_data(args.connection_string, args.plant_name, args.inverter_sn, args.mppt_id, args.string_id, args.start_date, args.end_date)

    print(df.head() if not df.empty else "No data fetched.")
