"""
EMI Document Cloner Module - SMART MATCHING WITH DEBUG LOGGING
---------------------------------------------------------------
Automatically matches plant names regardless of case/spacing differences.
Shows detailed debug information about why plants are skipped.
"""

import logging
import time
from datetime import datetime, timezone, timedelta
from datetime import datetime, timedelta
from pymongo import MongoClient, UpdateOne
import pytz
import re
# Get module logger (will use parent configuration)
logger = logging.getLogger(__name__)

# Pakistan timezone
PAKISTAN_TZ = pytz.timezone('Asia/Karachi')

# =============================
# EMI MAPPING CONFIGURATION
# =============================
EMI_MAPPING = {
    "Coca Cola Faisalabad": [
        "Brighto Chemicals Faisalabad",
        "Hyundai Nishat Motor Plant"
    ],
    "Packages Mall": [
        "Brighto Paints Lahore",
        "GCU Chemistry Block",
        "GCU Post Graduate Block",
        "Office Complex Packages",  
        "Bike Parking and IGI Building Packages Mall",
        "Metro Store Ravi",
        "Metro DHA"
    ],
    "MDLZCONFY": ["MDLZTANG"],
    "Tripack Shell Roof": [
        "Tripack Solar warehouse Mount",
        "Tripack Solar Ground Mount",
        "Tripack Solar PEB Shed 1"
    ],
    "Coca Cola Multan": ["Metro Multan"]
}


def normalize_for_comparison(name):
    """
    Normalize plant name for comparison (case-insensitive, space-insensitive).
    Used ONLY for database matching, not for setting Plant names in documents.
    """
    if not isinstance(name, str):
        return ""
    
    # Convert to lowercase, remove spaces and underscores
    normalized = name.lower().replace(" ", "").replace("_", "")
    return normalized


def find_matching_database(mongo_client, target_plant_name, show_debug=True):
    """
    Find the actual database name that matches the target plant name.
    Uses smart case-insensitive matching with detailed debug output.
    """
    # Get all databases
    all_dbs = mongo_client.list_database_names()
    shams_dbs = [db for db in all_dbs if db.startswith("shams_")]
    
    # Normalize target name for comparison
    target_normalized = normalize_for_comparison(target_plant_name)
    
    if show_debug:
        logger.debug(f"      🔍 Searching for: '{target_plant_name}' (normalized: '{target_normalized}')")
    
    # Find matching database
    for db_name in shams_dbs:
        # Remove "shams_" prefix for comparison
        db_plant_name = db_name.replace("shams_", "")
        db_normalized = normalize_for_comparison(db_plant_name)
        
        if db_normalized == target_normalized:
            if show_debug:
                logger.debug(f"      ✅ MATCH FOUND: '{db_name}'")
            return db_name
    
    # No match found - show debug info
    if show_debug:
        logger.warning(f"      ❌ NO MATCH: '{target_plant_name}' not found in MongoDB")
        logger.debug(f"      📋 Checked {len(shams_dbs)} databases:")
        # Show closest matches
        similar = []
        for db_name in shams_dbs:
            db_plant_name = db_name.replace("shams_", "")
            db_normalized = normalize_for_comparison(db_plant_name)
            # Check if it's somewhat similar (partial match)
            if target_normalized in db_normalized or db_normalized in target_normalized:
                similar.append(db_name)
        
        if similar:
            logger.debug(f"      🔎 Possible similar databases: {', '.join(similar)}")
        else:
            logger.debug(f"      💡 Try checking database names: use 'show dbs' in MongoDB")
    
    return None


