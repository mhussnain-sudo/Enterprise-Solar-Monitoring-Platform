"""
PV Checker - PV String DOWN Detection
======================================

This file contains the logic to detect PV strings that are DOWN.

DETECTION CRITERIA:
1. PV must be configured (Deviation_SY_PV_inverter != -1 AND pv_Capacity != 0)
2. Sum of PV power over consecutive hours must be <= 0
3. Check last N hours (e.g., 3 hours: 8:00, 7:00, 6:00, 5:00)

OUTPUT FORMAT:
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
"""

import logging
from datetime import datetime
from typing import List, Dict, Any, Optional

import config
from utils import get_timestamps_to_check, get_now_pk
from db_manager import DatabaseManager


# ============================================================================
# PV CHECKER CLASS
# ============================================================================

class PVChecker:
    """
    Detects PV strings that are DOWN
    
    WHAT: Analyzes PV string data to find DOWN strings
    WHY: Alert when PV strings stop producing power
    
    HOW IT WORKS:
    1. Get data for last N hours (e.g., 3 hours)
    2. For each inverter → For each PV string:
       a) Check if configured (Deviation_SY_PV_inverter != -1 AND pv_Capacity != 0)
       b) Sum power over all hours
       c) If sum <= 0 → PV is DOWN
    3. Return list of DOWN PVs
    """
    
    def __init__(self, db_manager: DatabaseManager):
        """
        Initialize PV checker
        
        Args:
            db_manager (DatabaseManager): Database manager instance
        
        Example:
            >>> db = DatabaseManager()
            >>> db.connect()
            >>> pv_checker = PVChecker(db)
        """
        self.db = db_manager
        logging.info("✅ PVChecker initialized")
    
    
    def check_plant(
        self,
        plant_name: str,
        check_time: datetime,
        consecutive_hours: int
    ) -> List[Dict[str, Any]]:
        """
        Check all PV strings in a plant for DOWN status
        
        WHAT: Main function to detect DOWN PVs in one plant
        WHY: Centralize all PV checking logic
        
        PROCESS:
        1. Get timestamps to check (e.g., [8:00, 7:00, 6:00, 5:00])
        2. Fetch data for each timestamp
        3. Aggregate PV power over all timestamps
        4. Identify DOWN PVs (sum <= 0)
        5. Format results
        
        Args:
            plant_name (str): Plant to check (e.g., "Packages_Mall")
            check_time (datetime): Data timestamp to check (e.g., 8:00)
            consecutive_hours (int): How many hours to check (e.g., 3)
        
        Returns:
            List[dict]: List of DOWN PV alarms, each formatted as:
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
        
        Example:
            >>> pv_checker = PVChecker(db)
            >>> check_time = datetime(2026, 2, 17, 8, 0)
            >>> down_pvs = pv_checker.check_plant("Packages_Mall", check_time, 3)
            >>> print(f"Found {len(down_pvs)} DOWN PVs")
        
        DEBUG:
            - If no data → Check plant_name and timestamps
            - If wrong PVs flagged → Check consecutive_hours value
            - If missing PVs → Check Deviation_SY_PV_inverter field
        """
        logging.info(f"🔍 Checking PV strings for {plant_name} at {check_time.strftime('%H:%M')}")
        
        # Step 1: Get timestamps to check
        # EXAMPLE: check_time=8:00, consecutive_hours=3
        # RESULT: [8:00, 7:00, 6:00, 5:00]
        timestamps = get_timestamps_to_check(check_time, consecutive_hours)
        logging.debug(f"   Checking {len(timestamps)} timestamps: {[t.strftime('%H:%M') for t in timestamps]}")
        
        # Step 2: Fetch data for all timestamps
        # WHY: Need multiple hours of data to detect DOWN
        all_data = []
        for ts in timestamps:
            data = self.db.get_plant_data(plant_name, ts)
            if data:
                all_data.append(data)
            else:
                logging.warning(f"   ⚠️  No data for {plant_name} at {ts.strftime('%H:%M')}")
        
        if not all_data:
            logging.warning(f"   ❌ No data found for {plant_name} in any timestamp")
            return []
        
        logging.debug(f"   ✅ Found data for {len(all_data)}/{len(timestamps)} timestamps")
        
        # Step 3: Aggregate PV power across all timestamps
        # WHY: Need to sum power over consecutive hours
        pv_power_sums = self._aggregate_pv_power(all_data)
        
        # Step 4: Identify DOWN PVs
        # WHY: Find PVs with zero power over all hours
        down_pvs = self._identify_down_pvs(
            pv_power_sums,
            plant_name,
            check_time
        )
        
        if down_pvs:
            logging.info(f"   ⚠️  Found {len(down_pvs)} DOWN PVs in {plant_name}")
        else:
            logging.info(f"   ✅ No DOWN PVs in {plant_name}")
        
        return down_pvs
    
    
    def _aggregate_pv_power(
        self,
        all_data: List[Dict[str, Any]]
    ) -> Dict[str, Dict[str, Any]]:
        """
        Aggregate PV power across multiple timestamps
        
        WHAT: Sum PV power over consecutive hours
        WHY: Need total power to determine if PV is DOWN
        
        LOGIC:
        - For each timestamp's data
        - For each inverter → For each MPPT → For each PV string
        - Sum the pv_P_abd (PV power) across all timestamps
        - Track capacity and Deviation_SY_PV_inverter from latest data
        
        Args:
            all_data (list): List of plant data documents from different timestamps
        
        Returns:
            dict: Aggregated PV data, structured as:
                {
                    "inverter_id|mppt_id|pv_id": {
                        "inverter_id": "21010738716TK2900029",
                        "mppt_id": "MPPT5",
                        "pv_id": "pv9",
                        "total_power": 0.0,  # Sum across all hours
                        "capacity": 6.12,
                        "deviation": -1  # From Deviation_SY_PV_inverter
                    },
                    ...
                }
        
        Example:
            >>> all_data = [data_8am, data_7am, data_6am, data_5am]
            >>> pv_sums = self._aggregate_pv_power(all_data)
            >>> print(pv_sums["INV123|MPPT1|pv1"]["total_power"])
            0.0  # Sum of power at 8am, 7am, 6am, 5am
        
        DEBUG:
            - If wrong sums → Check pv_P_abd field name
            - If missing PVs → Check data structure (sns → mpptsData → pvs)
        """
        # Dictionary to store aggregated data
        # KEY: "inverter_id|mppt_id|pv_id"
        # VALUE: {inverter_id, mppt_id, pv_id, total_power, capacity, deviation}
        pv_aggregated = {}
        
        # Process each timestamp's data
        for data_doc in all_data:
            # Get inverter list
            # STRUCTURE: data_doc["sns"] = list of inverters
            inverters = data_doc.get("sns", [])
            
            for inverter in inverters:
                # CRITICAL: Use "snid" not "sn" (matches actual DB structure)
                inverter_id = inverter.get("snid", "")
                
                # Get MPPT list
                # CRITICAL: Use "mppts" not "mpptsData" (matches actual DB structure)
                mppts = inverter.get("mppts", [])
                
                for mppt in mppts:
                    # CRITICAL: Use "mpptId" not "mppt" (matches actual DB structure)
                    mppt_id = mppt.get("mpptId", "")
                    
                    # Get PV string list
                    # STRUCTURE: mppt["pvs"] = list of PV strings
                    pvs = mppt.get("pvs", [])
                    
                    for pv in pvs:
                        # CRITICAL: Use "pvId" not "pv" (matches actual DB structure)
                        pv_id = pv.get("pvId", "")
                        
                        # Create unique key
                        # WHY: Identify each PV string uniquely
                        key = f"{inverter_id}|{mppt_id}|{pv_id}"
                        
                        # Initialize if first time seeing this PV
                        if key not in pv_aggregated:
                            pv_aggregated[key] = {
                                "inverter_id": inverter_id,
                                "mppt_id": mppt_id,
                                "pv_id": pv_id,
                                "total_power": 0.0,
                                "capacity": pv.get("pv_Capacity", 0),
                                "deviation": pv.get("Deviation_SY_PV_inverter", 0)
                            }
                        
                        # Add power from this timestamp
                        # WHAT: pv_P_abd = PV power in kW
                        power = pv.get("pv_P_abd", 0)
                        pv_aggregated[key]["total_power"] += power
        
        logging.debug(f"   📊 Aggregated {len(pv_aggregated)} unique PV strings")
        return pv_aggregated
    
    
    def _identify_down_pvs(
        self,
        pv_power_sums: Dict[str, Dict[str, Any]],
        plant_name: str,
        check_time: datetime
    ) -> List[Dict[str, Any]]:
        """
        Identify which PV strings are DOWN
        
        WHAT: Filter PVs based on DOWN criteria
        WHY: Only flag truly DOWN PVs (configured + zero power)
        
        CRITERIA:
        1. PV must be configured: Deviation_SY_PV_inverter != -1 AND pv_Capacity != 0
        2. Total power over all hours must be <= 0
        
        Args:
            pv_power_sums (dict): Aggregated PV data from _aggregate_pv_power()
            plant_name (str): Plant name
            check_time (datetime): Data timestamp
        
        Returns:
            list: List of DOWN PV alarm documents
        
        Example:
            >>> pv_sums = {
            ...     "INV1|MPPT1|pv1": {
            ...         "deviation": 0,  # Configured
            ...         "total_power": 0.0,  # Zero power
            ...         ...
            ...     },
            ...     "INV1|MPPT1|pv2": {
            ...         "deviation": -1,  # Unconfigured - SKIP
            ...         "total_power": 0.0,
            ...         ...
            ...     }
            ... }
            >>> down = self._identify_down_pvs(pv_sums, "Test", datetime.now())
            >>> len(down)
            1  # Only pv1, not pv2 (unconfigured)
        
        DEBUG:
            - If flagging unconfigured PVs → Check deviation != -1 and capacity != 0 logic
            - If missing DOWN PVs → Check total_power <= threshold
        """
        down_pvs = []
        
        for key, pv_data in pv_power_sums.items():
            # Check 1: Is PV configured?
            # WHY: Skip unconfigured PVs (Deviation_SY_PV_inverter == -1 OR Capacity == 0)
            if pv_data["deviation"] == config.PV_UNCONFIGURED_FLAG or pv_data["capacity"] == 0:
                logging.debug(f"   ⏭️  Skipping unconfigured PV: {pv_data['pv_id']} (Deviation: {pv_data['deviation']}, Capacity: {pv_data['capacity']})")
                continue
            
            # Check 2: Is total power <= threshold?
            # WHY: If sum of power over all hours is 0, PV is DOWN
            if pv_data["total_power"] <= config.PV_DOWN_THRESHOLD:
                # PV is DOWN! Create alarm document
                alarm = {
                    "timestamp": check_time.strftime("%Y-%m-%dT%H:%M:%S"),
                    # WHAT: Data timestamp (e.g., "2026-02-16T12:00:00")
                    
                    "plant": plant_name,
                    # WHAT: Plant name
                    
                    "inverter": pv_data["inverter_id"],
                    # WHAT: Inverter serial number
                    
                    "mppt": pv_data["mppt_id"],
                    # WHAT: MPPT ID (e.g., "MPPT5")
                    
                    "string": pv_data["pv_id"],
                    # WHAT: PV string ID (e.g., "pv9")
                    
                    "capacity": pv_data["capacity"],
                    # WHAT: PV capacity in kW
                    
                    "status": "PV Down",
                    # WHAT: Fixed status
                    
                    "checked_at": get_now_pk().isoformat()
                    # WHAT: When we detected this
                }
                
                down_pvs.append(alarm)
                
                logging.debug(
                    f"   ⚠️  DOWN: {pv_data['inverter_id']} | "
                    f"{pv_data['mppt_id']} | {pv_data['pv_id']} | "
                    f"Power: {pv_data['total_power']:.2f} kW"
                )
        
        return down_pvs


