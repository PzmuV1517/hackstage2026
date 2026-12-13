# Vision classifier (BE2)

Decides whether an uploaded video is usable festival footage and tags what is in it (`crowd`, `artist_on_stage`, `night`, `lasers`, ...).

```
upload → backend: pipeline/run.py → filter.py ──POST video──▶ vision/api.py :8001 ──12 frames──▶ vLLM :8000 (GPU PC, Qwen3-VL)
                                                                                                 or OpenRouter (same models, no GPU)
```

`vision/api.py` takes 12 frames spread evenly across the whole video with ffmpeg (448 px, rotation applied), sends them to the model in one request, and answers `{accepted, festival, usable, tags, reason}`. It is Python 3 + ffmpeg only, with no pip installs. Run it yourself next to the backend (below), or as the `vision` service: put `VLLM_URL`, `VLLM_MODEL` (and for OpenRouter `VLLM_API_KEY`) and `VISION_URL=http://vision:8001` in `backend/.env`, then `docker compose up -d vision api`.

## Run it

### 1. Model server (GPU PC: Linux, or WSL2 on Windows)

```sh
pip install vllm
hf download Qwen/Qwen3-VL-8B-Instruct-FP8 --local-dir ~/models/Qwen3-VL-8B-Instruct-FP8

# 8B, 16 GB card (RTX 4080): the memory flags are needed, see Troubleshooting
vllm serve ~/models/Qwen3-VL-8B-Instruct-FP8 --served-model-name qwen3-vl-8b \
  --max-model-len 4096 --limit-mm-per-prompt '{"image": 12}' \
  --kv-cache-memory=1610612736 --gpu-memory-utilization 0.9 --enforce-eager

# or the smaller 4B (Qwen/Qwen3-VL-4B-Instruct), faster but less accurate
vllm serve ~/models/Qwen3-VL-4B-Instruct --served-model-name qwen3-vl-4b \
  --max-model-len 16384 --limit-mm-per-prompt '{"image": 12}' --gpu-memory-utilization 0.85 --enforce-eager
```

One request is about 2,400 tokens (12 frames × ~140, plus the prompt and up to 500 answer tokens), so `--max-model-len 4096` is enough.

**Reaching it over Tailscale from Windows + WSL2** (PowerShell as admin, once; `<pc-tailscale-ip>` from `tailscale ip -4`):

```powershell
netsh interface portproxy add v4tov4 listenaddress=<pc-tailscale-ip> listenport=8000 connectaddress=127.0.0.1 connectport=8000
New-NetFirewallRule -DisplayName "vLLM over Tailscale" -Direction Inbound -Protocol TCP -LocalPort 8000 -RemoteAddress 100.64.0.0/10 -Action Allow
```

Check it from the backend machine: `curl http://<pc-tailscale-ip>:8000/v1/models`.

### Or: OpenRouter instead of a GPU PC

The same Qwen3-VL models, paid per request: about $0.0004–0.0006 per video at current prices (8B ≈ 2,100 input + 150 output tokens). In `backend/.env`, then `docker compose up -d vision`:

```
VLLM_URL=https://openrouter.ai/api/v1
VLLM_MODEL=qwen/qwen3-vl-8b-instruct
VLLM_API_KEY=sk-or-...
VLLM_MODELS=qwen/qwen3-vl-30b-a3b-instruct,qwen/qwen3-vl-235b-a22b-instruct   # optional: extra models for the :8001 debug page
```

The frames of every checked video then go to OpenRouter and the provider serving the model. With a key set, each request asks OpenRouter for providers that support `json_schema` (`provider.require_parameters`), because the answer must follow the schema.

### 2. Vision API (on the backend machine)

```sh
cd vision
VLLM_URL=http://<pc-tailscale-ip>:8000/v1 VLLM_MODEL=qwen3-vl-8b python3 api.py   # serves :8001
python3 api.py some_video.mov                                                     # classify one file, print the JSON
```

