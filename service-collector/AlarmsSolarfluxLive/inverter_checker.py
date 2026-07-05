"""
Inverter Checker - Inverter STUCK Detection
============================================

This file contains the logic to detect inverters that are STUCK.

DETECTION CRITERIA:
1. DOWN: Inverter power is 0
2. STUCK: Inverter power > 0 but % change < threshold (e.g., 1%)
3. WAKING UP: If power was 0 and is now > 0 -> Skip alarm (ignore Stuck)

TIMELINE:
- Start hour = 5
- 5:00 → No check (need 2 timestamps)
- 5:30 → First check (5:30 vs 5:00)
- 6:00 → Check (6:00 vs 5:30)
- 6:30 → Check (6:30 vs 6:00)

OUTPUT FORMAT:
{
    "timestamp": "2026-02-16T09:30:00",  # Data timestamp (same as bucket_end)
    "bucket_start": "2026-02-16T09:00:00",
    "bucket_end": "2026-02-16T09:30:00",
    "plant": "Bike_Parking_and_IGI_Building_Packages_Mall",
    "inverter": "21010738716TL9900003",
    "status": "Stuck",
    "power_at_start": 14.36,
    "power_at_end": 18.18,
    "percent_change": 26.62,
    "threshold_used": 50
}
"""

import logging
from datetime import datetime, timedelta
from typing import List, Dict, Any, Optional

import config
from utils import get_now_pk
from db_manager import DatabaseManager


# ============================================================================
# INVERTER CHECKER CLASS
# ============================================================================

