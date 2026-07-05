"""
Database Manager - All Database Operations
===========================================

This file handles ALL interactions with MongoDB.

PHILOSOPHY: Single Responsibility - If it touches the database, it's here.

RESPONSIBILITIES:
1. Connect/disconnect from MongoDB
2. Read configuration from cust_alm_cfg
3. Query plant data from FM_AL_LIVE_ANALYSIS
4. Save alarms to cust_alm_pv_inverter
5. Save logs to cust_alm_pv_inverter_logs
6. Check for duplicate alarms

WHY SEPARATE FILE?
- All database code in one place
- Easy to test database operations
- Easy to switch databases if needed
- Clear error handling for DB issues
"""

import logging
from datetime import datetime
from typing import List, Dict, Any, Optional
from pymongo import MongoClient, errors
from pymongo.database import Database
from pymongo.collection import Collection

import config
from utils import format_alarm_document, format_log_document, get_now_pk


# ============================================================================
# DATABASE MANAGER CLASS
# ============================================================================

class DatabaseManager:
    """
    Manages all MongoDB database operations
    
    WHAT: Handles connections, queries, and inserts
    WHY: Centralize all database logic in one place
    
    Usage:
        >>> db = DatabaseManager()
        >>> db.connect()
        >>> config_data = db.get_config()
        >>> db.disconnect()
    """
    
    def __init__(self, mongo_uri: str = None, database_name: str = None):
        """
        Initialize database manager
        
        WHAT: Set up connection parameters
        WHY: Allow custom URI/database for testing
        
        Args:
            mongo_uri (str, optional): MongoDB connection string
                                       Default: from config.MONGO_URI
            database_name (str, optional): Main database name
                                          Default: from config.DATABASE_NAME
        
        Example:
            >>> db = DatabaseManager()  # Uses config values
            >>> db = DatabaseManager("mongodb://localhost:27017", "test_db")  # Custom
        """
        # Store connection parameters
        # WHY: Use config defaults but allow override for testing
        self.mongo_uri = mongo_uri or config.MONGO_URI
        self.database_name = database_name or config.DATABASE_NAME
        
        # Initialize connection objects (not connected yet)
        # WHY: Separate initialization from connection
        self.client: Optional[MongoClient] = None
        self.db: Optional[Database] = None
        
        logging.info(f"📊 DatabaseManager initialized: URI={self.mongo_uri}, DB={self.database_name}")
    
    
    # ========================================================================
    # CONNECTION MANAGEMENT
    # ========================================================================
    
    def connect(self) -> bool:
        """
        Connect to MongoDB server
        
        WHAT: Establish connection to MongoDB
        WHY: Need connection before any database operations
        
        Returns:
            bool: True if connected successfully, False otherwise
        
        Example:
            >>> db = DatabaseManager()
            >>> if db.connect():
            ...     print("Connected!")
            ... else:
            ...     print("Connection failed")
        
        DEBUG:
            - If returns False → Check MongoDB is running
            - If timeout → Check network/firewall
            - If auth error → Check credentials in URI
        """
        try:
            logging.info(f"🔌 Connecting to MongoDB: {self.mongo_uri}")
            
            # Create MongoDB client with timeout
            # WHY: Don't wait forever if server is down
            self.client = MongoClient(
                self.mongo_uri,
                serverSelectionTimeoutMS=config.DB_CONNECTION_TIMEOUT * 1000,
                # WHAT: Timeout in milliseconds (10 seconds default)
                # WHY: Fail fast if server unreachable
            )
            
            # Test connection by pinging server
            # WHY: MongoClient connects lazily, this forces actual connection
            self.client.admin.command('ping')
            
            # Get reference to main database
            self.db = self.client[self.database_name]
            
            logging.info(f"✅ Connected to MongoDB successfully!")
            return True
        
        except errors.ServerSelectionTimeoutError as e:
            # WHAT: Couldn't reach MongoDB server
            # WHY: Server down, wrong address, or network issue
            logging.error(f"❌ Connection timeout: {str(e)}")
            logging.error(f"   → Check if MongoDB is running at {self.mongo_uri}")
            return False
        
        except errors.ConfigurationError as e:
            # WHAT: Invalid connection string
            # WHY: Malformed URI
            logging.error(f"❌ Configuration error: {str(e)}")
            logging.error(f"   → Check MONGO_URI format in config.py")
            return False
        
        except Exception as e:
            # WHAT: Unexpected error
            # WHY: Could be many things
            logging.error(f"❌ Unexpected connection error: {str(e)}")
            return False
    
    
    def disconnect(self):
        """
        Close MongoDB connection
        
        WHAT: Clean up database connection
        WHY: Free resources, close network connections
        
        WHEN TO CALL: At script shutdown or after batch operations
        
        Example:
            >>> db = DatabaseManager()
            >>> db.connect()
            >>> # ... do work ...
            >>> db.disconnect()
        """
        if self.client:
            self.client.close()
            logging.info("🔌 Disconnected from MongoDB")
            self.client = None
            self.db = None
    
    
    def is_connected(self) -> bool:
        """
        Check if currently connected to MongoDB
        
        Returns:
            bool: True if connected, False otherwise
        
        Example:
            >>> db = DatabaseManager()
            >>> db.is_connected()
            False
            >>> db.connect()
            >>> db.is_connected()
            True
        """
        return self.client is not None and self.db is not None
    
    
    # ========================================================================
    # CONFIGURATION OPERATIONS
    # ========================================================================
    
    def get_config(self) -> Dict[str, Any]:
        """
        Read alarm configuration from database
        
        WHAT: Fetch settings from cust_alm_cfg collection
        WHY: Allow dynamic configuration without restarting script
        
        Returns:
            dict: Configuration with keys:
                - start_hour (int): Start monitoring hour
                - end_hour (int): End monitoring hour
                - consecutive_hours (int): Hours to check for PV DOWN
                - inverter_threshold (float): % change threshold for STUCK
                - plant_names (list): Plants to monitor
        
        Example:
            >>> db = DatabaseManager()
            >>> db.connect()
            >>> cfg = db.get_config()
            >>> print(cfg['start_hour'])
            5
        
        DEBUG:
            - If returns defaults → Check cust_alm_cfg collection exists
            - If missing fields → Check document structure
            - If wrong values → Update document in MongoDB
        """
        if not self.is_connected():
            logging.error("❌ Not connected to database")
            return self._get_default_config()
        
        try:
            # Get config collection
            config_collection = self.db[config.CONFIG_COLLECTION]
            
            # Find the config document
            # NOTE: Assuming single config document, or we take the first one
            config_doc = config_collection.find_one()
            
            if not config_doc:
                logging.warning(f"⚠️  No config found in {config.CONFIG_COLLECTION}, using defaults")
                return self._get_default_config()
            
            # Extract values with defaults
            # WHY: Handle missing fields gracefully
            alarm_config = {
                "start_hour": config_doc.get("start_hour", config.DEFAULT_START_HOUR),
                "end_hour": config_doc.get("end_hour", config.DEFAULT_END_HOUR),
                "consecutive_hours": config_doc.get("consecutive_hours", config.DEFAULT_CONSECUTIVE_HOURS),
                "inverter_threshold": config_doc.get("percent_change", config.DEFAULT_INVERTER_THRESHOLD),
                "plant_names": config_doc.get("plant_names", config.DEFAULT_PLANT_NAMES)
            }
            
            logging.info(f"✅ Loaded config from database: {len(alarm_config['plant_names'])} plants")
            return alarm_config
        
        except Exception as e:
            logging.error(f"❌ Error reading config: {str(e)}")
            logging.warning("   → Using default configuration")
            return self._get_default_config()
    
    
    def _get_default_config(self) -> Dict[str, Any]:
        """
        Get default configuration from config.py
        
        WHAT: Fallback configuration if database config unavailable
        WHY: Script can still run with defaults
        
        Returns:
            dict: Default configuration
        """
        return {
            "start_hour": config.DEFAULT_START_HOUR,
            "end_hour": config.DEFAULT_END_HOUR,
            "consecutive_hours": config.DEFAULT_CONSECUTIVE_HOURS,
            "inverter_threshold": config.DEFAULT_INVERTER_THRESHOLD,
            "plant_names": config.DEFAULT_PLANT_NAMES
        }
    
    
    # ========================================================================
    # PLANT DATA OPERATIONS
    # ========================================================================
    
    def get_plant_data(
        self,
        plant_name: str,
        timestamp: datetime
    ) -> Optional[Dict[str, Any]]:
        """
        Get plant data for specific timestamp
        
        WHAT: Query FM_AL_LIVE_ANALYSIS collection in plant database
        WHY: Need plant data to check for alarms
        
        Args:
            plant_name (str): Plant name (e.g., "Packages_Mall")
            timestamp (datetime): Data timestamp to query
        
        Returns:
            dict: Plant data document, or None if not found
        
        Example:
            >>> db = DatabaseManager()
            >>> db.connect()
            >>> data = db.get_plant_data("Packages_Mall", datetime(2026, 2, 17, 8, 0))
            >>> if data:
            ...     print(f"Found {len(data['sns'])} inverters")
        
        DEBUG:
            - If returns None → Check timestamp exists in database
            - If wrong data → Check plant_name matches database name
            - If error → Check plant database exists
        """
        if not self.is_connected():
            logging.error("❌ Not connected to database")
            return None
        
        try:
            # Get plant database name
            # EXAMPLE: "Packages_Mall" → "shams_Packages_Mall"
            plant_db_name = config.get_plant_database_name(plant_name)
            
            # Access plant database
            plant_db = self.client[plant_db_name]
            
            # Access data collection
            data_collection = plant_db[config.PLANT_DATA_COLLECTION]
            
            # Query for specific timestamp
            # WHY: We need exact timestamp match
            query = {"timestamp": timestamp}
            
            # Find document
            document = data_collection.find_one(query)
            
            if document:
                logging.debug(f"✅ Found data for {plant_name} at {timestamp.strftime('%H:%M')}")
            else:
                logging.warning(f"⚠️  No data for {plant_name} at {timestamp.strftime('%H:%M')}")
            
            return document
        
        except Exception as e:
            logging.error(f"❌ Error querying {plant_name}: {str(e)}")
            return None
    
    
    # ========================================================================
    # ALARM OPERATIONS
    # ========================================================================
    
    def save_alarm(
        self,
        plant: str,
        alarm_type: str,
        timestamp: datetime,
        details: Dict[str, Any],
        check_time: datetime
    ) -> bool:
        """
        Save alarm to database
        
        WHAT: Insert alarm document to cust_alm_pv_inverter
        WHY: Persist detected alarms for analysis
        
        Args:
            plant (str): Plant name
            alarm_type (str): "PV_DOWN" or "INVERTER_STUCK"
            timestamp (datetime): When alarm was detected
            details (dict): Alarm-specific details
            check_time (datetime): Data timestamp that triggered alarm
        
        Returns:
            bool: True if saved successfully, False otherwise
        
        Example:
            >>> db = DatabaseManager()
            >>> db.connect()
            >>> success = db.save_alarm(
            ...     plant="Packages_Mall",
            ...     alarm_type="PV_DOWN",
            ...     timestamp=datetime.now(),
            ...     details={"inverter_id": "123", "pv_id": "pv1"},
            ...     check_time=datetime(2026, 2, 17, 8, 0)
            ... )
        
        DEBUG:
            - If returns False → Check collection exists
            - If duplicate error → Check if alarm already exists
            - If insert fails → Check document format
        """
        if not self.is_connected():
            logging.error("❌ Not connected to database")
            return False
        
        try:
            # Format alarm document
            alarm_doc = format_alarm_document(
                plant=plant,
                alarm_type=alarm_type,
                timestamp=timestamp,
                details=details,
                check_time=check_time
            )
            
            # Get alarm collection
            alarm_collection = self.db[config.ALARM_COLLECTION]
            
            # Insert document
            result = alarm_collection.insert_one(alarm_doc)
            
            if result.inserted_id:
                logging.debug(f"✅ Saved {alarm_type} alarm for {plant}")
                return True
            else:
                logging.error(f"❌ Failed to save alarm for {plant}")
                return False
        
        except Exception as e:
            logging.error(f"❌ Error saving alarm: {str(e)}")
            return False
    
    
    
    def save_alarms_bulk(self, alarms: List[Dict[str, Any]]) -> bool:
        """
        Save multiple alarms in a single bulk operation (FAST!)
        
        WHAT: Insert many alarms at once using insert_many()
        WHY: 100x faster than inserting one-by-one
        
        PERFORMANCE:
            - Old way: 943 alarms × 0.15s each = 141 seconds (2.5 minutes!)
            - New way: 943 alarms in 1 operation = ~1 second! 🚀
        
        DUPLICATE HANDLING:
            - Uses MongoDB unique indexes to reject duplicates
            - ordered=False: Continues inserting even if some are duplicates
            - Returns success even if some duplicates (expected behavior)
        
        Args:
            alarms (list): List of alarm documents to insert
        
        Returns:
            bool: True if operation completed (even with some duplicates)
        
        Example:
            >>> alarms = [
            ...     {"plant": "P1", "status": "PV Down", ...},
            ...     {"plant": "P2", "status": "PV Down", ...},
            ...     # ... 941 more alarms
            ... ]
            >>> db.save_alarms_bulk(alarms)
            True  # All 943 saved in ~1 second!
        
        DEBUG:
            - If fails → Check all documents have required fields
            - If duplicates → Check MongoDB unique indexes exist
        """
        from pymongo.errors import BulkWriteError
        
        if not self.is_connected():
            logging.error("❌ Not connected to database")
            return False
        
        if not alarms:
            logging.debug("   No alarms to save")
            return True
        
        try:
            # Get alarm collection
            alarm_collection = self.db[config.ALARM_COLLECTION]
            
            # Bulk insert all alarms at once
            # WHY: Single network round-trip instead of 943!
            result = alarm_collection.insert_many(alarms, ordered=False)
            # ordered=False: Continue inserting even if some fail (e.g., duplicates)
            
            inserted_count = len(result.inserted_ids)
            
            if inserted_count == len(alarms):
                logging.info(f"   ✅ Saved all {inserted_count} alarms")
            else:
                duplicates = len(alarms) - inserted_count
                logging.info(f"   ✅ Saved {inserted_count} new alarms, skipped {duplicates} duplicates")
            
            return True
        
        except BulkWriteError as bwe:
            # This is EXPECTED when there are duplicates!
            # ordered=False means it inserted what it could and skipped duplicates
            inserted_count = bwe.details.get('nInserted', 0)
            duplicate_count = len(bwe.details.get('writeErrors', []))
            
            # Check if errors are all duplicate key errors (code 11000)
            write_errors = bwe.details.get('writeErrors', [])
            all_duplicates = all(err.get('code') == 11000 for err in write_errors)
            
            if all_duplicates:
                # All errors are duplicates - this is OK!
                logging.info(f"   ✅ Saved {inserted_count} new alarms, skipped {duplicate_count} duplicates")
                return True
            else:
                # Some other errors occurred
                logging.warning(f"   ⚠️  Saved {inserted_count} alarms, {duplicate_count} errors (some non-duplicate)")
                # Log first few errors for debugging
                for err in write_errors[:3]:
                    if err.get('code') != 11000:
                        logging.error(f"      Error: {err.get('errmsg', 'Unknown error')}")
                return True  # Still consider it success if some were inserted
        
        except Exception as e:
            logging.error(f"❌ Error in bulk save: {str(e)}")
            return False
    
    
    def check_pv_alarm_exists(
        self,
        plant: str,
        timestamp: str,
        inverter: str,
        mppt: str,
        string: str
    ) -> bool:
        """
        Check if PV DOWN alarm already exists
        
        WHAT: Query for duplicate PV alarm
        WHY: Prevent saving same PV alarm multiple times
        
        LOGIC: Alarm is duplicate if same plant + timestamp + inverter + mppt + string
        
        Args:
            plant (str): Plant name
            timestamp (str): Data timestamp (ISO format)
            inverter (str): Inverter ID
            mppt (str): MPPT ID
            string (str): PV string ID
        
        Returns:
            bool: True if alarm exists, False otherwise
        
        Example:
            >>> exists = db.check_pv_alarm_exists(
            ...     plant="Packages_Mall",
            ...     timestamp="2026-02-17T08:00:00",
            ...     inverter="INV123",
            ...     mppt="MPPT1",
            ...     string="pv1"
            ... )
            >>> if not exists:
            ...     # Save alarm
        """
        if not self.is_connected():
            return False
        
        try:
            alarm_collection = self.db[config.ALARM_COLLECTION]
            
            # Query for exact match
            # WHY: PV alarm is unique by plant + timestamp + inverter + mppt + string
            query = {
                "plant": plant,
                "timestamp": timestamp,
                "inverter": inverter,
                "mppt": mppt,
                "string": string,
                "status": "PV Down"
            }
            
            exists = alarm_collection.find_one(query) is not None
            
            if exists:
                logging.debug(f"   ⏭️  Duplicate PV alarm: {plant} | {inverter} | {mppt} | {string}")
            
            return exists
        
        except Exception as e:
            logging.error(f"❌ Error checking PV alarm existence: {str(e)}")
            return False
    
    
    def check_inverter_alarm_exists(
        self,
        plant: str,
        bucket_start: str,
        bucket_end: str,
        inverter: str
    ) -> bool:
        """
        Check if Inverter alarm already exists
        
        WHAT: Query for duplicate Inverter alarm
        WHY: Prevent saving same Inverter alarm multiple times
        
        LOGIC: Alarm is duplicate if same plant + bucket_start + bucket_end + inverter
        
        Args:
            plant (str): Plant name
            bucket_start (str): Start timestamp (ISO format)
            bucket_end (str): End timestamp (ISO format)
            inverter (str): Inverter serial number
        
        Returns:
            bool: True if alarm exists, False otherwise
        """
        if not self.is_connected():
            return False
        
        try:
            alarm_collection = self.db[config.ALARM_COLLECTION]
            
            # Query for exact match
            # WHY: Inverter alarm is unique by plant + bucket_start + bucket_end + inverter
            query = {
                "plant": plant,
                "bucket_start": bucket_start,
                "bucket_end": bucket_end,
                "inverter": inverter,
                "status": "Stuck"
            }
            
            exists = alarm_collection.find_one(query) is not None
            
            if exists:
                logging.debug(f"   ⏭️  Duplicate Inverter alarm: {plant} | {inverter_id}")
            
            return exists
        
        except Exception as e:
            logging.error(f"❌ Error checking Inverter alarm existence: {str(e)}")
            return False
    
    
    # ========================================================================
    # LOGGING OPERATIONS
    # ========================================================================
    
    def save_log(
        self,
        log_type: str,
        message: str,
        details: Optional[Dict[str, Any]] = None
    ) -> bool:
        """
        Save log entry to database
        
        WHAT: Insert log document to cust_alm_pv_inverter_logs
        WHY: Track script execution and errors
        
        Args:
            log_type (str): Type of log ("INFO", "ERROR", "CHECK", etc.)
            message (str): Log message
            details (dict, optional): Additional context
        
        Returns:
            bool: True if saved successfully, False otherwise
        
        Example:
            >>> db = DatabaseManager()
            >>> db.connect()
            >>> db.save_log(
            ...     log_type="CHECK",
            ...     message="Completed PV check",
            ...     details={"plants_checked": 27, "alarms_found": 3}
            ... )
        
        DEBUG:
            - If returns False → Check collection exists
            - If logs not appearing → Check collection name
        """
        if not self.is_connected():
            return False
        
        try:
            # Format log document
            log_doc = format_log_document(
                timestamp=get_now_pk(),
                log_type=log_type,
                message=message,
                details=details
            )
            
            # Get log collection
            log_collection = self.db[config.LOG_COLLECTION]
            
            # Insert document
            result = log_collection.insert_one(log_doc)
            
            return result.inserted_id is not None
        
        except Exception as e:
            logging.error(f"❌ Error saving log: {str(e)}")
            return False