# ============================================================================
# TESTING / DEMO
# ============================================================================

if __name__ == "__main__":
    """
    Test PV checker
    
    RUN: python pv_checker.py
    WHY: Verify PV detection logic works
    """
    from utils import setup_logging, calculate_check_timestamp
    
    print("=" * 60)
    print("TESTING PV CHECKER")
    print("=" * 60)
    
    # Setup logging
    setup_logging("test_pv_checker.log")
    
    # Initialize database
    print("\n1️⃣ Connecting to database...")
    db = DatabaseManager()
    if not db.connect():
        print("   ❌ Connection failed - check MongoDB is running")
        exit(1)
    print("   ✅ Connected!")
    
    # Get config
    print("\n2️⃣ Loading configuration...")
    cfg = db.get_config()
    print(f"   Plants: {len(cfg['plant_names'])}")
    print(f"   Consecutive hours: {cfg['consecutive_hours']}")
    
    # Initialize PV checker
    print("\n3️⃣ Initializing PV checker...")
    pv_checker = PVChecker(db)
    print("   ✅ PV checker ready!")
    
    # Test with current time
    print("\n4️⃣ Testing PV check...")
    current_time = get_now_pk()
    check_time = calculate_check_timestamp(current_time)
    print(f"   Current time: {current_time.strftime('%H:%M:%S')}")
    print(f"   Check time: {check_time.strftime('%H:%M:%S')}")
    
    # Check first plant
    test_plant = cfg['plant_names'][0] if cfg['plant_names'] else "Packages_Mall"
    print(f"\n5️⃣ Checking {test_plant}...")
    
    down_pvs = pv_checker.check_plant(
        plant_name=test_plant,
        check_time=check_time,
        consecutive_hours=cfg['consecutive_hours']
    )
    
    print(f"\n📊 RESULTS:")
    print(f"   Plant: {test_plant}")
    print(f"   Check time: {check_time.strftime('%Y-%m-%d %H:%M')}")
    print(f"   DOWN PVs found: {len(down_pvs)}")
    
    if down_pvs:
        print(f"\n   ⚠️  DOWN PV Details:")
        for i, pv in enumerate(down_pvs[:5], 1):  # Show first 5
            print(f"      {i}. {pv['inverter']} | {pv['mppt']} | {pv['string']}")
        if len(down_pvs) > 5:
            print(f"      ... and {len(down_pvs) - 5} more")
    
    # Disconnect
    print("\n6️⃣ Disconnecting...")
    db.disconnect()
    print("   ✅ Done!")
    
    print("\n" + "=" * 60)
    print("✅ PV CHECKER TEST COMPLETE!")
    print("=" * 60)
