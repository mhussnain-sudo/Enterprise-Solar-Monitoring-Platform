from pymongo import MongoClient

client = MongoClient("mongodb://localhost:27017/")

# Tags to sum for Power Sensor
tags_to_sum_power = [
    "active_power", "active_power_a", "active_power_b", "active_power_c", 
    "a_i", "a_u", "ab_u", "active_cap", "b_i", "b_u", "bc_u", "c_i", "c_u", 
    "ca_u", "forward_reactive_cap", "grid_frequency", "positive_active_peak", 
    "positive_active_power", "positive_active_top", "positive_active_valley", 
    "positive_reactive_peak", "positive_reactive_power", "positive_reactive_top", 
    "positive_reactive_valley", "power_factor", "reactive_power", 
    "reactive_power_a", "reactive_power_b", "reactive_power_c", 
    "reverse_active_cap", "reverse_active_peak", "reverse_active_power", 
    "reverse_active_top", "reverse_active_valley", "reverse_reactive_cap", 
    "reverse_reactive_peak", "reverse_reactive_power", "reverse_reactive_top", 
    "reverse_reactive_valley", "total_apparent_power"
]

# EMI tags
emi_sum_fields = [
    "radiant_line", "horiz_radiant_total", "horiz_radiant_line", "radiant_total"
]

emi_avg_fields = [
    "temperature", "wind_speed", "wind_direction", "pv_temperature"
]

# Go through each DB
for db_name in client.list_database_names():
    if not db_name.startswith("shams_") or db_name == "shams_admin":
        continue

    db = client[db_name]

    if "HR_OD_PRD" not in db.list_collection_names():
        print(f"⏩ Skipping {db_name} — HR_OD_PRD not found.")
        continue

    source = db["HR_OD_PRD"]
    target = db["DY_OD_PRD"]

    # Get last inserted Day in target collection
    last_entry = target.find_one(sort=[("Day", -1)], projection={"Day": 1})
    start_time_filter = last_entry["Day"] if last_entry else None

    # ========== POWER SENSOR PIPELINE ==========
    match_power = {
        "Device Type": "Power Sensor(Export+import meter)",
        "Day": {"$gt": start_time_filter} if start_time_filter else {"$exists": True}
    }

    group_power = {
        "_id": {
            "sn": "$sn", "Plant": "$Plant", "Province": "$Province", 
            "Latitude": "$Latitude", "Longitude": "$Longitude", 
            "Day": "$Day", "Device Type": "$Device Type"
        },
        **{tag: {"$sum": f"${tag}"} for tag in tags_to_sum_power}
    }

    project_power = {
        "_id": 0,
        "sn": "$_id.sn", "Plant": "$_id.Plant", "Province": "$_id.Province",
        "Latitude": "$_id.Latitude", "Longitude": "$_id.Longitude", 
        "Day": "$_id.Day", "Device Type": "$_id.Device Type",
        **{tag: 1 for tag in tags_to_sum_power}
    }

    try:
        power_result = list(source.aggregate([
            {"$match": match_power},
            {"$group": group_power},
            {"$project": project_power}
        ]))

        if power_result:
            target.insert_many(power_result, ordered=False)
            print(f"✅ {db_name} (Power Sensor): {len(power_result)} records inserted")
        else:
            print(f"⚠️ {db_name} (Power Sensor): No new data")
    except Exception as e:
        print(f"❌ {db_name} (Power Sensor): Error — {e}")

    # ========== EMI PIPELINE ==========
    match_emi = {
        "Device Type": "EMI",
        "Day": {"$gt": start_time_filter} if start_time_filter else {"$exists": True}
    }

    group_emi = {
        "_id": {
            "sn": "$sn", "Plant": "$Plant", "Province": "$Province", 
            "Latitude": "$Latitude", "Longitude": "$Longitude", 
            "Day": "$Day", "Device Type": "$Device Type", "devId": "$devId"
        },
        **{field: {"$sum": f"${field}"} for field in emi_sum_fields},
        **{field: {"$avg": f"${field}"} for field in emi_avg_fields}
    }

    project_emi = {
        "_id": 0,
        "sn": "$_id.sn", "Plant": "$_id.Plant", "Province": "$_id.Province",
        "Latitude": "$_id.Latitude", "Longitude": "$_id.Longitude", 
        "Day": "$_id.Day", "Device Type": "$_id.Device Type", "devId": "$_id.devId",
        **{field: 1 for field in emi_sum_fields + emi_avg_fields}
    }

    try:
        emi_result = list(source.aggregate([
            {"$match": match_emi},
            {"$group": group_emi},
            {"$project": project_emi}
        ]))

        if emi_result:
            target.insert_many(emi_result, ordered=False)
            print(f"✅ {db_name} (EMI): {len(emi_result)} records inserted")
        else:
            print(f"⚠️ {db_name} (EMI): No new data")
    except Exception as e:
        print(f"❌ {db_name} (EMI): Error — {e}")

print("🏁 Finished processing DY_OD_PRD for all shams_* databases.")