"""
Main Script - Unified PV & Inverter Alarm System
=================================================

This is the main entry point that orchestrates the entire alarm system.

WHAT IT DOES:
1. Runs every 30 minutes at :15 and :45
2. Checks if within monitoring hours (5-19)
3. Runs PV DOWN detection (if enough data)
4. Runs Inverter STUCK detection (if enough data)
5. Saves alarms to database
6. Logs execution
7. Shows countdown timer

USAGE:
    python main.py
    
    Or with uv:
    uv run python main.py
"""

import sys
import logging
from datetime import datetime, timedelta
from typing import List, Dict, Any

import config
from utils import (
    setup_logging,
    calculate_check_timestamp,
    calculate_next_run_time,
    countdown_timer,
    is_within_monitoring_hours,
    get_now_pk
)
from db_manager import DatabaseManager
from pv_checker import PVChecker
from inverter_checker import InverterChecker


# ============================================================================
# MAIN ALARM SYSTEM CLASS
# ============================================================================

class UnifiedAlarmSystem:
    """
    Main alarm system orchestrator
    
    WHAT: Coordinates all components to detect and save alarms
    WHY: Single point of control for the entire system
    
    RESPONSIBILITIES:
    - Initialize all components
    - Load configuration
    - Schedule checks
    - Run PV and Inverter checkers
    - Save alarms
    - Log execution
    """
    
    def __init__(self):
        """
        Initialize the alarm system
        
        WHAT: Set up all components
        WHY: Prepare system for operation
        """
        print("=" * 70)
        print("🚀 UNIFIED PV & INVERTER ALARM SYSTEM")
        print("=" * 70)
        
        # Setup logging
        setup_logging(config.LOG_FILE, config.LOG_ENCODING)
        logging.info("=" * 70)
        logging.info("🚀 Starting Unified Alarm System")
        logging.info("=" * 70)
        
        # Validate configuration
        is_valid, message = config.validate_config()
        if not is_valid:
            logging.error(f"❌ Configuration validation failed:\n{message}")
            print(f"\n❌ Configuration Error:\n{message}")
            sys.exit(1)
        
        logging.info("✅ Configuration validated")
        
        # Initialize database manager
        self.db = DatabaseManager()
        
        # Initialize checkers (will be set after DB connection)
        self.pv_checker = None
        self.inverter_checker = None
        
        # Configuration (will be loaded from DB)
        self.alarm_config = None
    
    
    def connect_database(self) -> bool:
        """
        Connect to MongoDB
        
        Returns:
            bool: True if connected, False otherwise
        """
        logging.info("🔌 Connecting to database...")
        if not self.db.connect():
            logging.error("❌ Failed to connect to database")
            return False
        
        logging.info("✅ Database connected")
        return True
    
    
    def load_configuration(self):
        """
        Load alarm configuration from database
        
        WHAT: Fetch dynamic settings from cust_alm_cfg
        WHY: Allow configuration changes without restarting script
        """
        logging.info("📋 Loading configuration from database...")
        self.alarm_config = self.db.get_config()
        
        logging.info(f"✅ Configuration loaded:")
        logging.info(f"   • Start hour: {self.alarm_config['start_hour']}")
        logging.info(f"   • End hour: {self.alarm_config['end_hour']}")
        logging.info(f"   • Consecutive hours (PV): {self.alarm_config['consecutive_hours']}")
        logging.info(f"   • Inverter threshold: {self.alarm_config['inverter_threshold']}%")
        logging.info(f"   • Plants to monitor: {len(self.alarm_config['plant_names'])}")
    
    
    def initialize_checkers(self):
        """
        Initialize PV and Inverter checkers
        
        WHAT: Create checker instances
        WHY: Need checkers to detect alarms
        """
        logging.info("🔧 Initializing checkers...")
        self.pv_checker = PVChecker(self.db)
        self.inverter_checker = InverterChecker(self.db)
        logging.info("✅ Checkers initialized")
    
    
    def should_check_pv(self, check_time: datetime) -> bool:
        """
        Determine if we should check PV at this time
        
        WHAT: Check if enough data available for PV check
        WHY: Need consecutive_hours of data (e.g., 3 hours)
        
        LOGIC:
        - First PV check at start_hour + consecutive_hours
        - Example: start=5, consecutive=3 → first check at 8:00
        
        Args:
            check_time (datetime): Data timestamp to check
        
        Returns:
            bool: True if should check PV, False otherwise
        """
        start_hour = self.alarm_config['start_hour']
        consecutive_hours = self.alarm_config['consecutive_hours']
        
        # Calculate first PV check hour
        # EXAMPLE: start=5, consecutive=3 → first_check=8
        first_pv_check_hour = start_hour + consecutive_hours
        
        # Check if current hour >= first check hour
        can_check = check_time.hour >= first_pv_check_hour
        
        if not can_check:
            logging.debug(
                f"   ⏭️  Skipping PV check: Need data from hour {first_pv_check_hour}, "
                f"current is {check_time.hour}"
            )
        
        return can_check
    
    
    def should_check_inverter(self, check_time: datetime) -> bool:
        """
        Determine if we should check inverters at this time
        
        WHAT: Check if previous timestamp data available
        WHY: Need 2 timestamps (current and 30 min ago)
        
        LOGIC:
        - First inverter check at start_hour + 0:30
        - Example: start=5 → first check at 5:30
        
        Args:
            check_time (datetime): Data timestamp to check
        
        Returns:
            bool: True if should check inverters, False otherwise
        """
        start_hour = self.alarm_config['start_hour']
        
        # First inverter check is at start_hour:30
        # EXAMPLE: start=5 → first check at 5:30
        first_inv_check = datetime(
            check_time.year,
            check_time.month,
            check_time.day,
            start_hour,
            30
        )
        
        # Check if current time >= first check time
        can_check = check_time >= first_inv_check
        
        if not can_check:
            logging.debug(
                f"   ⏭️  Skipping Inverter check: Need data from {first_inv_check.strftime('%H:%M')}, "
                f"current is {check_time.strftime('%H:%M')}"
            )
        
        return can_check
    
    
    def run_checks(self):
        """
        Run PV and Inverter checks for all plants
        
        WHAT: Main check execution function
        WHY: Detect alarms across all plants
        
        PROCESS:
        1. Calculate check timestamp
        2. Verify within monitoring hours
        3. For each plant:
           a) Run PV check (if applicable)
           b) Run Inverter check (if applicable)
           c) COLLECT alarms (don't save yet)
        4. SAVE all alarms at the end (batch mode)
        5. Log results
        """
        current_time = get_now_pk()
        check_time = calculate_check_timestamp(current_time)
        
        logging.info("=" * 70)
        logging.info(f"🔍 Starting alarm check cycle")
        logging.info(f"   Current time: {current_time.strftime('%Y-%m-%d %H:%M:%S')}")
        logging.info(f"   Check timestamp: {check_time.strftime('%Y-%m-%d %H:%M:%S')}")
        logging.info("=" * 70)
        
        # Check if within monitoring hours
        if not is_within_monitoring_hours(
            check_time,
            self.alarm_config['start_hour'],
            self.alarm_config['end_hour']
        ):
            logging.info(f"⏭️  Outside monitoring hours ({self.alarm_config['start_hour']}-{self.alarm_config['end_hour']})")
            logging.info("   Skipping checks")
            return
        
        # Determine which checks to run
        check_pv = self.should_check_pv(check_time)
        check_inverter = self.should_check_inverter(check_time)
        
        logging.info(f"📋 Check plan:")
        logging.info(f"   PV Check: {'✅ Yes' if check_pv else '❌ No (not enough data)'}")
        logging.info(f"   Inverter Check: {'✅ Yes' if check_inverter else '❌ No (not enough data)'}")
        
        # Collect all alarms (batch mode)
        all_pv_alarms = []
        all_inverter_alarms = []
        
        # Track statistics
        plants_checked = 0
        plants_failed = 0
        plant_errors = []  # Track which plants failed
        
        # Check each plant
        for plant_name in self.alarm_config['plant_names']:
            try:
                logging.info(f"\n{'─' * 70}")
                logging.info(f"🏭 Checking plant: {plant_name}")
                logging.info(f"{'─' * 70}")
                
                # Run PV check
                if check_pv:
                    try:
                        pv_alarms = self.pv_checker.check_plant(
                            plant_name=plant_name,
                            check_time=check_time,
                            consecutive_hours=self.alarm_config['consecutive_hours']
                        )
                        all_pv_alarms.extend(pv_alarms)
                        logging.info(f"   📊 PV: Found {len(pv_alarms)} DOWN strings")
                    except Exception as pv_error:
                        logging.error(f"   ❌ PV check failed for {plant_name}: {str(pv_error)}")
                        # Continue to inverter check even if PV fails
                
                # Run Inverter check
                if check_inverter:
                    try:
                        inv_alarms = self.inverter_checker.check_plant(
                            plant_name=plant_name,
                            check_time=check_time,
                            threshold_percent=self.alarm_config['inverter_threshold']
                        )
                        all_inverter_alarms.extend(inv_alarms)
                        logging.info(f"   📊 Inverter: Found {len(inv_alarms)} alarms")
                    except Exception as inv_error:
                        logging.error(f"   ❌ Inverter check failed for {plant_name}: {str(inv_error)}")
                        # Continue to next plant even if inverter fails
                
                # Log plant completion
                logging.info(f"✅ {plant_name} complete")
                plants_checked += 1
            
            except Exception as e:
                # Catch-all for any other errors
                logging.error(f"❌ Critical error checking {plant_name}: {str(e)}")
                plant_errors.append({"plant": plant_name, "error": str(e)})
                plants_failed += 1
                # Continue to next plant
                continue
        
        # Save all alarms at the end (batch mode)
        logging.info("\n" + "=" * 70)
        logging.info("💾 Saving alarms to database...")
        logging.info("=" * 70)
        
        saved_pv = 0
        skipped_pv = 0
        saved_inv = 0
        skipped_inv = 0
        
        # Save PV alarms (ULTRA-FAST BULK INSERT! 🚀)
        if all_pv_alarms:
            try:
                logging.info(f"   Saving {len(all_pv_alarms)} PV DOWN alarms...")
                
                # Bulk insert ALL alarms at once (let MongoDB handle duplicates)
                # WHY: Checking 943 duplicates = 943 queries = 2 minutes!
                # SOLUTION: Use ordered=False to skip duplicates automatically
                success = self.db.save_alarms_bulk(all_pv_alarms)
                if success:
                    saved_pv = len(all_pv_alarms)
                    logging.info(f"   ✅ Saved {saved_pv} PV alarms in bulk")
                else:
                    logging.error(f"   ❌ Bulk save failed for PV alarms")
            except Exception as e:
                logging.error(f"   ❌ Error saving PV alarms: {str(e)}")
        
        # Save Inverter alarms
        if all_inverter_alarms:
            try:
                # Count stuck vs down for more detailed logging
                inverter_down_count = sum(1 for a in all_inverter_alarms if a.get("status") == "Inverter Down")
                inverter_stuck_count = sum(1 for a in all_inverter_alarms if a.get("status") == "Inverter Stuck")
                
                logging.info(f"   Saving {len(all_inverter_alarms)} Inverter alarms ({inverter_down_count} Down, {inverter_stuck_count} Stuck)...")
                
                # Bulk insert ALL alarms at once
                success = self.db.save_alarms_bulk(all_inverter_alarms)
                if success:
                    saved_inv = len(all_inverter_alarms)
                    logging.info(f"   ✅ Saved {saved_inv} Inverter alarms in bulk")
                else:
                    logging.error(f"   ❌ Bulk save failed for Inverter alarms")
            except Exception as e:
                logging.error(f"   ❌ Error saving Inverter alarms: {str(e)}")
        
        # Log cycle summary
        logging.info("\n" + "=" * 70)
        logging.info("📊 CYCLE SUMMARY")
        logging.info("=" * 70)
        logging.info(f"   Plants checked: {plants_checked}/{len(self.alarm_config['plant_names'])}")
        logging.info(f"   Plants failed: {plants_failed}")
        if plant_errors:
            logging.info(f"   Failed plants:")
            for error_info in plant_errors:
                logging.info(f"      • {error_info['plant']}: {error_info['error']}")
        
        # Calculate granular counts for total summary
        inv_down_total = sum(1 for a in all_inverter_alarms if a.get("status") == "Inverter Down")
        inv_stuck_total = sum(1 for a in all_inverter_alarms if a.get("status") == "Inverter Stuck")
        
        logging.info(f"   Total PV DOWN alarms: {saved_pv}")
        logging.info(f"   Total Inverter DOWN alarms: {inv_down_total}")
        logging.info(f"   Total Inverter STUCK alarms: {inv_stuck_total}")
        logging.info(f"   Total alarms saved: {saved_pv + saved_inv}")
        logging.info("=" * 70)
        
        # Save execution log to database
        try:
            log_message = (
                f"Completed check cycle: {saved_pv} PV Down, "
                f"{inv_down_total} Inverter Down, {inv_stuck_total} Inverter Stuck"
            )
            self.db.save_log(
                log_type="CHECK_COMPLETE",
                message=log_message,
                details={
                    "check_time": check_time.isoformat(),
                    "plants_checked": plants_checked,
                    "plants_failed": plants_failed,
                    "failed_plants": [e["plant"] for e in plant_errors],
                    "pv_alarms": saved_pv,
                    "in_down_alarms": inv_down_total,
                    "in_stuck_alarms": inv_stuck_total,
                    "inverter_alarms": saved_inv,
                    "total_alarms": saved_pv + saved_inv
                }
            )
        except Exception as log_error:
            logging.error(f"   ⚠️  Failed to save execution log: {str(log_error)}")
    
    
    def run(self):
        """
        Main run loop
        
        WHAT: Continuous loop that runs checks every 30 minutes
        WHY: Keep system running and monitoring
        
        PROCESS:
        1. Connect to database
        2. Load configuration
        3. Initialize checkers
        4. Loop:
           a) Run checks
           b) Calculate next run time
           c) Show countdown timer
           d) Sleep until next run
        """
        try:
            # Initial setup
            if not self.connect_database():
                print("❌ Failed to connect to database. Exiting.")
                return
            
            self.load_configuration()
            self.initialize_checkers()
            
            # Show configuration summary
            print("\n" + config.get_config_summary())
            
            print("\n" + "=" * 70)
            print("✅ System initialized successfully!")
            print("=" * 70)
            print("\n🔄 Starting monitoring loop...")
            print("   Press Ctrl+C to stop\n")
            
            # Main loop
            while True:
                try:
                    # Run checks
                    self.run_checks()
                    
                    # Calculate next run time
                    next_run = calculate_next_run_time(get_now_pk())
                    
                    logging.info(f"\n⏰ Next check scheduled for: {next_run.strftime('%Y-%m-%d %H:%M:%S')}")
                    
                    # Show countdown timer
                    countdown_timer(next_run, prefix="⏳ Next check")
                
                except KeyboardInterrupt:
                    # User pressed Ctrl+C during countdown
                    raise
                
                except Exception as e:
                    # Error during check cycle
                    logging.error(f"❌ Error in check cycle: {str(e)}")
                    logging.error(f"   Waiting 5 minutes before retry...")
                    
                    # Save error log
                    self.db.save_log(
                        log_type="ERROR",
                        message=f"Error in check cycle: {str(e)}",
                        details={"error": str(e)}
                    )
                    
                    # Wait 5 minutes before retry
                    import time
                    time.sleep(300)
        
        except KeyboardInterrupt:
            print("\n\n" + "=" * 70)
            print("👋 Shutting down gracefully...")
            print("=" * 70)
            logging.info("👋 System shutdown requested by user")
        
        except Exception as e:
            print(f"\n❌ Fatal error: {str(e)}")
            logging.error(f"❌ Fatal error: {str(e)}")
        
        finally:
            # Cleanup
            if self.db:
                self.db.disconnect()
            
            logging.info("=" * 70)
            logging.info("👋 Unified Alarm System stopped")
            logging.info("=" * 70)
            print("\n✅ System stopped cleanly")


# ============================================================================
# ENTRY POINT
# ============================================================================

def main():
    """
    Main entry point
    
    WHAT: Start the alarm system
    WHY: Entry point for script execution
    """
    system = UnifiedAlarmSystem()
    system.run()


if __name__ == "__main__":
    main()
