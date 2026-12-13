"""All routes from contract/API.md. Owner: BE1."""
import hmac
import os
import re
import shutil
import tempfile
import time
from datetime import datetime, timedelta
from typing import Literal

from fastapi import BackgroundTasks, Depends, FastAPI, Form, HTTPException, Query, Request, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from pydantic import BaseModel, Field
from starlette.exceptions import HTTPException as StarletteHTTPException

from app import account, auth, replay, rewards, security as sec, storage, tiktok
from app import operations, programs
from app.db import one, pool, q
from app.festival import FESTIVAL, SONG_PLAYS, song_play
from app.pipeline.filter import get_prompt, set_prompt
from app.pipeline.missions import missions_for_user
from app.pipeline.clips import resolve_shots
from app.pipeline.run import clip_sources, process_clip, process_video

app = FastAPI(title="Crowdly API", version="1.0", docs_url=None if sec.PROD else "/docs",
              redoc_url=None, openapi_url=None if sec.PROD else "/openapi.json")
app.add_middleware(sec.RequestPolicy, authorize_upload=auth.authorize_upload)
app.add_middleware(CORSMiddleware, allow_origins=list(sec.ORIGINS), allow_credentials=True,
                   allow_methods=["GET", "HEAD", "POST", "DELETE", "PATCH", "PUT"],
                   allow_headers=["Authorization", "Content-Type", "X-Crowdly-Client", "Range"],
                   expose_headers=["Date", "X-Request-ID", "Content-Range"])
app.include_router(auth.router)
app.include_router(account.router)
app.include_router(rewards.router)
app.include_router(operations.router)


@app.exception_handler(StarletteHTTPException)
def http_error(_: Request, e: StarletteHTTPException):
    codes = {401: "SESSION_EXPIRED", 403: "FORBIDDEN", 404: "NOT_FOUND", 429: "RATE_LIMITED"}
    body = e.detail if isinstance(e.detail, dict) else {"error": str(e.detail), "code": codes.get(e.status_code, "INVALID_INPUT")}
    return JSONResponse(body, e.status_code)


@app.exception_handler(RequestValidationError)
def validation_error(_: Request, e: RequestValidationError):
    fields = {name for issue in e.errors() for name in issue["loc"]}
    code, error = "INVALID_INPUT", "Check the submitted fields."
    if fields & {"agreement", "accepted"}:
        code, error = "AGREEMENT_REQUIRED", "Accept the Content Usage Agreement to continue."
    elif "password" in fields and "identifier" not in fields:
        error = "Use 8–256 characters for your password."
    elif "email" in fields:
        error = "Enter a valid email address."
    elif "username" in fields:
        error = "Choose a valid username."
    elif "token" in fields:
        code, error = "TOKEN_INVALID", "Invalid link."
    return JSONResponse({"code": code, "error": error}, 422)


@app.exception_handler(Exception)
def unavailable(_: Request, __: Exception):
    return JSONResponse({"code": "UNAVAILABLE", "error": "Crowdly is temporarily unavailable."}, 500,
                        headers={"Cache-Control": "no-store"})


def need(row, what="not found"):
    if not row:
        raise HTTPException(404, what)
    return row


VIDEO_SQL = """SELECT v.*, u.username, d.category, COALESCE((SELECT json_agg(json_build_object('songPlayId', s.song_play_id, 'songStartS', s.song_start_s,
    'videoStartS', s.video_start_s, 'durationS', s.duration_s) ORDER BY s.song_start_s) FROM segments s WHERE s.video_id = v.id), '[]') AS segments
    FROM videos v JOIN users u ON u.id = v.user_id LEFT JOIN video_details d ON d.video_id = v.id"""


def video_out(r):
    return {
        "id": r["id"], "userId": r["user_id"], "username": r["username"], "status": r["status"], "rejectReason": r["reject_reason"],
        "uploadedAt": r["uploaded_at"], "capturedAt": r["captured_at"], "durationS": r["duration_s"],
        "url": storage.url(r["preview_key"] or r["storage_key"]), "thumbnailUrl": storage.url(r["thumb_key"]),
        "location": r["x"] is not None and {"x": r["x"], "y": r["y"], "source": r["location_source"]} or None,
        "segments": r["segments"], "missionId": r["mission_id"], "category": r["category"], "tags": r["tags"],
    }


