"""One-command demo setup from backend/demo/ (Git LFS): python3 seed_demo.py [api]

Creates the demo accounts (password festival2026), puts the E85 studio track and the Trenta clip where the
backend expects them, then uploads each E85 camera from its own account through the real pipeline.
DEMO ONLY: TikTok clips with planted time/GPS and a commercial song. Keep the repo private, never show as real data."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
DEMO = HERE / "demo"
API = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000").rstrip("/")
PASSWORD = "festival2026"
CAMERAS = {"ana": "e85_cam1_left", "mihai": "e85_cam2_center", "ioana": "e85_cam3_right",
           "radu": "e85_cam4_back_left", "elena": "e85_cam5_back_right", "tudor": "e85_cam6_far_left"}

if (DEMO / "dontoliver_01.mp3").stat().st_size < 1000:
    sys.exit("backend/demo/ holds Git LFS pointers, not the files. Run: git lfs install && git lfs pull")

shutil.copy(DEMO / "dontoliver_01.mp3", HERE / "data" / "songs" / "dontoliver_01.mp3")
shutil.copy(DEMO / "trenta.MOV", HERE / "data" / "demo" / "trenta.MOV")
print("studio track and Trenta clip in place")

for user in ["demo", *CAMERAS]:
    body = {"email": f"{user}@example.com", "username": user, "name": user.title(), "birthday": "2001-05-04", "password": PASSWORD}
    req = urllib.request.Request(API + "/api/users", json.dumps(body).encode(), {"Content-Type": "application/json"})
    try:
        urllib.request.urlopen(req).close()
        print("account created:", user)
    except urllib.error.HTTPError as e:
        print("account exists:", user) if e.code == 409 else sys.exit(f"{user}: {e.code} {e.read()[:200]}")

for user, name in CAMERAS.items():
    with tempfile.TemporaryDirectory() as tmp:
        os.symlink(DEMO / f"{name}.mp4", Path(tmp) / f"{name}.mp4")
        subprocess.run([sys.executable, str(HERE / "seed.py"), tmp, user, API], env={**os.environ, "SEED_PASSWORD": PASSWORD}, check=True)
