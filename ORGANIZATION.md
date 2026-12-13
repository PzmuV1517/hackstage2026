# Crowdly — Organization

## Concept

Festival attendees' phones become a distributed camera network. People upload their concert videos. We read **where** and **when** each one was filmed (file metadata, with AprilTags as the emergency fallback), filter out non-festival footage with a vision model, and sync each video to the song being played. The result is a live **heatmap** of the festival with a **timeline**, a **Replay** of every moment people filmed (several angles of the same song open in the **multicam player**) and auto-generated **clips** that cut between the crowd's phones on the beat. **Missions** reward people for filming where coverage is missing or for brand moments, and points buy offers in the **Store**. Organizers get a web **dashboard**.

**Demo festival:** Beach, Please! 2026 (Costinești), Friday night on the Main Stage.
**Demo data:** real concert footage of Don Toliver's E85 downloaded from TikTok, with **planted** recording times and GPS positions, plus a commercial studio track. It lives only in this private repo (`backend/demo/`, Git LFS) and must never be presented as real usage data. The night-of-posting video and `missions_sim.py` are simulations and say so.
**Pitch angle:** what Beach, Please! gets from us: sponsor visibility, authentic UGC and coverage of every stage.

## Tech stack

| Part | Stack |
|---|---|
| App (attendee: phone + web, organizer: web) | One Expo + React Native project (Expo Router, TypeScript) |
| Backend | Python, FastAPI, background tasks (no queue) |
| Database | PostgreSQL + PostGIS, schema owned by Alembic (raw SQL migrations) |
| File storage | SeaweedFS through its private S3 API (signed URLs) |
| Accounts | Username or email + password (Argon2id), cookie sessions on web, bearer tokens on native, content usage agreement required to upload |
| Media processing | FFmpeg / ffprobe, NumPy (audio sync, beats), OpenCV (AprilTags) |
| Video filter and mission checks | Qwen3-VL 8B (FP8) on vLLM on a GPU PC, called through `vision/api.py`. See `vision/README.md` |
| TikTok | Zernio API (connect account, read posts, view counts) |
| Hosting | Docker Compose on one machine; the team reaches it over Tailscale |

## Teams and ownership

| Who | Owns |
|---|---|
| **FE1** ianis_psr | Map, heatmap and timeline, missions UI, Store, organizer dashboard (web and its reporting API: `operations.py`, `programs.py`, `rewards.py`) |
| **FE2** vladmiscoci | Accounts and security (`auth.py`, `account.py`, `security.py`, `mail.py`), upload flow, multicam player, profile |
| **BE1** PzmuV1517 | FastAPI app and routes, storage, pipeline orchestration, audio sync, clip rendering, Replay moments, TikTok and mission verification, Docker setup. **Owns the contract** |
| **BE2** keremuteu | Vision service (`vision/`, `pipeline/filter.py`) |
| **BE3** stoicescueric | Metadata parsing, AprilTag localization, mission generation and the crowd simulation, GPU PC |
| Everyone | API contract in `contract/` |

## Repo layout

```
contract/            API.md, types.ts, operations.ts, mocks/*.json   ← read this first
frontend/            Expo project
  app/(user)/        attendee screens: map, missions (+ store), upload, replay, profile
  app/organizer/     organizer dashboard (web)
  src/api.ts         one function per endpoint; EXPO_PUBLIC_USE_MOCKS=true returns contract/mocks
  src/map/ src/missions/ src/operations/ src/player/
backend/             FastAPI project — see backend/README.md to run it
  app/main.py        routes; auth.py account.py security.py mail.py (accounts); rewards.py (Store);
                     operations.py programs.py (dashboard); tiktok.py + challenges.json (TikTok and video missions);
                     replay.py (Replay moments); festival.py + festival.json (map, schedule, setlists)
  app/pipeline/      run.py sync.py clips.py · metadata.py apriltag.py missions.py · filter.py
  migrations/        Alembic revisions (raw SQL)
  demo/              demo footage, studio track and Trenta clip (Git LFS, private)
  seed_demo.py       one-command demo setup · seed.py uploads a folder for one account
  docker-compose.yml        db, seaweedfs, api, vision, web (+ optional cloudflared tunnel)
  docker-compose.tailnet.yml   opt-in: also serve on this machine's Tailscale address
vision/              vision service: 12 frames → Qwen3-VL on vLLM — see vision/README.md
```

## How it works

### Upload pipeline (`pipeline/run.py`)

