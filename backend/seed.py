"""Bulk-upload a folder of demo videos through the real pipeline:
python3 seed.py <folder> [existing username] [api]   e.g. python3 seed.py ~/beachplease2025 demo http://localhost:8000
Prints each video's final status so you can see which files lack metadata."""
import getpass
import json
import mimetypes
import os
import sys
import time
import urllib.request
import uuid
from collections import Counter
from pathlib import Path

folder, user, api = Path(sys.argv[1]), (sys.argv[2:3] or ["demo"])[0], (sys.argv[3:4] or ["http://localhost:8000"])[0] + "/api"


def call(path, data=None, headers={}):
    with urllib.request.urlopen(urllib.request.Request(api + path, data, headers)) as r:
        return json.load(r)


login = {"identifier": user, "password": os.environ.get("SEED_PASSWORD") or getpass.getpass(f"Password for {user}: ")}
token = call("/sessions", json.dumps(login).encode(), {"Content-Type": "application/json"})["token"]
auth = {"Authorization": "Bearer " + token}
ids = {}
for f in sorted(p for p in folder.iterdir() if (mimetypes.guess_type(p)[0] or "").startswith("video/")):
    b = uuid.uuid4().hex
    body = (f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="{f.name}"\r\nContent-Type: {mimetypes.guess_type(f)[0]}\r\n\r\n'.encode()
            + f.read_bytes() + f"\r\n--{b}--\r\n".encode())
    ids[call("/videos", body, {"Content-Type": f"multipart/form-data; boundary={b}", **auth})["id"]] = f.name
    print("uploaded", f.name)

results = Counter()
for vid, name in ids.items():
    while (v := call(f"/videos/{vid}", headers=auth))["status"] == "processing":
        time.sleep(1)
    results[v["rejectReason"] or v["status"]] += 1
    print(f"{v['status']:9} {v['rejectReason'] or '':17} {name}")
urllib.request.urlopen(urllib.request.Request(api + "/sessions/current", headers=auth, method="DELETE")).close()
print(dict(results))