class InverterChecker:
    """
    Detects inverters that are STUCK or DOWN
    
    WHAT: Analyzes inverter power to find STUCK or DOWN inverters
    WHY: Alert when inverters fail (DOWN) or stop responding (STUCK)
    
    HOW IT WORKS:
    1. Get data for current timestamp (e.g., 6:00)
    2. Get data for previous timestamp (e.g., 5:30)
    3. For each inverter:
       a) If power == 0 -> DOWN
       b) If previous power == 0 and current > 0 -> Waking up (Skip)
       c) If % change < threshold -> STUCK
    4. Return list of alarms
    """
    
    def __init__(self, db_manager: DatabaseManager):
        """
        Initialize inverter checker
        
        Args:
            db_manager (DatabaseManager): Database manager instance
        
        Example:
            >>> db = DatabaseManager()
            >>> db.connect()
            >>> inv_checker = InverterChecker(db)
        """
        self.db = db_manager
        logging.info("✅ InverterChecker initialized")
    
    
    def check_plant(
        self,
        plant_name: str,
        check_time: datetime,
        threshold_percent: float
    ) -> List[Dict[str, Any]]:
        """
        Check all inverters in a plant for STUCK or DOWN status
        
        WHAT: Main function to detect inverter issues in one plant
        WHY: Centralize all inverter checking logic
        
        PROCESS:
        1. Get current timestamp data (e.g., 6:00)
        2. Get previous timestamp data (e.g., 5:30)
        3. For each inverter, identify if it's DOWN or STUCK
        4. Handle "Waking Up" logic (ignore 0 -> >0 transition)
        5. Format results
        
        Args:
            plant_name (str): Plant to check (e.g., "Packages_Mall")
            check_time (datetime): Current data timestamp (e.g., 6:00)
            threshold_percent (float): % change threshold (e.g., 1.0)
        
        Returns:
            List[dict]: List of STUCK inverter alarms, each formatted as:
                {
                    "timestamp": "2026-02-16T09:30:00",  # Data timestamp (same as bucket_end)
                    "bucket_start": "2026-02-16T09:00:00",
                    "bucket_end": "2026-02-16T09:30:00",
                    "plant": "Bike_Parking_and_IGI_Building_Packages_Mall",
                    "inverter": "21010738716TL9900003",
                    "status": "Stuck",
                    "power_at_start": 14.36,
                    "power_at_end": 18.18,
                    "percent_change": 26.62,
                    "threshold_used": 50
                }
        
        Example:
            >>> inv_checker = InverterChecker(db)
            >>> check_time = datetime(2026, 2, 17, 6, 0)
            >>> stuck_invs = inv_checker.check_plant("Packages_Mall", check_time, 1.0)
            >>> print(f"Found {len(stuck_invs)} STUCK inverters")
        
        DEBUG:
            - If no data → Check plant_name and timestamps
            - If wrong inverters flagged → Check threshold value
            - If missing inverters → Check Inverter_P_abd field
        """
        logging.info(f"🔍 Checking inverters for {plant_name} at {check_time.strftime('%H:%M')}")
        
        # Step 1: Get current timestamp data
        # EXAMPLE: check_time = 6:00
        current_data = self.db.get_plant_data(plant_name, check_time)
        if not current_data:
            logging.warning(f"   ❌ No current data for {plant_name} at {check_time.strftime('%H:%M')}")
            return []
        
        # Step 2: Get previous timestamp data (30 minutes earlier)
        # EXAMPLE: check_time = 6:00 → previous = 5:30
        previous_time = check_time - timedelta(minutes=30)
        previous_data = self.db.get_plant_data(plant_name, previous_time)
        
        if not previous_data:
            logging.warning(f"   ❌ No previous data for {plant_name} at {previous_time.strftime('%H:%M')}")
            logging.info(f"   ℹ️  This is expected for the first check at start_hour + 0:30")
            return []
        
        logging.debug(f"   ✅ Found data for both timestamps: {previous_time.strftime('%H:%M')} and {check_time.strftime('%H:%M')}")
        
        # Step 3: Compare inverter power between timestamps
        inverter_alarms = self._compare_inverter_power(
            current_data=current_data,
            previous_data=previous_data,
            plant_name=plant_name,
            check_time=check_time,
            previous_time=previous_time,
            threshold_percent=threshold_percent
        )
        
        if inverter_alarms:
            logging.info(f"   ⚠️  Found {len(inverter_alarms)} inverter alarms in {plant_name}")
        else:
            logging.info(f"   ✅ No inverter alarms in {plant_name}")
        
        return inverter_alarms
    
    
    def _compare_inverter_power(
        self,
        current_data: Dict[str, Any],
        previous_data: Dict[str, Any],
        plant_name: str,
        check_time: datetime,
        previous_time: datetime,
        threshold_percent: float
    ) -> List[Dict[str, Any]]:
        """
        Compare inverter power between two timestamps
        
        WHAT: Identify inverters that are STUCK or DOWN
        WHY: Detect failures (DOWN) or unresponsiveness (STUCK)
        
        LOGIC:
        1. If power == 0 → Status: DOWN
        2. If power was 0 and now has values → Status: Waking up (No alarm)
        3. If power barely changes (< 1%) → Status: STUCK
        
        Args:
            current_data (dict): Plant data at current timestamp
            previous_data (dict): Plant data at previous timestamp (30 min ago)
            plant_name (str): Plant name
            check_time (datetime): Current timestamp
            previous_time (datetime): Previous timestamp (30 min ago)
            threshold_percent (float): % change threshold
        
        Returns:
            list: List of inverter alarm documents (Stuck or Down)
        """
        inverter_alarms = []
        
        # Get inverter lists
        current_inverters = current_data.get("sns", [])
        previous_inverters = previous_data.get("sns", [])
        
        # Create lookup dict for previous data
        previous_lookup = {
            inv.get("snid", ""): inv 
            for inv in previous_inverters
        }
        
        # Check each current inverter
        for current_inv in current_inverters:
            inverter = current_inv.get("snid", "")
            power_current = current_inv.get("Inverter_P_abd", 0)
            
            # Base alarm structure
            alarm_base = {
                "timestamp": check_time.strftime("%Y-%m-%dT%H:%M:%S"),
                "bucket_start": previous_time.strftime("%Y-%m-%dT%H:%M:%S"),
                "bucket_end": check_time.strftime("%Y-%m-%dT%H:%M:%S"),
                "plant": plant_name,
                "inverter": inverter,
                "power_at_end": power_current,
                "threshold_used": threshold_percent,
                "checked_at": get_now_pk().isoformat()
            }

            # 1. DOWN DETECTION
            # WHAT: Both start and end power are zero
            # Get previous power for comparison
            power_previous = 0
            if inverter in previous_lookup:
                power_previous = previous_lookup[inverter].get("Inverter_P_abd", 0)

            if power_current == 0 and power_previous == 0:
                # Create DOWN alarm
                alarm = alarm_base.copy()
                alarm.update({
                    "status": "Inverter Down",
                    "power_at_start": power_previous,
                    "percent_change": 0
                })
                inverter_alarms.append(alarm)
                
                logging.debug(
                    f"   ⚠️  DOWN: {inverter} | "
                    f"Power: {power_previous:.2f} → {power_current:.2f} kW"
                )
                continue

            # 2. STUCK DETECTION (current power > 0)
            # Find matching inverter in previous data
            if inverter in previous_lookup:
                # Waking up Case: 0 -> >0
                if power_previous == 0 and power_current > 0:
                    logging.debug(f"   🌅 {inverter} is waking up (0 -> {power_current:.2f}) - skipping alarm")
                    continue
                
                # Calculate absolute % change
                # Handle division by zero just in case, though power_previous > 0 here
                if power_previous > 0:
                    power_change = abs(power_current - power_previous)
                    percent_change = (power_change / power_previous) * 100
                    
                    # Check if STUCK (within +/- threshold)
                    if percent_change <= threshold_percent:
                        # Create STUCK alarm
                        alarm = alarm_base.copy()
                        alarm.update({
                            "status": "Inverter Stuck",
                            "power_at_start": power_previous,
                            "percent_change": round(percent_change, 2)
                        })
                        inverter_alarms.append(alarm)
                        
                        logging.debug(
                            f"   ⚠️  STUCK: {inverter} | "
                            f"Power: {power_previous:.2f} → {power_current:.2f} kW | "
                            f"Change: {percent_change:.2f}% <= {threshold_percent}%"
                        )
                    else:
                        logging.debug(
                            f"   ✅ OK: {inverter} | "
                            f"Change: {percent_change:.2f}% > {threshold_percent}%"
                        )
                else:
                    # power_previous is 0 but power_current is also 0? 
                    # This case is handled by DOWN detection above.
                    pass
            else:
                logging.debug(f"   ⚠️  No previous data for {inverter} - skipping Stuck check")
        
        return inverter_alarms


