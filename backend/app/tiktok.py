"""TikTok challenges through Zernio (https://docs.zernio.com). Owner: BE1.

Users post natively on TikTok with a challenge's hashtags. We read their own posts back through Zernio,
find the one carrying the hashtags (posted after they accepted), let the VLM judge it, and pay points.
"""
import json
import logging
import os
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

from app.db import one, q

log = logging.getLogger("tiktok")
API = os.environ.get("ZERNIO_URL", "https://zernio.com/api/v1")
KEY = os.environ.get("ZERNIO_API_KEY", "")
VISION_URL = os.environ.get("VISION_URL", "").rstrip("/")
CHALLENGES = {c["id"]: c for c in json.loads((Path(__file__).parent / "challenges.json").read_text())}
VIEW_STEP, VIEW_POINTS, VIEW_CAP = 1000, 10, 200  # 10 points per 1,000 views, at most 200 per post


def zernio(method, path, body=None, **query):
    if not KEY:
        raise RuntimeError("ZERNIO_API_KEY is not set")
    url = API + path + ("?" + urllib.parse.urlencode({k: v for k, v in query.items() if v is not None}) if query else "")
    req = urllib.request.Request(url, json.dumps(body).encode() if body is not None else None,
                                 {"Authorization": "Bearer " + KEY, "Content-Type": "application/json"}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        data = json.loads(e.read() or b"{}")
        if e.code == 409 and data.get("details", {}).get("existingProfileId"):
            return {"profile": {"_id": data["details"]["existingProfileId"]}}
        raise RuntimeError(f"Zernio {e.code}: {data.get('error') or data.get('message') or data}") from None


def connect_url(user, redirect):
    """Zernio-hosted TikTok login for this user; Zernio sends them back to `redirect` with accountId and username."""
    profile = user["zernio_profile_id"]
    if not profile:
        profile = zernio("POST", "/profiles", {"name": "crowdly-" + user["id"], "externalId": user["id"]})["profile"]["_id"]
        q("UPDATE users SET zernio_profile_id = %s WHERE id = %s", profile, user["id"])
    return zernio("GET", "/connect/tiktok", profileId=profile, redirect_url=redirect)["authUrl"]


def matches(post, challenge, since):
    """The post carries every hashtag of the challenge and was published after the challenge was accepted."""
    caption = (post.get("content") or "").lower()
    published = post.get("publishedAt")
    return (all(tag.lower() in caption for tag in challenge["hashtags"])
            and bool(published) and datetime.fromisoformat(published.replace("Z", "+00:00")) >= since)


def mission_prompt(challenge):
    """Mission-check prompt in the format vision/README.md recommends: describe the frames, then tag, then decide."""
    return challenge.get("prompt") or (
        "You check videos for a mission in a festival app. "
        f"The mission: {challenge['description']} "
        "You get 12 frames sampled evenly across one video, each labeled with its time. Answer in this order.\n\n"
        "reason: go through the frames in order and describe only what you can see that matters for the mission. Do not guess.\n\n"
        "tags: 0 to 6 short lowercase tags for what you see.\n\n"
        f"completed: true only if your description shows that {challenge['check']}. If you are unsure, answer false.")


def judge(path, challenge):
    """VLM verdict on the video: (passed, reason). The vision API's mission mode (X-Mode: mission) answers
    {completed, tags, reason} for a prompt that describes the mission."""
    if not VISION_URL:
        return True, "Classifier not running: accepted without a visual check."
    req = urllib.request.Request(VISION_URL + "/test", Path(path).read_bytes(),
                                 {"Content-Type": "application/octet-stream", "X-Mode": "mission",
                                  "X-Prompt": urllib.parse.quote(mission_prompt(challenge))})
    with urllib.request.urlopen(req, timeout=300) as r:
        v = json.load(r)
    if "error" in v:
        raise RuntimeError(v["error"])
    return bool(v["completed"]), v["reason"]


def media_file(post, tmp):
    """The post's video if TikTok lets Zernio hand it out, else its cover as a 1-second clip."""
    video = next((m["url"] for m in post.get("mediaItems") or [] if m.get("type") == "video" and m.get("url")), None)
    src = video or post.get("thumbnailUrl")
    if not src:
        return None
    raw = Path(tmp) / ("post.mp4" if video else "cover.jpg")
    urllib.request.urlretrieve(src, raw)
    if video:
        return raw
    clip = Path(tmp) / "cover.mp4"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-loop", "1", "-i", raw, "-t", "1", "-pix_fmt", "yuv420p",
                    "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", clip], check=True)
    return clip


