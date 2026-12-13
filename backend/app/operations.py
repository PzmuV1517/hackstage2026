"""Festival reporting. Upload time and on-site performance time are distinct clocks."""

import json
import os
from collections import Counter
from datetime import datetime, timedelta, timezone
from ipaddress import ip_address
from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from psycopg.types.json import Jsonb
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from app import auth, rewards, security, storage, tiktok
from app.db import pool, q
from app.festival import FESTIVAL, PERFORMANCES, SONG_PLAYS
from app.pipeline.missions import now as event_time


def prevent_cache(response: Response):
    response.headers["Cache-Control"] = "private, no-store"


LOOPBACK = {"localhost", "127.0.0.1", "::1"}
LOCAL_REPORTS = {
    "/api/operations/" + path
    for path in ("catalog", "snapshot", "library", "reels", "submissions", "receipts", "sponsors", "people", "history")
}


def local_connection(request: Request):
    if not request.client or any(h in request.headers for h in ("forwarded", "x-forwarded-for", "x-forwarded-host", "x-real-ip")):
        return False
    try:
        peer = ip_address(request.client.host)
    except ValueError:
        return False
    # Docker can translate a host loopback connection to the bridge gateway.
    return peer.is_loopback or (peer.is_private and str(peer) == os.getenv("ORGANIZER_DEMO_DOCKER_GATEWAY"))


OPEN = not security.PROD and os.getenv("ORGANIZER_OPEN") == "1"  # development demo: read-only reports without signing in
GUEST = {"id": "", "role": "user", "username": "organizer"}


def report_reader(request: Request, user=Depends(auth.optional_user)):
    """Opt-in, local browser access to reports only. Never grant a privileged role."""
    if OPEN and request.method == "GET" and request.url.path in LOCAL_REPORTS:
        return user or GUEST
    if not user:
        raise HTTPException(401, "Please sign in again.")
    origin = request.headers.get("origin")
    if (
        user["role"] == "user"
        and not security.PROD
        and os.getenv("ORGANIZER_DEMO") == "1"
        and request.method == "GET"
        and request.url.path in LOCAL_REPORTS
        and security.browser(request)
        and origin in security.ORIGINS
        and urlsplit(origin).hostname in LOOPBACK
        and urlsplit(security.FRONTEND).hostname in LOOPBACK
        and urlsplit(security.PUBLIC_API).hostname in LOOPBACK
        and request.url.hostname in LOOPBACK
        and local_connection(request)
    ):
        return user
    return auth.moderator(user)


router = APIRouter(prefix="/api/operations", dependencies=[Depends(report_reader), Depends(prevent_cache)])
DEMO = not security.PROD and bool(
    os.getenv("DEMO_NOW") or os.getenv("DEMO_FAKE_CHALLENGES", "").strip() or os.getenv("STORE_DEMO") == "1"
)
TZ = "Europe/Bucharest"
VideoCategory = Literal[
    "artist_performance", "crowd_energy", "festival_experience", "special_moments", "personal_pov", "other"
]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)


def record(conn, user, action, subject, reason):
    conn.execute(
        "INSERT INTO operations_log(operator,action,subject,reason) VALUES (%s,%s,%s,%s)",
        (user["id"], action, subject, reason),
    )


def editions(user):
    yield {
        "id": "current",
        "timezone": TZ,
        "readOnly": False,
        **{k: FESTIVAL[k] for k in ("name", "startsAt", "endsAt")},
    }
    # Only the active festival owns the single-festival Store, claims and schedule.
    if user["role"] == "user":
        return
    for event in json.loads(os.getenv("FESTIVAL_ARCHIVES", "[]")):
        if event["id"] != "current" and user["id"] in event["operators"]:
            yield {"readOnly": True, **{k: event[k] for k in ("id", "name", "startsAt", "endsAt", "timezone")}}


@router.get("/catalog")
def catalog(user=Depends(report_reader)):
    return dict(
        editions=list(editions(user)), store=rewards.role(user), demo=DEMO, vision=bool(os.getenv("VISION_URL"))
    )


def writable(event: str):
    if event != "current":
        raise HTTPException(403, "Editing requires the active festival.")


def select(sql, values):
    with pool.connection() as conn:
        return conn.execute(sql, values).fetchall()


EDITION = "festival_start=%(festival)s AND festival_name=%(name)s"