def user_out(r):
    return {"id": r["id"], "username": r["username"], "createdAt": r["created_at"]}


# --- users ---

@app.get("/api/users/{id}")
def get_user(id: str, user=Depends(auth.current_user)):
    return user_out(need(one("SELECT id, username, created_at FROM users WHERE id = %s AND account_status='active'", id)))


def contribution(row, song_ids):
    if row["status"] not in ("accepted", "ready"):
        return None
    if row["festival_start"]:
        return {"name": row["festival_name"], "startsAt": row["festival_start"]}
    # Older uploads have no edition snapshot. Only infer one from known song plays.
    if any(song_id in SONG_PLAYS for song_id in song_ids):
        return {"name": FESTIVAL["name"], "startsAt": datetime.fromisoformat(FESTIVAL["startsAt"])}
    return None


@app.get("/api/users/{id}/videos")
def user_videos(id: str, response: Response, user=Depends(auth.current_user)):
    if user["id"] != id:
        raise HTTPException(403, "You can only view your own upload history.")
    response.headers["Cache-Control"] = "no-store"
    rows = q(VIDEO_SQL + " WHERE v.user_id = %s ORDER BY v.uploaded_at DESC", id)
    shared = {v["video_id"] for v in q("""SELECT d.video_id FROM video_details d JOIN videos v ON v.id=d.video_id
                                        WHERE user_id=%s AND public_replay""",id)}
    return {"items": [video_out(r) | {"publicReplay":r["id"] in shared,
                        "festival": contribution(r, (s["songPlayId"] for s in r["segments"]))} for r in rows]}


@app.get("/api/users/{id}/clips")
def user_clips(id: str, response: Response, user=Depends(auth.current_user)):
    if user["id"] != id:
        raise HTTPException(403, "You can only view your own clips.")
    response.headers["Cache-Control"] = "no-store"
    rows = q("SELECT * FROM clips WHERE user_id = %s ORDER BY created_at DESC NULLS LAST", id)
    return {"items": [clip_out(r) | {"createdAt": r["created_at"], "durationS": r["duration_s"],
                       "sourceCount": r["source_count"], "thumbnailUrl": storage.url(r["thumb_key"]),
                       "festival": contribution(r, [r["song_play_id"]])} for r in rows]}


def remove_media(table: Literal["videos", "clips"], id, user):
    # Only server-selected tables and stored object keys. Deletes are safe to retry.
    with pool.connection() as conn, conn.transaction():
        row = need(conn.execute(f"SELECT * FROM {table} WHERE id = %s AND user_id = %s FOR UPDATE",
                                (id, user["id"])).fetchone())
        if row["status"] in ("processing", "rendering"):
            raise HTTPException(409, "Wait until processing finishes before deleting this item.")
        try:
            for key in (row["thumb_key"], row.get("preview_key"), row["storage_key"]):
                if key:
                    storage.delete(key)
        except Exception:
            raise HTTPException(502, "Couldn’t remove all media. Please retry deletion.") from None
        conn.execute(f"DELETE FROM {table} WHERE id = %s", (id,))


@app.delete("/api/videos/{id}", status_code=204)
def remove_video(id: str, user=Depends(auth.current_user)):
    remove_media("videos", id, user)


@app.delete("/api/clips/{id}", status_code=204)
def remove_clip(id: str, user=Depends(auth.current_user)):
    remove_media("clips", id, user)


# --- festival ---

@app.get("/api/festival")
def festival():
    return programs.festival_plan()[0]


@app.get("/api/performances")
def performances(user=Depends(auth.current_user)):
    return {"items": [{**p, "setlist": [signed_song(song) for song in p["setlist"]]} for p in operations.schedule()[1]]}


def signed_song(song):
    expires = int(time.time()) + sec.MEDIA_TTL
    path = f"/media/songs/{song['id']}.mp3"
    signature = sec.mac(f"audio:{path}:{expires}")
    return {**song, "audioUrl": f"{sec.PUBLIC_API}{path}?expires={expires}&signature={signature}"}


