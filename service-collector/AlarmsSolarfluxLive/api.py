import pytz
from pymongo import MongoClient
from datetime import datetime, timedelta
import config
import os
from utils import get_now_pk

# MongoDB connection
client = None
db = None
collection = None

def get_db_connection():
    """Get or create MongoDB connection"""
    global client, db, collection
    
    if client is None:
        client = MongoClient(config.MONGO_URI, serverSelectionTimeoutMS=10000)
        db = client[config.DATABASE_NAME]
        collection = db[config.ALARM_COLLECTION]
    
    return collection

def get_latest_alarms_logic():
    """
    Get alarms for the latest 30-minute bucket
    
    Returns:
        {
            "bucket_time": "2026-02-17T15:00:00+05:00",
            "count": 584,
            "data": [...]
        }
    """
    try:
        col = get_db_connection()
        
        # Get current time in Asia/Karachi timezone
        pakistan_tz = pytz.timezone("Asia/Karachi")
        now = get_now_pk()
        
        # Determine bucket timestamp based on current minute
        # :15 to :44 → :00 bucket
        # :45 to :14 (next hour) → :30 bucket
        if 15 <= now.minute <= 44:
            bucket_time = now.replace(minute=0, second=0, microsecond=0)
        elif now.minute >= 45:
            bucket_time = now.replace(minute=30, second=0, microsecond=0)
        else:
            bucket_time = now.replace(minute=30, second=0, microsecond=0) - timedelta(hours=1)
        
        # Use YYYY-MM-DDTHH:MM:SS format (no offset) as requested
        bucket_time_str = bucket_time.strftime("%Y-%m-%dT%H:%M:%S")
        
        # Query for alarms with this timestamp
        query = {
            "$or": [
                {"timestamp": bucket_time_str},
                {"bucket_start": bucket_time_str},
                {"bucket_end": bucket_time_str}
            ]
        }
        
        alarms = list(col.find(query))
        
        # Convert ObjectId to string and ensure all time fields are in Karachi time
        for alarm in alarms:
            if "_id" in alarm:
                alarm["_id"] = str(alarm["_id"])
            
            # Specify keys that contain time information
            time_keys = ["timestamp", "bucket_start", "bucket_end", "checked_at", "created_at"]
            
            for key in alarm.keys():
                value = alarm[key]
                
                # Check if it's a datetime object
                if isinstance(value, datetime):
                    if value.tzinfo is None:
                        # Assume UTC if naive (common for MongoDB)
                        value = pytz.UTC.localize(value).astimezone(pakistan_tz)
                    else:
                        value = value.astimezone(pakistan_tz)
                    # Return format without offset
                    alarm[key] = value.strftime("%Y-%m-%dT%H:%M:%S")
                
                # Check if it's one of our time strings that needs format adjustment
                elif key in time_keys and isinstance(value, str):
                    try:
                        # Try to parse the date string
                        from dateutil.parser import parse as parse_date
                        dt = parse_date(value)
                        
                        if dt.tzinfo is None:
                            dt = pakistan_tz.localize(dt)
                        else:
                            dt = dt.astimezone(pakistan_tz)
                        
                        # Return format without offset
                        alarm[key] = dt.strftime("%Y-%m-%dT%H:%M:%S")
                    except (ValueError, ImportError, TypeError):
                        # If parsing fails, leave as is
                        pass
        
        return {
            "bucket_time": bucket_time_str,
            "count": len(alarms),
            "data": alarms,
            "status": "success"
        }
    
    except Exception as e:
        return {
            "status": "error",
            "message": str(e)
        }
