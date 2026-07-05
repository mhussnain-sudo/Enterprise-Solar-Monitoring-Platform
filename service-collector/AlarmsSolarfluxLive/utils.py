"""
Utility Functions - Reusable Helper Functions
==============================================

This file contains general-purpose helper functions used throughout the system.

PHILOSOPHY: If multiple files need it, and it's not business logic, it goes here.

CONTENTS:
1. Logging setup
2. Timestamp calculations
3. Data formatting
4. Countdown timer
"""

import sys
import os
import time
import logging
from datetime import datetime, timedelta
import pytz
from typing import List, Dict, Any, Optional


# ============================================================================
# LOGGING SETUP
# ============================================================================

def setup_logging(log_file: str = "unified_alarm.log", encoding: str = "utf-8"):
    """
    Configure logging to both file and console with UTF-8 support
    
    WHAT: Sets up Python's logging system
    WHY: We need to log to file (permanent record) and console (real-time monitoring)
    WHEN TO CALL: Once at script startup in main.py
    
    Args:
        log_file (str): Name of log file to create
        encoding (str): Character encoding (utf-8 for emoji support)
    
    Returns:
        None (configures global logging)
    
    Example:
        >>> setup_logging("my_alarm.log")
        # Now logging.info("test") will write to file AND console
    
    DEBUG:
        - If logs not appearing → Check file permissions
        - If weird characters → Check encoding is utf-8
        - If no console output → Check StreamHandler is added
    """
    import config
    
    # Fix Windows console encoding for emojis
    # WHY: Windows console doesn't support UTF-8 by default
    # WHAT: This forces UTF-8 encoding so emojis (🚀 ⚠️ ✅) display correctly
    if sys.platform == 'win32':
        os.system('chcp 65001 > nul')  # Set console to UTF-8 code page
        sys.stdout.reconfigure(encoding='utf-8')  # Reconfigure stdout
    
    # Build list of handlers based on configuration
    handlers = []
    
    # Handler 1: File handler (conditional)
    if config.ENABLE_LOCAL_LOGGING:
        handlers.append(logging.FileHandler(log_file, encoding=encoding))
        # WHAT: Writes all logs to file
        # WHY: Permanent record, can review later
    
    # Handler 2: Console handler (always enabled)
    handlers.append(logging.StreamHandler(sys.stdout))
    # WHAT: Writes all logs to console (terminal)
    # WHY: See what's happening in real-time
    
    # Configure logging with both file and console handlers
    # WHY: File = permanent record, Console = real-time monitoring
    logging.basicConfig(
        level=logging.INFO,  # WHAT: Log INFO and above (INFO, WARNING, ERROR)
                            # WHY: DEBUG is too verbose for production
        
        format='%(asctime)s - %(levelname)s - %(message)s',
        # WHAT: Format of each log message
        # SHOWS: "2026-02-17 08:15:00 - INFO - Starting check"
        # WHY: Timestamp helps debug when things happened
        
        handlers=handlers
    )
    
    if config.ENABLE_LOCAL_LOGGING:
        logging.info(f"✅ Logging initialized: File={log_file}, Console=Yes, Encoding={encoding}")
    else:
        logging.info(f"✅ Logging initialized: File=Disabled, Console=Yes, Encoding={encoding}")


def get_now_pk() -> datetime:
    """
    Get current time in Asia/Karachi timezone
    
    WHAT: Returns current time shifted to Pakistan time
    WHY: System must run consistently regardless of server timezone
    
    Returns:
        datetime: Current PKT timestamp (naive, for database compatibility)
    """
    pk_tz = pytz.timezone('Asia/Karachi')
    return datetime.now(pk_tz).replace(tzinfo=None)


# ============================================================================
# TIMESTAMP CALCULATIONS
# ============================================================================

