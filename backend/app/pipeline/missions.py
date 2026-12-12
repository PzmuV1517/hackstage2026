"""Mission generation and distribution (BE3).

Stateless: each call recomputes the missions of the current 10-minute tick from
contract-shaped dicts (Festival, Performance[], Video[]) and picks a few per user.

Mission kinds:
  angle     film a live stage from a side nobody covers
  stage     a live stage has no cameras at all
  brand     film the stage from a sponsor place
  moment    film the opening / closing song of a set
  drop      film the drop of a song (needs DROPS filled in)
  steady    film one full song without stopping
  squad     team goal: all 5 angles on one song
  then      film from the exact spot of a video from a previous night
  explorer  film at every stage that has a show tonight
  twins     (per user) someone filmed the same moment next to you: meet at a sponsor

Titles come from templates. If OPENROUTER_API_KEY is set, an LLM (via OpenRouter)
rewrites them once per tick; any failure falls back to templates.
"""
import json
import logging
import math
import os
import random
import urllib.request
from datetime import datetime, timedelta, timezone

TICK_S = 600  # missions are recomputed every 10 min
MISSION_S = 900  # each mission stays open 15 min
LOOKBACK_S = 600  # coverage = videos recorded in the 10 min before the tick
USER_POS_S = 1800  # user's position = their latest video from the last 30 min
NIGHT_S = 12 * 3600  # "tonight" = within 12 h of the tick
RING = 0.12  # distance of the angle points from the stage (map units)
ANGLES = [(-60, "far left"), (-30, "left"), (0, "center"), (30, "right"), (60, "far right")]
ANGLE_RADIUS = 0.04
BRAND_RADIUS = 0.05
EXPLORE_RADIUS = 0.18  # "filmed at this stage"
THEN_RADIUS = 0.3  # how far from the stage an old video can be for a then-and-now mission
TWIN_DIST = 0.03  # two cameras this close filming the same moment are "twins"
TWIN_SHARE = 0.1  # share of users who can get a twins mission per tick (in a dense crowd everyone has a twin)
STEADY = 0.8  # share of a song one segment must cover
DROPS: dict[str, float] = {}  # songPlayId -> second of the drop within the song (fill in for demo songs)
WEIGHT = {"angle": 1.0, "stage": 1.5, "brand": 1.2, "moment": 1.4, "drop": 2.0,
          "steady": 0.8, "squad": 1.0, "then": 0.9, "explorer": 0.7}
ACTIVE = 12
PER_USER = 4
PER_KIND = 2  # at most this many missions of one kind per user
LLM_MODEL = "anthropic/claude-opus-5.5"  # any OpenRouter model id with structured outputs
TEMPLATES = {
    "angle": "Film {artist} from the {where} of {stage}",
    "stage": "Nobody is filming {artist} at {stage} — be the first camera",
    "brand": "Film {artist} on {stage} from the {where}",
    "moment": "Film {artist}'s {where} song, {song}",
    "drop": "The drop of {song} is coming — film it",
    "steady": "Film one full {artist} song without stopping",
    "squad": "Team goal: get all 5 angles on {song}",
    "then": "Then & now: film {artist} from the spot of @{where}'s {day} video",
    "explorer": "Explorer: film at {where} tonight",
    "twins": "You and @{where} filmed the same moment — meet at the {place}",
}

log = logging.getLogger(__name__)
_DEMO_NOW = os.getenv("DEMO_NOW")  # e.g. 2025-07-10T22:00:00+03:00, replays last year's festival
_STARTED = datetime.now(timezone.utc)
_llm_cache: dict[int, dict[str, str]] = {}


def now() -> datetime:
    real = datetime.now(timezone.utc)
    if not _DEMO_NOW:
        return real
    if os.getenv("DEMO_CLOCK") == "frozen":  # demo: stay on the replayed moment instead of drifting after each restart
        return datetime.fromisoformat(_DEMO_NOW)
    return datetime.fromisoformat(_DEMO_NOW) + (real - _STARTED)


