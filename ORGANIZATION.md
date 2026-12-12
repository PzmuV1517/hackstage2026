# hackstage2026 — Organization

> Product name: TBD.

## Concept (one paragraph)

Festival attendees' phones become a distributed camera network. People upload their concert videos. We read **where** and **when** each one was filmed (file metadata, with AprilTags as the emergency fallback), filter out non-festival footage, and sync each video to the **studio recording** of the song being played. The result is a Snapchat-style **heatmap** of the festival with a **timeline**, a **multicam player** (one continuous song with switchable crowd perspectives) and auto-generated **clips** (the song with the videos fitted to it). **Missions** reward people for filming where coverage is missing (e.g. "film from the Coca-Cola stand", "the empty spot left of the stage"). Organizers get a web **dashboard**.

**Demo data:** last year's Beach, Please! videos.
**Pitch angle (branding outreach):** what Beach, Please! gets by picking us as the winner: sponsor visibility, authentic UGC and coverage of every stage.

## Tech stack

| Part | Stack |
|---|---|
| App (user: phone + web, organizer: web) | **One** Expo + React Native project (Expo Router, TypeScript). `expo-video` for video, `expo-audio` for the master track |
| Backend | Python, FastAPI |
| Database | Hosted Postgres + PostGIS |
| File storage | SeaweedFS (through its **S3 API**, so moving to Cloudflare R2 later only changes config) |
| Media processing | FFmpeg / ffprobe, exiftool, OpenCV (AprilTags + homography) |
| Video filter (VLM) | Qwen3-VL (8B FP8 or 4B) served by vLLM on a GPU PC, called through `vision/api.py`. See `vision/README.md`. Without `VISION_URL` every upload passes |
| Hosting | localhost now, Cloudflare later (see Deployment) |

Not used: Next.js, react-bits, Redis/Celery (FastAPI background tasks are enough).

## Teams and ownership

| Who | Owns | Folder(s) |
|---|---|---|
| **FE1** ianis_psr | Map + heatmap + timeline, missions, organizer dashboard (web), API client | `frontend/app/(user)/map*`, `missions*`, `frontend/app/organizer/`, `frontend/src/api.ts`, `frontend/src/map/` |
| **FE2** vladmiscoci | Username onboarding, upload flow, multicam player, clips, profile | `frontend/app/(user)/upload*`, `replay/`, `clips*`, `profile*`, `frontend/src/player/` |
| **BE1** PzmuV1517 | FastAPI app, DB migrations, all routes, storage, pipeline orchestration, **audio sync + clip rendering**, Cloudflare plan. **Owns the contract** | `backend/app/main.py`, `db.py`, `storage.py`, `festival.py(.json)`, `pipeline/run.py`, `sync.py`, `clips.py`, `backend/migrations/` |
| **BE2** keremuteu | Video classifier (the filter that rejects non-festival footage) | `backend/app/pipeline/filter.py`, `vision/` |
| **BE3** stoicescueric | Metadata parsing, AprilTag localization, missions generation | `backend/app/pipeline/metadata.py`, `apriltag.py`, `missions.py` |
| Everyone | API contract | `contract/` (PR + 1 FE and 1 BE approval) |

Shared config files (`package.json`, `app.json`, `requirements.txt`): FE1 owns the frontend ones and BE1 owns the backend ones. Everyone else asks them before adding a dependency.

## Repo layout

```
contract/            API.md, types.ts, mocks/*.json   ← read this first
frontend/            Expo project (created by FE1 in hour 0)
  app/(user)/        user screens: phone + web
  app/organizer/     organizer dashboard: web
  src/api.ts         fetch wrapper; USE_MOCKS=true returns contract/mocks
  src/map/  src/player/
backend/             FastAPI project — see backend/README.md to run it
  app/main.py db.py storage.py festival.py festival.json   (BE1)
  app/pipeline/      run.py sync.py clips.py (BE1) · metadata.py apriltag.py missions.py (BE3) · filter.py (BE2)
  data/songs/        studio tracks <songPlayId>.mp3 (gitignored, share them outside git)
vision/              video classifier service (BE2): frames → Qwen3-VL on vLLM — see vision/README.md
AGENTS.md / CLAUDE.md   rules for AI assistants
```

## Frontend ⇄ Backend: how FE starts right now

1. Everything the app needs is in **`contract/API.md`**, the shapes are in **`contract/types.ts`**, and an example response for each endpoint is in **`contract/mocks/`**.
2. `frontend/src/api.ts` has one function per endpoint. With `USE_MOCKS = true` they return the mock JSON. Flipping it to `false` makes them call `EXPO_PUBLIC_API_URL`.
3. Metro needs to see `../contract`, so FE1 adds it to `watchFolders` in `metro.config.js`.
4. Mock media URLs point to public sample videos/audio, so the player can be built before we have real Beach, Please! files.
5. The real backend implements every route already; `backend/check.py` verifies its responses match `contract/mocks/`. Until BE2/BE3 replace their stubs, every upload is placed at the same spot and synced to `sp_1`.

