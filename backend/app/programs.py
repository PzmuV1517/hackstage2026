"""Manage the active festival. Historical editions never accept writes."""

import math
import re
from datetime import datetime, timedelta
from typing import Literal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi import Depends, HTTPException, Query
from psycopg.errors import UniqueViolation
from psycopg.types.json import Jsonb
from pydantic import AwareDatetime, Field

from app import auth, rewards, storage
from app.db import one, pool, q
from app.festival import FESTIVAL
from .operations import (
    BASE,
    MEMBERS,
    TZ,
    Decision,
    Input,
    event_time,
    lock_media,
    page,
    record,
    router,
    schedule,
    scope,
    select,
    writable,
)


def festival_plan():
    locations, shows = schedule()
    stages = [{k: v for k, v in s.items() if k != "kind"} for s in locations if s["kind"] == "stage"]
    return dict(FESTIVAL, stages=stages, places=[s for s in locations if s["kind"] != "stage"]), shows


def published(uid):
    locations = {s["id"]: s for s in schedule()[0]}
    rows = q(
        """SELECT m.*,c.status='passed' AS completed,
              (SELECT CASE WHEN d.approved THEN 'approved' WHEN NOT d.approved OR v.status='rejected'
                THEN 'rejected' ELSE 'pending' END FROM videos v LEFT JOIN field_decisions d ON d.video_id=v.id
                WHERE v.user_id=%s AND v.mission_id=m.id ORDER BY v.uploaded_at DESC LIMIT 1) AS review
              FROM field_missions m LEFT JOIN claims c ON c.challenge_id=m.id AND c.user_id=%s
              WHERE (m.enabled AND m.ends_at>%s) OR c.status='passed' ORDER BY m.starts_at""",
        uid,
        uid,
        event_time(),
    )
    return [
        dict(
            id=m["id"],
            title=m["title"],
            x=locations[m["site"]]["x"],
            y=locations[m["site"]]["y"],
            radius=0.18,
            startsAt=m["starts_at"].astimezone(ZoneInfo(TZ)),
            endsAt=m["ends_at"].astimezone(ZoneInfo(TZ)),
            completed=bool(m["completed"]),
            points=m["points"],
            instructions=m["instructions"],
            review=m["review"],
        )
        for m in rows
        if m["site"] in locations
    ]


def check_upload(mission, user):
    if mission and mission.startswith("field_"):
        if not one(
            """SELECT 1 FROM field_missions m WHERE m.id=%s AND enabled
             AND starts_at<=%s AND ends_at>%s AND NOT EXISTS(
             SELECT 1 FROM claims WHERE challenge_id=m.id AND user_id=%s AND status='passed')""",
            mission,
            event_time(),
            event_time(),
            user["id"],
        ):
            raise HTTPException(409, "This mission is closed or already completed.")


class Window(Input):
    startsAt: AwareDatetime
    endsAt: AwareDatetime


def scheduled(body):
    if not (
        datetime.fromisoformat(FESTIVAL["startsAt"])
        <= body.startsAt
        < body.endsAt
        <= datetime.fromisoformat(FESTIVAL["endsAt"])
    ):
        raise HTTPException(422, "Choose an interval inside the festival dates.")


class Task(Window):
    id: str | None = None
    version: int | None = None
    title: str = Field(min_length=3, max_length=96)
    instructions: str = Field(min_length=8, max_length=700)
    points: int = Field(strict=True, ge=0, le=500)
    site: str
    safe: Literal[True]
    enabled: bool = Field(strict=True)