def missions_for_user(user_id, festival, performances, videos, at=None) -> list[dict]:
    """GET /api/missions?userId= — Mission dicts as in contract/types.ts. `at` must be tz-aware."""
    tick = _tick(at or now())
    active = _candidates(festival, performances, videos, tick)
    if not active:
        return []
    titles = _titles(active, tick)

    mine = [v for v in videos if v["userId"] == user_id and _usable(v)]
    recent = [v for v in mine if tick - timedelta(seconds=USER_POS_S) <= _t(v["capturedAt"]) <= tick]
    recent.sort(key=lambda v: _t(v["capturedAt"]), reverse=True)
    pos = recent[0]["location"] if recent else None

    # Weighted sampling without replacement, seeded per user and tick: stable for a user
    # during a tick, and better missions reach proportionally more people.
    rng = random.Random(f"{user_id}:{int(tick.timestamp())}")

    def key(m):
        w = m["score"] / (1 + 5 * _dist(pos, m)) if pos else m["score"]
        return rng.random() ** (1 / w)

    twin = _twin(user_id, recent, videos, festival, tick)
    picks = [twin] if twin else []
    if twin:
        titles[twin["id"]] = _draft(twin)
    for m in sorted(active, key=key, reverse=True):
        if len(picks) < PER_USER and sum(p["kind"] == m["kind"] for p in picks) < PER_KIND:
            picks.append(m)

    tz = _t(festival["startsAt"]).tzinfo
    return [
        {
            "id": m["id"],
            "title": titles[m["id"]],
            "x": round(m["x"], 4),
            "y": round(m["y"], 4),
            "radius": m["radius"],
            "startsAt": m["startsAt"].astimezone(tz).isoformat(),
            "endsAt": m["endsAt"].astimezone(tz).isoformat(),
            "completed": _completes(m, mine, videos),
        }
        for m in picks
    ]


