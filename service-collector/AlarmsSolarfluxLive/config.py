"""
Configuration File - Unified PV & Inverter Alarm System
========================================================

This file contains ALL configuration values for the unified alarm system.
Every setting is explained in detail so you know:
- WHAT it does
- WHY it exists
- WHERE to look when debugging
- HOW to change it

PHILOSOPHY: One place for all settings = Easy maintenance

SECURITY: Sensitive values (MongoDB URI, passwords) are loaded from .env file
"""

import os
from dotenv import load_dotenv

# Load environment variables from .env file
# WHY: Keep secrets out of version control
load_dotenv()

# ============================================================================
# DATABASE CONFIGURATION (Loaded from .env)
# ============================================================================

# MongoDB Connection String
# --------------------------
MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017/")
# WHAT: Full MongoDB connection string (protocol + user + password + host + port)
# WHY: Contains sensitive credentials - MUST be in .env file
# SECURITY: Never commit .env to git! Use .env.example as template
# DEBUG: If "connection refused" → Check .env file exists and has correct URI

# Main Database (for config and output)
# --------------------------------------
DATABASE_NAME = os.getenv("DATABASE_NAME", "shams_admin")
# WHAT: Database where we store config and alarm results
# WHY: Central location for all alarm-related data
# CONTAINS:
#   - cust_alm_cfg (configuration)
#   - cust_alm_pv_inverter (alarm results)
#   - cust_alm_pv_inverter_logs (execution logs)

# Collection Names
# ----------------
CONFIG_COLLECTION = os.getenv("CONFIG_COLLECTION", "cust_alm_cfg")
# WHAT: Where we read dynamic configuration (plants, hours, thresholds)
# WHY: Allows changing settings without restarting script
# DEBUG: If script uses wrong settings → Check this collection

ALARM_COLLECTION = os.getenv("ALARM_COLLECTION", "cust_alm_pv_inverter")
# WHAT: Where we save detected alarms (PV DOWN + Inverter STUCK)
# WHY: Single collection for all alarm types
# DEBUG: If alarms not saving → Check this collection exists

LOG_COLLECTION = os.getenv("LOG_COLLECTION", "cust_alm_pv_inverter_logs")
# WHAT: Where we save execution logs (every check + errors)
# WHY: Track script activity and debug issues
# DEBUG: If script behavior unclear → Check logs here

# Plant Data Configuration
# -------------------------
PLANT_DB_PREFIX = os.getenv("PLANT_DB_PREFIX", "shams_")
# WHAT: Prefix for plant database names
# WHY: All plant databases follow pattern: shams_{PlantName}
# EXAMPLE: "shams_Packages_Mall", "shams_CoCa_Cola_Multan"
# DEBUG: If "database not found" → Check plant name matches this pattern

PLANT_DATA_COLLECTION = os.getenv("PLANT_DATA_COLLECTION", "FM_AL_LIVE_ANALYSIS")
# WHAT: Collection name inside each plant database
# WHY: Where hourly/half-hourly plant data is stored
# CONTAINS: Inverter data, PV string data, timestamps
# DEBUG: If "no data found" → Check this collection has recent data


# ============================================================================
# SCHEDULE CONFIGURATION
# ============================================================================

# Check Interval
# --------------
CHECK_INTERVAL_MINUTES = 30
# WHAT: How often the script runs (in minutes)
# WHY: Balance between timely detection and system load
# CHANGE TO: 15 for more frequent checks, 60 for hourly
# DEBUG: If running too often/rarely → Check this value

CHECK_MINUTES = [10, 40]
# WHAT: Minutes past the hour when script runs
# WHY: Data is ready 15 minutes after the hour/half-hour
# EXAMPLE: Runs at 8:15, 8:45, 9:15, 9:45, etc.
# NOTE: At 8:15 we check 8:00 data, at 8:45 we check 8:30 data
# DEBUG: If checking wrong times → Verify this list

# Data Timestamp Mapping
# ----------------------
# IMPORTANT: When script runs, we check EARLIER data
# Script Run Time → Data Timestamp Checked
# 8:15 AM → 8:00 AM (on the hour)
# 8:45 AM → 8:30 AM (on the half-hour)
# WHY: Data takes ~15 minutes to populate in FM_AL_LIVE_ANALYSIS