def clone_emi_documents(mongo_client, time_window_minutes=10):
    """
    Clone EMI documents from source plants to target plants.
    WITH COMPREHENSIVE DEBUG LOGGING!
    """
    start_time = time.time()
    
    logger.info("\n" + "="*80)
    logger.info("🚀 SCRIPT 3: EMI DOCUMENT CLONING STARTED")
    logger.info("="*80 + "\n")
    
    stats = {
        "sources_processed": 0,
        "sources_found": 0,
        "sources_with_emi": 0,
        "targets_updated": 0,
        "documents_cloned": 0,
        "errors": 0,
        "skipped_sources": [],
        "skipped_targets": [],
        "no_emi_sources": []
    }
    
    # Calculate time cutoff
    cutoff_time = datetime.now(PAKISTAN_TZ) - timedelta(minutes=time_window_minutes)
    cutoff_str = cutoff_time.strftime("%Y-%m-%d %H:%M:%S")
    
    logger.info(f"📅 Time Window: Last {time_window_minutes} minutes (since {cutoff_str})")
    logger.info(f"📋 Total EMI Sources to Process: {len(EMI_MAPPING)}")
    logger.info("")
    
    # Process each source plant
    for idx, (source_plant, target_plants) in enumerate(EMI_MAPPING.items(), 1):
        stats["sources_processed"] += 1
        
        logger.info(f"{'─'*80}")
        logger.info(f"📍 SOURCE {idx}/{len(EMI_MAPPING)}: {source_plant}")
        logger.info(f"{'─'*80}")
        
        try:
            # Step 1: Find source database
            logger.debug(f"  🔍 Step 1: Finding source database...")
            source_db_name = find_matching_database(mongo_client, source_plant, show_debug=True)
            
            if not source_db_name:
                logger.warning(f"  ❌ SKIPPED: Source database not found in MongoDB")
                logger.warning(f"  💡 Reason: Database name mismatch or database doesn't exist")
                stats["skipped_sources"].append(source_plant)
                logger.info("")
                continue
            
            stats["sources_found"] += 1
            logger.info(f"  ✅ Source Database: {source_db_name}")
            
            # Step 2: Check if source has FM_OD_PRD_Real collection
            source_db = mongo_client[source_db_name]
            collections = source_db.list_collection_names()
            
            if "FM_OD_PRD_Real" not in collections:
                logger.warning(f"  ❌ SKIPPED: Collection 'FM_OD_PRD_Real' not found")
                logger.warning(f"  💡 Available collections: {', '.join(collections)}")
                stats["skipped_sources"].append(source_plant)
                logger.info("")
                continue
            
            source_collection = source_db["FM_OD_PRD_Real"]
            
            # Step 3: Query for recent EMI documents
            logger.debug(f"  🔍 Step 2: Searching for EMI documents...")
            query = {
                "Device Type": "EMI",
                "timestamp": {"$gte": cutoff_str},
                "radiant_line": {"$exists": True, "$ne": 0}  # ✅ Only clone docs with real radiation data
            }
            
            emi_docs = list(source_collection.find(query))
            
            # Show detailed info about what was found
            if not emi_docs:
                logger.warning(f"  ⚠️  NO EMI DOCUMENTS FOUND in last {time_window_minutes} minutes")
                
                # Check if there are ANY EMI documents (regardless of time)
                any_emi = source_collection.count_documents({"Device Type": "EMI"})
                if any_emi > 0:
                    # Find the latest EMI document
                    latest = source_collection.find_one(
                        {"Device Type": "EMI"},
                        sort=[("timestamp", -1)]
                    )
                    if latest:
                        latest_ts = latest.get("timestamp", "unknown")
                        logger.warning(f"  💡 Latest EMI document timestamp: {latest_ts}")
                        logger.warning(f"  💡 Total EMI documents in collection: {any_emi}")
                else:
                    logger.warning(f"  💡 NO EMI documents exist in this collection at all")
                    logger.warning(f"  💡 This plant might not have EMI sensors installed")
                
                stats["no_emi_sources"].append(source_plant)
                logger.info("")
                continue
            
            stats["sources_with_emi"] += 1
            logger.info(f"  📊 Found {len(emi_docs)} EMI documents")
            
            # Show sample timestamps
            if len(emi_docs) > 0:
                timestamps = sorted(set([doc.get("timestamp", "") for doc in emi_docs]))
                logger.debug(f"  📅 Timestamps: {', '.join(timestamps[:5])}")
                if len(timestamps) > 5:
                    logger.debug(f"       ... and {len(timestamps) - 5} more")
            
            # Step 4: Clone to each target plant
            logger.info(f"  🎯 Cloning to {len(target_plants)} target(s):")
            
            for target_idx, target_plant in enumerate(target_plants, 1):
                try:
                    logger.debug(f"\n    ╭─ Target {target_idx}/{len(target_plants)}: {target_plant}")
                    
                    # Find target database
                    target_db_name = find_matching_database(mongo_client, target_plant, show_debug=True)
                    
                    if not target_db_name:
                        logger.warning(f"    ❌ Target database not found: {target_plant}")
                        stats["skipped_targets"].append(target_plant)
                        continue
                    
                    logger.debug(f"    ✅ Target Database: {target_db_name}")
                    
                    # Check if target has FM_OD_PRD_Real collection
                    target_db = mongo_client[target_db_name]
                    target_collections = target_db.list_collection_names()
                    
                    if "FM_OD_PRD_Real" not in target_collections:
                        logger.warning(f"    ❌ Target missing 'FM_OD_PRD_Real' collection")
                        stats["skipped_targets"].append(target_plant)
                        continue
                    
                    target_collection = target_db["FM_OD_PRD_Real"]
                    
                    # Prepare bulk operations
                    operations = []
                    
                    for doc in emi_docs:
                        # Clone document
                        cloned_doc = doc.copy()
                        cloned_doc.pop("_id", None)
                        
                        # ⚡ SPECIAL CASE: Add trailing space for "Office Complex Packages "
                        if target_plant == "Office Complex Packages":
                            cloned_doc["Plant"] = "Office Complex Packages "
                        else:
                            cloned_doc["Plant"] = target_plant
                        
                        # ✅ FIX: Mark cloned documents to distinguish from originals
                        cloned_doc["emi_data_source"] = "CLONED_PRIMARY"
                        
                        # ✅ FIX: Improved upsert filter - match by Plant to update existing docs
                        filter_query = {
                            "timestamp": doc["timestamp"],
                            "Plant": target_plant,  # Match by target plant name
                            "Device Type": "EMI"
                        }
                        
                        operations.append(
                            UpdateOne(filter_query, {"$set": cloned_doc}, upsert=True)
                        )
                    
                    # Execute bulk write
                    if operations:
                        result = target_collection.bulk_write(operations, ordered=False)
                        cloned_count = result.upserted_count + result.modified_count
                        inserted = result.upserted_count
                        updated = result.modified_count
                        
                        stats["targets_updated"] += 1
                        stats["documents_cloned"] += cloned_count
                        
                        logger.info(f"    ✅ Cloned {cloned_count} docs ({inserted} new, {updated} updated): '{target_plant}'")
                
                except Exception as e:
                    stats["errors"] += 1
                    logger.error(f"    ❌ Error cloning to '{target_plant}': {e}")
                    import traceback
                    logger.debug(f"    📋 Traceback: {traceback.format_exc()}")
            
            logger.info("")
        
        except Exception as e:
            stats["errors"] += 1
            logger.error(f"  ❌ Error processing source '{source_plant}': {e}")
            import traceback
            logger.debug(f"  📋 Traceback: {traceback.format_exc()}")
            logger.info("")
    
    # Final Summary
    elapsed_time = time.time() - start_time
    
    logger.info("\n" + "="*80)
    logger.info("📊 EMI CLONING SUMMARY")
    logger.info("="*80)
    logger.info(f"⏱️  Duration: {elapsed_time:.2f}s")
    logger.info(f"📋 Sources Processed: {stats['sources_processed']}")
    logger.info(f"✅ Sources Found in MongoDB: {stats['sources_found']}")
    logger.info(f"📊 Sources with EMI Data: {stats['sources_with_emi']}")
    logger.info(f"🎯 Targets Updated: {stats['targets_updated']}")
    logger.info(f"📝 Documents Cloned: {stats['documents_cloned']}")
    
    if stats["errors"] > 0:
        logger.warning(f"⚠️  Errors: {stats['errors']}")
    
    if stats["skipped_sources"]:
        logger.warning(f"\n❌ SKIPPED SOURCES ({len(stats['skipped_sources'])}):")
        for src in stats["skipped_sources"]:
            logger.warning(f"   • {src}")
    
    if stats["no_emi_sources"]:
        logger.warning(f"\n⚠️  SOURCES WITHOUT EMI DATA ({len(stats['no_emi_sources'])}):")
        for src in stats["no_emi_sources"]:
            logger.warning(f"   • {src} (found in MongoDB but no EMI documents)")
    
    if stats["skipped_targets"]:
        logger.warning(f"\n❌ SKIPPED TARGETS ({len(stats['skipped_targets'])}):")
        for tgt in stats["skipped_targets"]:
            logger.warning(f"   • {tgt}")
    
    logger.info("\n" + "="*80)
    logger.info("✅ SCRIPT 3 COMPLETE - EMI Document Cloning Finished")
    logger.info("="*80 + "\n")
    
    return stats


if __name__ == "__main__":
    # Test code
    logging.basicConfig(
        level=logging.DEBUG,  # Set to DEBUG to see all details
        format='%(asctime)s [%(levelname)s] %(message)s',
        datefmt='%Y-%m-%d %H:%M:%S'
    )
    
    print("="*80)
    print("EMI Document Cloner - Debug Version")
    print("="*80)
    print("\nTo use this module:")
    print("1. from emi_document_cloner_with_debug import clone_emi_documents")
    print("2. clone_emi_documents(client, time_window_minutes=10)")
    print("\nSet logging level to DEBUG to see detailed matching info!")
    print("="*80)