@app.get("/media/songs/{id}.mp3")
def audio_file(id: str, expires: int = 0, signature: str = ""):
    expected = sec.mac(f"audio:/media/songs/{id}.mp3:{expires}")
    if expires <= time.time() or not hmac.compare_digest(expected.encode(), signature.encode()):
        sec.fail(403, "FORBIDDEN", "Refresh replay for a new audio link.")
    path = need(SONG_PLAYS.get(id))["audioPath"]
    need(path.is_file())
    return FileResponse(path, media_type="audio/mpeg")


# Only owner-opted-in licensed previews are visible on the guest routes.
def visible_to(user):
    clause = "" if user else " AND EXISTS (SELECT 1 FROM video_details d WHERE d.video_id=v.id AND d.public_replay)"
    return "WITH visible AS (SELECT * FROM licensed_videos v WHERE festival_name=%s AND festival_start=%s" + clause + ") "


VISIBILITY = (FESTIVAL["name"], FESTIVAL["startsAt"])


@app.get("/api/map")
def map_snapshot(at: datetime, windowS: float = Query(300, gt=0, le=86400), user=Depends(auth.current_user)):
    half = timedelta(seconds=windowS / 2)
    rows = q(visible_to(user)+""" SELECT v.id, v.x, v.y, v.thumb_key, (SELECT s.song_play_id FROM segments s WHERE s.video_id = v.id ORDER BY s.song_start_s LIMIT 1) AS sp
                FROM visible v WHERE v.x IS NOT NULL AND v.captured_at BETWEEN %s AND %s""", *VISIBILITY, at - half, at + half)
    return {"at": at, "windowS": windowS,
            "videos": [{"videoId": r["id"], "x": r["x"], "y": r["y"], "thumbnailUrl": storage.url(r["thumb_key"]), "songPlayId": r["sp"]} for r in rows]}


@app.get("/api/activity")
def activity(start: datetime = Query(alias="from"), to: datetime = Query(), bucketS: int = 60, user=Depends(auth.current_user)):
    if bucketS < 1 or (to - start).total_seconds() / bucketS > 5000:
        raise HTTPException(400, "bucketS too small for this range")
    rows = q(visible_to(user)+""" SELECT b AS at, count(v.id)::int AS count FROM generate_series(%s::timestamptz, %s::timestamptz, make_interval(secs => %s)) b
                LEFT JOIN visible v ON v.captured_at >= b AND v.captured_at < b + make_interval(secs => %s)
                GROUP BY b ORDER BY b""", *VISIBILITY, start, to, bucketS, bucketS)
    return {"items": rows}


# --- videos ---

@app.post("/api/videos", status_code=202)
def upload_video(bg: BackgroundTasks, file: UploadFile, missionId: str | None = Form(None),
                 category: operations.VideoCategory | None = Form(None), user=Depends(auth.content_user)):
    programs.check_upload(missionId,user)
    if missionId and len(missionId) > 100:
        raise HTTPException(400, "missionId too long")
    if not (file.content_type or "").startswith("video/"):
        raise HTTPException(415, "file must be a video")
    ext = os.path.splitext(file.filename or "")[1].lower() or ".mp4"
    if not re.fullmatch(r"\.[a-z0-9]{1,8}", ext):
        raise HTTPException(415, "Unsupported extension")
    with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
        shutil.copyfileobj(file.file, tmp)  # original bytes, untouched: metadata must survive
    if os.path.getsize(tmp.name) > sec.MAX_UPLOAD:
        os.unlink(tmp.name)
        raise HTTPException(413, "file too large")
    try:
        with pool.connection() as conn, conn.transaction():
            v = conn.execute("""INSERT INTO videos (user_id, storage_key, mission_id, festival_name, festival_start)
                             VALUES (%s, '', %s, %s, %s) RETURNING id""",
                             (user["id"], missionId, FESTIVAL["name"], FESTIVAL["startsAt"])).fetchone()
            if category:
                conn.execute("INSERT INTO video_details(video_id, category) VALUES (%s, %s)", (v["id"], category))
    except Exception:
        os.unlink(tmp.name)
        raise
    key = f"videos/{v['id']}{ext}"
    try:
        storage.put(tmp.name, key)
    except Exception:
        q("DELETE FROM videos WHERE id = %s", v["id"])
        os.unlink(tmp.name)
        raise HTTPException(502, "storage unavailable, try again")
    q("UPDATE videos SET storage_key = %s WHERE id = %s", key, v["id"])
    bg.add_task(process_video, v["id"], tmp.name)
    return video_out(one(VIDEO_SQL + " WHERE v.id = %s", v["id"]))