# ============================================================================
# DEFAULT ALARM PARAMETERS (Fallback if DB config not found)
# ============================================================================

# Monitoring Hours
# ----------------
DEFAULT_START_HOUR = 5
# WHAT: Start monitoring at this hour (24-hour format)
# WHY: Solar panels start producing around sunrise
# CHANGE TO: Your local sunrise hour
# DEBUG: If missing morning alarms → Check this value

DEFAULT_END_HOUR = 19
# WHAT: Stop monitoring at this hour (24-hour format)
# WHY: Solar panels stop producing around sunset
# CHANGE TO: Your local sunset hour
# DEBUG: If missing evening alarms → Check this value

# PV String Detection Parameters
# -------------------------------
DEFAULT_CONSECUTIVE_HOURS = 3
# WHAT: Number of consecutive hours to check for PV DOWN
# WHY: Avoid false alarms from temporary issues
# EXAMPLE: If 3, we check last 3 hours of data
# LOGIC: At 8:00, check 8:00, 7:00, 6:00, 5:00 (4 timestamps total)
# DEBUG: If too many/few PV alarms → Adjust this value

PV_UNCONFIGURED_FLAG = -1
# WHAT: Value of Deviation_SY_PV_inverter that indicates unconfigured PV
# WHY: Skip unconfigured PV strings from alarm checks
# LOGIC: If Deviation_SY_PV_inverter == -1 → Skip this PV
# DEBUG: If checking wrong PVs → Verify this field value in data

PV_DOWN_THRESHOLD = 0
# WHAT: Sum of PV power must be <= this to trigger DOWN alarm
# WHY: If total power over consecutive hours is 0, PV is DOWN
# LOGIC: SUM(pv_P_abd for last 3 hours) <= 0 → DOWN
# CHANGE TO: Small positive value (e.g., 0.1) to allow tiny readings
# DEBUG: If too many false alarms → Increase this slightly

# Inverter Detection Parameters
# ------------------------------
DEFAULT_INVERTER_THRESHOLD = 1.0
# WHAT: Minimum % change in inverter power to be considered "not stuck"
# WHY: If power doesn't change by at least 1.0% in 30 min → STUCK
# EXAMPLE: 100 kW → 99.5 kW = 0.5% change → STUCK (since < 1.0%)
# CHANGE TO: 1.0 for less sensitive, 0.3 for more sensitive
# DEBUG: If too many inverter alarms → Increase this value

INVERTER_MIN_POWER = 1.0
# WHAT: Ignore inverters with power below this (in kW)
# WHY: Don't flag inverters that are off/idle
# CHANGE TO: Higher value if flagging idle inverters
# DEBUG: If flagging offline inverters → Increase this


# ============================================================================
# PLANT NAMES (Default list - can be overridden by DB config)
# ============================================================================

DEFAULT_PLANT_NAMES = [
    "Al_Maalik_Building",
    "Bike_Parking_and_IGI_Building_Packages_Mall",
    "Brighto_Chemicals_Faisalabad",
    "Brighto_Paints_Lahore",
    "Butt_Sb_home",
    "CoCa_Cola_Multan",
    "Coca_Cola_Faisalabad",
    "Coca_Cola_Hattar_1MWp",
    "Dandot_Cement_Khewra",
    "GCU_Chemistry_Block",
    "GCU_Post_Graduate_Block",
    "Hyundai_Nishat_Motor_Plant",
    "MDLZCONFY",
    "MDLZTANG",
    "Maxim_Agri_Pvt_Ltd",
    "Metro_DHA",
    "Metro_Multan",
    "Metro_Store_Ravi",
    "Office_Complex_Packages",
    "Packages_Mall",
    "Sanofi_Aventis_Pakistan_limited",
    "Shifa_International_Hospital_ISB",
    "Tripack_Shell_roof",
    "Tripack_Solar_Ground_Mount",
    "Tripack_Solar_PEB_Shed_1",
    "Tripack_Solar_warehouse_Mount",
    "United_Autos_near_Lahore"
]
# WHAT: List of plant names to monitor
# WHY: Only check plants that exist in your system
# NOTE: These are the DISPLAY names, database names are: shams_{PlantName}
# EXAMPLE: "Packages_Mall" → Database: "shams_Packages_Mall"
# DEBUG: If plant not being checked → Add it here
#        If "database not found" → Check spelling matches database name