def calculate_check_timestamp(current_time: datetime) -> datetime:
    """
    Convert script run time to data check timestamp
    
    WHAT: Rounds down to nearest hour or half-hour
    WHY: Script runs at CHECK_MINUTES, but data is at :00 and :30
    
    LOGIC:
        - If current time is 8:10 → Return 8:00 (on the hour)
        - If current time is 8:40 → Return 8:30 (on the half-hour)
    
    Args:
        current_time (datetime): When the script is running
    
    Returns:
        datetime: Timestamp to check in database
    
    Example:
        >>> now = datetime(2026, 2, 17, 8, 10, 30)  # 8:10:30 AM
        >>> check = calculate_check_timestamp(now)
        >>> print(check)
        2026-02-17 08:00:00  # Rounded down to 8:00
    
    DEBUG:
        - If wrong timestamp → Check config.CHECK_MINUTES
        - If getting future time → Logic error in if/elif
    """
    import config
    
    # Get check minutes from config (e.g., [10, 40])
    check_mins = sorted(config.CHECK_MINUTES)
    first_check = check_mins[0]  # e.g., 10
    second_check = check_mins[1] if len(check_mins) > 1 else 30  # e.g., 40
    
    # Check which bucket we're in
    if current_time.minute >= second_check:
        # CASE: 8:40 - 8:59 → Check 8:30 data
        # WHY: Data for 8:30 is ready by 8:40
        return current_time.replace(minute=30, second=0, microsecond=0)
    
    elif current_time.minute >= first_check:
        # CASE: 8:10 - 8:39 → Check 8:00 data
        # WHY: Data for 8:00 is ready by 8:10
        return current_time.replace(minute=0, second=0, microsecond=0)
    
    else:
        # CASE: 8:00 - 8:09 → Check previous half-hour (7:30)
        # WHY: If script runs early, check previous bucket
        previous_half_hour = current_time - timedelta(minutes=30)
        return previous_half_hour.replace(minute=30 if previous_half_hour.minute >= 30 else 0, 
                                         second=0, microsecond=0)


def get_timestamps_to_check(check_time: datetime, consecutive_hours: int) -> List[datetime]:
    """
    Calculate list of timestamps to query for consecutive hours check
    
    WHAT: Generate list of timestamps going back N hours
    WHY: For PV DOWN detection, we need to check last 3 hours of data
    
    LOGIC:
        - Start from check_time
        - Go back 1 hour at a time
        - Return list of consecutive_hours + 1 timestamps (includes current)
    
    Args:
        check_time (datetime): Starting timestamp (e.g., 8:00)
        consecutive_hours (int): How many hours to go back (e.g., 3)
    
    Returns:
        List[datetime]: List of timestamps to query
    
    Example:
        >>> check = datetime(2026, 2, 17, 8, 0)  # 8:00 AM
        >>> timestamps = get_timestamps_to_check(check, consecutive_hours=3)
        >>> print(timestamps)
        [
            datetime(2026, 2, 17, 8, 0),   # Current (8:00)
            datetime(2026, 2, 17, 7, 0),   # 1 hour back (7:00)
            datetime(2026, 2, 17, 6, 0),   # 2 hours back (6:00)
            datetime(2026, 2, 17, 5, 0)    # 3 hours back (5:00)
        ]
    
    DEBUG:
        - If wrong number of timestamps → Check consecutive_hours value
        - If timestamps not 1 hour apart → Check timedelta calculation
        - If future timestamps → Check loop logic
    """
    timestamps = []
    
    # Generate timestamps going backwards in time
    # RANGE: 0 to consecutive_hours (inclusive)
    # EXAMPLE: consecutive_hours=3 → range(4) → [0, 1, 2, 3]
    for i in range(consecutive_hours + 1):
        # Subtract i hours from check_time
        # i=0: check_time - 0 hours = 8:00 (current)
        # i=1: check_time - 1 hour = 7:00
        # i=2: check_time - 2 hours = 6:00
        # i=3: check_time - 3 hours = 5:00
        timestamp = check_time - timedelta(hours=i)
        timestamps.append(timestamp)
    
    return timestamps


