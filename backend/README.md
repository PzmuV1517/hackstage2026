# Backend

Needs only Docker (and ffmpeg + python3 on the host to run `check.py`).

```sh
docker compose up --build -d     # API :8000 (auto-reload on code changes), SeaweedFS S3 :8333, Postgres+PostGIS :5432
python3 check.py                 # end-to-end check: every response must match contract/mocks
docker compose logs -f api
```

- API docs: http://localhost:8000/docs
- Testing from a phone: `cp .env.example .env`, set `S3_PUBLIC_ENDPOINT` and `PUBLIC_API_URL` to your laptop IP.
- Hosted DB: set `DATABASE_URL` in `.env`. The API runs `alembic upgrade head` on every start.
- **Changing the database:** `docker compose exec api alembic revision -m "what changed"`, write the SQL in the new file under `migrations/versions/`, restart the API. Never edit a migration that is already on `main`.
- Studio tracks: put `<songPlayId>.mp3` in `data/songs/` (not in git).
- Festival map, schedule and setlists: `app/festival.json`.
- Docker Hub stuck on `Pulling fs layer`? Pull through Google's mirror: `docker pull mirror.gcr.io/library/python:3.12-slim && docker tag mirror.gcr.io/library/python:3.12-slim python:3.12-slim`.