# ============================================================================
# TESTING / DEMO
# ============================================================================

# if __name__ == "__main__":
#     """
#     Test inverter checker
    
#     RUN: python inverter_checker.py
#     WHY: Verify inverter STUCK detection logic works
#     """
#     from utils import setup_logging, calculate_check_timestamp
    
#     print("=" * 60)
#     print("TESTING INVERTER CHECKER")
#     print("=" * 60)
    
#     # Setup logging
#     setup_logging("test_inverter_checker.log")
    
#     # Initialize database
#     print("\n1️⃣ Connecting to database...")
#     db = DatabaseManager()
#     if not db.connect():
#         print("   ❌ Connection failed - check MongoDB is running")
#         exit(1)
#     print("   ✅ Connected!")
    
#     # Get config
#     print("\n2️⃣ Loading configuration...")
#     cfg = db.get_config()
#     print(f"   Plants: {len(cfg['plant_names'])}")
#     print(f"   Inverter threshold: {cfg['inverter_threshold']}%")
    
#     # Initialize inverter checker
#     print("\n3️⃣ Initializing inverter checker...")
#     inv_checker = InverterChecker(db)
#     print("   ✅ Inverter checker ready!")
    
#     # Test with current time
#     print("\n4️⃣ Testing inverter check...")
#     current_time = get_now_pk()
#     check_time = calculate_check_timestamp(current_time)
#     print(f"   Current time: {current_time.strftime('%H:%M:%S')}")
#     print(f"   Check time: {check_time.strftime('%H:%M:%S')}")
#     print(f"   Previous time: {(check_time - timedelta(minutes=30)).strftime('%H:%M:%S')}")
    
#     # Check first plant
#     test_plant = cfg['plant_names'][0] if cfg['plant_names'] else "Packages_Mall"
#     print(f"\n5️⃣ Checking {test_plant}...")
    
#     inverter_alarms = inv_checker.check_plant(
#         plant_name=test_plant,
#         check_time=check_time,
#         threshold_percent=cfg['inverter_threshold']
#     )
    
#     print(f"\n📊 RESULTS:")
#     print(f"   Plant: {test_plant}")
#     print(f"   Check time: {check_time.strftime('%Y-%m-%d %H:%M')}")
#     print(f"   Inverter alarms found: {len(inverter_alarms)}")
    
#     if inverter_alarms:
#         print(f"\n   ⚠️  Inverter Alarm Details:")
#         for i, inv in enumerate(inverter_alarms[:10], 1):  # Show first 10
#             print(f"      {i}. {inv['inverter']} | Status: {inv['status']}")
#             print(f"         Power: {inv['power_at_start']:.2f} → {inv['power_at_end']:.2f} kW")
#             if inv['status'] == "Inverter Stuck":
#                 print(f"         Change: {inv['percent_change']:.2f}% (threshold: {inv['threshold_used']}%)")
#         if len(inverter_alarms) > 10:
#             print(f"      ... and {len(inverter_alarms) - 10} more")
    
#     # Disconnect
#     print("\n6️⃣ Disconnecting...")
#     db.disconnect()
#     print("   ✅ Done!")
    
#     print("\n" + "=" * 60)
#     print("✅ INVERTER CHECKER TEST COMPLETE!")
#     print("=" * 60)
