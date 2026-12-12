# Owner: BE3 (stoicescueric). Stub: replace with real ffprobe/exiftool parsing, see ORGANIZATION.md "Metadata parsing rules".
from datetime import datetime


def read_metadata(path):
    """-> {"capturedAt": tz-aware datetime, "lat": float, "lng": float, "durationS": float} or None if unusable."""
    return {"capturedAt": datetime.fromisoformat("2025-07-10T22:05:10+03:00"), "lat": 43.9520, "lng": 28.6370, "durationS": 60.0}