COVER_MATCH = 12  # max differing bits (of 64) between the TikTok cover and the closest frame of the uploaded clip


def dhash(path, crop_portrait=False, fps=None):
    """64-bit difference hashes (one per frame) of a video or image; crop_portrait mimics TikTok's 3:4 cover crop."""
    vf = ("crop='min(iw,ih*3/4)':'min(ih,iw*4/3)'," if crop_portrait else "") + (f"fps={fps}," if fps else "") + "scale=9:8,format=gray"
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(path), "-vf", vf, "-frames:v", "120", "-f", "rawvideo", "-"],
                         capture_output=True).stdout
    frames = [raw[i:i + 72] for i in range(0, len(raw) - 71, 72)]
    return [sum(1 << k for k, (a, b) in enumerate((r[y * 9 + x], r[y * 9 + x + 1]) for y in range(8) for x in range(8)) if a > b)
            for r in frames]


def cover_matches(cover, clip):
    """True if the TikTok cover image looks like one of the clip's frames, so the clip is the posted video."""
    c, frames = dhash(cover), dhash(clip, crop_portrait=True, fps=2)
    return bool(c and frames) and min(bin(c[0] ^ f).count("1") for f in frames) <= COVER_MATCH


DEMO_DIR = Path(__file__).parent.parent / "data" / "demo"  # demo rig: data/demo/<challengeId>.<ext> stands in for the user's clip


def demo_clip(challenge_id):
    """A copy of the demo clip for this challenge (verify deletes the clip it gets), or None."""
    src = next(DEMO_DIR.glob(challenge_id + ".*"), None)
    if not src:
        return None
    fd, dst = tempfile.mkstemp(suffix=src.suffix)
    os.close(fd)
    Path(dst).write_bytes(src.read_bytes())
    return dst


FAKE = set(filter(None, os.environ.get("DEMO_FAKE_CHALLENGES", "").split(",")))  # demo: approved without TikTok or the VLM
FAKE_DELAY_S = float(os.environ.get("DEMO_FAKE_DELAY_S", "6"))


def fake_verify(claim_id):
    """Demo only: show "checking" for a moment, then approve with the challenge's points."""
    c = one("SELECT challenge_id FROM claims WHERE id = %s", claim_id)
    challenge = CHALLENGES[c["challenge_id"]]
    time.sleep(FAKE_DELAY_S)
    q("UPDATE claims SET status = 'passed', reason = %s, points = %s WHERE id = %s AND status = 'checking'",
      f"Verified: {challenge['description']}", challenge["points"], claim_id)


def settle(claim_id, challenge, passed, reason):
    q("UPDATE claims SET status = %s, reason = %s, points = %s WHERE id = %s",
      "passed" if passed else "failed", reason, challenge["points"] if passed else 0, claim_id)


def verify_upload(claim_id, clip):
    """Background task for a mission checked without TikTok: the VLM judges the video uploaded from the device.
    Same points as through TikTok, no views bonus (there is no post)."""
    challenge = CHALLENGES[one("SELECT challenge_id FROM claims WHERE id = %s", claim_id)["challenge_id"]]
    try:
        settle(claim_id, challenge, *judge(clip, challenge))
    except Exception as e:
        log.exception("verify_upload %s failed", claim_id)
        q("UPDATE claims SET status = 'not_found', reason = %s WHERE id = %s", f"Couldn't check the video right now ({e}). Try again.", claim_id)
    finally:
        Path(clip).unlink(missing_ok=True)