def scope(
    event: str,
    range: Literal["all", "day", "week", "festival", "custom"] = "all",
    since: AwareDatetime | None = None,
    until: AwareDatetime | None = None,
    user=Depends(report_reader),
):
    entry = next((e for e in editions(user) if e["id"] == event), None)
    if not entry:
        raise HTTPException(403, "No access to that festival.")
    clock = datetime.now(timezone.utc)
    values = dict(
        live=not entry["readOnly"],
        name=entry["name"],
        festival=datetime.fromisoformat(entry["startsAt"]),
        updated=clock,
    )
    if range == "festival":
        since, until = values["festival"], datetime.fromisoformat(entry["endsAt"])
    elif range == "all":
        row = select(
            """SELECT least(
          (SELECT min(uploaded_at) FROM videos WHERE """
            + EDITION
            + """),
          (SELECT min(created_at) FROM users WHERE %(live)s AND role='user' AND account_status!='deleted'),
          (SELECT min(accepted_at) FROM claims WHERE %(live)s),
          (SELECT min(issued_at) FROM reward_vouchers WHERE %(live)s)) AS first""",
            values,
        )[0]
        since = min(row["first"] or clock, clock - timedelta(hours=1)).replace(second=0, microsecond=0)
        until = clock
    elif range != "custom":
        since, until = clock - timedelta(days=1 if range == "day" else 7), clock
    if not since or not until or not timedelta(minutes=1) <= until - since <= timedelta(days=3660):
        raise HTTPException(422, "Select a period of one minute to ten years.")
    return dict(values, start=since, end=until)


def schedule():
    sites = {s["id"]: dict(s, kind="stage") for s in FESTIVAL["stages"]}
    sites.update({s["id"]: s for s in FESTIVAL["places"]})
    shows = {s["id"]: s for s in PERFORMANCES}
    for change in q("SELECT key,category,payload FROM venue_edits"):
        table = shows if change["category"] == "performance" else sites
        table[change["key"]] = change["payload"]
    return list(sites.values()), sorted(shows.values(), key=lambda s: datetime.fromisoformat(s["startsAt"]))


def prepare(values):
    sites, shows = schedule() if values["live"] else ([], [])
    values.update(sites=Jsonb(sites), shows=Jsonb(shows))
    return sites, shows


BASE = (
    """WITH edition AS (SELECT * FROM operations_videos WHERE """
    + EDITION
    + """),
windowed AS (SELECT * FROM edition WHERE uploaded_at >= %(start)s AND uploaded_at < %(end)s)"""
)
# The nearest stage is an attribution, never a measured crowd count. Matched audio takes precedence.
LOCATED = (
    BASE
    + """, sites AS (
  SELECT * FROM jsonb_to_recordset(%(sites)s) AS p(id text, name text, kind text, x float8, y float8)
), enriched AS (
  SELECT w.*, details.category, nearest.id AS zone_id, nearest.name AS zone, s.id AS stage_id, s.name AS stage,
         track.song_play_id AS song, concert.id AS performance, concert.artist,
         decision.reason AS moderation
  FROM windowed w
  LEFT JOIN video_details details ON details.video_id=w.id
  LEFT JOIN LATERAL (SELECT song_play_id FROM segments WHERE video_id=w.id ORDER BY duration_s DESC LIMIT 1) track ON true
  LEFT JOIN LATERAL (SELECT * FROM sites WHERE w.authorized AND w.x IS NOT NULL AND w.y IS NOT NULL
       ORDER BY (x-w.x)^2+(y-w.y)^2 LIMIT 1) nearest ON true
  LEFT JOIN LATERAL (SELECT * FROM sites WHERE kind='stage' AND w.authorized AND w.x IS NOT NULL AND w.y IS NOT NULL
       ORDER BY (x-w.x)^2+(y-w.y)^2 LIMIT 1) closest ON true
  LEFT JOIN LATERAL (
     SELECT a->>'id' AS id,a->>'artist' AS artist,a->>'stageId' AS stage
     FROM jsonb_array_elements(%(shows)s) a
     WHERE (a->>'stageId'=closest.id AND w.captured_at >= (a->>'startsAt')::timestamptz
        AND w.captured_at < (a->>'endsAt')::timestamptz)
        OR (track.song_play_id IS NOT NULL AND a->'setlist' @> jsonb_build_array(jsonb_build_object('id',track.song_play_id)))
     ORDER BY (a->'setlist' @> jsonb_build_array(jsonb_build_object('id',track.song_play_id))) DESC LIMIT 1
  ) concert ON true
  LEFT JOIN sites s ON s.id=coalesce(concert.stage,closest.id)
  LEFT JOIN LATERAL (SELECT reason FROM operations_log WHERE subject=w.id AND action IN ('approved','rejected')
       ORDER BY occurred_at DESC LIMIT 1) decision ON true
)"""
)
MEMBERS = """, participants AS (
  SELECT id,username,created_at,account_status FROM users u WHERE role='user' AND account_status!='deleted'
    AND (%(live)s OR EXISTS(SELECT 1 FROM edition v WHERE v.user_id=u.id))
)"""