# ============================================================================
# LOGGING CONFIGURATION
# ============================================================================

ENABLE_LOCAL_LOGGING = False
# WHAT: Enable/disable saving logs to local file
# WHY: Allows disabling local file logging while keeping database logging
# CHANGE TO: False to only save logs to database (not to local file)
# DEBUG: If you want logs only in database → Set this to False

LOG_FILE = "unified_alarm.log"
# WHAT: Local log file name (saved in script directory)
# WHY: Backup logging in case database logging fails
# NOTE: Only used if ENABLE_LOCAL_LOGGING = True
# DEBUG: If script crashes → Check this file for errors

LOG_ENCODING = "utf-8"
# WHAT: Character encoding for log files
# WHY: Supports emojis and special characters (🚀 ⚠️ ✅)
# DEBUG: If weird characters in logs → Check this encoding

LOG_FORMAT = "%(asctime)s - %(levelname)s - %(message)s"
# WHAT: Format of log messages
# SHOWS: Timestamp - Level - Message
# EXAMPLE: "2026-02-17 08:15:00 - INFO - Starting PV check"


# ============================================================================
# TIMEOUT SETTINGS
# ============================================================================

DB_CONNECTION_TIMEOUT = 10
# WHAT: Seconds to wait for database connection
# WHY: Don't wait forever if database is down
# DEBUG: If "connection timeout" → Database might be slow/unreachable

DB_QUERY_TIMEOUT = 30
# WHAT: Seconds to wait for database queries
# WHY: Don't hang on slow queries
# DEBUG: If "query timeout" → Query might be too complex or data too large


# ============================================================================
# HELPER FUNCTIONS
# ============================================================================

def get_plant_database_name(plant_name):
    """
    Convert plant display name to database name
    
    Args:
        plant_name (str): Display name (e.g., "Packages_Mall")
    
    Returns:
        str: Database name (e.g., "shams_Packages_Mall")
    
    Example:
        >>> get_plant_database_name("Packages_Mall")
        "shams_Packages_Mall"
    """
    return f"{PLANT_DB_PREFIX}{plant_name}"


def get_config_summary():
    """
    Get a human-readable summary of current configuration
    
    WHEN TO USE: At script startup to verify settings
    RETURNS: Formatted string with all important config values
    """
    return f"""
    ╔══════════════════════════════════════════════════════════════╗
    ║      UNIFIED PV & INVERTER ALARM SYSTEM CONFIGURATION        ║
    ╚══════════════════════════════════════════════════════════════╝
    
    📊 DATABASE:
       • MongoDB URI: {MONGO_URI}
       • Main Database: {DATABASE_NAME}
       • Config Collection: {CONFIG_COLLECTION}
       • Alarm Output: {ALARM_COLLECTION}
       • Log Output: {LOG_COLLECTION}
       • Plant DB Pattern: {PLANT_DB_PREFIX}{{PlantName}}
       • Plant Data Collection: {PLANT_DATA_COLLECTION}
    
    ⏰ SCHEDULE:
       • Check Every: {CHECK_INTERVAL_MINUTES} minutes
       • Check At: :{CHECK_MINUTES[0]} and :{CHECK_MINUTES[1]} past hour
       • Monitoring Hours: {DEFAULT_START_HOUR}:00 - {DEFAULT_END_HOUR}:00
    
    🔍 PV DETECTION:
       • Consecutive Hours: {DEFAULT_CONSECUTIVE_HOURS}
       • Unconfigured Flag: Deviation_SY_PV_inverter == {PV_UNCONFIGURED_FLAG}
       • DOWN Threshold: SUM(power) <= {PV_DOWN_THRESHOLD} kW
       • Logic: Check last {DEFAULT_CONSECUTIVE_HOURS} hours of data
    
    ⚡ INVERTER DETECTION:
       • Stuck Threshold: < {DEFAULT_INVERTER_THRESHOLD}% change in 30 min
       • Min Power: {INVERTER_MIN_POWER} kW
    
    🏭 PLANTS: {len(DEFAULT_PLANT_NAMES)} configured
       {', '.join(DEFAULT_PLANT_NAMES[:5])}...
    """