1. **Metadata** (`metadata.py`): recording time and GPS from the file (iOS `creationdate` preferred; GPS accuracy must be ≤ 200 m). No location → **AprilTag** fallback (`apriltag.py`). Neither → `missing_metadata`.
2. **Festival check**: outside the festival bounds or dates → `outside_festival`.
3. **Vision filter** (`filter.py` → `vision/api.py`): not festival footage → `not_festival`, unusable (dark, blurry, obstructed) → `unusable`. Accepted videos get tags. If the model server is down the video ends as `processing_failed`; without `VISION_URL` every upload passes.
4. **Duplicate**: same time and place as an accepted video → `duplicate`.
5. **Sync** (`sync.py`): chroma features matched against every studio track in `data/songs/`. A match gives segments (which part of the song each part of the video shows). **No match is fine**: the video is still accepted for the map and Replay, just not for multicam.

### Replay and clips

- **Replay** (`GET /api/replay`, `replay.py`) groups accepted uploads into moments: videos synced to the same song form one multicam moment; the rest are grouped by nearest stage and time (each within 10 minutes of the previous). No setlist needed.
- **Clips** (`clips.py`): automatic 60 s clips. The drop is the beat with the most hype: the song's loudness jump, the crowd's reaction in the phones (louder than the song, motion, flashes) and how many angles filmed it. A held build-up, a hard cut on the drop with a white flash and zoom punch, then cuts every 2 beats to the end, always to the camera off screen the longest, ending on a beat with a 2 s fade. The sound is only the phones' own audio, in automatic clips and in custom edits (Stitch Studio) alike.
- Only footage from accounts that accepted the current content agreement is used. Guests see a video only after its owner opts it into public replay.

### Missions and points

- **On-site missions** (`missions.py`): generated where coverage is missing; you upload a video recorded there in the time window.
- **Video missions** (`challenges.json`, `tiktok.py`): each has its own check prompt for the vision model. With TikTok connected, the server finds the post with the challenge's hashtags and checks it (views add bonus points). Without TikTok, or when no matching post exists, the video attached from the device is checked directly (same points, no views bonus).
- **QR missions**: scan the code at the spot (`popup`).
- **Store** (`rewards.py`): organizers create offers (points, stock, per-person limit, dates); attendees spend verified points on vouchers that staff mark as used.

### Organizer dashboard

`/organizer` (web): overview with the venue map, library and moderation, reels, submissions, receipts, sponsors, people, history, the Store admin and settings (classifier prompt, inference debug page). Moderators and admins sign in with two-factor; there are no admin accounts yet (they are created only through a reviewed migration).

## Running the demo

See `backend/README.md`. In short: `git lfs pull`, fill `backend/.env` from `.env.example`, `docker compose up -d --build`, then `python3 seed_demo.py` once on a fresh database. The demo settings (frozen festival clock, auto-approved Trenta, preloaded clip, open organizer reports, Store organizer) are listed in the backend README. The vision model runs on the GPU PC; its address goes in `VLLM_URL`.

Team access over Tailscale: everyone opens `http://<host-tailscale-ip>:8081`. Plain HTTP works for the demo; production needs HTTPS (some browser APIs only exist on HTTPS or localhost).

## How we work

- Stay in your area (table above); ask before changing someone else's.
- The contract in `contract/` is the source of truth. Don't invent endpoints or fields; propose a contract change.
- Database changes only through a new Alembic migration in `backend/migrations/versions/` (raw SQL in `op.execute`). Never edit an existing migration.
- Branches: `<name>/<short-task>`. Small PRs into `main`.
- Commits carry only their author: no co-author lines.
- Write only the code that's needed.
- Before a PR: `CROWDLY_ENV=development python3 check.py` (every response matches `contract/mocks`) and `npx tsc --noEmit` in `frontend/`.

## TODO

- [ ] HTTPS deployment (Cloudflare Tunnel + Pages); the stack is local only today.
- [ ] Professional review of the content agreement, terms and privacy notice before launch (see backend README).
- [ ] Create organizer accounts (moderator/admin) through a reviewed migration with two-factor keys.
- [ ] Replace the demo footage with footage we are licensed to use.
- [ ] A job queue for uploads and clip rendering (a restart mid-processing leaves a video `processing`).
- [ ] Mission results: show the user a one-sentence summary instead of the model's frame notes.

## Ideas (not now)

- **Beach, Please! Wrapped.** A Spotify Wrapped-style recap of your festival.
- Perceptual hashing for re-encoded duplicates.
