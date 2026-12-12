"""End-to-end contract check against a running API: uv run python check.py [http://localhost:8000]
Uploads a generated test video, waits for processing, and checks every response has the same keys as contract/mocks."""
import json
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

API = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000") + "/api"
MOCKS = Path(__file__).parent.parent / "contract" / "mocks"


def call(method, path, body=None, headers={}, raw=None):
    data = raw if raw is not None else body and json.dumps(body).encode()
    h = {"Content-Type": "application/json", **headers} if body else headers
    with urllib.request.urlopen(urllib.request.Request(API + path, data, h, method=method)) as r:
        return json.load(r)


def same_shape(real, mock, where):
    """Same keys at every level (only the first item of lists is compared)."""
    if isinstance(mock, dict):
        assert isinstance(real, dict) and real.keys() == mock.keys(), f"{where}: keys {sorted(real)} != {sorted(mock)}"
        for k in mock:
            if mock[k] is not None and real[k] is not None:
                same_shape(real[k], mock[k], f"{where}.{k}")
    elif isinstance(mock, list) and mock and real:
        same_shape(real[0], mock[0], f"{where}[0]")


def check(path, mock, **kw):
    real = call(kw.pop("method", "GET"), path, **kw)
    same_shape(real, json.loads((MOCKS / mock).read_text()), path)
    return real


def multipart(fields, file_path):
    b = uuid.uuid4().hex
    parts = [f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items()]
    parts.append(f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="t.mp4"\r\nContent-Type: video/mp4\r\n\r\n'.encode()
                 + Path(file_path).read_bytes() + f"\r\n--{b}--\r\n".encode())
    return b"".join(parts), {"Content-Type": f"multipart/form-data; boundary={b}"}


user = check("/users", "user.json", method="POST", body={"username": "check_bot"})
assert call("POST", "/users", {"username": "check_bot"})["id"] == user["id"], "same username must return same user"
check(f"/users/{user['id']}", "user.json")
check("/festival", "festival.json")
sp = check("/performances", "performances.json")["items"][0]["setlist"][0]["id"]
ms = check("/missions?userId=" + user["id"], "missions.json")["items"]

with tempfile.TemporaryDirectory() as tmp:
    mp4 = f"{tmp}/t.mp4"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=duration=3:size=320x240:rate=10", mp4], check=True)
    raw, h = multipart({"missionId": ms[0]["id"]} if ms else {}, mp4)
    v = check("/videos", "video-processing.json", method="POST", raw=raw, headers={**h, "X-User-Id": user["id"]})
for _ in range(60):
    v = call("GET", f"/videos/{v['id']}")
    if v["status"] != "processing":
        break
    time.sleep(1)
print("video:", v["status"], v["rejectReason"])
check(f"/videos/{v['id']}", "video-accepted.json")
check(f"/users/{user['id']}/videos", "user-videos.json")
check("/videos?limit=5", "videos.json")
check("/map?at=2026-07-10T23:38:00%2B03:00&windowS=300", "map.json")
check("/activity?from=2026-07-10T23:30:00%2B03:00&to=2026-07-11T00:00:00%2B03:00&bucketS=60", "activity.json")
check(f"/song-plays/{sp}/multicam", "multicam.json")
check("/missions?userId=" + user["id"], "missions.json")
check("/dashboard", "dashboard.json")
try:
    check("/vision-settings", "vision-settings.json")
except urllib.error.HTTPError as e:
    if e.code != 503:
        raise
    print("vision-settings: 503, vision classifier not running")
c = check("/clips", "clip-rendering.json", method="POST", body={"songPlayId": sp}, headers={"X-User-Id": user["id"]})
for _ in range(60):
    c = call("GET", f"/clips/{c['id']}")
    if c["status"] != "rendering":
        break
    time.sleep(1)
print("clip:", c["status"])
check(f"/clips/{c['id']}", "clip-ready.json")
check(f"/videos/{v['id']}", "video-accepted.json", method="PATCH", body={"status": "accepted"})
print("OK: all responses match contract/mocks")
