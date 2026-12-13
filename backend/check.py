"""End-to-end contract check against a running API: uv run python check.py [http://localhost:8000]
Uploads a generated test video, waits for processing, and checks every response has the same keys as contract/mocks."""
import json
import os
from urllib.parse import urlsplit
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

API = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000") + "/api"
if os.getenv('CROWDLY_ENV') != 'development' or urlsplit(API).hostname not in ('localhost', '127.0.0.1'):
    sys.exit("Run against a local test deployment with CROWDLY_ENV=development.")
MOCKS = Path(__file__).parent.parent / "contract" / "mocks"


def call(method, path, body=None, headers={}, raw=None):
    data = raw if raw is not None else body and json.dumps(body).encode()
    h = {"Content-Type": "application/json", **headers} if body else headers
    with urllib.request.urlopen(urllib.request.Request(API + path, data, h, method=method)) as r:
        return json.load(r) if r.status != 204 else None


def expect_error(status, *args, **kw):
    try:
        call(*args, **kw)
    except urllib.error.HTTPError as error:
        assert error.code == status, (error.code, status)
        assert "error" in json.load(error)
        return
    raise AssertionError(f"Expected HTTP {status}")


REPLAY_FIELDS = {"eventTime", "frozen"}  # API.md: mission feeds may add these for development replay


def same_shape(real, mock, where):
    """Same keys at every level (only the first item of lists is compared)."""
    if isinstance(mock, dict):
        keys = real.keys() - (REPLAY_FIELDS - mock.keys()) if isinstance(real, dict) else None
        assert isinstance(real, dict) and keys == mock.keys(), f"{where}: keys {sorted(real)} != {sorted(mock)}"
        for k in mock:
            if mock[k] is not None and real[k] is not None:
                same_shape(real[k], mock[k], f"{where}.{k}")
    elif isinstance(mock, list) and mock and real:
        same_shape(real[0], mock[0], f"{where}[0]")


def check(path, mock, **kw):
    kw.setdefault("headers", auth)
    real = call(kw.pop("method", "GET"), path, **kw)
    same_shape(real, json.loads((MOCKS / mock).read_text()), path)
    return real


def multipart(fields, file_path):
    b = uuid.uuid4().hex
    parts = [f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items()]
    parts.append(f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="t.mp4"\r\nContent-Type: video/mp4\r\n\r\n'.encode()
                 + Path(file_path).read_bytes() + f"\r\n--{b}--\r\n".encode())
    return b"".join(parts), {"Content-Type": f"multipart/form-data; boundary={b}"}


username = "check_" + uuid.uuid4().hex[:12]
signup = {"username": username, "email": username + "@example.com", "name": "Test Profile",
          "birthday": "2000-02-29", "password": secrets.token_urlsafe()}
expect_error(422, "POST", "/users", signup)
for invalid in (None, {}, {"accepted": True, "version": "0.9"},
                *({"accepted": x, "version": "1.0"} for x in (False, 1, "true", None))):
    expect_error(422, "POST", "/users", {**signup, "agreement": invalid})
signup["agreement"] = {"accepted": True, "version": "1.0"}
expect_error(422, "POST", "/users", {**signup, "birthday": "2001-02-29"})
expect_error(422, "POST", "/users", {"username": username})
auth = {}
session = check("/users", "session.json", method="POST", body=signup)
user = session["profile"]
assert all(user[k] == signup[k] for k in ("username", "email", "name", "birthday"))
expect_error(409, "POST", "/users", {**signup, "username": username.upper(), "email": "new" + signup["email"]})
expect_error(409, "POST", "/users", {**signup, "username": username + "2", "email": signup["email"].upper()})
auth = {"Authorization": "Bearer " + session["token"]}
assert user["agreement"]["accepted"] is True and user["agreement"]["version"] == "1.0" and user["agreement"]["acceptedAt"]
expect_error(401, "POST", "/sessions/current/agreement", signup["agreement"])
expect_error(422, "POST", "/sessions/current/agreement", {"accepted": False, "version": "1.0"}, headers=auth)
assert call("POST", "/sessions/current/agreement", signup["agreement"], headers=auth) == user
expect_error(401, "POST", "/rights-requests", {"kind": "access"})
expect_error(422, "POST", "/rights-requests", {"kind": "other"}, headers=auth)
assert check("/sessions/current", "profile.json", headers=auth) == user
call("DELETE", "/sessions/current", headers=auth)
expect_error(401, "GET", "/sessions/current", headers=auth)
expect_error(401, "GET", f"/users/{user['id']}/videos", headers={"X-User-Id": user["id"]})
expect_error(401, "POST", "/sessions", {"identifier": username, "password": "incorrect"})
for key in ("username", "email"):
    login = check("/sessions", "session.json", method="POST",
                  body={"identifier": signup[key].upper(), "password": signup["password"]})
    assert login["profile"] == user
    auth = {"Authorization": "Bearer " + login["token"]}
    if key == "username":
        call("DELETE", "/sessions/current", headers=auth)