Run it on macOS, Linux or WSL, not with Windows Python: on Windows, ffmpeg can't open the temporary upload file while it is still open.

| Env | Default | |
|---|---|---|
| `VLLM_URL` | `http://localhost:8000/v1` | vLLM's OpenAI-compatible API |
| `VLLM_MODEL` | `qwen3-vl-4b` | must match `--served-model-name` (OpenRouter: the model id) |
| `VLLM_API_KEY` | | sent as `Authorization: Bearer`; needed for OpenRouter |
| `VLLM_MODELS` | | comma-separated extra models the :8001 debug page may pick; nothing else is allowed |
| `FRAMES` | `12` | keep ≤ the image count in `--limit-mm-per-prompt` |
| `PORT` | `8001` | |
| `CORS_ORIGIN` | `*` | the organizer debug page calls this API from the browser |

### 3. Point the backend at it

In `backend/.env`, then restart the API (`docker compose up -d`):

```
VISION_URL=http://host.docker.internal:8001     # how the API container reaches it (Linux: http://<host-ip>:8001)
VISION_URL_PUBLIC=http://<host-ip>:8001         # how the browser reaches it (organizer Inference debug page)
```

Without `VISION_URL`, every upload passes the filter with no tags. With it set but the vision API down, uploads end as `processing_failed` and the organizer's Classifier settings return 503.

## Endpoints

```sh
curl --data-binary @video.mov http://localhost:8001/classify
# {"accepted": true, "festival": true, "usable": true, "tags": ["crowd", "night", ...], "reason": "..."}
```

| | |
|---|---|
| `GET /` | Debug page (`debug.html`), see below |
| `POST /classify` | Raw video body → `{accepted, festival, usable, tags, reason}`. Used by `filter.py` |
| `POST /test` | Same, plus `frames` (what the model saw), `badFrames`, `model` and `tookS`. Header `X-Prompt` (URL-encoded) = prompt for this run only. Header `X-Mode: mission` = mission check, see below. Header `X-Model` = one of `GET /models`, for this run only |
| `GET /models` | `{"models": [...]}`: `VLLM_MODEL` first, then `VLLM_MODELS` |
| `GET /prompt`, `PUT /prompt` | `{"prompt": "..."}`: the saved prompt. `""` restores the default. The backend proxies them as `/api/vision-settings` |

## How the verdict is made

- **Answer order.** The model answers in a fixed JSON schema, in this order: `reason` (describe the video) → `bad_frames` (frames that are blurry, dark or obstructed) → `tags` → `festival` → `usable`. Describing first and deciding last keeps the tags and the verdict grounded in what the model just described.
- **Accept or reject.** `accepted = festival && usable`. `filter.py` turns a rejection into `not_festival` or `unusable`.
- **Quality tags.** The code, not the model, adds `blurry`, `dark` and `obstructed`, and only when more than half the frames have that problem. A few smeared frames don't tag the whole video.
- **Tag list.** Only tags listed in the prompt as `- tag_name: meaning` lines are kept: lowercase, at most 8. If the prompt has no such list, any tag is kept.

## The prompt

The default is `PROMPT` in `api.py`. Organizers edit it on the dashboard (**Classifier settings**). It is saved to `vision/prompt.txt` (gitignored), which overrides the default; **Restore default** deletes it. When editing:

- **Keep the field names:** `reason`, `bad_frames`, `tags`, `festival`, `usable`. The model takes them literally.
- **Keep the tag list format:** `- tag_name: meaning` lines.
- **Say how many frames a tag needs:** scene tags need several frames, moment tags (a backflip, pyro) can need just one.

## Debug pages

**`http://<host>:8001/`** is served by this API itself, needs no login, and works for anyone who can reach port 8001 (e.g. on the tailnet). It has the same Festival / Mission check as the organizer page below, plus a model picker (`VLLM_MODEL` and `VLLM_MODELS`), under **Model parameters** with the prompt. It can't save the prompt.