@app.get("/api/videos/{id}")
def get_video(id: str, user=Depends(auth.current_user)):
    row = need(one(VIDEO_SQL + """ WHERE v.id=%s AND (v.user_id=%s OR
                   EXISTS (SELECT 1 FROM licensed_videos l WHERE l.id=v.id))""", id, user["id"]))
    result = video_out(row)
    if row["user_id"] != user["id"]:
        # Share the sanitized replay preview and festival coordinates, never raw metadata.
        result.update(capturedAt=None, uploadedAt=None, missionId=None, category=None, tags=[])
    return result


@app.get("/api/videos")
def list_videos(status: str | None = None, songPlayId: str | None = None, limit: int = Query(50, ge=1), user=Depends(auth.moderator)):
    rows = q(VIDEO_SQL + """ JOIN operations_videos a ON a.id=v.id
             WHERE a.authorized AND a.festival_start=%s AND a.festival_name=%s AND (%s::text IS NULL OR v.status = %s)
             AND (%s::text IS NULL OR EXISTS (SELECT 1 FROM segments s WHERE s.video_id = v.id AND s.song_play_id = %s))
             ORDER BY v.uploaded_at DESC LIMIT %s""", FESTIVAL["startsAt"], FESTIVAL["name"], status, status, songPlayId, songPlayId, min(limit, 500))
    return {"items": [video_out(r) for r in rows]}


class Moderation(BaseModel):
    status: str = Field(pattern="^(accepted|rejected)$")


@app.patch("/api/videos/{id}")
def moderate_video(id: str, body: Moderation, user=Depends(auth.moderator)):
    operations.moderate(operations.Moderation(ids=[id],approved=body.status=="accepted",
                        reason="Individual moderator decision"),"current",user)
    return video_out(need(one(VIDEO_SQL + " WHERE v.id=%s", id)))


# --- multicam, missions, clips ---

@app.get("/api/replay")
def replay_moments(user=Depends(auth.current_user)):
    """Moments built from the accepted uploads (see app/replay.py), newest first."""
    rows = q(visible_to(user)+""" SELECT v.id, v.user_id, u.username, v.x, v.y, v.captured_at, v.duration_s, v.thumb_key, v.preview_key AS media,
                       (SELECT s.song_play_id FROM segments s WHERE s.video_id = v.id ORDER BY s.duration_s DESC LIMIT 1) AS song
                FROM visible v JOIN users u ON u.id = v.user_id""", *VISIBILITY)
    videos = [{"id": r["id"], "capturedAt": r["captured_at"], "x": r["x"], "y": r["y"], "songPlayId": r["song"], "row": r} for r in rows]
    items = []
    plan, schedule = programs.festival_plan()
    for members in replay.group(videos, plan["stages"]):
        title, stage, start, end = replay.describe(members, plan["stages"], schedule)
        tz = datetime.fromisoformat(FESTIVAL["startsAt"]).tzinfo  # festival wall-clock time, not UTC
        # Only the uploader receives precise capture timestamps.
        start = start and start.astimezone(tz).replace(second=0, microsecond=0)
        end = end and end.astimezone(tz).replace(second=0, microsecond=0)
        song = members[0]["songPlayId"] if members[0]["songPlayId"] in SONG_PLAYS else None
        items.append({"id": ("song:" + song) if song else "moment:" + members[0]["id"], "title": title, "stage": stage,
                      "startsAt": start, "endsAt": end, "songPlayId": song,
                      "videos": [{"videoId": v["id"], "username": v["row"]["username"],
                                  "capturedAt": v["capturedAt"].astimezone(tz) if user and v["capturedAt"] and v["row"]["user_id"] == user["id"] else None,
                                  "durationS": v["row"]["duration_s"], "url": storage.url(v["row"]["media"]),
                                  "thumbnailUrl": storage.url(v["row"]["thumb_key"])}
                                 for v in sorted(members, key=lambda v: v["capturedAt"].timestamp() if v["capturedAt"] else 0)]})
    items.sort(key=lambda m: m["startsAt"].timestamp() if m["startsAt"] else 0, reverse=True)
    return {"items": items}


