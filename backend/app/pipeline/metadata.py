# Owner: BE3 (stoicescueric). Stub: replace with real ffprobe/exiftool parsing, see ORGANIZATION.md "Metadata parsing rules".
from datetime import datetime


def read_metadata(path):
    """-> {"capturedAt": tz-aware datetime, "lat": float, "lng": float, "durationS": float} or None if unusable."""
    return {"capturedAt": datetime.fromisoformat("2026-07-10T23:38:23+03:00"), "lat": 43.9641, "lng": 28.6421, "durationS": 60.0}