def verify(claim_id, clip=None):
    """Background task after "I posted it": find the TikTok post, judge it, pay the points.
    clip: the video the user says they posted (TikTok never hands out the file, only the cover). It is judged
    instead of the cover once the cover matches one of its frames."""
    c = one("""SELECT c.*, u.tiktok_account_id FROM claims c JOIN users u ON u.id = c.user_id WHERE c.id = %s""", claim_id)
    challenge = CHALLENGES[c["challenge_id"]]
    try:
        sync = zernio("POST", "/posts/sync-external", {"accountId": c["tiktok_account_id"]})
        if (sync.get("synced") or {}).get("skipped"):  # Zernio skips a live fetch within ~15 s of the last one, and returns nothing
            time.sleep(16)
            sync = zernio("POST", "/posts/sync-external", {"accountId": c["tiktok_account_id"]})
        posts = sync.get("posts") or []
        taken = {r["tiktok_post_id"] for r in q("SELECT tiktok_post_id FROM claims WHERE tiktok_post_id IS NOT NULL AND id <> %s", claim_id)}
        post = next((p for p in posts if p.get("platformPostId") not in taken and matches(p, challenge, c["accepted_at"])), None)
        if not post and clip:  # no matching post, but they added the video: check it directly (no views bonus)
            return settle(claim_id, challenge, *judge(clip, challenge))
        if not post:
            reason = f"No new TikTok post with {' '.join(challenge['hashtags'])} yet. Posts can take a minute to appear."
            return q("UPDATE claims SET status = 'not_found', reason = %s WHERE id = %s", reason, claim_id)
        q("UPDATE claims SET tiktok_post_id = %s, post_url = %s WHERE id = %s", post["platformPostId"], post.get("platformPostUrl"), claim_id)
        with tempfile.TemporaryDirectory() as tmp:
            path = media_file(post, tmp)
            if clip and post.get("thumbnailUrl"):
                cover = Path(tmp) / "cover-check.jpg"
                urllib.request.urlretrieve(post["thumbnailUrl"], cover)
                if not cover_matches(cover, clip):
                    return q("UPDATE claims SET status = 'failed', reason = %s, points = 0 WHERE id = %s",
                             "The clip you added doesn't match your TikTok post. Add the same video you posted.", claim_id)
                path = clip
            passed, reason = judge(path, challenge) if path else (False, "The post has no video or cover we can check.")
        settle(claim_id, challenge, passed, reason)
    except Exception as e:
        log.exception("verify %s failed", claim_id)
        q("UPDATE claims SET status = 'not_found', reason = %s WHERE id = %s", f"Couldn't check TikTok right now ({e}). Try again.", claim_id)
    finally:
        if clip:
            Path(clip).unlink(missing_ok=True)


def refresh_views(user_id):
    """Views -> points for passed claims, at most hourly per claim (Zernio itself refreshes every ~90 minutes)."""
    if not KEY:
        return
    for c in q("""SELECT c.id, c.tiktok_post_id, u.tiktok_account_id FROM claims c JOIN users u ON u.id = c.user_id
                  WHERE c.user_id = %s AND c.status = 'passed' AND c.tiktok_post_id IS NOT NULL
                  AND (c.stats_at IS NULL OR c.stats_at < now() - interval '1 hour')""", user_id):
        try:
            views = int((zernio("GET", "/analytics", postId=c["tiktok_post_id"], accountId=c["tiktok_account_id"]).get("analytics") or {}).get("views") or 0)
        except Exception:
            log.exception("views for %s", c["id"])
            continue
        # A previously earned milestone may already have been spent.
        q("UPDATE claims SET views = %s, view_points = GREATEST(view_points, %s), stats_at = now() WHERE id = %s",
          views, min(VIEW_CAP, views // VIEW_STEP * VIEW_POINTS), c["id"])


if __name__ == "__main__":  # self-check: python3 -m app.tiktok (from backend/, no network)
    from datetime import timezone
    ch = {"hashtags": ["#BeachPlease", "#CocaColaSpot"]}
    since = datetime(2026, 12, 12, 10, 0, tzinfo=timezone.utc)
    assert matches({"content": "best night #beachplease #CocaColaSpot", "publishedAt": "2026-12-12T10:05:00Z"}, ch, since)
    assert not matches({"content": "#BeachPlease only", "publishedAt": "2026-12-12T10:05:00Z"}, ch, since), "every hashtag needed"
    assert not matches({"content": "#BeachPlease #CocaColaSpot", "publishedAt": "2026-12-12T09:55:00Z"}, ch, since), "posted before accepting"
    assert min(VIEW_CAP, 25_400 // VIEW_STEP * VIEW_POINTS) == 200 and 3_999 // VIEW_STEP * VIEW_POINTS == 30
    # a TikTok-style cover (center 3:4 crop, 300x400, jpeg q70) matches its own clip, not another one
    with tempfile.TemporaryDirectory() as tmp:
        for name, src in (("a", "testsrc2=duration=4:size=720x1280:rate=10"), ("b", "mandelbrot=size=720x1280:rate=10")):
            subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", src, "-t", "4", "-pix_fmt", "yuv420p", f"{tmp}/{name}.mp4"], check=True)
        subprocess.run(["ffmpeg", "-loglevel", "error", "-ss", "1.5", "-i", f"{tmp}/a.mp4", "-frames:v", "1",
                        "-vf", "crop=720:960,scale=300:400", "-q:v", "6", f"{tmp}/cover.jpg"], check=True)
        assert cover_matches(f"{tmp}/cover.jpg", f"{tmp}/a.mp4"), "own clip must match"
        assert not cover_matches(f"{tmp}/cover.jpg", f"{tmp}/b.mp4"), "a different clip must not match"
    print("tiktok self-check OK")
