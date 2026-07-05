"""
Dynamic Script to DELETE ALL RECORDS from Multiple Collections
This will completely empty specified collections across all databases

INSTRUCTIONS:
1. Update MONGO_URI with your connection string
2. Add/remove collections in TARGET_COLLECTIONS list
3. Run in DRY_RUN mode first (DRY_RUN = True)
4. Review output carefully
5. Set DRY_RUN = False to actually delete
"""

from pymongo import MongoClient
from urllib.parse import quote_plus
import sys
import time

# ========================
# CONFIGURATION
# ========================
MONGO_URI = "mongodb://localhost:27017/"

# 📋 Target collections to COMPLETELY EMPTY
# Add or remove collections from this list as needed
TARGET_COLLECTIONS = [
    "FM_AL_LIVE_ANALYSIS",
    "FM_IL_PRD_Real",  
    "FM_OD_PRD_Real",
    "FM_ILOD_REALTIME",      
]

# SAFETY MODE: Set to False only after reviewing dry run
DRY_RUN = False

# ========================
# DISPLAY CONFIGURATION
# ========================
print("=" * 80)
print("⚠️  DELETE ALL RECORDS - MULTIPLE COLLECTIONS")
print("=" * 80)
print(f"Target Collections ({len(TARGET_COLLECTIONS)}):")
for idx, coll in enumerate(TARGET_COLLECTIONS, 1):
    print(f"  {idx}. {coll}")
print(f"Action: DELETE ALL DOCUMENTS (no filters applied)")
print(f"DRY RUN MODE: {'✓ ENABLED (Safe - No deletion)' if DRY_RUN else '✗ DISABLED (WILL DELETE EVERYTHING!)'}")
print("=" * 80)

if not DRY_RUN:
    print("\n" + "🔴" * 40)
    print("⚠️  CRITICAL WARNING: DRY_RUN is OFF!")
    print("🔴" * 40)
    print(f"This will PERMANENTLY DELETE ALL RECORDS from {len(TARGET_COLLECTIONS)} collection(s):")
    for coll in TARGET_COLLECTIONS:
        print(f"  • {coll}")
    print("in ALL shams_ databases!")
    print("This action CANNOT be undone!")
    print("⚡ Proceeding with deletion in 3 seconds...")
    time.sleep(3)
    print()

# ========================
# CONNECT TO MONGODB
# ========================
print("Connecting to MongoDB...")
try:
    client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=10000)
    client.server_info()  # Test connection
    print("✅ Connected to MongoDB successfully\n")
except Exception as e:
    print(f"❌ Failed to connect to MongoDB:")
    print(f"   Error: {e}")
    print("\n💡 Check:")
    print("   1. MongoDB is running")
    print("   2. Connection string is correct")
    print("   3. Credentials are valid")
    sys.exit(1)

# ========================
# GET ALL DATABASES
# ========================
try:
    all_dbs = client.list_database_names()
    shams_dbs = [db for db in all_dbs if db.startswith("shams_") and db != "shams_admin"]
    
    if not shams_dbs:
        print("⚠️  No shams_ databases found!")
        sys.exit(0)
    
    print(f"📊 Found {len(shams_dbs)} shams_ databases\n")
    
except Exception as e:
    print(f"❌ Error listing databases: {e}")
    sys.exit(1)

# ========================
# DELETION LOGIC
# ========================
total_documents_deleted = 0
collection_stats = {coll: {"found": 0, "deleted": 0, "dbs_with": 0} for coll in TARGET_COLLECTIONS}

for db_index, db_name in enumerate(shams_dbs, 1):
    print(f"[{db_index}/{len(shams_dbs)}] {db_name}")
    print("=" * 70)
    
    try:
        db = client[db_name]
        db_collections = db.list_collection_names()
        
        # Process each target collection
        for coll_name in TARGET_COLLECTIONS:
            print(f"\n  📁 Collection: {coll_name}")
            print("  " + "-" * 66)
            
            # Check if collection exists
            if coll_name not in db_collections:
                print(f"    ⚠️  Not found - skipping")
                continue
            
            collection_stats[coll_name]["dbs_with"] += 1
            collection = db[coll_name]
            
            # Count ALL documents (no filter = everything)
            total_count = collection.count_documents({})
            collection_stats[coll_name]["found"] += total_count
            
            if total_count == 0:
                print(f"    ✓ Already empty (0 documents)")
                continue
            
            print(f"    📊 Found: {total_count:,} documents")
            
            # Show a few sample documents
            samples = list(collection.find({}).limit(2))
            if samples:
                print(f"    📋 Sample:")
                for i, sample in enumerate(samples, 1):
                    timestamp = sample.get("timestamp", sample.get("collectTime", "N/A"))
                    plant = sample.get("Plant", "N/A")
                    print(f"       {i}. Plant: {plant} | Time: {timestamp}")
            
            # Perform deletion
            if not DRY_RUN:
                try:
                    result = collection.delete_many({})
                    deleted_count = result.deleted_count
                    collection_stats[coll_name]["deleted"] += deleted_count
                    total_documents_deleted += deleted_count
                    print(f"    ✅ DELETED {deleted_count:,} documents")
                    
                    # Verify deletion
                    remaining = collection.count_documents({})
                    if remaining == 0:
                        print(f"    ✓ Collection successfully emptied")
                    else:
                        print(f"    ⚠️  Warning: {remaining} documents still remain")
                    
                except Exception as e:
                    print(f"    ❌ Error deleting: {e}")
            else:
                print(f"    [DRY RUN] Would delete ALL {total_count:,} documents")
        
        print()
    
    except Exception as e:
        print(f"  ❌ Error processing database: {e}\n")
        continue

# ========================
# SUMMARY
# ========================
print("=" * 80)
print("SUMMARY")
print("=" * 80)
print(f"Total databases checked: {len(shams_dbs)}")
print(f"\nPer-Collection Statistics:")
print("-" * 80)

for coll_name in TARGET_COLLECTIONS:
    stats = collection_stats[coll_name]
    print(f"\n📁 {coll_name}:")
    print(f"   Databases with collection: {stats['dbs_with']}")
    print(f"   Total documents found: {stats['found']:,}")
    if not DRY_RUN:
        print(f"   Total documents deleted: {stats['deleted']:,}")

if DRY_RUN:
    print(f"\n✓ DRY RUN MODE: No documents were deleted")
    print(f"⚠️  To actually delete, set DRY_RUN = False and run again")
else:
    print(f"\n🗑️  TOTAL DOCUMENTS DELETED: {total_documents_deleted:,}")
    print(f"✅ Deletion completed successfully!")
    print(f"\n💡 All specified collections have been emptied")

print("=" * 80)

client.close()
print("\n✓ MongoDB connection closed")
print("\n✅ Script completed")