def validate_config():
    """
    Validate configuration values are sensible
    
    WHEN TO USE: At script startup
    RETURNS: (is_valid, error_message)
    WHY: Catch configuration errors before they cause problems
    """
    errors = []
    
    # Check monitoring hours make sense
    if DEFAULT_START_HOUR < 0 or DEFAULT_START_HOUR > 23:
        errors.append(f"DEFAULT_START_HOUR must be 0-23, got {DEFAULT_START_HOUR}")
    
    if DEFAULT_END_HOUR < 0 or DEFAULT_END_HOUR > 23:
        errors.append(f"DEFAULT_END_HOUR must be 0-23, got {DEFAULT_END_HOUR}")
    
    if DEFAULT_START_HOUR >= DEFAULT_END_HOUR:
        errors.append(f"DEFAULT_START_HOUR ({DEFAULT_START_HOUR}) must be < DEFAULT_END_HOUR ({DEFAULT_END_HOUR})")
    
    # Check consecutive hours is positive
    if DEFAULT_CONSECUTIVE_HOURS <= 0:
        errors.append(f"DEFAULT_CONSECUTIVE_HOURS must be > 0, got {DEFAULT_CONSECUTIVE_HOURS}")
    
    # Check thresholds are valid
    if DEFAULT_INVERTER_THRESHOLD <= 0:
        errors.append(f"DEFAULT_INVERTER_THRESHOLD must be > 0, got {DEFAULT_INVERTER_THRESHOLD}")
    
    # Check plants list is not empty
    if not DEFAULT_PLANT_NAMES:
        errors.append("DEFAULT_PLANT_NAMES cannot be empty")
    
    # Check MongoDB URI format
    if not MONGO_URI.startswith("mongodb://"):
        errors.append(f"MONGO_URI must start with 'mongodb://', got {MONGO_URI}")
    
    if errors:
        return False, "\n".join(errors)
    
    return True, "Configuration is valid ✅"


# ============================================================================
# PV DETECTION LOGIC EXPLANATION
# ============================================================================
"""
HOW PV DOWN DETECTION WORKS:
============================

Example: Script runs at 8:15 AM
Config: consecutive_hours = 3

Step 1: Determine check timestamp
  - Script runs at 8:15 → Check data at 8:00 (on the hour)
  - Script runs at 8:45 → Check data at 8:30 (on the half-hour)

Step 2: Calculate timestamps to query
  - Check time: 8:00
  - Last 3 hours: 8:00, 7:00, 6:00, 5:00 (4 timestamps total)

Step 3: For each PV string in each plant:
  a) Check if configured:
     IF Deviation_SY_PV_inverter == -1:
         → Skip (unconfigured PV)
  
  b) Sum power over consecutive hours:
     total_power = pv_P_abd[8:00] + pv_P_abd[7:00] + pv_P_abd[6:00] + pv_P_abd[5:00]
  
  c) Check if DOWN:
     IF total_power <= 0:
         → PV is DOWN ⚠️
         → Save alarm to cust_alm_pv_inverter

Step 4: Log results to cust_alm_pv_inverter_logs

TIMELINE EXAMPLE:
-----------------
8:15 AM → Check 8:00, 7:00, 6:00, 5:00
8:45 AM → Check 8:30, 7:30, 6:30, 5:30
9:15 AM → Check 9:00, 8:00, 7:00, 6:00
9:45 AM → Check 9:30, 8:30, 7:30, 6:30

WHY THIS WORKS:
---------------
- Data for 8:00 is ready by 8:15 (15 min delay)
- Checking 3 hours avoids false alarms from temporary issues
- Summing power catches truly DOWN PVs (zero production)
"""


# ============================================================================
# USAGE EXAMPLE
# ============================================================================
if __name__ == "__main__":
    # This runs when you execute: python config.py
    # USEFUL FOR: Testing your configuration
    
    print(get_config_summary())
    
    is_valid, message = validate_config()
    if is_valid:
        print(f"\n{message}")
    else:
        print(f"\n❌ Configuration Errors:\n{message}")
    
    # Example: Get plant database name
    print("\n📋 Example Plant Database Names:")
    for plant in DEFAULT_PLANT_NAMES[:5]:
        db_name = get_plant_database_name(plant)
        print(f"   {plant} → {db_name}")
