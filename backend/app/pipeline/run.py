"""Upload + clip pipelines. Owner: BE1. Steps live in BE2/BE3 modules."""
import logging
import subprocess
import tempfile
from pathlib import Path

from app import storage
from app.db import one, q
from app.festival import SONG_PLAYS, inside, to_map_xy
from app.pipeline.apriltag import locate_by_apriltag
from app.pipeline.clips import probe, render_clip, render_edit, resolve_shots
from app.pipeline.filter import is_festival_footage
from app.pipeline.metadata import read_metadata
from app.pipeline.sync import sync_segments

log = logging.getLogger("pipeline")


def make_preview(src, out):
    """720p (short side) 30fps H.264 + AAC, faststart: plays everywhere and streams to many phones at once."""
    return subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error", "-i", src,
        "-vf", "scale='if(gt(iw,ih),-2,720)':'if(gt(iw,ih),720,-2)',fps=30",
        "-map_metadata", "-1", "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-maxrate", "2500k", "-bufsize", "5000k", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out,
    ]).returncode == 0


def reject(video_id, reason):
    q("UPDATE videos SET status = 'rejected', reject_reason = %s WHERE id = %s", reason, video_id)


def process_video(video_id, path):
    # ponytail: runs in FastAPI background tasks; a restart mid-processing leaves the video 'processing'. Add a queue if that bites.
    path = Path(path)
    try:
        thumb = path.with_suffix(".jpg")
        if subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", "1", "-i", path, "-map_metadata", "-1", "-frames:v", "1", "-vf", "scale=480:-2", thumb]).returncode == 0:
            storage.put(thumb, f"thumbs/{video_id}.jpg")
            q("UPDATE videos SET thumb_key = %s WHERE id = %s", f"thumbs/{video_id}.jpg", video_id)

        meta = read_metadata(path) or {}
        try:
            stream = probe(path, "v:0")
            q("""INSERT INTO video_details(video_id,width,height) VALUES(%s,%s,%s)
                 ON CONFLICT(video_id) DO UPDATE SET width=excluded.width,height=excluded.height""",
              video_id,stream["width"],stream["height"])
        except Exception:
            log.warning("Source dimensions unavailable for %s",video_id)
        lat, lng, source = meta.get("lat"), meta.get("lng"), "metadata"
        if lat is None:
            lat, lng = locate_by_apriltag(path) or (None, None)
            source = "apriltag"
        captured = meta.get("capturedAt")
        q("UPDATE videos SET captured_at = %s, duration_s = %s WHERE id = %s", captured, meta.get("durationS"), video_id)
        if lat is None or captured is None:
            return reject(video_id, "missing_metadata")
        if not inside(lat, lng, captured):
            return reject(video_id, "outside_festival")
        x, y = to_map_xy(lat, lng)
        q("UPDATE videos SET lat = %s, lng = %s, x = %s, y = %s, location_source = %s WHERE id = %s", lat, lng, x, y, source, video_id)

        ok, reason, tags = is_festival_footage(path)
        q("UPDATE videos SET tags = %s WHERE id = %s", tags, video_id)
        if not ok:
            return reject(video_id, reason)
        if one("""SELECT 1 FROM videos WHERE id <> %s AND status = 'accepted' AND captured_at = %s AND lat = %s AND lng = %s""", video_id, captured, lat, lng):
            return reject(video_id, "duplicate")  # ponytail: same time+place = same file; perceptual hashing if re-encodes get through

        # No song match is fine: the video still counts for the map and Replay (as its own moment), just not for multicam.
        segments = [s for s in sync_segments(path, captured) if s["songPlayId"] in SONG_PLAYS]
        for s in segments:
            q("INSERT INTO segments VALUES (%s, %s, %s, %s, %s)", video_id, s["songPlayId"], s["songStartS"], s["videoStartS"], s["durationS"])

        preview = path.with_suffix(".preview.mp4")
        if make_preview(path, preview):
            storage.put(preview, f"previews/{video_id}.mp4")
            q("UPDATE videos SET preview_key = %s WHERE id = %s", f"previews/{video_id}.mp4", video_id)
        q("UPDATE videos SET status = 'accepted' WHERE id = %s", video_id)
    except Exception:
        log.exception("processing %s failed", video_id)
        reject(video_id, "processing_failed")
    finally:
        path.unlink(missing_ok=True)
        path.with_suffix(".jpg").unlink(missing_ok=True)
        path.with_suffix(".preview.mp4").unlink(missing_ok=True)


def clip_sources(song_play_id):
    return q("""SELECT v.id, v.storage_key, u.username, v.x, v.y, v.captured_at, v.duration_s AS source_duration,
                       s.song_start_s, s.video_start_s, s.duration_s
                FROM segments s JOIN licensed_videos v ON v.id = s.video_id JOIN users u ON v.user_id = u.id
                WHERE s.song_play_id = %s AND v.status = 'accepted' ORDER BY s.song_start_s""", song_play_id)


def process_clip(clip_id, song_play_id, edit=None):
    try:
        song = SONG_PLAYS[song_play_id]
        rows = clip_sources(song_play_id)
        if edit:
            rows = resolve_shots(edit.shots, rows, song["durationS"])
        with tempfile.TemporaryDirectory() as tmp:
            by_video = {}
            shots = []
            credits = {}
            for r in rows:
                local = Path(tmp) / f"{r['id']}.mp4"
                if not local.exists():
                    storage.get(r["storage_key"], local)
                credits[str(local)] = "@" + r["username"]
                shots.append((str(local), r["video_start_s"], r["song_start_s"], r["duration_s"]))
                by_video.setdefault(str(local), []).append(
                    {"songPlayId": song_play_id, "songStartS": r["song_start_s"], "videoStartS": r["video_start_s"], "durationS": r["duration_s"],
                     "x": r["x"], "y": r["y"], "videoDurationS": r["source_duration"],
                     "capturedAtS": r["captured_at"] and r["captured_at"].timestamp()})
            if not by_video:
                raise ValueError("no synced videos for this song")
            out = Path(tmp) / "clip.mp4"
            if edit:
                count = render_edit(song, shots, out, credits=credits, aspect=edit.aspectRatio, watermark=edit.watermark)
            else:
                count = render_clip(song, by_video, out, credits=credits)["sourceCount"]
            duration = float(probe(out, "v:0")["duration"])
            storage.put(out, f"clips/{clip_id}.mp4")
            thumb = out.with_suffix(".jpg")
            thumb_key = None
            try:
                subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", str(min(duration / 2, 1)),
                                "-i", out, "-map_metadata", "-1", "-frames:v", "1", "-vf", "scale=480:-2", thumb], check=True)
                storage.put(thumb, f"clips/{clip_id}.jpg")
                thumb_key = f"clips/{clip_id}.jpg"
            except Exception:
                log.warning("No thumbnail for clip %s", clip_id, exc_info=True)
        q("""UPDATE clips SET status = 'ready', storage_key = %s, duration_s = %s, source_count = %s,
             thumb_key = %s WHERE id = %s""", f"clips/{clip_id}.mp4", duration, count, thumb_key, clip_id)
    except Exception:
        log.exception("clip %s failed", clip_id)
        q("UPDATE clips SET status = 'failed' WHERE id = %s", clip_id)