## Backend: internal interfaces (so the 3 BE people don't block each other)

`pipeline/run.py` (BE1) calls these, in this order. Each owner starts with a stub that returns a fixed value, then makes it real.

```python
# BE3: metadata.py
def read_metadata(path) -> dict | None
#   {"capturedAt": datetime (tz-aware), "lat": float, "lng": float, "durationS": float} or None
# BE3: apriltag.py (only called when read_metadata gave no location)
def locate_by_apriltag(path) -> tuple[float, float] | None   # (lat, lng) of the tag's known position
# BE2: filter.py (posts the video to vision/api.py; VISION_URL unset returns (True, None, []))
def is_festival_footage(path) -> tuple[bool, str | None, list[str]]   # (ok, reject reason, tags)
# BE1: sync.py
def sync_segments(path, captured_at) -> list[dict]            # Segment dicts, see contract/types.ts
# BE1: clips.py
def render_clip(song_play, segments_by_video, out_path) -> None  # writes the mp4 to out_path
#   song_play has "audioPath" (studio mp3); segments_by_video = {local_video_path: [Segment, ...]}
```

Stubs with these exact signatures are already in `backend/app/pipeline/`. Replace the body, keep the signature.
Festival data (bounds, stages, setlists, song start times) is in `backend/app/festival.json`. Read it through `app.festival` (`SONG_PLAYS`, `FESTIVAL`, `to_map_xy`, `inside`).

Rejection order in `run.py`: no metadata and no AprilTag → `missing_metadata` · outside bounds/dates → `outside_festival` · filter says no → `not_festival` or `unusable` · same time+place as an accepted video → `duplicate` · no segments → `no_song_match`.

### Metadata parsing rules (BE3, be strict)

- Read with `ffprobe -show_format -show_streams` and/or `exiftool -ee -G`. Location keys differ by phone: `com.apple.quicktime.location.ISO6709` (iOS), `location` / `location-eng` (Android). Creation time: `com.apple.quicktime.creationdate` (has a timezone, so prefer it) or `creation_time` (UTC).
- Treat as **missing**: no GPS, `0,0` coordinates, epoch dates (1904/1970), and dates in the future.
- Check that the coordinates are inside the festival bounds and the time is inside the festival dates (otherwise `outside_festival`).
- Files re-shared through social apps usually have their metadata stripped. That's expected, and they fall back to AprilTags or get rejected.
- AprilTags are for **emergencies only** (e.g. no GPS signal in the crowd). Tag IDs map to known positions in a small table.

### Sync rules (BE1)

- Use the studio recording, but only for clips that **actually happened during that song at the festival**. First use `capturedAt` to narrow down which song was playing (setlist times), then confirm with audio matching.
- Keep only the parts that **sync properly** with the studio track (high correlation). Everything else is dropped, not shown.

## Deployment

- **Now:** everything on one laptop. Phones use `http://<laptop-ip>:8000` on the same Wi-Fi. SeaweedFS runs locally (`weed server -s3`) and Postgres is hosted.
- **Later (Cloudflare):** the backend goes behind a Cloudflare Tunnel, the Expo web build (`npx expo export -p web`) goes to Cloudflare Pages, and media moves from SeaweedFS to R2 or stays behind the tunnel (both use the same S3 API code). For this to work: all URLs come from env vars, nothing is hard-coded to localhost, and CORS is configurable.

## How we avoid stepping on each other

- Work only inside your own folders (table above). Before touching someone else's area, ask them.
- Branches: `<name>/<short-task>`. Never push to `main`. Use small PRs, merged often, and rebase on `main` first.
- Commits are authored by the human only, with **no co-author / AI attribution lines**.
- Claude users use the `ponytail` skill. Write only the code that's needed.

## Communication

- One team chat. Contract changes and blockers go there.
- A 5-minute sync every ~2 hours where each person says done / doing / blocked.
- Blocked for more than 15 minutes → say it in the chat.

## TODO (must not be forgotten)

- [ ] **Auth.** Right now it's just a username + an `X-User-Id` header, so anyone can act as anyone and the organizer endpoints are open. We need real login, tokens, and an organizer role.
- [ ] Pick the VLA model for `filter.py`.
- [ ] Points backend. Today mission points are random 1–100 numbers generated on the page.
- [ ] Cloudflare deployment (see above).
- [ ] Consent/permissions for using uploaded videos publicly or commercially.

## Ideas (not now)

- **Beach, Please! Wrapped.** A Spotify Wrapped-style recap of your festival.
- Points per views/impressions of your videos.