**`/organizer/inference`** runs one video through the model with a prompt that is used for that run only. It shows the verdict, description, tags and the 12 frames, with any flagged problem next to each frame's time. It calls this API directly from the browser at `EXPO_PUBLIC_VISION_URL`, which docker compose sets from `VISION_URL_PUBLIC`. It doesn't save anything and skips the backend's GPS, time and song checks. Reach it from **Settings → Processing and moderation → Inference tools** (admins, or anyone while `ORGANIZER_OPEN=1` in development).

## Mission check

Every video mission is verified this way. The backend (`backend/app/tiktok.py`) sends the video with `X-Mode: mission` and the mission's own prompt from `backend/app/challenges.json` (its `prompt` field; missions without one get a template built from `description` and `check`). This happens for the video attached from the device, or for the TikTok post's clip once its cover matches. On the debug page, **Mission check** runs the same mode with a prompt you type. It answers whether a mission was done, using a separate schema: `reason` → `tags` → `completed`. The prompt describes the mission and when it counts. It must not reuse `festival` / `usable`, because the model reads those literally. Example:

```text
You check videos for a brand mission in a festival app. The mission: do push-ups with a pizza box balanced on your back. You get 12 frames sampled evenly across one video, each labeled with its time. Answer in this order.

reason: go through the frames in order. For each part of the video say what the person does, where the pizza box is (on their back, in their hands, on the ground, not visible) and whether their arms are bent or straight. Describe only what you can see; do not guess.

tags: 0 to 6 tags from this list. Use only these tags. If you are unsure, leave it out.
- pizza_box: a flat, square cardboard pizza box is visible
- box_on_back: the pizza box rests on the person's back while they are in push-up position
- pushup_position: a person is in a plank or push-up position: body straight and close to horizontal, hands on the ground
- arms_bent: in push-up position with elbows clearly bent and the chest close to the ground
- arms_straight: in push-up position with arms straight and the body raised
- box_dropped: the box falls off or ends up on the ground during the push-ups

completed: true only if your description shows the person doing push-ups with the pizza box on their back: the box is on their back in at least 2 frames, with arms bent in at least one of them and arms straight in another. False if the box is held in the hands, lies on the ground, is not visible, or is not a pizza box; false for a plank without moving, for lying on the ground, and for push-ups without the box. If you are unsure, answer false.
```

12 frames can show that something happened, but they can't count repetitions. The tags kept are the ones listed in the prompt as `- tag: ...` lines. Keep the requested description short (the answer is capped at 500 tokens, and the model server runs with `--max-model-len 4096`); the mission prompts in `challenges.json` ask for at most 5 sentences, or 3 for Trenta.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Every upload ends as `processing_failed` | The vision API isn't running, or vLLM can't be reached: `curl $VLLM_URL/models` |
| `model server 401` / `402` | OpenRouter: `VLLM_API_KEY` is missing or wrong (401), or the account is out of credits (402) |
| vLLM: `Address already in use` | An old server still holds :8000: `pkill -f "vllm serve"` |
| vLLM: `... KV cache is needed, which is larger than the available KV cache memory` | Set the KV cache yourself (`--kv-cache-memory=<bytes>`). vLLM reserves memory for one 16-megapixel image during startup, which leaves almost nothing on a 16 GB card |
| vLLM: `Free memory on device ... is less than desired GPU memory utilization` | Add `--gpu-memory-utilization 0.9`. The desktop already uses part of the VRAM |
| Debug page: `Could not reach the vision API` | Check `VISION_URL_PUBLIC` (then `docker compose up -d`), that `api.py` runs, and the firewall |
| Debug page doesn't show your frontend changes | The web container sometimes misses file changes: `docker restart backend-web-1` |

`tester.html` is the standalone page from when the model was chosen. It sends frames straight to vLLM to try out prompts. The app doesn't use it.