@app.get("/api/song-plays/{id}/multicam")
def multicam(id: str, user=Depends(auth.current_user)):
    sp = need(song_play(id))
    rows = q(visible_to(user)+""" SELECT v.id, u.username, v.preview_key AS storage_key, v.x, v.y, s.song_start_s, s.video_start_s, s.duration_s
                FROM segments s JOIN visible v ON v.id = s.video_id JOIN users u ON u.id = v.user_id
                WHERE s.song_play_id = %s AND v.status = 'accepted' ORDER BY s.song_start_s""", *VISIBILITY, id)
    if not user and not rows:
        raise HTTPException(404,"No public angles for this song.")
    return {"songPlay": signed_song(sp), "cameras": [
        {"videoId": r["id"], "username": r["username"], "url": storage.url(r["storage_key"]), "x": r["x"], "y": r["y"],
         "songStartS": r["song_start_s"], "videoStartS": r["video_start_s"], "durationS": r["duration_s"]} for r in rows]}


@app.get("/api/missions")
def missions(user=Depends(auth.current_user)):
    rows = q(visible_to(user)+VIDEO_SQL + " JOIN visible l ON l.id=v.id", *VISIBILITY)
    videos = [{"id": r["id"], "userId": r["user_id"], "status": r["status"], "durationS": r["duration_s"], "segments": r["segments"],
               "capturedAt": r["captured_at"] and r["captured_at"].isoformat(),
               "location": r["x"] is not None and {"x": r["x"], "y": r["y"]} or None} for r in rows]
    plan, shows = programs.festival_plan()
    uid = user["id"] if user else None
    at = operations.event_time()
    result = {"items": programs.published(uid) + missions_for_user(uid or "guest", plan, shows, videos, at)}
    if operations.DEMO and os.getenv("DEMO_NOW"):
        result["eventTime"] = at
        result["frozen"] = os.getenv("DEMO_CLOCK") == "frozen"
    return result


class Shot(BaseModel):
    videoId: str = Field(min_length=1, max_length=100)
    songStartS: float = Field(ge=0, allow_inf_nan=False)
    durationS: float = Field(ge=0.25, le=120, allow_inf_nan=False)


class ClipEdit(BaseModel):
    shots: list[Shot] = Field(min_length=1, max_length=24)
    aspectRatio: Literal["original", "9:16", "16:9", "1:1"]
    watermark: bool


class NewClip(BaseModel):
    songPlayId: str
    edit: ClipEdit | None = None


def clip_out(r):
    return {"id": r["id"], "songPlayId": r["song_play_id"], "status": r["status"], "url": storage.url(r["storage_key"])}


@app.post("/api/clips", status_code=202)
def create_clip(request: Request, bg: BackgroundTasks, body: NewClip, user=Depends(auth.content_user)):
    sec.throttle(request, "clip", 80, account=user["id"], account_limit=15)
    song = need(song_play(body.songPlayId), "unknown songPlayId")
    if body.edit:
        try:
            resolve_shots(body.edit.shots, clip_sources(body.songPlayId), song["durationS"])
        except ValueError as error:
            raise HTTPException(422, str(error)) from None
    c = one("""INSERT INTO clips (user_id, song_play_id, festival_name, festival_start)
               VALUES (%s, %s, %s, %s) RETURNING *""", user["id"], body.songPlayId, FESTIVAL["name"], FESTIVAL["startsAt"])
    bg.add_task(process_clip, c["id"], body.songPlayId, body.edit)
    return clip_out(c)


@app.get("/api/clips/{id}")
def get_clip(id: str, user=Depends(auth.current_user)):
    return clip_out(need(one("SELECT * FROM clips WHERE id = %s AND user_id = %s", id, user["id"])))


# --- organizer ---