def footage(v):
    ok = v["authorized"] and (v["status"] == "accepted" or v["reject_reason"] == "moderated")
    return dict(
        id=v["id"],
        author=v["username"],
        status=v["status"],
        reason=v["reject_reason"],
        moderated=v["moderation"],
        uploaded=v["uploaded_at"],
        recorded=v["captured_at"] if ok else None,
        stage=v["stage"],
        zone=v["zone"],
        artist=v["artist"],
        show=v["performance"],
        song=SONG_PLAYS.get(v["song"], {}).get("title"),
        songId=v["song"],
        duration=v["duration_s"],
        width=v["width"],
        height=v["height"],
        tags=v["tags"] if ok else [],
        category=v["category"],
        mission=v["mission_id"],
        thumb=storage.url(v["thumb_key"]) if ok else None,
        preview=storage.url(v["preview_key"]) if ok else None,
        downloadable=bool(ok and v["status"] == "accepted"),
    )


def indicators(args):
    # Aggregate totals separately so each contributor counts only once even across multiple buckets.
    rows = select(
        BASE
        + MEMBERS
        + """, measurements AS (
      SELECT 'registered' metric,id,created_at t FROM participants
      UNION ALL SELECT 'contributors',user_id,uploaded_at FROM edition
      UNION ALL SELECT 'uploads',id,uploaded_at FROM edition
      UNION ALL SELECT 'approved',id,uploaded_at FROM edition WHERE status='accepted' AND authorized
      UNION ALL SELECT 'completed',id,completed_at FROM claims WHERE status='passed' AND %(live)s
      UNION ALL SELECT 'redeemed',id::text,issued_at FROM reward_vouchers WHERE %(live)s
    ), classified AS (
      SELECT metric,t >= %(start)s AS recent,id,
        floor(12*extract(epoch from t-%(start)s)/extract(epoch from %(end)s-%(start)s))::int AS bucket
      FROM measurements WHERE t >= %(start)s-(%(end)s-%(start)s) AND t < %(end)s
    )
    SELECT metric,recent,bucket,count(DISTINCT id) AS count FROM classified
      GROUP BY GROUPING SETS ((metric,recent),(metric,recent,bucket))""",
        args,
    )
    series = {
        key: dict(value=0, previous=0, bins=[0] * 12)
        for key in ("registered", "contributors", "uploads", "approved", "completed", "redeemed")
    }
    for row in rows:
        metric = series[row["metric"]]
        if row["bucket"] is None:
            metric["value" if row["recent"] else "previous"] = row["count"]
        elif row["recent"]:
            metric["bins"][row["bucket"]] = row["count"]
    if not args["live"]:
        for key in ("completed", "redeemed", "registered"):
            series[key] = dict(value=None, previous=None, bins=[])
    return series


def activity(args):
    return select(
        BASE
        + """, events AS (
      SELECT 'Video uploaded' AS label,uploaded_at AS at,'library' AS page,username AS detail FROM edition
      UNION ALL SELECT 'New contributor',min(uploaded_at),'community',username FROM edition GROUP BY user_id,username
      UNION ALL SELECT CASE WHEN status='accepted' THEN 'Content approved' ELSE 'Processing rejected' END,
         processed_at,'library',coalesce(reject_reason,username) FROM edition e
         WHERE NOT EXISTS (SELECT 1 FROM operations_log WHERE subject=e.id AND action IN ('approved','rejected'))
      UNION ALL SELECT 'Content '||l.action,l.occurred_at,'library',v.username FROM operations_log l
          JOIN edition v ON v.id=l.subject WHERE l.action IN ('approved','rejected')
      UNION ALL SELECT 'Mission completed',c.completed_at,'missions',coalesce(m.title,c.challenge_id)
          FROM claims c LEFT JOIN field_missions m ON m.id=c.challenge_id WHERE %(live)s AND c.status='passed'
      UNION ALL SELECT 'Reward redeemed',issued_at,'store',title FROM reward_vouchers WHERE %(live)s
      UNION ALL SELECT 'Voucher used',used_at,'store',title FROM reward_vouchers WHERE %(live)s
    ) SELECT * FROM events WHERE at >= %(start)s AND at < %(end)s ORDER BY at DESC LIMIT 20""",
        args,
    )


