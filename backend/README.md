# Backend

Needs only Docker (and ffmpeg + python3 on the host to run `check.py`).

```sh
docker compose up --build -d     # API :8000 (auto-reload on code changes), SeaweedFS S3 :8333, Postgres+PostGIS :5432
python3 check.py                 # end-to-end check: every response must match contract/mocks
docker compose logs -f api
```

- API docs: http://localhost:8000/docs
- For real accounts, set `EXPO_PUBLIC_USE_MOCKS=false` and `EXPO_PUBLIC_API_URL=http://localhost:8000` in `frontend/.env`, then restart Expo. Demo profiles stay separate on each device. Use sample data in demo mode.
- On the web, serve the app and API on the same site, and include the app's exact origin in `CORS_ORIGINS`. The default allows localhost and 127.0.0.1 on port 8081. Use HTTPS for deployed URLs.
- Username-only accounts keep their existing videos and usernames. They have no verified credentials. Create a new profile with an unused username to sign in. The upload helper `seed.py` prompts for an existing account's password.
- Testing from a phone: `cp .env.example .env`, set `S3_PUBLIC_ENDPOINT` and `PUBLIC_API_URL` to your laptop IP.
- Video classifier: not started by docker compose. Run `vision/api.py` next to the API and set `VISION_URL` (and `VISION_URL_PUBLIC` for the organizer debug page) in `.env`. See `vision/README.md`. Without `VISION_URL`, every upload passes the filter with no tags.
- Hosted DB: set `DATABASE_URL` in `.env`. The API runs `alembic upgrade head` on every start.
- **Changing the database:** `docker compose exec api alembic revision -m "what changed"`, write the SQL in the new file under `migrations/versions/`, restart the API. Never edit a migration that is already on `main`.
- Studio tracks: put `<songPlayId>.mp3` in `data/songs/` (not in git).
- Festival map, schedule and setlists: `app/festival.json`.
- Docker Hub stuck on `Pulling fs layer`? Pull through Google's mirror: `docker pull mirror.gcr.io/library/python:3.12-slim && docker tag mirror.gcr.io/library/python:3.12-slim python:3.12-slim`.

## Full demo (API + web app + seeded videos)

**From scratch (teammates):** the demo media lives in `backend/demo/` through Git LFS (private repo only: TikTok clips with planted metadata and a commercial song, never show them as real data).

```sh
git lfs install && git lfs pull      # once, downloads backend/demo/ (~135 MB)
docker compose up -d --build
python3 seed_demo.py                 # accounts (password festival2026), studio track, Trenta clip, 6 E85 cameras
```

Run `seed_demo.py` once per fresh database; a second run uploads duplicates, which are rejected.

**By hand:**

```sh
docker compose up -d --build          # db, SeaweedFS, API :8000 and the Expo web app :8081 (real API, no mocks)
# one account per camera, then one clip each (planted-metadata demo clips, kept outside git)
SEED_PASSWORD=festival2026 python3 seed.py <folder> <username>
```

- Classifier: start `vision/api.py` before uploading (see `vision/README.md`), or leave `VISION_URL` unset to skip it.
- Web app: http://localhost:8081, sign in as `demo` / `festival2026` (or ana, mihai, ioana, radu, elena, tudor).
- The map opens on `DEMO_TIME` (default 2026-07-11 00:30, the E85 set); missions use the same moment (`DEMO_NOW`).
- `seed.py` reads the password from `SEED_PASSWORD`, otherwise it asks.

## Profile and content permissions

Migration `0005` leaves existing accounts without an agreement. Sign in and review the current version under Profile settings before uploading with `seed.py`. A contributor must explicitly accept before their recordings can be used in new exports. Never backfill permissions. For a version change, archive the previous wording, publish the reviewed terms and update `CONTENT_VERSION` in the contract and API together. Keep earlier acceptance rows.

The rights request queue is manual. Authorized operators should monitor unresolved entries in `rights_requests` ordered by `requested_at`, verify the requester before disclosing or changing anything and use the account email for follow-up. There is no automated notification or fulfillment service. A request alone never deletes an account.

**Before production**, obtain professional review of the draft agreement, terms and privacy notice. Review music copyright, performer and bystander rights, minors, attribution, authorized audiences, permitted sharing, geographic scope, license duration, deletion, retention, backups and previously distributed collaborative clips. Confirm controller details, legal bases, contacts, rights handling, retention periods and vendor disclosures. The content license does not grant blanket GDPR consent. Review access controls for the existing public replay and organizer routes before handling real festival media.