@app.get("/api/dashboard")
def dashboard(user=Depends(auth.moderator)):
    counts = one("""SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'processing')::int AS processing,
                    count(*) FILTER (WHERE status = 'accepted')::int AS accepted, count(*) FILTER (WHERE status = 'rejected')::int AS rejected,
                    count(*) FILTER (WHERE status = 'accepted' AND location_source = 'metadata')::int AS metadata,
                    count(*) FILTER (WHERE status = 'accepted' AND location_source = 'apriltag')::int AS apriltag FROM videos
                    WHERE festival_name=%s AND festival_start=%s""", *VISIBILITY)
    reasons = {r: 0 for r in ("missing_metadata", "outside_festival", "not_festival", "unusable", "no_song_match", "duplicate", "moderated", "processing_failed")}
    reasons |= {r["reject_reason"]: r["n"] for r in q("""SELECT reject_reason, count(*)::int AS n FROM videos
               WHERE status = 'rejected' AND festival_name=%s AND festival_start=%s GROUP BY 1""", *VISIBILITY)}
    cams = {r["song_play_id"]: r["n"] for r in q("""SELECT s.song_play_id, count(DISTINCT s.video_id)::int AS n FROM segments s
                                                    JOIN licensed_videos v ON v.id = s.video_id
                                                    WHERE festival_name=%s AND festival_start=%s GROUP BY 1""", *VISIBILITY)}
    # Top moments = busiest minutes by accepted uploads; BE2 can swap in audio-based moments
    top = q("""SELECT date_trunc('minute', v.captured_at) AS at, count(DISTINCT v.id)::int AS count, min(s.song_play_id) AS "songPlayId"
               FROM licensed_videos v LEFT JOIN segments s ON s.video_id = v.id
               WHERE v.festival_name=%s AND v.festival_start=%s AND v.captured_at IS NOT NULL
               GROUP BY 1 ORDER BY 2 DESC LIMIT 5""", *VISIBILITY)
    return {
        "videos": {k: counts[k] for k in ("total", "processing", "accepted", "rejected")},
        "demo": operations.DEMO,
        "vision": bool(os.getenv("VISION_URL")),
        "rejectReasons": reasons,
        "locationSources": {"metadata": counts["metadata"], "apriltag": counts["apriltag"]},
        "songPlays": [{"songPlayId": id, "title": sp["title"], "artist": sp["artist"], "cameras": cams.get(id, 0)} for id, sp in SONG_PLAYS.items()],
        "topMoments": top,
    }


class VisionSettings(BaseModel):
    prompt: str = Field(max_length=10000)  # vision/api.py MAX_PROMPT


def vision_settings(fn, *args):
    try:
        return {"prompt": fn(*args)}
    except Exception:
        raise HTTPException(503, "Vision classifier unavailable.") from None


@app.get("/api/vision-settings")
def get_vision_settings(user=Depends(auth.admin)):
    return vision_settings(get_prompt)


@app.put("/api/vision-settings")
def put_vision_settings(body: VisionSettings, user=Depends(auth.admin)):
    return vision_settings(set_prompt, body.prompt)


# --- TikTok challenges (users post natively on TikTok; we read the post back through Zernio) ---

APP_URL = sec.FRONTEND


@app.on_event("startup")
def release_interrupted_checks():
    # Checks run as background tasks in this process: a restart kills them mid-way. Let the user tap again.
    q("""UPDATE claims SET status = 'not_found', reason = 'The check was interrupted. Tap “I posted it” again.'
         WHERE status = 'checking'""")


def challenge_out(c, claim):
    return {"id": c["id"], "kind": c["kind"], "title": c["title"], "description": c["description"], "brand": c["brand"],
            "hashtags": c["hashtags"], "points": c["points"], "phase": c["phase"],
            "claim": claim and {"status": claim["status"], "reason": claim["reason"], "postUrl": claim["post_url"],
                                "points": claim["points"], "views": claim["views"], "viewPoints": claim["view_points"]}}


@app.get("/api/challenges")
def challenges(bg: BackgroundTasks, user=Depends(auth.current_user)):
    me = one("SELECT tiktok_username FROM users WHERE id = %s", user["id"])
    claims = {c["challenge_id"]: c for c in q("SELECT * FROM claims WHERE user_id = %s", user["id"])}
    bg.add_task(tiktok.refresh_views, user["id"])
    return {"items": [challenge_out(c, claims.get(c["id"])) for c in tiktok.CHALLENGES.values()],
            "points": sum(c["points"] + c["view_points"] for c in claims.values() if c["status"] == "passed"),
            "tiktok": {"connected": bool(me["tiktok_username"]), "username": me["tiktok_username"]}}


