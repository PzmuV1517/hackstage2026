# Owner: BE2 (keremuteu). Asks the vision API (vision/api.py) whether an upload is usable festival footage.
import json
import os
import urllib.request

VISION_URL = os.environ.get("VISION_URL")  # e.g. http://<gpu-pc-ip>:8001; unset = accept everything (no GPU around)


def is_festival_footage(path):
    """-> (ok, reject_reason_or_None, tags). Raises if the vision API fails, so run.py marks the video processing_failed."""
    if not VISION_URL:
        return True, None, []
    with open(path, "rb") as f:
        req = urllib.request.Request(VISION_URL + "/classify", f, {"Content-Length": str(os.path.getsize(path))})
        with urllib.request.urlopen(req, timeout=600) as r:
            res = json.load(r)
    reason = None if res["accepted"] else "unusable" if res["festival"] else "not_festival"
    return res["accepted"], reason, res["tags"]


def _prompt(data=None):  # GET without data, PUT with
    if not VISION_URL:
        raise RuntimeError("VISION_URL is not set")
    req = urllib.request.Request(VISION_URL + "/prompt", data, {"Content-Type": "application/json"}, method="PUT" if data else "GET")
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.load(r)["prompt"]


def get_prompt():
    """The classifier's current prompt. Raises if VISION_URL is unset or the vision API is down."""
    return _prompt()


def set_prompt(text):
    """Save a new prompt ("" restores the default) -> the prompt now in use. Raises like get_prompt."""
    return _prompt(json.dumps({"prompt": text}).encode())