def _candidates(festival, performances, videos, tick) -> list[dict]:
    """Scored missions for a tick, best first. Only stages with a show during the tick."""
    stages = {s["id"]: s for s in festival["stages"]}
    recent = [v for v in videos if _usable(v) and _overlaps(v, tick - timedelta(seconds=LOOKBACK_S), tick)]
    tid = int(tick.timestamp())
    tick_end = tick + timedelta(seconds=TICK_S)
    shows, out = [], []

    def add(kind, target, x, y, radius, ends, check="spot", flat=False, **context):
        # flat: the score doesn't depend on how many cameras are already at the spot
        if 0 <= x <= 1 and 0 <= y <= 1:
            cams = sum(_dist(v["location"], {"x": x, "y": y}) <= radius for v in recent)
            out.append({"id": f"m_{tid}_{target}", "kind": kind, "check": check, "x": x, "y": y,
                        "radius": radius, "startsAt": tick, "endsAt": ends, "cameras": cams,
                        "score": WEIGHT[kind] / (1 if flat else 1 + cams), **context})

    for p in performances:
        if not (_t(p["startsAt"]) < tick_end and _t(p["endsAt"]) > tick):
            continue
        s = stages[p["stageId"]]
        ends = min(tick + timedelta(seconds=MISSION_S), _t(p["endsAt"]))
        shows.append((s, p, ends))
        ctx = {"artist": p["artist"], "stage": s["name"]}
        front, spots = stage_spots(s)

        # Gap: the whole stage if nobody films it, otherwise each angle.
        if not any(_dist(v["location"], {"x": front[0], "y": front[1]}) <= RING for v in recent):
            add("stage", s["id"], *front, RING, ends, where=s["name"], **ctx)
        else:
            for label, x, y in spots:
                add("angle", f"{s['id']}_{label.replace(' ', '_')}", x, y, ANGLE_RADIUS, ends, where=label, **ctx)

        # Songs playing during this tick: opening/closing song, drop, steady shot, squad goal.
        setlist = p["setlist"]
        live = []
        for sp in setlist:
            starts = _t(sp["startsAt"])
            song_end = starts + timedelta(seconds=sp["durationS"])
            if not (starts < tick_end and song_end > tick):
                continue
            live.append(sp)
            song = {"song": sp["title"], "songPlayId": sp["id"], **ctx}
            if sp is setlist[0] or sp is setlist[-1]:
                add("moment", sp["id"], *front, RING, song_end, check="song", flat=True,
                    where="opening" if sp is setlist[0] else "closing", span=(0, sp["durationS"]), **song)
            drop = DROPS.get(sp["id"])
            if drop is not None and tick <= starts + timedelta(seconds=drop) < tick_end:
                add("drop", f"{sp['id']}_drop", *front, RING, starts + timedelta(seconds=drop + 30),
                    check="song", flat=True, span=(drop, drop), **song)
        if live:
            add("steady", f"{s['id']}_steady", *front, RING, ends, check="steady", flat=True,
                songs={sp["id"]: sp["durationS"] for sp in setlist}, **ctx)
            sp = next((x for x in live if _t(x["startsAt"]) >= tick), live[0])
            add("squad", f"{sp['id']}_squad", *front, RING,
                _t(sp["startsAt"]) + timedelta(seconds=sp["durationS"]), check="squad", flat=True,
                song=sp["title"], songPlayId=sp["id"], spots=[(x, y) for _, x, y in spots], **ctx)

        # Then & now: the best synced video filmed near this stage on a previous night.
        old = [v for v in videos if _usable(v) and v["segments"] and _dist(v["location"], s) <= THEN_RADIUS
               and _t(v["capturedAt"]) < tick - timedelta(seconds=NIGHT_S)]
        if old:
            o = max(old, key=lambda v: (sum(g["durationS"] for g in v["segments"]), v["id"]))
            d = _t(o["capturedAt"])
            add("then", f"{s['id']}_then", o["location"]["x"], o["location"]["y"], ANGLE_RADIUS, ends,
                where=o.get("username", "a fan"), day=f"{d:%b} {d.day}", **ctx)

    if shows:
        for pl in festival["places"]:
            if pl["kind"] == "sponsor":
                s, p, ends = min(shows, key=lambda show: _dist(show[0], pl))
                add("brand", pl["id"], pl["x"], pl["y"], BRAND_RADIUS, ends,
                    where=pl["name"], artist=p["artist"], stage=s["name"])

        # Explorer: every stage with a show tonight; the pin sits on the least filmed one.
        tonight = {p["stageId"] for p in performances
                   if abs((_t(p["startsAt"]) - tick).total_seconds()) < NIGHT_S}
        if len(tonight) > 1:
            night = [stages[i] for i in sorted(tonight)]
            s = min(night, key=lambda st: sum(_dist(v["location"], st) <= EXPLORE_RADIUS for v in recent))
            add("explorer", "explorer", s["x"], s["y"], RING, tick + timedelta(seconds=MISSION_S),
                check="explorer", flat=True, stages=night,
                where="both stages" if len(night) == 2 else f"all {len(night)} stages")

    best = {}  # one mission per id: overlapping performances on one stage give the same spot twice
    for m in out:
        if m["id"] not in best or m["score"] > best[m["id"]]["score"]:
            best[m["id"]] = m
    return sorted(best.values(), key=lambda m: (-m["score"], m["id"]))[:ACTIVE]


def stage_spots(s) -> tuple[tuple[float, float], list[tuple[str, float, float]]]:
    """Crowd centre in front of a stage, and the 5 angle spots as (label, x, y)."""
    # The stage faces the map centre; the crowd's right is (fy, -fx) since y points south.
    fx, fy = 0.5 - s["x"], 0.5 - s["y"]
    n = math.hypot(fx, fy)
    fx, fy = (fx / n, fy / n) if n > 1e-6 else (0.0, 1.0)
    spots = []
    for deg, label in ANGLES:
        c, sn = math.cos(math.radians(deg)), math.sin(math.radians(deg))
        spots.append((label, s["x"] + RING * (c * fx + sn * fy), s["y"] + RING * (c * fy - sn * fx)))
    return (s["x"] + RING * fx, s["y"] + RING * fy), spots


def _twin(user_id, recent, videos, festival, tick) -> dict | None:
    """Someone else filmed the same song moment right next to this user: meet at the nearest sponsor."""
    sponsors = [pl for pl in festival["places"] if pl["kind"] == "sponsor"]
    if not sponsors or random.Random(f"twins:{user_id}:{int(tick.timestamp())}").random() >= TWIN_SHARE:
        return None
    for v in recent:
        start = _t(v["capturedAt"])
        songs = {g["songPlayId"] for g in v["segments"]}
        for o in videos:
            if (o["userId"] != user_id and _usable(o) and _dist(o["location"], v["location"]) <= TWIN_DIST
                    and _overlaps(o, start, start + timedelta(seconds=v["durationS"] or 0))
                    and songs & {g["songPlayId"] for g in o["segments"]}):
                pl = min(sponsors, key=lambda s: _dist(s, v["location"]))
                return {"id": f"m_{int(tick.timestamp())}_twins_{o['userId']}", "kind": "twins", "check": "spot",
                        "x": pl["x"], "y": pl["y"], "radius": BRAND_RADIUS, "startsAt": tick,
                        "endsAt": tick + timedelta(seconds=MISSION_S), "where": o.get("username", "a fan"), "place": pl["name"]}
    return None