def assignments(args):
    return select(
        BASE
        + """, attempts AS (
      SELECT v.mission_id,count(*) AS submissions,count(DISTINCT v.user_id) AS participants,
        count(DISTINCT v.user_id) FILTER(WHERE c.id IS NOT NULL) AS successful,
        count(*) FILTER(WHERE v.status='accepted' AND v.authorized AND d.video_id IS NULL AND c.id IS NULL) AS pending
      FROM windowed v LEFT JOIN field_decisions d ON d.video_id=v.id
      LEFT JOIN claims c ON c.user_id=v.user_id AND c.challenge_id=v.mission_id AND c.status='passed'
      WHERE v.mission_id IS NOT NULL GROUP BY v.mission_id
    ), wins AS (
      SELECT challenge_id,count(*) AS completions,sum(points) AS paid FROM claims WHERE status='passed'
        AND completed_at>=%(start)s AND completed_at<%(end)s GROUP BY challenge_id
    )
    SELECT m.id,m.title,m.instructions,m.site,m.starts_at AS "startsAt",m.ends_at AS "endsAt",m.enabled,m.points,
           m.version,coalesce(a.participants,0) participants,coalesce(a.successful,0) successful,coalesce(a.submissions,0) submissions,
           coalesce(a.pending,0) pending,coalesce(w.completions,0) completions,coalesce(w.paid,0) paid
    FROM field_missions m LEFT JOIN attempts a ON a.mission_id=m.id LEFT JOIN wins w ON w.challenge_id=m.id
    ORDER BY m.enabled DESC,m.starts_at DESC,m.title""",
        args,
    )


def commerce(args):
    offers = select(
        """SELECT r.id,r.title,r.location,r.category,
        (r.active AND now()>=r.starts_at AND now()<r.ends_at) AS active,r.capacity-count(v.id) AS remaining,
        count(v.id) FILTER(WHERE v.issued_at>=%(start)s AND v.issued_at<%(end)s) AS issued
        FROM rewards r LEFT JOIN reward_vouchers v ON v.reward_id=r.id GROUP BY r.id ORDER BY issued DESC,r.title""",
        args,
    )
    totals = select(
        """SELECT count(used_at) AS "issuedUsed",
        count(*) FILTER(WHERE used_at IS NULL AND ends_at<=now()) AS "issuedExpired",coalesce(sum(points),0) AS spent,
        (SELECT count(*) FROM reward_vouchers WHERE used_at >= %(start)s AND used_at < %(end)s) AS used
        FROM reward_vouchers WHERE issued_at >= %(start)s AND issued_at < %(end)s""",
        args,
    )[0]
    return dict(inventory=offers, **totals)