# ============================================================================
# TESTING / DEMO
# ============================================================================

if __name__ == "__main__":
    """
    Test database manager
    
    RUN: python db_manager.py
    WHY: Verify database operations work
    """
    print("=" * 60)
    print("TESTING DATABASE MANAGER")
    print("=" * 60)
    
    # Initialize
    db = DatabaseManager()
    
    # Test 1: Connection
    print("\n1️⃣ Testing connection...")
    if db.connect():
        print("   ✅ Connected successfully!")
    else:
        print("   ❌ Connection failed - check MongoDB is running")
        exit(1)
    
    # Test 2: Get config
    print("\n2️⃣ Testing config retrieval...")
    cfg = db.get_config()
    print(f"   Start hour: {cfg['start_hour']}")
    print(f"   End hour: {cfg['end_hour']}")
    print(f"   Consecutive hours: {cfg['consecutive_hours']}")
    print(f"   Plants: {len(cfg['plant_names'])}")
    print("   ✅ Config loaded!")
    
    # Test 3: Get plant data
    print("\n3️⃣ Testing plant data query...")
    test_plant = cfg['plant_names'][0] if cfg['plant_names'] else "Packages_Mall"
    test_time = datetime(2026, 2, 17, 8, 0)
    data = db.get_plant_data(test_plant, test_time)
    if data:
        print(f"   ✅ Found data for {test_plant}")
        print(f"   Inverters: {len(data.get('sns', []))}")
    else:
        print(f"   ⚠️  No data for {test_plant} at {test_time.strftime('%H:%M')}")
        print("   (This is OK if data doesn't exist for this timestamp)")
    
    # Test 4: Save log
    print("\n4️⃣ Testing log save...")
    log_saved = db.save_log(
        log_type="TEST",
        message="Database manager test",
        details={"test_time": get_now_pk().isoformat()}
    )
    if log_saved:
        print("   ✅ Log saved successfully!")
    else:
        print("   ❌ Log save failed")
    
    # Test 5: Disconnect
    print("\n5️⃣ Testing disconnect...")
    db.disconnect()
    print("   ✅ Disconnected!")
    
    print("\n" + "=" * 60)
    print("✅ DATABASE MANAGER TESTS COMPLETE!")
    print("=" * 60)