def _completes(m, mine, videos) -> bool:
    """Has this user (their usable videos = `mine`) done mission `m`? Everything is checked from synced data."""
    check = m["check"]
    if check == "spot":  # synced video inside the radius during the mission window
        return any(v["segments"] and _dist(v["location"], m) <= m["radius"]
                   and _overlaps(v, m["startsAt"], m["endsAt"]) for v in mine)
    if check == "song":  # a segment covers that part of the song
        return any(_covers(v, m["songPlayId"], *m["span"]) for v in mine)
    if check == "steady":  # one segment covers most of a song of this set
        return any(_overlaps(v, m["startsAt"], m["endsAt"])
                   and any(g["durationS"] >= STEADY * m["songs"].get(g["songPlayId"], math.inf) for g in v["segments"])
                   for v in mine)
    if check == "squad":  # every angle has a camera on the song, and this user is one of them
        on = [v for v in videos if _usable(v) and _covers(v, m["songPlayId"], 0, math.inf)]
        return (any(_covers(v, m["songPlayId"], 0, math.inf) for v in mine)
                and all(any(_dist(v["location"], {"x": x, "y": y}) <= ANGLE_RADIUS for v in on) for x, y in m["spots"]))
    if check == "explorer":  # a video near every stage tonight
        return all(any(_dist(v["location"], s) <= EXPLORE_RADIUS
                       and abs((_t(v["capturedAt"]) - m["startsAt"]).total_seconds()) < NIGHT_S for v in mine)
                   for s in m["stages"])
    raise ValueError(check)


def _draft(m) -> str:
    return TEMPLATES[m["kind"]].format(**m)


def _titles(active, tick) -> dict[str, str]:
    titles = {m["id"]: _draft(m) for m in active}
    key = int(tick.timestamp())
    if key not in _llm_cache:
        _llm_cache[key] = _llm_titles(active)
    titles.update({k: v for k, v in _llm_cache[key].items() if k in titles})
    return titles