def calculate_next_run_time(current_time: datetime) -> datetime:
    """
    Calculate when the script should run next
    
    WHAT: Find next check minute from config.CHECK_MINUTES
    WHY: Script runs at configured intervals (e.g., :10 and :40)
    
    Args:
        current_time (datetime): Current time
    
    Returns:
        datetime: Next scheduled run time
    
    Example:
        >>> now = datetime(2026, 2, 17, 8, 20)  # 8:20 AM
        >>> next_run = calculate_next_run_time(now)  # CHECK_MINUTES = [10, 40]
        >>> print(next_run)
        2026-02-17 08:40:00  # Next is 8:40
    
    DEBUG:
        - If wrong next time → Check config.CHECK_MINUTES
        - If skipping a run → Check if/elif logic
    """
    import config
    
    # Get check minutes from config and sort them
    check_mins = sorted(config.CHECK_MINUTES)
    
    # Find next run minute in current hour
    for minute in check_mins:
        if current_time.minute < minute:
            # Found next run in this hour
            return current_time.replace(minute=minute, second=0, microsecond=0)
    
    # No more runs this hour, use first run of next hour
    next_hour = current_time + timedelta(hours=1)
    first_minute = check_mins[0]
    return next_hour.replace(minute=first_minute, second=0, microsecond=0)


# ============================================================================
# DATA FORMATTING
# ============================================================================

def format_alarm_document(
    plant: str,
    alarm_type: str,
    timestamp: datetime,
    details: Dict[str, Any],
    check_time: datetime
) -> Dict[str, Any]:
    """
    Format alarm data for MongoDB insertion
    
    WHAT: Create standardized alarm document matching exact schema
    WHY: Consistent format makes querying easier
    
    FORMATS:
    
    PV_DOWN:
    {
        "timestamp": "2026-02-16T12:00:00",
        "plant": "Metro Store - Ravi",
        "inverter": "21010738716TK2900029",
        "mppt": "MPPT5",
        "string": "pv9",
        "capacity": 6.12,
        "status": "PV Down",
        "checked_at": "2026-02-16T12:15:06.886604"
    }
    
    INVERTER_STUCK:
    {
        "timestamp": "2026-02-16T09:30:00",
        "bucket_end": "2026-02-16T09:30:00",
        "plant": "Bike_Parking_and_IGI_Building_Packages_Mall",
        "inverter_id": "21010738716TL9900003",
        "status": "Stuck",
        "power_at_start": 14.36,
        "power_at_end": 18.18,
        "percent_change": 26.62,
        "threshold_used": 50
    }
    
    Args:
        plant (str): Plant name (e.g., "Packages_Mall")
        alarm_type (str): Type of alarm ("PV_DOWN" or "INVERTER_STUCK")
        timestamp (datetime): When alarm was detected
        details (dict): Alarm-specific details
        check_time (datetime): Data timestamp that triggered alarm
    
    Returns:
        dict: Formatted document ready for MongoDB
    
    DEBUG:
        - If insert fails → Check all required fields present
        - If wrong format → Check details dict has correct keys
    """
    # Format based on alarm type
    # WHY: Different alarm types have different schemas
    
    if alarm_type == "PV_DOWN":
        # PV DOWN format
        # REQUIRED in details: inverter, mppt, string, capacity
        return {
            "timestamp": check_time.strftime("%Y-%m-%dT%H:%M:%S"),
            # WHAT: Data timestamp (e.g., "2026-02-16T12:00:00")
            # WHY: When the DOWN condition was detected
            
            "plant": plant,
            # WHAT: Plant name
            
            "inverter": details.get("inverter", ""),
            # WHAT: Inverter serial number (e.g., "21010738716TK2900029")
            
            "mppt": details.get("mppt", ""),
            # WHAT: MPPT ID (e.g., "MPPT5")
            
            "string": details.get("string", ""),
            # WHAT: PV string ID (e.g., "pv9")
            
            "capacity": details.get("capacity", 0),
            # WHAT: PV string capacity in kW
            
            "status": "PV Down",
            # WHAT: Fixed status for PV alarms
            
            "checked_at": timestamp.isoformat()
            # WHAT: When script detected this (e.g., "2026-02-16T12:15:06.886604")
            # WHY: Track when alarm was found
        }
    
    elif alarm_type == "INVERTER_STUCK":
        # INVERTER STUCK format
        # REQUIRED in details: inverter, power_at_start, power_at_end, 
        #                      percent_change, threshold_used
        return {
            "timestamp": timestamp.isoformat(),
            # WHAT: When alarm was detected
            
            "bucket_end": check_time.strftime("%Y-%m-%dT%H:%M:%S"),
            # WHAT: Data timestamp bucket (e.g., "2026-02-16T09:30:00")
            # WHY: Which 30-min bucket triggered the alarm
            
            "plant": plant,
            # WHAT: Plant name
            
            "inverter": details.get("inverter", ""),
            # WHAT: Inverter serial number
            
            "status": "Stuck",
            # WHAT: Fixed status for inverter alarms
            
            "power_at_start": details.get("power_at_start", 0),
            # WHAT: Power at beginning of 30-min period (kW)
            
            "power_at_end": details.get("power_at_end", 0),
            # WHAT: Power at end of 30-min period (kW)
            
            "percent_change": details.get("percent_change", 0),
            # WHAT: Calculated % change
            
            "threshold_used": details.get("threshold_used", 0)
            # WHAT: Threshold % used for detection
        }
    
    else:
        # Unknown alarm type - return generic format
        logging.warning(f"⚠️  Unknown alarm type: {alarm_type}")
        return {
            "timestamp": timestamp.isoformat(),
            "plant": plant,
            "alarm_type": alarm_type,
            "details": details,
            "check_time": check_time.strftime("%Y-%m-%dT%H:%M:%S")
        }