@router.post("/missions")
def save_task(body: Task, event: str, user=Depends(auth.admin)):
    writable(event)
    scheduled(body)
    if body.endsAt - body.startsAt < timedelta(minutes=30):
        raise HTTPException(422, "Provide at least 30 minutes. Never incentivize rushing.")
    if body.site not in [s["id"] for s in schedule()[0] if s["kind"] not in ("entrance", "vip")]:
        raise HTTPException(422, "Select a public stage or activity zone away from access points.")
    if re.search(
        r"\b(rush|race|fastest|first (to|person|one|\d+)|push|sprint|climb|barrier|mosh|surge|stampede|pack the|crowd crush|gather|primul|aleargă|îmbrânci)\b",
        body.title + " " + body.instructions,
        re.I,
    ):
        raise HTTPException(422, "Avoid speed, crowding, barriers and unsafe physical challenges.")
    values = (
        body.title,
        body.instructions,
        body.site,
        body.startsAt,
        body.endsAt,
        body.points,
        body.enabled,
        user["id"],
    )
    with pool.connection() as conn, conn.transaction():
        if body.id:
            old = conn.execute("SELECT * FROM field_missions WHERE id=%s FOR UPDATE", (body.id,)).fetchone()
            if not old or old["version"] != body.version:
                raise HTTPException(409, "Mission changed. Refresh first.")
            if tuple(old[k] for k in ("instructions", "site", "starts_at", "ends_at", "points")) != values[1:6]:
                if conn.execute("SELECT 1 FROM videos WHERE mission_id=%s LIMIT 1", (body.id,)).fetchone():
                    raise HTTPException(
                        409, "Submitted missions retain their terms. Disable and create a new mission."
                    )
            result = conn.execute(
                """UPDATE field_missions SET title=%s,instructions=%s,site=%s,starts_at=%s,
                 ends_at=%s,points=%s,enabled=%s,editor=%s,version=version+1 WHERE id=%s RETURNING id""",
                values + (body.id,),
            ).fetchone()
        else:
            result = conn.execute(
                """INSERT INTO field_missions(title,instructions,site,starts_at,ends_at,points,enabled,editor)
              VALUES(%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
                values,
            ).fetchone()
        record(conn, user, "mission", result["id"], body.title)
        return result


@router.get("/submissions")
def submissions(mission: str, args=Depends(scope), offset: int = Query(0, ge=0)):
    args.update(task=mission, offset=offset)
    rows = select(
        BASE
        + """ SELECT w.id,w.username author,w.uploaded_at uploaded,
          CASE WHEN w.authorized AND w.status='accepted' THEN preview_key END preview,
          CASE WHEN d.approved THEN 'approved' WHEN NOT d.approved THEN 'rejected'
               WHEN c.id IS NOT NULL THEN 'already rewarded' WHEN w.status<>'accepted' THEN w.status
               WHEN NOT w.authorized THEN 'restricted' ELSE 'pending' END decision,
          coalesce(d.reason,w.reject_reason) reason,count(*) OVER() total
       FROM windowed w JOIN field_missions m ON m.id=w.mission_id
       LEFT JOIN field_decisions d ON d.video_id=w.id
       LEFT JOIN claims c ON c.challenge_id=w.mission_id AND c.user_id=w.user_id AND c.status='passed'
       WHERE %(live)s AND m.id=%(task)s ORDER BY w.uploaded_at DESC LIMIT 12 OFFSET %(offset)s""",
        args,
    )
    return page(rows, lambda r: dict(r, preview=storage.url(r["preview"]) if r["preview"] else None))


class Review(Decision):
    video: str


@router.post("/review")
def review(body: Review, event: str, user=Depends(auth.admin)):
    writable(event)
    with pool.connection() as conn, conn.transaction():
        v = lock_media(conn, [body.video])[0]
        if v["user_id"] == user["id"] or v["status"] != "accepted":
            raise HTTPException(403, "Requires an approved recording by another contributor.")
        task = conn.execute("SELECT * FROM field_missions WHERE id=%s FOR UPDATE", (v["mission_id"],)).fetchone()
        if not task:
            raise HTTPException(404, "Unknown mission.")
        if body.approved:
            site = next(s for s in schedule()[0] if s["id"] == task["site"])
            if (
                not v["captured_at"]
                or not task["starts_at"] <= v["captured_at"] < task["ends_at"]
                or v["x"] is None
                or v["y"] is None
                or math.hypot(site["x"] - v["x"], site["y"] - v["y"]) > 0.18
            ):
                raise HTTPException(409, "Recording outside mission zone or time.")
        if not conn.execute(
            """INSERT INTO field_decisions VALUES(%s,%s,%s,%s,now())
            ON CONFLICT DO NOTHING RETURNING video_id""",
            (body.video, user["id"], body.approved, body.reason),
        ).fetchone():
            raise HTTPException(409, "This submission was already reviewed.")
        if (
            body.approved
            and not conn.execute(
                """INSERT INTO claims(user_id,challenge_id,status,points,reason)
          VALUES(%s,%s,'passed',%s,%s) ON CONFLICT DO NOTHING RETURNING id""",
                (v["user_id"], task["id"], task["points"], body.reason),
            ).fetchone()
        ):
            raise HTTPException(409, "This contributor already earned this reward.")
        record(conn, user, "mission approved" if body.approved else "mission rejected", body.video, body.reason)
    return dict(points=task["points"] if body.approved else 0)


@router.get("/receipts")
def receipts(
    args=Depends(scope), offset: int = Query(0, ge=0), status: Literal["", "active", "used", "expired"] = ""
):
    args.update(offset=offset, status=status)
    return page(
        select(
            """WITH history AS (
      SELECT id,title,location,points,issued_at issued,used_at used,
         CASE WHEN used_at IS NOT NULL THEN 'used' WHEN ends_at<=now() THEN 'expired' ELSE 'active' END status
      FROM reward_vouchers WHERE %(live)s AND issued_at >= %(start)s AND issued_at < %(end)s)
      SELECT *,count(*) OVER() total FROM history WHERE %(status)s='' OR status=%(status)s
      ORDER BY issued DESC LIMIT 12 OFFSET %(offset)s""",
            args,
        )
    )


class Venue(Input):
    id: str | None = None
    category: Literal["stage", "place"]
    name: str = Field(min_length=2, max_length=64)
    kind: Literal["sponsor", "food", "entrance", "vip", "other"] = "other"
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)


class Performance(Window):
    id: str | None = None
    category: Literal["performance"]
    stageId: str
    artist: str = Field(min_length=2, max_length=90)


@router.post("/program")
def program(body: Venue | Performance, event: str, user=Depends(auth.admin)):
    writable(event)
    with pool.connection() as conn, conn.transaction():
        conn.execute("LOCK TABLE venue_edits IN SHARE ROW EXCLUSIVE MODE")
        sites, shows = schedule()
        source = shows if isinstance(body, Performance) else sites
        previous = next((x for x in source if x["id"] == body.id), None)
        if body.id and not previous:
            raise HTTPException(404, "Unknown entry.")
        key = body.id or body.category + "_" + uuid4().hex
        item = body.model_dump(mode="json", exclude={"category"})
        item["id"] = key
        if isinstance(body, Performance):
            scheduled(body)
            if not any(s["id"] == body.stageId and s["kind"] == "stage" for s in sites):
                raise HTTPException(422, "Choose an existing stage.")
            if any(
                s["id"] != key
                and s["stageId"] == body.stageId
                and datetime.fromisoformat(s["startsAt"]) < body.endsAt
                and body.startsAt < datetime.fromisoformat(s["endsAt"])
                for s in shows
            ):
                raise HTTPException(409, "This stage already has a performance at that time.")
            tracks = (previous or {}).get("setlist", [])
            if tracks and (
                previous["artist"] != body.artist
                or any(not body.startsAt <= datetime.fromisoformat(t["startsAt"]) < body.endsAt for t in tracks)
            ):
                raise HTTPException(409, "The artist and time must match the existing reference tracks.")
            item["setlist"] = tracks
        else:
            if previous and (previous["kind"] == "stage") != (body.category == "stage"):
                raise HTTPException(422, "A stage cannot be converted into a zone.")
            if any(s["id"] != key and s["name"].casefold() == body.name.casefold() for s in sites):
                raise HTTPException(409, "A location with this name exists.")
            if previous and (
                body.x != previous["x"]
                or body.y != previous["y"]
                or body.category == "place"
                and body.kind != previous["kind"]
            ):
                if conn.execute("SELECT 1 FROM field_missions WHERE site=%s LIMIT 1", (key,)).fetchone():
                    raise HTTPException(409, "This site is assigned to an existing mission.")
            item["kind"] = "stage" if body.category == "stage" else body.kind
        conn.execute(
            """INSERT INTO venue_edits(key,category,payload,editor) VALUES(%s,%s,%s,%s)
          ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,editor=excluded.editor,edited_at=now()""",
            (key, body.category, Jsonb(item), user["id"]),
        )
        record(conn, user, "program", key, body.category)
    return dict(id=key)


class Sponsor(Window):
    id: UUID | None = None
    name: str = Field(min_length=2, max_length=90)
    description: str = Field(max_length=400)
    missions: list[str] = Field(max_length=100)
    rewards: list[UUID] = Field(max_length=100)


@router.post("/sponsors")
def sponsor(body: Sponsor, event: str, user=Depends(auth.admin)):
    writable(event)
    if body.startsAt >= body.endsAt:
        raise HTTPException(422, "Choose an end after the start.")
    values = body.model_dump()
    try:
        with pool.connection() as conn, conn.transaction():
            for table, field in (("field_missions", "missions"), ("rewards", "rewards")):
                ids = values[field]
                if ids and len(ids) != len(
                    conn.execute(f"SELECT id FROM {table} WHERE id=ANY(%s)", (ids,)).fetchall()
                ):
                    raise HTTPException(422, "Unknown or repeated campaign link.")
            if not body.id:
                sql = """INSERT INTO sponsors(name,description,starts_at,ends_at,missions,rewards)
                  VALUES(%(name)s,%(description)s,%(startsAt)s,%(endsAt)s,%(missions)s,%(rewards)s)"""
            else:
                sql = """UPDATE sponsors SET name=%(name)s,description=%(description)s,starts_at=%(startsAt)s,
                  ends_at=%(endsAt)s,missions=%(missions)s,rewards=%(rewards)s WHERE id=%(id)s"""
            result = conn.execute(sql + " RETURNING id", values).fetchone()
            if not result:
                raise HTTPException(404, "Unknown campaign.")
            record(conn, user, "campaign", str(result["id"]), body.name)
            return result
    except UniqueViolation:
        raise HTTPException(409, "This name already exists.")


@router.get("/sponsors")
def sponsors(args=Depends(scope)):
    return dict(
        items=select(
            BASE
            + """ SELECT s.id,s.name,s.description,s.starts_at "startsAt",s.ends_at "endsAt",
        s.missions,s.rewards,v.participants,v.recordings,
        (SELECT count(*) FROM claims c WHERE c.challenge_id=ANY(s.missions) AND c.status='passed'
           AND c.completed_at>=greatest(s.starts_at,%(start)s) AND c.completed_at<least(s.ends_at,%(end)s)) completions,
        (SELECT count(*) FROM reward_vouchers r WHERE r.reward_id=ANY(s.rewards)
           AND r.issued_at>=greatest(s.starts_at,%(start)s) AND r.issued_at<least(s.ends_at,%(end)s)) redemptions
       FROM sponsors s CROSS JOIN LATERAL (
         SELECT count(DISTINCT user_id) participants,count(*) recordings FROM windowed
         WHERE mission_id=ANY(s.missions) AND uploaded_at>=s.starts_at AND uploaded_at<s.ends_at
       ) v WHERE %(live)s ORDER BY s.name""",
            args,
        )
    )


@router.get("/people")
def people(
    args=Depends(scope),
    search: str = Query("", max_length=80),
    filter: Literal["", "registered", "contributors", "disabled", "completed"] = "",
    offset: int = Query(0, ge=0),
):
    args.update(search=search.lower(), filter=filter, offset=offset)
    return page(
        select(
            BASE
            + MEMBERS
            + """, videos_per_person AS (
        SELECT user_id,count(*) recordings FROM windowed GROUP BY user_id
      ), credits AS (
        SELECT user_id,count(*) completed,sum(points+view_points) earned FROM claims WHERE status='passed'
          AND %(live)s AND completed_at>=%(start)s AND completed_at<%(end)s GROUP BY user_id
      ), debits AS (
        SELECT user_id,count(*) vouchers,sum(points) spent FROM reward_vouchers
        WHERE %(live)s AND issued_at>=%(start)s AND issued_at<%(end)s GROUP BY user_id
      ), stats AS (
        SELECT p.id,p.username,p.created_at joined,p.account_status status,coalesce(v.recordings,0) recordings,
         coalesce(c.completed,0) completed,coalesce(c.earned,0) earned,coalesce(d.vouchers,0) vouchers,coalesce(d.spent,0) spent
        FROM participants p LEFT JOIN videos_per_person v ON v.user_id=p.id
        LEFT JOIN credits c ON c.user_id=p.id LEFT JOIN debits d ON d.user_id=p.id
        WHERE position(%(search)s in lower(p.username))>0 AND ((p.created_at>=%(start)s AND p.created_at<%(end)s)
          OR v.recordings>0 OR c.completed>0 OR d.vouchers>0)
      ) SELECT *,count(*) OVER() total FROM stats WHERE %(filter)s='' OR
        (%(filter)s='registered' AND joined>=%(start)s AND joined<%(end)s) OR
        (%(filter)s='contributors' AND recordings>0) OR (%(filter)s='disabled' AND status='disabled')
        OR (%(filter)s='completed' AND completed>0)
        ORDER BY recordings DESC,username,id LIMIT 12 OFFSET %(offset)s""",
            args,
        )
    )


@router.get("/history")
def history(member: str, args=Depends(scope), offset: int = Query(0, ge=0)):
    args.update(member=member, offset=offset)
    return page(
        select(
            BASE
            + MEMBERS
            + """, events AS (
       SELECT uploaded_at at,'Video · '||status AS label,NULL::int points FROM windowed WHERE user_id=%(member)s
       UNION ALL SELECT completed_at,'Mission · '||coalesce(m.title,c.challenge_id),c.points+c.view_points
          FROM claims c LEFT JOIN field_missions m ON m.id=c.challenge_id
          WHERE %(live)s AND user_id=%(member)s AND status='passed'
       UNION ALL SELECT issued_at,'Reward · '||title,-points FROM reward_vouchers
          WHERE %(live)s AND user_id=%(member)s
       UNION ALL SELECT occurred_at,action,NULL FROM operations_log WHERE %(live)s AND subject=%(member)s
      ) SELECT *,count(*) OVER() total FROM events WHERE at>=%(start)s AND at<%(end)s
      AND EXISTS(SELECT 1 FROM participants WHERE id=%(member)s) ORDER BY at DESC LIMIT 12 OFFSET %(offset)s""",
            args,
        )
    )


class AccountAction(Input):
    member: str
    disable: bool = Field(strict=True)
    reason: str = Field(min_length=4, max_length=400)


@router.post("/access")
def access(body: AccountAction, event: str, user=Depends(auth.admin)):
    writable(event)
    uid = body.member
    with pool.connection() as conn, conn.transaction():
        target = conn.execute("SELECT id,role,account_status FROM users WHERE id=%s FOR UPDATE", (uid,)).fetchone()
        if not target or target["role"] != "user" or uid == user["id"] or rewards.role(target) != "attendee":
            raise HTTPException(403, "Only attendee accounts can be moderated.")
        if target["account_status"] != ("active" if body.disable else "disabled"):
            raise HTTPException(409, "Account status changed.")
        if not body.disable:
            last = conn.execute(
                """SELECT action FROM operations_log WHERE subject=%s AND action IN ('disabled','restored')
                                 ORDER BY occurred_at DESC LIMIT 1""",
                (uid,),
            ).fetchone()
            if not last or last["action"] != "disabled":
                raise HTTPException(403, "Only organizer suspensions may be reversed here.")
        conn.execute(
            "UPDATE users SET account_status=%s,updated_at=now() WHERE id=%s",
            ("disabled" if body.disable else "active", uid),
        )
        auth.revoke_all(conn, uid)
        record(conn, user, "disabled" if body.disable else "restored", uid, body.reason)
    return {"updated": True}


@router.get("/staff")
def staff(event: str, user=Depends(auth.admin)):
    writable(event)
    rows = q(
        "SELECT id,username,role FROM users WHERE role!='user' OR id=ANY(%s) ORDER BY username",
        list(auth.sec.STORE_OPERATORS),
    )
    return {
        "items": [
            dict(
                username=r["username"],
                role=r["role"],
                store=rewards.role(r),
                enrolled=r["id"] in auth.sec.MFA_KEYS,
            )
            for r in rows
        ]
    }