def _llm_titles(active) -> dict[str, str]:
    """One OpenRouter call per tick to reword the missions. {} when not configured or on any failure."""
    api_key = os.getenv("OPENROUTER_API_KEY")
    if not api_key:
        return {}
    facts = [{"id": m["id"], "kind": m["kind"], "draft": _draft(m), "cameras": m["cameras"]} for m in active]
    schema = {
        "type": "object",
        "properties": {"titles": {"type": "array", "items": {
            "type": "object",
            "properties": {"id": {"type": "string", "enum": [m["id"] for m in active]},
                           "title": {"type": "string"}},
            "required": ["id", "title"],
            "additionalProperties": False,
        }}},
        "required": ["titles"],
        "additionalProperties": False,
    }
    prompt = (
        "You direct a festival multicam filmed by the crowd's phones. Rewrite each mission draft as one "
        "short, upbeat instruction for festival-goers, at most 70 characters. Keep the meaning, and keep "
        "artist, song, stage, place and @user names exactly as given. Never add new places.\n"
        + json.dumps(facts)
    )
    body = {
        "model": LLM_MODEL,
        "max_tokens": 16000,
        "reasoning": {"effort": "low"},
        "response_format": {"type": "json_schema",
                            "json_schema": {"name": "mission_titles", "strict": True, "schema": schema}},
        "messages": [{"role": "user", "content": prompt}],
    }
    request = urllib.request.Request(
        "https://openrouter.ai/api/v1/chat/completions",
        data=json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            choice = json.load(response)["choices"][0]
        if choice.get("finish_reason") != "stop":
            return {}
        titles = json.loads(choice["message"]["content"])["titles"]
        return {t["id"]: t["title"] for t in titles if 0 < len(t["title"]) <= 80}
    except Exception as e:  # titles are optional: never let them break the endpoint
        log.warning("LLM mission titles failed, using templates: %s", e)
        return {}


def _covers(v, song_play_id, a, b) -> bool:
    """A segment of the video shows some of seconds a..b of that song."""
    return any(g["songPlayId"] == song_play_id and g["songStartS"] <= b and g["songStartS"] + g["durationS"] >= a
               for g in v["segments"])


def _usable(v) -> bool:
    return v["status"] == "accepted" and bool(v["location"]) and bool(v["capturedAt"])


def _overlaps(v, start, end) -> bool:
    a = _t(v["capturedAt"])
    return a <= end and a + timedelta(seconds=v["durationS"] or 0) >= start


def _tick(at) -> datetime:
    return datetime.fromtimestamp(at.timestamp() // TICK_S * TICK_S, timezone.utc)


def _t(s) -> datetime:
    return s if isinstance(s, datetime) else datetime.fromisoformat(s)  # DB rows carry datetimes, mocks carry strings


def _dist(a, b) -> float:
    return math.hypot(a["x"] - b["x"], a["y"] - b["y"])


if __name__ == "__main__":  # self-check against contract/mocks: python3 backend/app/pipeline/missions.py
    from pathlib import Path

    mocks = Path(__file__).resolve().parents[3] / "contract" / "mocks"

    def load(name):
        return json.loads((mocks / f"{name}.json").read_text())

    festival, performances, videos = load("festival"), load("performances")["items"], load("videos")["items"]
    v1 = videos[0]
    at = datetime.fromisoformat("2025-07-10T22:12:00+03:00")
    tick = _tick(at)
    tid = int(tick.timestamp())

    def video(vid, user, x, y, captured="2025-07-10T22:11:00+03:00", song="sp_2", seg_s=40, **extra):
        return {**v1, "id": vid, "userId": user, "username": user, "capturedAt": captured,
                "location": {"x": x, "y": y, "source": "metadata"},
                "segments": [{"songPlayId": song, "songStartS": 10, "videoStartS": 0, "durationS": seg_s}], **extra}

    active = _candidates(festival, performances, videos, tick)
    by_id = {m["id"]: m for m in active}
    print(f"tick {tick.astimezone(at.tzinfo).isoformat()}")
    for m in active:
        print(f"  {m['score']:.2f}  cams={m['cameras']}  ({m['x']:.3f}, {m['y']:.3f})  {m['id']}  |  {_draft(m)}")

    def angle(label):
        return by_id[f"m_{tid}_st_main_{label}"]

    # Gap + brand: v_1 (0.48, 0.3) covers the centre angle; the "left" angles are west of the main stage.
    assert angle("center")["cameras"] == 1
    assert all(angle(a)["score"] > angle("center")["score"] for a in ("far_left", "left", "right", "far_right"))
    assert angle("far_left")["x"] < 0.5 and angle("left")["x"] < 0.5 < angle("right")["x"]
    assert not any("st_2" in i for i in by_id), "Second Stage has no show in the mock"
    assert by_id[f"m_{tid}_pl_coke"]["stage"] == "Main Stage"
    fl = angle("far_left")
    at_fl = video("v_fl", "u_2", fl["x"], fl["y"])
    earlier = video("v_fl0", "u_2", fl["x"], fl["y"], captured="2025-07-10T22:08:00+03:00")
    rescored = {m["id"]: m for m in _candidates(festival, performances, videos + [earlier], tick)}
    assert rescored[fl["id"]]["score"] < fl["score"]
    assert _completes(fl, [at_fl], videos) and not _completes(fl, [v1], videos)

    # Moment: sp_2 is the closing song and plays during this tick; any synced part of it counts.
    closing = by_id[f"m_{tid}_sp_2"]
    assert closing["where"] == "closing" and f"m_{tid}_sp_1" not in by_id
    assert _completes(closing, [at_fl], videos) and not _completes(closing, [v1], videos)

    # Steady: one segment of at least 80% of the song (sp_2 is 185 s).
    steady = by_id[f"m_{tid}_st_main_steady"]
    assert _completes(steady, [video("v_long", "u_1", 0.5, 0.3, seg_s=150)], videos)
    assert not _completes(steady, [at_fl], videos)

    # Squad: all 5 angles on sp_2, and the user is one of the cameras.
    squad = by_id[f"m_{tid}_sp_2_squad"]
    crew = [video(f"v_s{i}", f"u_s{i}", x, y) for i, (x, y) in enumerate(squad["spots"])]
    assert _completes(squad, [crew[0]], videos + crew)
    assert not _completes(squad, [crew[0]], videos + crew[:4])
    assert not _completes(squad, [v1], videos + crew)

    # Drop: only when the drop time is configured and falls in this tick.
    DROPS["sp_2"] = 60  # 22:10:30
    drop = next(m for m in _candidates(festival, performances, videos, tick) if m["kind"] == "drop")
    assert not _completes(drop, [at_fl], videos)  # its segment covers seconds 10..50 of the song
    assert _completes(drop, [video("v_drop", "u_1", 0.5, 0.3, seg_s=60)], videos)  # 10..70
    DROPS.clear()

    # Then & now: a synced video from the night before, near the main stage.
    old = video("v_old", "mihai", 0.45, 0.28, captured="2025-07-09T22:05:00+03:00", song="sp_0")
    then = next(m for m in _candidates(festival, performances, videos + [old], tick) if m["kind"] == "then")
    assert (then["x"], then["y"]) == (0.45, 0.28) and "@mihai's Jul 9 video" in _draft(then)

    # Explorer: needs a second stage with a show tonight; done when the user filmed near both.
    pf2 = {"id": "pf_2", "stageId": "st_2", "artist": "Act B", "startsAt": "2025-07-10T23:00:00+03:00",
           "endsAt": "2025-07-10T23:59:00+03:00", "setlist": []}
    explorer = next(m for m in _candidates(festival, performances + [pf2], videos, tick) if m["kind"] == "explorer")
    assert (explorer["x"], explorer["y"]) == (0.85, 0.6) and "both stages" in _draft(explorer)
    assert _completes(explorer, [v1, video("v_st2", "u_1", 0.8, 0.55)], videos) and not _completes(explorer, [v1], videos)

    # Contract shape, festival offset, stable within a tick.
    missions = missions_for_user("u_1", festival, performances, videos, at)
    for m in missions:
        print(" ", m)
    assert len(missions) == PER_USER
    for m in missions:
        assert set(m) == {"id", "title", "x", "y", "radius", "startsAt", "endsAt", "completed"}
        assert 0 <= m["x"] <= 1 and 0 <= m["y"] <= 1
        assert m["startsAt"].endswith("+03:00") and m["endsAt"].endswith("+03:00")
        assert not m["completed"]
        if not os.getenv("OPENROUTER_API_KEY"):
            assert m["title"] == _draft(by_id[m["id"]])
    assert missions == missions_for_user("u_1", festival, performances, videos, at + timedelta(minutes=5))

    # Twins: u_9 filmed the same song moment right next to u_1's v_1 → extra mission at the sponsor stand.
    TWIN_SHARE = 1
    twin_video = video("v_twin", "u_9", 0.49, 0.3, captured=v1["capturedAt"], song="sp_1")
    with_twin = missions_for_user("u_1", festival, performances, videos + [twin_video], at)
    assert with_twin[0]["id"] == f"m_{tid}_twins_u_9" and "@u_9" in with_twin[0]["title"]
    assert "Coca-Cola stand" in with_twin[0]["title"] and len(with_twin) == PER_USER

    # Spreading: every active mission reaches someone, better gaps reach more people, kinds are mixed.
    reach = {m["id"]: 0 for m in active}
    for i in range(100):
        got = missions_for_user(f"u_x{i}", festival, performances, videos, at)
        assert all(sum(by_id[a["id"]]["kind"] == by_id[b["id"]]["kind"] for b in got) <= PER_KIND for a in got)
        for m in got:
            reach[m["id"]] += 1
    print("  reach over 100 users:", {k.split("_", 2)[2]: n for k, n in reach.items()})
    assert all(reach.values())
    assert reach[angle("far_left")["id"]] > reach[angle("center")["id"]]

    # End to end: a video of sp_2 filmed far from every spot completes only the closing-song mission.
    done = missions_for_user("u_1", festival, performances, videos + [video("v_done", "u_1", 0.9, 0.9)], at)
    assert all(m["completed"] == (m["id"] == closing["id"]) for m in done)

    print("self-check OK")
