"""Replay moments built from uploaded videos, not from the setlist. Owner: BE1.

Videos synced to the same song are one moment (multicam). The rest are grouped by place (nearest stage)
and time (each video within GAP of the previous one in the group)."""
from datetime import datetime, timedelta

from app.festival import FESTIVAL, PERFORMANCES, SONG_PLAYS

GAP = timedelta(minutes=10)


def nearest_stage(x, y, stages=FESTIVAL["stages"]):
    if x is None:
        return None
    return min(stages, key=lambda s: (s["x"] - x) ** 2 + (s["y"] - y) ** 2)


def playing(stage, at, shows=PERFORMANCES):
    """The performance on this stage at this time, if the schedule knows one."""
    return next((p for p in shows if stage and p["stageId"] == stage["id"]
                 and datetime.fromisoformat(p["startsAt"]) <= at <= datetime.fromisoformat(p["endsAt"])), None)


def group(videos, stages=FESTIVAL["stages"]):
    """videos: dicts with id, capturedAt (datetime), x, y, songPlayId (or None). -> [[video, ...], ...]"""
    groups, by_song, loose = [], {}, []
    for v in videos:
        if v["songPlayId"] in SONG_PLAYS:
            by_song.setdefault(v["songPlayId"], []).append(v)
        elif v["capturedAt"]:
            loose.append(v)
    groups += by_song.values()
    open_groups = {}  # stage id -> current group
    for v in sorted(loose, key=lambda v: v["capturedAt"]):
        stage = nearest_stage(v["x"], v["y"], stages)
        key = stage["id"] if stage else None
        cur = open_groups.get(key)
        if cur and v["capturedAt"] - cur[-1]["capturedAt"] <= GAP:
            cur.append(v)
        else:
            open_groups[key] = [v]
            groups.append(open_groups[key])
    return groups


def describe(members, stages=FESTIVAL["stages"], shows=PERFORMANCES):
    """Title, stage name and time range for a group."""
    start = min(v["capturedAt"] for v in members if v["capturedAt"]) if any(v["capturedAt"] for v in members) else None
    end = max(v["capturedAt"] for v in members if v["capturedAt"]) if start else None
    xs = [v for v in members if v["x"] is not None]
    stage = nearest_stage(sum(v["x"] for v in xs) / len(xs), sum(v["y"] for v in xs) / len(xs), stages) if xs else None
    song = SONG_PLAYS.get(members[0]["songPlayId"])
    if song:
        title = f"{song['artist']} · {song['title']}"
    else:
        show = playing(stage, start, shows) if start else None
        title = show["artist"] if show else (stage["name"] if stage else "Festival moment")
    return title, stage and stage["name"], start, end


if __name__ == "__main__":  # self-check: python3 -m app.replay (from backend/)
    def t(m):
        return datetime(2026, 7, 11, 0, m, tzinfo=datetime.fromisoformat(FESTIVAL["startsAt"]).tzinfo)

    main = FESTIVAL["stages"][0]
    other = FESTIVAL["stages"][1]
    vids = [
        {"id": "a", "capturedAt": t(29), "x": main["x"], "y": main["y"], "songPlayId": "dontoliver_01"},
        {"id": "b", "capturedAt": t(31), "x": main["x"], "y": main["y"], "songPlayId": "dontoliver_01"},
        {"id": "c", "capturedAt": t(40), "x": main["x"], "y": main["y"], "songPlayId": None},
        {"id": "d", "capturedAt": t(45), "x": main["x"], "y": main["y"], "songPlayId": None},  # 5 min after c: same moment
        {"id": "e", "capturedAt": t(59), "x": main["x"], "y": main["y"], "songPlayId": None},  # 14 min gap: new moment
        {"id": "f", "capturedAt": t(44), "x": other["x"], "y": other["y"], "songPlayId": None},  # other stage
    ]
    ids = sorted(sorted(v["id"] for v in g) for g in group(vids))
    assert ids == [["a", "b"], ["c", "d"], ["e"], ["f"]], ids
    assert describe(vids[:2])[0].endswith("E85"), describe(vids[:2])
    print("replay self-check OK")