expect_error(403, "GET", "/users/another/videos", headers=auth)
expect_error(403, "GET", "/users/another/clips", headers=auth)
check(f"/users/{user['id']}", "user.json")
check("/festival", "festival.json")
shows = check("/performances", "performances.json")["items"]
ms = check("/missions?userId=" + user["id"], "missions.json")["items"]

with tempfile.TemporaryDirectory() as tmp:
    mp4 = f"{tmp}/t.mp4"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=duration=3:size=320x240:rate=10", mp4], check=True)
    raw, h = multipart({"missionId": ms[0]["id"]} if ms else {}, mp4)
    v = check("/videos", "video-processing.json", method="POST", raw=raw, headers={**h, **auth})
    assert v["userId"] == user["id"]
    assert v["category"] is None
for _ in range(60):
    v = call("GET", f"/videos/{v['id']}", headers=auth)
    if v["status"] != "processing":
        break
    time.sleep(1)
print("video:", v["status"], v["rejectReason"])
check(f"/videos/{v['id']}", "video-accepted.json")
check(f"/users/{user['id']}/videos", "user-videos.json", headers=auth)
expect_error(403, "GET", "/videos?limit=5", headers=auth)
check("/map?at=2026-07-10T23:38:00%2B03:00&windowS=300", "map.json")
check("/activity?from=2026-07-10T23:30:00%2B03:00&to=2026-07-11T00:00:00%2B03:00&bucketS=60", "activity.json")
moments = check("/replay", "replay.json")["items"]
sp = next((m["songPlayId"] for m in moments if m["songPlayId"]), None)
sp = sp or next(song["id"] for show in shows for song in show["setlist"])
check(f"/song-plays/{sp}/multicam", "multicam.json")
check("/missions?userId=" + user["id"], "missions.json")
for path in ("/dashboard", "/vision-settings"):
    expect_error(403, "GET", path, headers=auth)
c = check("/clips", "clip-rendering.json", method="POST", body={"songPlayId": sp}, headers=auth)
for _ in range(60):
    c = call("GET", f"/clips/{c['id']}", headers=auth)
    if c["status"] != "rendering":
        break
    time.sleep(1)
print("clip:", c["status"])
check(f"/clips/{c['id']}", "clip-ready.json", headers=auth)
clips = check(f"/users/{user['id']}/clips", "user-clips.json", headers=auth)["items"]
assert clips[0]["id"] == c["id"] and clips[0]["createdAt"]
if c["status"] == "ready":
    assert clips[0]["durationS"] > 0 and clips[0]["sourceCount"] > 0 and clips[0]["festival"]
expect_error(403, "PATCH", f"/videos/{v['id']}", {"status": "accepted"}, headers=auth)
for collection, item in (("videos", v), ("clips", c)):
    path = f"/{collection}/{item['id']}"
    expect_error(401, "DELETE", path)
    if item["status"] not in ("processing", "rendering"):
        call("DELETE", path, headers=auth)
        expect_error(404, "GET", path, headers=auth)
ch = check("/challenges", "challenges.json", headers=auth)
assert ch["items"] and ch["tiktok"]["connected"] is False, ch["tiktok"]
first = ch["items"][-1]["id"]  # not the first: Trenta is faked in the demo setup
expect_error(409, "POST", f"/challenges/{first}/claim", headers=auth)  # not accepted yet
a = check(f"/challenges/{first}/accept", "challenge.json", method="POST", headers=auth)
assert a["claim"]["status"] == "accepted", a
expect_error(409, "POST", f"/challenges/{first}/claim", headers=auth)  # TikTok not connected
call("DELETE", "/sessions/current", headers=auth)
print("OK: all responses match contract/mocks")
