"""Vision API (BE2): POST a video, get back whether it's usable festival footage plus tags from the model.

Samples frames evenly across the whole video with ffmpeg and sends them to the vLLM server (Qwen3-VL) in one request.
Needs python3 + ffmpeg only, no pip installs.

  python3 api.py                  # serve on :8001
  python3 api.py video.mov        # classify one file, print the JSON
  curl --data-binary @video.mov http://localhost:8001/classify
  -> {"accepted": true, "festival": true, "usable": true, "tags": ["crowd", "night", ...], "reason": "..."}
  GET /                           # debug page (debug.html): run /test on a video with a one-off prompt
  GET /models  # {"models": [...]}: what the debug page may pick, first = VLLM_MODEL
  GET /prompt, PUT /prompt {"prompt": "..."}   # the prompt organizers edit; saved in prompt.txt, "" restores PROMPT
  POST /test   # like /classify, plus the frames the model saw and tookS; header X-Prompt (URL-encoded) = one-off prompt
               # header X-Mode: mission -> the prompt describes a mission; answers {accepted, completed, tags, reason}
               # header X-Model: one of GET /models, for this run only

Env: VLLM_URL (default http://localhost:8000/v1), VLLM_MODEL (qwen3-vl-4b), VLLM_API_KEY (for a hosted API such as OpenRouter),
VLLM_MODELS (comma-separated extra models the debug page may pick), FRAMES (12), PORT (8001), CORS_ORIGIN (*).
"""
import base64
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

VLLM_URL = os.environ.get("VLLM_URL", "http://localhost:8000/v1")
MODEL = os.environ.get("VLLM_MODEL", "qwen3-vl-4b")
# Allowlist, so the open debug page can't run arbitrary (paid) models.
MODELS = list(dict.fromkeys([MODEL] + [m.strip() for m in os.environ.get("VLLM_MODELS", "").split(",") if m.strip()]))
API_KEY = os.environ.get("VLLM_API_KEY")  # hosted OpenAI-compatible API, e.g. VLLM_URL=https://openrouter.ai/api/v1
FRAMES = int(os.environ.get("FRAMES", 12))  # keep <= the image count in vllm's --limit-mm-per-prompt
EDGE = 448  # longest frame edge in px, ~110-200 tokens per frame
DEBUG_PAGE = Path(__file__).with_name("debug.html")
PROMPT_FILE = Path(__file__).with_name("prompt.txt")  # organizer's prompt (PUT /prompt), overrides PROMPT
MAX_PROMPT = 10_000  # chars
QUALITY = {"blurry", "dark", "obstructed"}  # tags only the code sets, from the per-frame judgments
CORS_ORIGIN = os.environ.get("CORS_ORIGIN", "*")  # the organizer debug page calls this API from the browser

PROMPT = """You review fan-filmed phone videos for a music festival replay app. You get 12 frames sampled evenly across one video, each labeled with its time. Answer in this order.

reason: first describe the whole video in 3 to 5 sentences, always, even if it is not a concert. Say what is visible (stage, performers, crowd, lights, screens, effects), what people are doing, and anything notable that happens, with its time. Describe only what you can see; do not guess.

bad_frames: check each frame on its own and list only the frames with a real problem, by their time:
- blurry: so smeared or out of focus that you cannot make out the people or the stage. Slight motion blur is fine.
- dark: too dark to make out anything. Normal concert lighting at night is fine.
- obstructed: more than half of the frame is blocked by a hand, pocket, head or object right in front of the camera.
Leave the list empty if every frame is fine.

tags: 0 to 8 tags that match your description, from the two lists below. Use only these tags. If you are unsure, leave it out.
Scene tags, only if visible in at least 3 of the 12 frames:
- crowd: audience members are a main subject (heads, raised hands, phones in the air)
- artist_on_stage: a performer is visible, on stage or on a big screen
- stage_wide: most of the stage is in view, filmed from a distance
- closeup: one person fills a large part of the frame
- dj: DJ decks or a DJ booth are visible
- band: instruments are visible on stage (guitars, drums, keyboards)
- led_screen: large video screens are visible
- night: dark sky or nighttime
- day: daylight
- selfie: the filmer's own face fills much of the frame
Moment tags, if it happens in even 1 frame:
- acrobatics: someone doing a backflip, flip or handstand, or lifted or thrown into the air
- crowd_surfing: a person carried above the crowd
- moshpit: an open circle in the crowd with people running or pushing into each other
- lasers: thin, sharp, straight beams of light. Ordinary stage spotlights do not count
- pyro: real flames on or near the stage. Orange lights do not count
- fireworks: fireworks in the sky
- confetti: confetti or streamers in the air

festival: true if the video was filmed at a live music event: a stage, performers, a crowd, stage lights or screens are visible. False for anything else: a room, a street, a screen recording, a meme, a test pattern, or a video of a TV or monitor.

usable: true if most frames show the event clearly enough to watch in a multicam replay. False if more than a third of the frames are in bad_frames, or the camera is pointed away from the event (ground, sky)."""