@router.get("/snapshot")
def snapshot(args=Depends(scope)):
    sites, shows = prepare(args)
    kpis = indicators(args)
    latest = select(LOCATED + " SELECT * FROM enriched ORDER BY uploaded_at DESC,id LIMIT 4", args)
    cells = select(
        LOCATED
        + """ SELECT avg(x) x,avg(y) y,stage_id site,count(*) total FROM enriched
       WHERE status='accepted' AND authorized AND x BETWEEN 0 AND 1 AND y BETWEEN 0 AND 1
       GROUP BY stage_id,floor(x*40),floor(y*38)""",
        args,
    )
    coverage = select(
        LOCATED
        + """ SELECT stage_id site,zone_id,performance,count(*) count,count(DISTINCT user_id) contributors,
        grouping(performance) AS by_stage FROM enriched
        WHERE status='accepted' AND authorized
        GROUP BY GROUPING SETS ((stage_id),(stage_id,performance),(zone_id)) ORDER BY count DESC,site,zone_id""",
        args,
    )
    stages = [
        dict(site=r["site"], count=r["count"], contributors=r["contributors"])
        for r in coverage
        if r["by_stage"] and r["site"]
    ]
    zones = [
        dict(site=r["zone_id"], count=r["count"], contributors=r["contributors"]) for r in coverage if r["zone_id"]
    ]
    performances = [dict(name=r["performance"], count=r["count"]) for r in coverage if r["performance"]]
    frequency = select(
        BASE
        + """SELECT name,count(*) count FROM (
      SELECT CASE WHEN count(*)=1 THEN '1 upload' WHEN count(*)<5 THEN '2–4 uploads' ELSE '5+ uploads' END name
      FROM windowed GROUP BY user_id) f GROUP BY name ORDER BY name""",
        args,
    )
    extra = dict(
        inventory=[],
        tasks=[],
        categories=[],
        issuedUsed=0,
        issuedExpired=0,
        spent=0,
        used=0,
        attempts=0,
        successful=0,
        undated=0,
    )
    if args["live"]:
        extra.update(commerce(args))
        extra["tasks"] = assignments(args)
        extra.update(
            select(
                BASE
                + """, attempts AS (
            SELECT user_id,challenge_id FROM claims WHERE accepted_at >= %(start)s AND accepted_at < %(end)s
              AND left(challenge_id,6)<>'field_'
            UNION SELECT user_id,mission_id FROM windowed JOIN field_missions m ON m.id=mission_id
          ) SELECT count(*) attempts,count(c.id) FILTER(WHERE c.status='passed') successful,
            (SELECT count(*) FROM claims WHERE status='passed' AND completed_at IS NULL) undated
            FROM attempts a LEFT JOIN claims c USING(user_id,challenge_id)""",
                args,
            )[0]
        )
        categories = Counter()
        for row in select(
            """SELECT challenge_id,count(*) AS n FROM claims WHERE status='passed'
                 AND completed_at >= %(start)s AND completed_at < %(end)s GROUP BY 1""",
            args,
        ):
            challenge = tiktok.CHALLENGES.get(row["challenge_id"], {})
            kind = (
                "On site"
                if row["challenge_id"].startswith("field_")
                else ("QR check-in" if challenge.get("kind") == "qr" else "TikTok" if challenge else "Other")
            )
            categories[kind] += row["n"]
        extra["categories"] = [dict(name=k, count=v) for k, v in categories.most_common()]
        if extra["undated"]:
            kpis["completed"]["previous"] = None
    return dict(
        **extra,
        start=args["start"],
        end=args["end"],
        updated=args["updated"],
        eventTime=event_time(),
        sites=sites,
        shows=shows,
        kpis=kpis,
        latest=[footage(v) for v in latest],
        stream=activity(args),
        cells=cells,
        coverage=stages,
        zones=zones,
        performances=performances,
        frequency=frequency,
    )


def page(rows, transform=lambda v: v):
    total = rows[0]["total"] if rows else 0
    for r in rows:
        del r["total"]
    return dict(rows=[transform(r) for r in rows], count=total)


@router.get("/library")
def library(
    args=Depends(scope),
    search: str = Query("", max_length=120),
    category: VideoCategory | None = None,
    stage: str = "",
    zone: str = "",
    artist: str = "",
    status: Literal["", "processing", "accepted", "approved", "rejected", "moderated"] = "",
    sort: Literal["newest", "oldest", "duration", "capture"] = "newest",
    video: str = "",
    mission: str = "",
    contributor: str = "",
    performance: str = "",
    offset: int = Query(0, ge=0),
    hd: bool = False,
):
    prepare(args)
    order = {
        "newest": "uploaded_at DESC",
        "oldest": "uploaded_at",
        "duration": "duration_s DESC NULLS LAST",
        "capture": "captured_at DESC NULLS LAST",
    }[sort]
    args.update(
        search=search.strip().lower(),
        category=category,
        stage=stage,
        zone=zone,
        artist=artist,
        status=status,
        video=video,
        mission=mission,
        contributor=contributor,
        performance=performance,
        offset=offset,
        hd=hd,
        songs=[s for s, p in SONG_PLAYS.items() if search.lower() in p["title"].lower()],
    )
    return page(
        select(
            LOCATED
            + """ SELECT *,count(*) OVER() AS total FROM enriched
      WHERE (%(category)s::text IS NULL OR category=%(category)s)
        AND (%(video)s='' OR id=%(video)s) AND (%(artist)s='' OR artist=%(artist)s)
        AND (%(stage)s='' OR stage_id=%(stage)s) AND (%(zone)s='' OR zone_id=%(zone)s) AND (%(mission)s='' OR mission_id=%(mission)s)
        AND (%(contributor)s='' OR user_id=%(contributor)s)
        AND (%(performance)s='' OR performance=%(performance)s)
        AND (NOT %(hd)s OR (width>=720 AND height>=720))
        AND (%(status)s='' OR status=%(status)s OR (%(status)s='approved' AND status='accepted' AND authorized)
          OR (%(status)s='moderated' AND reject_reason='moderated'))
        AND (%(search)s='' OR position(%(search)s in lower(concat_ws(' ',username,artist,zone,stage,id,mission_id)))>0
          OR song=ANY(%(songs)s::text[]))
      ORDER BY """
            + order
            + ",id LIMIT 12 OFFSET %(offset)s",
            args,
        ),
        footage,
    )