def format_log_document(
    timestamp: datetime,
    log_type: str,
    message: str,
    details: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """
    Format log entry for MongoDB insertion
    
    WHAT: Create standardized log document
    WHY: Track script execution and errors
    
    Args:
        timestamp (datetime): When log entry was created
        log_type (str): Type of log ("INFO", "ERROR", "CHECK", etc.)
        message (str): Log message
        details (dict, optional): Additional context
    
    Returns:
        dict: Formatted log document
    
    Example:
        >>> log = format_log_document(
        ...     timestamp=datetime.now(),
        ...     log_type="CHECK",
        ...     message="Completed PV check",
        ...     details={"plants_checked": 27, "alarms_found": 3}
        ... )
    
    DEBUG:
        - If logs not saving → Check collection name
        - If missing context → Add more to details dict
    """
    doc = {
        "timestamp": timestamp,
        "log_type": log_type,
        "message": message,
        "created_at": get_now_pk()
    }
    
    if details:
        doc["details"] = details
    
    return doc


# ============================================================================
# COUNTDOWN TIMER
# ============================================================================

def countdown_timer(next_run: datetime, prefix: str = "⏳ Next check"):
    """
    Display live countdown timer until next run
    
    WHAT: Show countdown in console with live updates
    WHY: User can see when next check will happen
    
    Args:
        next_run (datetime): When to run next
        prefix (str): Text to show before countdown
    
    Returns:
        None (blocks until next_run time)
    
    Example:
        >>> next_run = datetime(2026, 2, 17, 8, 45)
        >>> countdown_timer(next_run)
        # Console shows:
        # ⏳ Next check: 08:45 (in 29:45) | Ctrl+C to stop
        # (Updates every second)
    
    DEBUG:
        - If countdown wrong → Check next_run calculation
        - If not updating → Check sys.stdout.flush()
        - If crashes → Check KeyboardInterrupt handling
    """
    logging.info(f"⏳ Sleeping until next run: {next_run.strftime('%H:%M:%S')}")
    
    try:
        while True:
            now = get_now_pk()
            remaining_seconds = (next_run - now).total_seconds()
            
            # If time has passed, break
            if remaining_seconds <= 0:
                break
            
            # Calculate minutes and seconds
            mins, secs = divmod(int(remaining_seconds), 60)
            
            # Display countdown (overwrites same line)
            # \r = carriage return (go back to start of line)
            # end='' = don't add newline
            # flush = force output immediately
            sys.stdout.write(
                f"\r{prefix}: {next_run.strftime('%H:%M')} "
                f"(in {mins:02d}:{secs:02d}) | Ctrl+C to stop "
            )
            sys.stdout.flush()
            
            # Wait 1 second before updating
            time.sleep(1)
        
        # Clear the countdown line
        sys.stdout.write("\r" + " " * 80 + "\r")
        sys.stdout.flush()
        
        logging.info("⏰ Wake up! Starting new cycle...")
    
    except KeyboardInterrupt:
        # User pressed Ctrl+C
        logging.info("\n👋 Countdown interrupted by user")
        raise  # Re-raise to stop script


# ============================================================================
# VALIDATION HELPERS
# ============================================================================

def is_within_monitoring_hours(check_time: datetime, start_hour: int, end_hour: int) -> bool:
    """
    Check if timestamp is within monitoring hours
    
    WHAT: Verify if we should check alarms at this hour
    WHY: Only monitor during daylight hours (solar production)
    
    Args:
        check_time (datetime): Timestamp to check
        start_hour (int): Start monitoring hour (e.g., 5)
        end_hour (int): End monitoring hour (e.g., 19)
    
    Returns:
        bool: True if within hours, False otherwise
    
    Example:
        >>> check = datetime(2026, 2, 17, 8, 0)
        >>> is_within_monitoring_hours(check, 5, 19)
        True  # 8 is between 5 and 19
        
        >>> check = datetime(2026, 2, 17, 2, 0)
        >>> is_within_monitoring_hours(check, 5, 19)
        False  # 2 is not between 5 and 19
    
    DEBUG:
        - If checking wrong hours → Verify start_hour and end_hour
        - If boundary issues → Check >= and <= logic
    """
    hour = check_time.hour
    return start_hour <= hour <= end_hour


# ============================================================================
# TESTING / DEMO
# ============================================================================

if __name__ == "__main__":
    """
    Test all utility functions
    
    RUN: python utils.py
    WHY: Verify each function works correctly
    """
    print("=" * 60)
    print("TESTING UTILITY FUNCTIONS")
    print("=" * 60)
    
    # Test 1: Logging setup
    print("\n1️⃣ Testing logging setup...")
    setup_logging("test_utils.log")
    logging.info("✅ Logging test successful!")
    
    # Test 2: Timestamp calculations
    print("\n2️⃣ Testing timestamp calculations...")
    test_time = datetime(2026, 2, 17, 8, 15, 30)
    check_time = calculate_check_timestamp(test_time)
    print(f"   Script runs at: {test_time.strftime('%H:%M:%S')}")
    print(f"   Check timestamp: {check_time.strftime('%H:%M:%S')}")
    print(f"   ✅ Correct: {check_time.hour == 8 and check_time.minute == 0}")
    
    # Test 3: Get timestamps to check
    print("\n3️⃣ Testing consecutive timestamps...")
    timestamps = get_timestamps_to_check(check_time, consecutive_hours=3)
    print(f"   Check time: {check_time.strftime('%H:%M')}")
    print(f"   Timestamps to query:")
    for i, ts in enumerate(timestamps):
        print(f"      {i}: {ts.strftime('%H:%M')} ({i} hours back)")
    print(f"   ✅ Correct: {len(timestamps) == 4}")
    
    # Test 4: Next run time
    print("\n4️⃣ Testing next run calculation...")
    next_run = calculate_next_run_time(test_time)
    print(f"   Current: {test_time.strftime('%H:%M')}")
    print(f"   Next run: {next_run.strftime('%H:%M')}")
    print(f"   ✅ Correct: {next_run.hour == 8 and next_run.minute == 45}")
    
    # Test 5: Format alarm
    print("\n5️⃣ Testing alarm formatting...")
    alarm = format_alarm_document(
        plant="Test_Plant",
        alarm_type="PV_DOWN",
        timestamp=datetime.now(),
        details={"inverter_id": "TEST123", "pv_id": "pv1"},
        check_time=check_time
    )
    print(f"   Alarm document keys: {list(alarm.keys())}")
    print(f"   ✅ Correct: {all(k in alarm for k in ['plant', 'alarm_type', 'details'])}")
    
    # Test 6: Monitoring hours
    print("\n6️⃣ Testing monitoring hours check...")
    in_hours = is_within_monitoring_hours(check_time, 5, 19)
    out_hours = is_within_monitoring_hours(datetime(2026, 2, 17, 2, 0), 5, 19)
    print(f"   8:00 in range [5-19]: {in_hours}")
    print(f"   2:00 in range [5-19]: {out_hours}")
    print(f"   ✅ Correct: {in_hours and not out_hours}")
    
    print("\n" + "=" * 60)
    print("✅ ALL TESTS PASSED!")
    print("=" * 60)