SCHEMA = {  # property order = generation order: describe, judge each frame, tag from the description, decide last
    "type": "object",
    "properties": {
        "reason": {"type": "string"},
        "bad_frames": {"type": "array", "items": {"type": "object", "properties": {
            "time": {"type": "number"}, "problem": {"type": "string", "enum": sorted(QUALITY)}},
            "required": ["time", "problem"], "additionalProperties": False}},
        "tags": {"type": "array", "items": {"type": "string"}},
        "festival": {"type": "boolean"},
        "usable": {"type": "boolean"},
    },
    "required": ["reason", "bad_frames", "tags", "festival", "usable"],
    "additionalProperties": False,
}
MISSION_SCHEMA = {  # brand missions: the prompt says what to check; field names the model can take literally
    "type": "object",
    "properties": {"reason": {"type": "string"}, "tags": {"type": "array", "items": {"type": "string"}}, "completed": {"type": "boolean"}},
    "required": ["reason", "tags", "completed"],
    "additionalProperties": False,
}


def prompt():
    try:
        return PROMPT_FILE.read_text(encoding="utf-8")
    except FileNotFoundError:
        return PROMPT


def frames(path):
    """[(t_seconds, jpeg_bytes)] at the middle of FRAMES equal slices of the video, rotation applied."""
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                         capture_output=True, text=True)
    try:
        duration = float(out.stdout)
    except ValueError:
        raise ValueError("not a readable video") from None
    result = []
    for i in range(FRAMES):
        t = duration * (i + 0.5) / FRAMES
        jpg = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.2f}", "-i", path, "-frames:v", "1",
                              "-vf", f"scale={EDGE}:{EDGE}:force_original_aspect_ratio=decrease", "-f", "mjpeg", "-"],
                             capture_output=True).stdout
        if jpg:
            result.append((t, jpg))
    if not result:
        raise ValueError("no frames could be decoded")
    return result


