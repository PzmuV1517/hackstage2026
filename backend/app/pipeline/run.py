"""Upload + clip pipelines. Owner: BE1. Steps live in BE2/BE3 modules."""
import logging
import subprocess
import tempfile
from pathlib import Path

from app import storage
from app.db import one, q
from app.festival import SONG_PLAYS, inside, to_map_xy
from app.pipeline.apriltag import locate_by_apriltag
from app.pipeline.clips import render_clip
from app.pipeline.filter import is_festival_footage
from app.pipeline.metadata import read_metadata
from app.pipeline.sync import sync_segments

log = logging.getLogger("pipeline")


def make_preview(src, out):
    """720p (short side) 30fps H.264 + AAC, faststart: plays everywhere and streams to many phones at once."""
    return subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error", "-i", src,
        "-vf", "scale='if(gt(iw,ih),-2,720)':'if(gt(iw,ih),720,-2)',fps=30",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-maxrate", "2500k", "-bufsize", "5000k", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out,
    ]).returncode == 0


def reject(video_id, reason):
    q("UPDATE videos SET status = 'rejected', reject_reason = %s WHERE id = %s", reason, video_id)


def process_video(video_id, path):
    # ponytail: runs in FastAPI background tasks; a restart mid-processing leaves the video 'processing'. Add a queue if that bites.
    path = Path(path)
    try:
        thumb = path.with_suffix(".jpg")
        if subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", "1", "-i", path, "-frames:v", "1", "-vf", "scale=480:-2", thumb]).returncode == 0:
            storage.put(thumb, f"thumbs/{video_id}.jpg")
            q("UPDATE videos SET thumb_key = %s WHERE id = %s", f"thumbs/{video_id}.jpg", video_id)

        meta = read_metadata(path) or {}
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

        segments = [s for s in sync_segments(path, captured) if s["songPlayId"] in SONG_PLAYS]
        if not segments:
            return reject(video_id, "no_song_match")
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


def process_clip(clip_id, song_play_id):
    rows = q("""SELECT v.id, v.storage_key, v.x, v.y, v.duration_s AS video_s, v.captured_at, s.song_start_s, s.video_start_s, s.duration_s FROM segments s JOIN videos v ON v.id = s.video_id
                WHERE s.song_play_id = %s AND v.status = 'accepted' ORDER BY s.song_start_s""", song_play_id)
    try:
        with tempfile.TemporaryDirectory() as tmp:
            by_video = {}
            for r in rows:
                local = Path(tmp) / f"{r['id']}.mp4"
                if not local.exists():
                    storage.get(r["storage_key"], local)
                by_video.setdefault(str(local), []).append(
                    {"songPlayId": song_play_id, "songStartS": r["song_start_s"], "videoStartS": r["video_start_s"], "durationS": r["duration_s"],
                     "x": r["x"], "y": r["y"], "videoDurationS": r["video_s"],
                     "capturedAtS": r["captured_at"] and r["captured_at"].timestamp()})
            if not by_video:
                raise ValueError("no synced videos for this song")
            out = Path(tmp) / "clip.mp4"
            render_clip(SONG_PLAYS[song_play_id], by_video, out)
            storage.put(out, f"clips/{clip_id}.mp4")
        q("UPDATE clips SET status = 'ready', storage_key = %s WHERE id = %s", f"clips/{clip_id}.mp4", clip_id)
    except Exception:
        log.exception("clip %s failed", clip_id)
        q("UPDATE clips SET status = 'failed' WHERE id = %s", clip_id)
