"""Static festival data (map, schedule, setlists). Edit festival.json, not this file."""
import json
import os
from datetime import datetime
from pathlib import Path

_data = json.loads((Path(__file__).parent / "festival.json").read_text())
SONGS_DIR = Path(__file__).parent.parent / "data" / "songs"  # studio tracks: <songPlayId>.mp3 (gitignored)

FESTIVAL = _data["festival"]
PERFORMANCES = []
SONG_PLAYS = {}  # id -> SongPlay dict as in contract, plus "audioPath" and "startsAtDt"
for p in _data["performances"]:
    setlist = []
    for s in p["setlist"]:
        sp = {**s, "performanceId": p["id"], "artist": p["artist"],
              "audioUrl": f"{os.environ.get('PUBLIC_API_URL', 'http://localhost:8000')}/media/songs/{s['id']}.mp3"}
        SONG_PLAYS[s["id"]] = {**sp, "audioPath": SONGS_DIR / f"{s['id']}.mp3", "startsAtDt": datetime.fromisoformat(s["startsAt"])}
        setlist.append(sp)
    PERFORMANCES.append({**p, "setlist": setlist})


def song_play(id):
    """Public SongPlay (contract shape) or None."""
    sp = SONG_PLAYS.get(id)
    return sp and {k: v for k, v in sp.items() if k not in ("audioPath", "startsAtDt")}


def to_map_xy(lat, lng):
    # ponytail: flat projection, fine for a festival-sized area
    b = FESTIVAL["bounds"]
    return (lng - b["west"]) / (b["east"] - b["west"]), (b["north"] - lat) / (b["north"] - b["south"])


def inside(lat, lng, when):
    x, y = to_map_xy(lat, lng)
    return 0 <= x <= 1 and 0 <= y <= 1 and datetime.fromisoformat(FESTIVAL["startsAt"]) <= when <= datetime.fromisoformat(FESTIVAL["endsAt"])