class Decision(Input):
    approved: bool = Field(strict=True)
    reason: str = Field(min_length=3, max_length=400)


class Moderation(Decision):
    ids: list[str] = Field(min_length=1, max_length=50)


def lock_media(conn, ids):
    locked = conn.execute(
        """SELECT id FROM videos WHERE id=ANY(%s) AND festival_name=%s AND festival_start=%s
                           ORDER BY id FOR UPDATE""",
        (ids, FESTIVAL["name"], FESTIVAL["startsAt"]),
    ).fetchall()
    if len(locked) != len(ids):
        raise HTTPException(404, "Unknown recording for this edition.")
    rows = conn.execute("SELECT * FROM operations_videos WHERE id=ANY(%s)", (ids,)).fetchall()
    if len(rows) != len(ids) or any(
        not r["authorized"] or (r["status"] != "accepted" and r["reject_reason"] != "moderated") for r in rows
    ):
        raise HTTPException(409, "Cannot override a processing failure or missing consent.")
    return rows


@router.post("/moderation")
def moderate(body: Moderation, event: str, user=Depends(auth.moderator)):
    writable(event)
    ids = sorted(set(body.ids))
    with pool.connection() as conn, conn.transaction():
        lock_media(conn, ids)
        conn.execute(
            "UPDATE videos SET status=%s,reject_reason=%s WHERE id=ANY(%s)",
            ("accepted" if body.approved else "rejected", None if body.approved else "moderated", ids),
        )
        for vid in ids:
            record(conn, user, "approved" if body.approved else "rejected", vid, body.reason)
    return dict(updated=len(ids))


@router.get("/download/{vid}")
def download(vid: str, args=Depends(scope), user=Depends(auth.admin)):
    args.update(vid=vid)
    row = select(
        BASE
        + """ SELECT preview_key FROM windowed WHERE %(live)s AND id=%(vid)s
                     AND status='accepted' AND authorized""",
        args,
    )
    if not row:
        raise HTTPException(404, "No licensed preview available.")
    return {
        "url": storage.public.generate_presigned_url(
            "get_object",
            Params={
                "Bucket": storage.BUCKET,
                "Key": row[0]["preview_key"],
                "ResponseContentDisposition": 'attachment; filename="crowdly-preview.mp4"',
            },
            ExpiresIn=60,
        )
    }


class Part(Input):
    video: str
    start: float = Field(ge=0)
    end: float = Field(gt=0)


class Reel(Input):
    title: str = Field(min_length=2, max_length=100)
    picks: list[Part] = Field(min_length=1, max_length=50)


@router.post("/reels")
def save_reel(body: Reel, event: str, user=Depends(auth.admin)):
    writable(event)
    with pool.connection() as conn, conn.transaction():
        rows = lock_media(conn, sorted({p.video for p in body.picks}))
        available = {r["id"]: r["duration_s"] for r in rows if r["status"] == "accepted"}
        result = conn.execute(
            "INSERT INTO reels(title,owner_id) VALUES(%s,%s) RETURNING id", (body.title, user["id"])
        ).fetchone()
        for i, pick in enumerate(body.picks):
            if not pick.start < pick.end <= (available.get(pick.video) or 0):
                raise HTTPException(422, "Select a valid interval of approved footage.")
            conn.execute(
                "INSERT INTO reel_parts VALUES(%s,%s,%s,%s,%s)",
                (result["id"], i, pick.video, pick.start, pick.end),
            )
        return result


@router.get("/reels")
def reels(args=Depends(scope)):
    return {
        "items": select(
            BASE
            + """SELECT r.id,r.title,r.created_at AS created,
      json_agg(json_build_object('video',p.video_id,'start',p.from_s,'end',p.to_s) ORDER BY p.position) picks
      FROM reels r JOIN reel_parts p ON r.id=p.reel_id JOIN windowed w ON w.id=p.video_id
      WHERE %(live)s AND w.status='accepted' AND w.authorized GROUP BY r.id ORDER BY created DESC LIMIT 100""",
            args,
        )
    }