def own_claim(user, id):
    c = need(tiktok.CHALLENGES.get(id), "unknown challenge")
    return c, one("SELECT * FROM claims WHERE user_id = %s AND challenge_id = %s", user["id"], id)


@app.post("/api/challenges/{id}/accept")
def accept_challenge(id: str, user=Depends(auth.current_user)):
    c, claim = own_claim(user, id)
    if not claim:
        claim = one("""INSERT INTO claims (user_id, challenge_id) VALUES (%s, %s)
                       ON CONFLICT (user_id, challenge_id) DO NOTHING RETURNING *""", user["id"], id)
        if not claim:
            _, claim = own_claim(user, id)
    return challenge_out(c, claim)


class Scan(BaseModel):
    code: str = Field(min_length=1, max_length=200)


@app.post("/api/challenges/{id}/scan")
def scan_challenge(id: str, body: Scan, user=Depends(auth.current_user)):
    """QR missions complete the moment the right code is scanned: no TikTok, no VLM."""
    c, claim = own_claim(user, id)
    if c["kind"] != "qr":
        raise HTTPException(409, "This mission isn't completed with a QR code.")
    if body.code.strip() != c["code"]:
        raise HTTPException(422, "That isn't this mission's QR code.")
    if claim and claim["status"] == "passed":
        return challenge_out(c, claim)
    claim = one("""INSERT INTO claims (user_id, challenge_id, status, reason, points) VALUES (%s, %s, 'passed', %s, %s)
                   ON CONFLICT (user_id, challenge_id) DO UPDATE SET status = 'passed', reason = EXCLUDED.reason, points = EXCLUDED.points
                   RETURNING *""", user["id"], id, "QR code scanned.", c["points"])
    return challenge_out(c, claim)


@app.post("/api/challenges/{id}/claim", status_code=202)
def claim_challenge(id: str, bg: BackgroundTasks, file: UploadFile | None = None, user=Depends(auth.content_user)):
    c, claim = own_claim(user, id)
    if c["kind"] == "qr":
        raise HTTPException(409, "Scan the QR code to complete this mission.")
    if not claim:
        raise HTTPException(409, "Accept the challenge first, then post it on TikTok.")
    if claim["status"] in ("checking", "passed"):
        return challenge_out(c, claim)
    fake = id in tiktok.FAKE
    connected = one("SELECT tiktok_account_id FROM users WHERE id = %s", user["id"])["tiktok_account_id"]
    if not fake and not connected and not file:
        raise HTTPException(409, "Connect your TikTok account, or add the video to check it here.")
    clip = None
    if file and not fake:  # with TikTok: the video they posted (TikTok only gives us the cover); without: checked as is
        if not (file.content_type or "").startswith("video/"):
            raise HTTPException(415, "Add the video you posted.")
        with tempfile.NamedTemporaryFile(suffix=os.path.splitext(file.filename or "")[1] or ".mp4", delete=False) as tmp:
            shutil.copyfileobj(file.file, tmp)
        clip = tmp.name
    # Concurrent requests must never reopen a verified award or start duplicate checks.
    claim = one("""UPDATE claims SET status = 'checking', reason = NULL
                   WHERE id = %s AND status NOT IN ('checking', 'passed') RETURNING *""", claim["id"])
    if not claim:
        if clip:
            os.unlink(clip)
        return challenge_out(c, own_claim(user, id)[1])
    if fake:
        bg.add_task(tiktok.fake_verify, claim["id"])
    elif not connected:
        bg.add_task(tiktok.verify_upload, claim["id"], clip)
    else:
        bg.add_task(tiktok.verify, claim["id"], clip or tiktok.demo_clip(id))
    return challenge_out(c, claim)


@app.post("/api/tiktok/connect")
def tiktok_connect(user=Depends(auth.current_user)):
    u = one("SELECT id, zernio_profile_id FROM users WHERE id = %s", user["id"])
    try:
        return {"url": tiktok.connect_url(u, os.environ.get("PUBLIC_API_URL", "http://localhost:8000") + "/api/tiktok/callback")}
    except RuntimeError as e:
        raise HTTPException(503, str(e))