def classify(path, system=None, debug=False, mission=False, model=None):
    start = time.monotonic()
    model = model or MODEL
    if model not in MODELS:
        raise ValueError(f"model {model!r} is not in VLLM_MODELS")
    if mission and not system:
        raise ValueError("a mission check needs a prompt describing the mission")
    system, schema = system or prompt(), MISSION_SCHEMA if mission else SCHEMA
    shots = [(t, "data:image/jpeg;base64," + base64.b64encode(jpg).decode()) for t, jpg in frames(path)]
    content = []
    for t, url in shots:
        content += [{"type": "text", "text": f"{t:.1f}s"}, {"type": "image_url", "image_url": {"url": url}}]
    body = {"model": model, "temperature": 0, "max_tokens": 500,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": content}],
            "response_format": {"type": "json_schema", "json_schema": {"name": "video", "schema": schema, "strict": True}}}
    headers = {"Content-Type": "application/json"}
    if API_KEY:
        headers["Authorization"] = "Bearer " + API_KEY
        body["provider"] = {"require_parameters": True}  # OpenRouter: only providers that honor json_schema
    req = urllib.request.Request(VLLM_URL + "/chat/completions", json.dumps(body).encode(), headers)
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            a = json.loads(json.load(r)["choices"][0]["message"]["content"])
    except urllib.error.HTTPError as e:  # surface the server's message (no credits, model not found, ...)
        raise RuntimeError(f"model server {e.code}: {e.read().decode(errors='replace')[:300]}") from None
    # The model can't count across frames: quality tags come from its per-frame judgments, only when most frames have the problem.
    bad = a.get("bad_frames", [])
    quality = [p for p in sorted(QUALITY) if sum(b["problem"] == p for b in bad) * 2 > len(shots)]
    fields = set(schema["properties"])
    allowed = set(re.findall(r"^\s*- (\w+):", system, re.M)) - fields  # the prompt's tag list; empty = any tag
    tags = [t.strip().lower().replace(" ", "_") for t in a["tags"]]
    tags = list(dict.fromkeys([t for t in tags if t and t not in QUALITY | fields and (not allowed or t in allowed)] + quality))[:8]
    if mission:
        res = {"accepted": a["completed"], "completed": a["completed"], "tags": tags, "reason": a["reason"]}
    else:
        res = {"accepted": a["festival"] and a["usable"], "festival": a["festival"], "usable": a["usable"], "tags": tags, "reason": a["reason"]}
    if debug:  # what the model saw, for the organizer debug page
        res |= {"frames": [{"timeS": round(t, 1), "url": url} for t, url in shots], "badFrames": bad, "model": model, "tookS": round(time.monotonic() - start, 1)}
    return res


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, res):
        data = json.dumps(res).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Access-Control-Allow-Origin", CORS_ORIGIN)
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):  # CORS preflight from the organizer debug page
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", CORS_ORIGIN)
        self.send_header("Access-Control-Allow-Methods", "GET, PUT, POST")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Prompt, X-Mode, X-Model")
        self.end_headers()

    def do_GET(self):
        if self.path == "/":
            data = DEBUG_PAGE.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            return self.wfile.write(data)
        if self.path == "/models":
            return self.reply(200, {"models": MODELS})
        if self.path != "/prompt":
            return self.send_error(404)
        self.reply(200, {"prompt": prompt()})

    def do_PUT(self):
        if self.path != "/prompt":
            return self.send_error(404)
        try:
            n = int(self.headers.get("Content-Length") or 0)
            text = json.loads(self.rfile.read(n)).get("prompt") if 0 <= n <= 1 << 20 else None
        except (ValueError, AttributeError):  # not JSON / not an object
            text = None
        if not isinstance(text, str) or len(text) > MAX_PROMPT:
            return self.reply(400, {"error": f'send JSON {{"prompt": "<at most {MAX_PROMPT} chars>"}}'})
        if text.strip():
            PROMPT_FILE.write_text(text, encoding="utf-8")
        else:
            PROMPT_FILE.unlink(missing_ok=True)
        self.reply(200, {"prompt": prompt()})

    def do_POST(self):
        if self.path not in ("/classify", "/test"):
            return self.send_error(404)
        test = self.path == "/test"
        with tempfile.NamedTemporaryFile() as f:
            left = int(self.headers.get("Content-Length") or 0)
            while left > 0 and (chunk := self.rfile.read(min(left, 1 << 20))):
                f.write(chunk)
                left -= len(chunk)
            f.flush()
            try:
                system = urllib.parse.unquote(self.headers.get("X-Prompt", "")) if test else None  # one-off, not saved
                code, res = 200, classify(f.name, system, debug=test, mission=test and self.headers.get("X-Mode") == "mission",
                                           model=test and self.headers.get("X-Model") or None)
            except Exception as e:  # unreadable video or inference server down/bad answer
                code, res = 500, {"error": str(e)}
        self.reply(code, res)


if __name__ == "__main__":
    if len(sys.argv) > 1:
        print(json.dumps(classify(sys.argv[1]), indent=2))
    else:
        port = int(os.environ.get("PORT", 8001))
        print(f"vision api on :{port} -> {VLLM_URL} ({MODEL})")
        ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
