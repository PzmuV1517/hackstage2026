"""TikTok challenges through Zernio (https://docs.zernio.com). Owner: BE1.

Users post natively on TikTok with a challenge's hashtags. We read their own posts back through Zernio,
find the one carrying the hashtags (posted after they accepted), let the VLM judge it, and pay points.
"""
import json
import logging
import os
import subprocess
import tempfile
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


def judge(path, challenge):
    """VLM verdict on the post's frames: (passed, reason). Reuses the classifier's /test with a one-off prompt;
    its 'festival' field is redefined as 'the challenge is fulfilled'."""
    if not VISION_URL:
        return True, "Classifier not running: accepted without a visual check."
    prompt = (f"You check one TikTok video for a festival challenge: \"{challenge['title']}\". "
              f"The challenge is fulfilled only if {challenge['check']}. "
              "Write a short reason first, then tag what you see. "
              "festival: true if the challenge is fulfilled in the video, false otherwise. "
              "usable: true unless most frames are black, covered or too blurry to recognise anything.")
    req = urllib.request.Request(VISION_URL + "/test", Path(path).read_bytes(),
                                 {"Content-Type": "application/octet-stream", "X-Prompt": urllib.parse.quote(prompt)})
    with urllib.request.urlopen(req, timeout=300) as r:
        v = json.load(r)
    return bool(v["festival"] and v["usable"]), v["reason"]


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


def verify(claim_id):
    """Background task after "I posted it": find the TikTok post, judge it, pay the points."""
    c = one("""SELECT c.*, u.tiktok_account_id FROM claims c JOIN users u ON u.id = c.user_id WHERE c.id = %s""", claim_id)
    challenge = CHALLENGES[c["challenge_id"]]
    try:
        posts = zernio("POST", "/posts/sync-external", {"accountId": c["tiktok_account_id"]}).get("posts") or []
        taken = {r["tiktok_post_id"] for r in q("SELECT tiktok_post_id FROM claims WHERE tiktok_post_id IS NOT NULL AND id <> %s", claim_id)}
        post = next((p for p in posts if p.get("platformPostId") not in taken and matches(p, challenge, c["accepted_at"])), None)
        if not post:
            reason = f"No new TikTok post with {' '.join(challenge['hashtags'])} yet. Posts can take a minute to appear."
            return q("UPDATE claims SET status = 'not_found', reason = %s WHERE id = %s", reason, claim_id)
        q("UPDATE claims SET tiktok_post_id = %s, post_url = %s WHERE id = %s", post["platformPostId"], post.get("platformPostUrl"), claim_id)
        with tempfile.TemporaryDirectory() as tmp:
            path = media_file(post, tmp)
            passed, reason = judge(path, challenge) if path else (False, "The post has no video or cover we can check.")
        q("UPDATE claims SET status = %s, reason = %s, points = %s WHERE id = %s",
          "passed" if passed else "failed", reason, challenge["points"] if passed else 0, claim_id)
    except Exception as e:
        log.exception("verify %s failed", claim_id)
        q("UPDATE claims SET status = 'not_found', reason = %s WHERE id = %s", f"Couldn't check TikTok right now ({e}). Try again.", claim_id)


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
        q("UPDATE claims SET views = %s, view_points = %s, stats_at = now() WHERE id = %s",
          views, min(VIEW_CAP, views // VIEW_STEP * VIEW_POINTS), c["id"])


if __name__ == "__main__":  # self-check: python3 -m app.tiktok (from backend/, no network)
    from datetime import timezone
    ch = {"hashtags": ["#BeachPlease", "#CocaColaSpot"]}
    since = datetime(2026, 12, 12, 10, 0, tzinfo=timezone.utc)
    assert matches({"content": "best night #beachplease #CocaColaSpot", "publishedAt": "2026-12-12T10:05:00Z"}, ch, since)
    assert not matches({"content": "#BeachPlease only", "publishedAt": "2026-12-12T10:05:00Z"}, ch, since), "every hashtag needed"
    assert not matches({"content": "#BeachPlease #CocaColaSpot", "publishedAt": "2026-12-12T09:55:00Z"}, ch, since), "posted before accepting"
    assert min(VIEW_CAP, 25_400 // VIEW_STEP * VIEW_POINTS) == 200 and 3_999 // VIEW_STEP * VIEW_POINTS == 30
    print("tiktok self-check OK")
