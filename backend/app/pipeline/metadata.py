"""Recording time + GPS from the video file. Owner: BE3 (stoicescueric); written by BE1 while BE3 was busy.

Strict on purpose: a value that is missing, zero, from 1904/1970, in the future or too imprecise counts as
missing. No location -> run.py tries AprilTags; no time -> the video is rejected as missing_metadata.
"""
import json
import re
import subprocess
from datetime import datetime, timedelta, timezone

MAX_ACCURACY_M = 200  # ponytail: GPS worse than this can't place a camera on a festival map; tune if too strict
EARLIEST = datetime(2000, 1, 1, tzinfo=timezone.utc)  # catches the 1904 (QuickTime) / 1970 (Unix) zero dates
TIME_KEYS = ("com.apple.quicktime.creationdate", "creation_time")  # creationdate first: has a timezone, creation_time can be the export time
LOCATION_KEYS = ("com.apple.quicktime.location.iso6709", "location", "location-eng")  # iOS, Android
ACCURACY_KEY = "com.apple.quicktime.location.accuracy.horizontal"
ISO6709 = re.compile(r"([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)")


def probe(path):
    """-> (tags, durationS). Format tags win over stream tags; keys lower-cased."""
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration:format_tags:stream_tags", "-of", "json", str(path)],
                         capture_output=True, text=True)
    data = json.loads(out.stdout or "{}")
    tags = {}
    for s in data.get("streams", []):
        tags.update({k.lower(): v for k, v in s.get("tags", {}).items() if k.lower() not in tags})
    fmt = data.get("format", {})
    tags.update({k.lower(): v for k, v in fmt.get("tags", {}).items()})
    return tags, float(fmt["duration"]) if fmt.get("duration") else None


def parse_time(tags, now):
    for key in TIME_KEYS:
        try:
            t = datetime.fromisoformat(tags[key].strip())
        except (KeyError, ValueError):
            continue
        t = t if t.tzinfo else t.replace(tzinfo=timezone.utc)  # creation_time without offset is UTC
        if EARLIEST <= t <= now + timedelta(days=1):
            return t
    return None


def parse_location(tags):
    if float(tags.get(ACCURACY_KEY, 0) or 0) > MAX_ACCURACY_M:
        return None
    for key in LOCATION_KEYS:
        m = ISO6709.match(tags.get(key, "").strip())
        if m:
            lat, lng = float(m[1]), float(m[2])
            if -90 <= lat <= 90 and -180 <= lng <= 180 and (abs(lat) > 1e-6 or abs(lng) > 1e-6):
                return lat, lng
    return None


def read_metadata(path):
    """-> {"capturedAt": tz-aware datetime, "lat": float|None, "lng": float|None, "durationS": float} or None if no usable time."""
    tags, duration = probe(path)
    captured = parse_time(tags, datetime.now(timezone.utc))
    if not captured:
        return None
    lat, lng = parse_location(tags) or (None, None)
    return {"capturedAt": captured, "lat": lat, "lng": lng, "durationS": duration}


if __name__ == "__main__":  # self-check with the tags of the real demo clips: python3 -m app.pipeline.metadata (from backend/)
    now = datetime(2026, 12, 12, tzinfo=timezone.utc)
    img7753 = {"creation_time": "2026-07-10T20:38:23.000000Z", "com.apple.quicktime.location.iso6709": "+43.9641+028.6421+017.577/",
               "com.apple.quicktime.location.accuracy.horizontal": "11.428904", "com.apple.quicktime.creationdate": "2026-07-10T23:38:23+0300"}
    img3078 = {"creation_time": "2026-07-12T14:49:46.000000Z", "com.apple.quicktime.location.iso6709": "+43.9631+028.6425/",
               "com.apple.quicktime.location.accuracy.horizontal": "1344.476369", "com.apple.quicktime.creationdate": "2026-07-11T01:35:45+0300"}
    assert parse_time(img7753, now).isoformat() == "2026-07-10T23:38:23+03:00"
    assert parse_time(img3078, now).isoformat() == "2026-07-11T01:35:45+03:00", "creationdate beats the export time"
    assert parse_location(img7753) == (43.9641, 28.6421)
    assert parse_location(img3078) is None, "1344 m accuracy is too vague"
    assert parse_location({"location": "+43.9641+028.6421/"}) == (43.9641, 28.6421), "Android"
    assert parse_location({"location": "+00.0000+000.0000/"}) is None
    assert parse_time({"creation_time": "1904-01-01T00:00:00.000000Z"}, now) is None
    assert parse_time({"creation_time": "1970-01-01T00:00:00.000000Z"}, now) is None
    assert parse_time({"creation_time": "2030-01-01T00:00:00.000000Z"}, now) is None
    assert parse_time({"creation_time": "2026-07-10T20:38:23"}, now).tzinfo == timezone.utc
    assert parse_time({}, now) is None and parse_location({}) is None
    print("metadata self-check OK")
