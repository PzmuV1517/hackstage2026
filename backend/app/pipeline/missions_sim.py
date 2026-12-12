"""Crowd simulation for the demo (BE3): how a crowd films a night with and without missions.

Everything is read from app/festival.json at run time (stages, places, schedule, setlists),
so the simulation follows whatever the map and schedule currently are.

    python3 backend/app/pipeline/missions_sim.py [out.json]

Prints the coverage with and without missions. With a path, also writes both runs as
contract-shaped Video lists, ready to draw on a map or load into the database.
"""
import json
import random
import sys
from datetime import datetime, timedelta
from pathlib import Path

try:
    from app.pipeline import missions as M
except ImportError:  # run as a script
    import missions as M

CROWD = 200  # simulated people per show
FILM = 0.3  # chance a person films during a 10-minute tick
ACCEPT = 0.25  # chance a person walks to one of their missions in a tick
SPREAD = 0.03  # how tightly the crowd packs around the centre (map units)
CLIP_S = (15, 60)  # video length range


def load_festival() -> tuple[dict, list[dict]]:
    data = json.loads((Path(__file__).resolve().parents[1] / "festival.json").read_text())
    return data["festival"], data["performances"]


def simulate(festival, performances, with_missions, seed=0) -> list[dict]:
    """Accepted Video dicts (contract shape) for every show, tick by tick."""
    rng = random.Random(seed)
    stages = {s["id"]: s for s in festival["stages"]}
    videos = []
    for p in performances:
        (cx, cy), _ = M.stage_spots(stages[p["stageId"]])
        people = {f"sim_{p['id']}_{i}": [_clamp(rng.gauss(cx, SPREAD)), _clamp(rng.gauss(cy, SPREAD))] for i in range(CROWD)}
        tick, end = M._tick(M._t(p["startsAt"])), M._t(p["endsAt"])
        while tick < end:
            seen = list(videos)  # missions only know what was filmed before this tick
            for user, pos in people.items():
                if with_missions and rng.random() < ACCEPT:
                    todo = [m for m in M.missions_for_user(user, festival, [p], seen, tick) if not m["completed"]]
                    if todo:
                        m = rng.choice(todo)
                        pos[0] = _clamp(m["x"] + rng.uniform(-0.5, 0.5) * m["radius"])
                        pos[1] = _clamp(m["y"] + rng.uniform(-0.5, 0.5) * m["radius"])
                elif rng.random() > FILM:
                    continue  # people on a mission always film; the rest film now and then
                captured = tick + timedelta(seconds=rng.uniform(0, M.TICK_S))
                song = next((s for s in p["setlist"] if 0 <= (captured - M._t(s["startsAt"])).total_seconds() < s["durationS"]), None)
                if not song:
                    continue
                into = (captured - M._t(song["startsAt"])).total_seconds()
                length = min(rng.uniform(*CLIP_S), song["durationS"] - into)
                videos.append({
                    "id": f"v_sim_{len(videos)}", "userId": user, "username": user, "status": "accepted", "rejectReason": None,
                    "uploadedAt": captured.isoformat(), "capturedAt": captured.isoformat(), "durationS": round(length, 1),
                    "url": "", "thumbnailUrl": None, "location": {"x": round(pos[0], 4), "y": round(pos[1], 4), "source": "metadata"},
                    "segments": [{"songPlayId": song["id"], "songStartS": round(into, 1), "videoStartS": 0, "durationS": round(length, 1)}],
                    "missionId": None,
                })
            tick += timedelta(seconds=M.TICK_S)
    return videos


def coverage(festival, performances, videos) -> dict:
    """The pitch numbers: angles covered per song (out of 5) and videos filmed from sponsor spots."""
    stages = {s["id"]: s for s in festival["stages"]}
    per_song = []
    for p in performances:
        _, spots = M.stage_spots(stages[p["stageId"]])
        for s in p["setlist"]:
            on = [v["location"] for v in videos if any(g["songPlayId"] == s["id"] for g in v["segments"])]
            per_song.append(sum(any(M._dist(loc, {"x": x, "y": y}) <= M.ANGLE_RADIUS for loc in on) for _, x, y in spots))
    sponsors = [pl for pl in festival["places"] if pl["kind"] == "sponsor"]
    return {
        "videos": len(videos),
        "anglesPerSong": round(sum(per_song) / len(per_song), 2) if per_song else 0,
        "songsWithAllAngles": sum(n == len(M.ANGLES) for n in per_song),
        "songs": len(per_song),
        "sponsorVideos": sum(any(M._dist(v["location"], pl) <= M.BRAND_RADIUS for pl in sponsors) for v in videos),
    }


def _clamp(x) -> float:
    return min(1.0, max(0.0, x))


if __name__ == "__main__":
    festival, performances = load_festival()
    out = {}
    for name, flag in (("withoutMissions", False), ("withMissions", True)):
        videos = simulate(festival, performances, flag)
        out[name] = {"coverage": coverage(festival, performances, videos), "videos": videos}
        print(name, out[name]["coverage"])
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(json.dumps(out))
        print("wrote", sys.argv[1])
