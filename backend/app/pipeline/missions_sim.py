"""Crowd simulation for the demo (BE3): how a crowd films a night with and without missions.

Everything is read from app/festival.json at run time (stages, places, schedule, setlists),
so the simulation follows whatever the map and schedule currently are.

    python3 backend/app/pipeline/missions_sim.py [out.html | out.json]

Prints the coverage with and without missions. With a path it also writes both runs:
  .html  the demo viewer (missions_sim.html with the data inside): map, feed, video details, leaderboard
  .json  the raw data: contract-shaped Videos (plus a "sim" block), the missions offered and each decision

The filter verdict ("vla") and the points are SIMULATED here: filter.py is still a stub
and the backend has no points yet.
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
NO_METADATA = 0.05  # share of uploads rejected as missing_metadata (re-shared files)
NOT_FESTIVAL = 0.05  # share of uploads the simulated filter rejects
POINTS_VIDEO, POINTS_MISSION = 10, 50
NAMES = ["ana", "mihai", "ioana", "andrei", "maria", "vlad", "elena", "radu", "bianca", "alex",
         "daria", "tudor", "sara", "matei", "irina", "luca", "teo", "david", "carla", "rares"]
SHOTS = ["stage close-up", "stage wide", "crowd", "artist on the screens"]
NOT_FESTIVAL_SHOTS = ["selfie, no stage visible", "food stand", "walking, ground only", "dark frame"]


def load_festival() -> tuple[dict, list[dict]]:
    data = json.loads((Path(__file__).resolve().parents[1] / "festival.json").read_text())
    return data["festival"], data["performances"]


def simulate(festival, performances, with_missions, seed=0) -> dict:
    """One simulated night: {"videos": Video dicts + "sim" block, "missions": offered Missions, "decisions": [...]}."""
    rng = random.Random(seed)
    stages = {s["id"]: s for s in festival["stages"]}
    videos, missions, decisions = [], {}, []
    for p in performances:
        (cx, cy), _ = M.stage_spots(stages[p["stageId"]])
        people = {f"sim_{p['id']}_{i}": [_clamp(rng.gauss(cx, SPREAD)), _clamp(rng.gauss(cy, SPREAD))] for i in range(CROWD)}
        tick, end = M._tick(M._t(p["startsAt"])), M._t(p["endsAt"])
        while tick < end:
            seen = list(videos)  # missions only know what was filmed before this tick
            for i, (user, pos) in enumerate(people.items()):
                took, name = None, f"{NAMES[i % len(NAMES)]}{i}"
                if with_missions:
                    offered = M.missions_for_user(user, festival, [p], seen, tick)
                    missions.update({m["id"]: {k: v for k, v in m.items() if k != "completed"} for m in offered})
                    todo = [m for m in offered if not m["completed"]]
                    if todo and rng.random() < ACCEPT:
                        took = rng.choice(todo)
                        pos[0] = _clamp(took["x"] + rng.uniform(-0.5, 0.5) * took["radius"])
                        pos[1] = _clamp(took["y"] + rng.uniform(-0.5, 0.5) * took["radius"])
                    decisions.append({"at": tick.isoformat(), "userId": user, "username": name, "offered": [m["id"] for m in offered],
                                      "took": took and took["id"]})
                if not took and rng.random() > FILM:
                    continue  # people on a mission always film; the rest film now and then
                captured = tick + timedelta(seconds=rng.uniform(0, M.TICK_S))
                song = next((s for s in p["setlist"] if 0 <= (captured - M._t(s["startsAt"])).total_seconds() < s["durationS"]), None)
                if not song:
                    continue
                into = (captured - M._t(song["startsAt"])).total_seconds()
                length = round(min(rng.uniform(*CLIP_S), song["durationS"] - into), 1)
                reason, vla = _upload_check(rng)
                ok = reason is None
                videos.append({
                    "id": f"v_sim_{len(videos)}", "userId": user, "username": name,
                    "status": "accepted" if ok else "rejected", "rejectReason": reason,
                    "uploadedAt": captured.isoformat(), "capturedAt": captured.isoformat(), "durationS": length,
                    "url": "", "thumbnailUrl": None, "location": {"x": round(pos[0], 4), "y": round(pos[1], 4), "source": "metadata"},
                    "segments": [{"songPlayId": song["id"], "songStartS": round(into, 1), "videoStartS": 0, "durationS": length}] if ok else [],
                    "missionId": took and took["id"],
                    "sim": {"vla": vla, "points": ok * (POINTS_VIDEO + POINTS_MISSION * bool(took))},
                })
            tick += timedelta(seconds=M.TICK_S)
    return {"videos": videos, "missions": list(missions.values()), "decisions": decisions}


def _upload_check(rng) -> tuple[str | None, dict | None]:
    """Simulated pipeline verdict: (rejectReason or None, what the video filter would say or None if it never ran)."""
    r = rng.random()
    if r < NO_METADATA:
        return "missing_metadata", None
    confidence = round(rng.uniform(0.8, 0.99), 2)
    if r < NO_METADATA + NOT_FESTIVAL:
        return "not_festival", {"festival": False, "confidence": confidence, "shot": rng.choice(NOT_FESTIVAL_SHOTS)}
    return None, {"festival": True, "confidence": confidence, "shot": rng.choice(SHOTS)}


def coverage(festival, performances, videos) -> dict:
    """The pitch numbers: angles covered per song (out of 5) and videos filmed from sponsor spots."""
    stages = {s["id"]: s for s in festival["stages"]}
    per_song = []
    for p in performances:
        _, spots = M.stage_spots(stages[p["stageId"]])
        for s in p["setlist"]:
            on = [v["location"] for v in videos if v["status"] == "accepted" and any(g["songPlayId"] == s["id"] for g in v["segments"])]
            per_song.append(sum(any(M._dist(loc, {"x": x, "y": y}) <= M.ANGLE_RADIUS for loc in on) for _, x, y in spots))
    sponsors = [pl for pl in festival["places"] if pl["kind"] == "sponsor"]
    return {
        "videos": len(videos),
        "accepted": sum(v["status"] == "accepted" for v in videos),
        "anglesPerSong": round(sum(per_song) / len(per_song), 2) if per_song else 0,
        "songsWithAllAngles": sum(n == len(M.ANGLES) for n in per_song),
        "songs": len(per_song),
        "sponsorVideos": sum(v["status"] == "accepted" and any(M._dist(v["location"], pl) <= M.BRAND_RADIUS for pl in sponsors)
                             for v in videos),
    }


def _clamp(x) -> float:
    return min(1.0, max(0.0, x))


if __name__ == "__main__":
    festival, performances = load_festival()
    out = {"festival": festival, "performances": performances, "runs": {}}
    for name, flag in (("withoutMissions", False), ("withMissions", True)):
        run = simulate(festival, performances, flag)
        run["coverage"] = coverage(festival, performances, run["videos"])
        out["runs"][name] = run
        print(name, run["coverage"])
    if len(sys.argv) > 1:
        path, data = Path(sys.argv[1]), json.dumps(out)
        if path.suffix == ".html":
            data = Path(__file__).with_suffix(".html").read_text().replace("/*DATA*/null", data.replace("</", "<\\/"))
        path.write_text(data)
        print("wrote", path)