@app.get("/api/tiktok/callback")
def tiktok_callback(profileId: str = "", accountId: str = "", username: str = "", error: str = ""):
    # Trusts Zernio's redirect params (profileId is ours, per user); verify the account with Zernio if abused
    if not tiktok.KEY or error or not accountId or not one("""UPDATE users SET tiktok_account_id = %s, tiktok_username = %s
                                            WHERE zernio_profile_id = %s RETURNING id""", accountId, username, profileId):
        return RedirectResponse(APP_URL + "/upload?tiktok=error")
    return RedirectResponse(APP_URL + "/upload?tiktok=connected")


@app.delete("/api/tiktok", status_code=204)
def tiktok_disconnect(user=Depends(auth.current_user)):
    q("UPDATE users SET tiktok_account_id = NULL, tiktok_username = NULL WHERE id = %s", user["id"])


class ReplaySharing(BaseModel):
    public: bool = Field(strict=True)


@app.put("/api/videos/{id}/sharing")
def set_sharing(id: str, body: ReplaySharing, user=Depends(auth.current_user)):
    # Withdrawing permission must also work if the current agreement has changed.
    row = one("""INSERT INTO video_details(video_id,public_replay)
               SELECT id,%s FROM videos v WHERE id=%s AND user_id=%s AND
               (NOT %s OR EXISTS(SELECT 1 FROM licensed_videos l WHERE l.id=v.id))
               ON CONFLICT(video_id) DO UPDATE SET public_replay=excluded.public_replay
               RETURNING public_replay AS public""",body.public,id,user["id"],body.public)
    return need(row)


@app.get("/api/public/performances")
def public_performances():
    # The public timetable does not grant access to standalone master tracks.
    return {"items":[{**s,"setlist":[dict(t,audioUrl="") for t in s["setlist"]]} for s in operations.schedule()[1]]}


@app.get("/api/public/map")
def public_map(at: datetime, windowS: float = Query(300,gt=0,le=86400)):
    return map_snapshot(at,windowS,None)


@app.get("/api/public/activity")
def public_activity(start: datetime = Query(alias="from"),to: datetime = Query(),bucketS: int=60):
    return activity(start,to,bucketS,None)


@app.get("/api/public/replay")
def public_replay():
    return replay_moments(None)


@app.get("/api/public/videos/{id}")
def public_preview(id: str):
    row=need(one(visible_to(None)+VIDEO_SQL+" JOIN visible l ON v.id=l.id WHERE v.id=%s",*VISIBILITY,id))
    return dict(video_out(row),capturedAt=None,uploadedAt=None,missionId=None,category=None,tags=[],userId="")


@app.get("/api/public/song-plays/{id}/multicam")
def public_multicam(id: str):
    return multicam(id,None)


@app.get("/api/public/missions")
def public_missions():
    return missions(None)


@app.get("/api/public/challenges")
def public_challenges():
    return {"items":[challenge_out(c,None) for c in tiktok.CHALLENGES.values()],
            "points":0,"tiktok":{"connected":False,"username":None}}


@app.get("/api/public/rewards")
def public_rewards():
    return rewards.store(None)



class Assignment(BaseModel):
    mission: str = Field(pattern=r"^field_[a-f0-9-]{36}$")


@app.post("/api/videos/{id}/mission")
def submit_existing(id: str, body: Assignment, user=Depends(auth.content_user)):
    """Associate an unassigned licensed upload without submitting its original bytes twice."""
    programs.check_upload(body.mission,user)
    linked=one("""UPDATE videos v SET mission_id=%s WHERE v.id=%s AND v.user_id=%s
               AND v.mission_id IS NULL AND v.festival_name=%s AND v.festival_start=%s
               AND EXISTS(SELECT 1 FROM licensed_videos l WHERE l.id=v.id)
               RETURNING v.id""",body.mission,id,user["id"],*VISIBILITY)
    if not linked:
        raise HTTPException(409,"Choose one of your unassigned approved recordings.")
    return video_out(one(VIDEO_SQL+" WHERE v.id=%s",id))
