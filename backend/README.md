# Crowdly backend

FastAPI serves the existing Expo app. PostgreSQL with PostGIS stores accounts, permissions, sessions, tokens, throttles and festival data. Alembic owns the schema. SeaweedFS speaks the private S3 API. SMTP is the only external service required for account email. The challenges integration is separate from authentication.

## Start a development deployment

Use Docker Compose with support for inline configs, or the standalone services below. Copy `.env.example` to an untracked `.env` in this directory. Generate a different random hex value for each of `POSTGRES_PASSWORD`, `S3_KEY` and `S3_SECRET`, for example with `openssl rand -hex 32`. If a DB volume already exists use its actual credentials. Keep this stack on loopback. Compose uses a private S3 configuration and a development-only mail capture.

```sh
docker compose up --build -d
docker compose logs -f api
```

Open [Crowdly Profile](http://localhost:8081/profile) and register to sign in immediately. Returning users can sign in with email or username. To test **Forgot password**, open the latest reset message in `backend/.mail/` and follow the link. The local mailbox contains real single-use links and must stay private. Change `MAIL_DIR` to store it elsewhere.

For standalone development use Python 3.12 or 3.13, ffmpeg, PostGIS and a private S3 server. Export the variables from your environment, including `CROWDLY_ENV=development`, `DATABASE_URL`, `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT`, `S3_KEY` and `S3_SECRET`. The app uses the process environment. Compose loads its own env file.

```sh
uv sync --extra test
uv run alembic upgrade head
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

From `frontend/`, run `npm ci` and `npm run web` with `EXPO_PUBLIC_API_URL=http://localhost:8000` and `EXPO_PUBLIC_USE_MOCKS=false`. Account requests always use the server. Development fixture mode is limited to sample festival features. Phone testing needs a reachable API origin and S3 endpoint. Keep other services private.

[API docs](http://localhost:8000/docs) and the [generated OpenAPI document](http://localhost:8000/openapi.json) are development-only. See [the HTTP contract](../contract/API.md) for the existing sign-in, registration, session, profile and consent routes and their errors.

### Updating a local stack from before PR #38

- Add the new settings from `.env.example` to `.env`. An existing database volume keeps `POSTGRES_PASSWORD=hack`; give `S3_KEY`, `S3_SECRET` and `SESSION_SECRET` fresh random values.
- Accounts with passwords under 8 characters must use **Forgot password**; the link lands in `backend/.mail/`. New demo seeds take `SEED_PASSWORD` (8+ characters).
- `check.py` only runs with `CROWDLY_ENV=development` in the shell: `CROWDLY_ENV=development python3 check.py`.
- Ports listen on localhost only. To host the demo for the team over Tailscale, see `docker-compose.tailnet.yml`.

## Account lifecycle

- Registration stores an Argon2id password hash, the current content agreement acceptance and a new session atomically. The welcome email is informational. Failed delivery leaves the account accessible.
- Email addresses are unconfirmed. A typo or an address owned by someone else can send recovery links to the wrong mailbox. Tell users to supply their own address. Never use an address alone to grant access to existing records or roles. Password reset requests have a 60-second cooldown.
- Use 8–256 characters for new passwords. The bundled zxcvbn leaked-password dictionary and repetition checks run locally. Supplement it with a current curated `PASSWORD_BLOCKLIST_FILE` containing one SHA-256 digest per line. This offline list has finite coverage.
- Each web login rotates the previous cookie. The browser sends the HttpOnly cookie at `/api`, an exact trusted Origin on mutations and `X-Crowdly-Client: web`. Native clients keep the same opaque credential in SecureStore and send it as a bearer token. Only digests persist on the server. Idle and absolute expiry are enforced independently.
- Change profile, email or password, export JSON or delete only after entering the current password. Email changes take effect immediately, alert the old inbox and invalidate outstanding reset links. Email changes, password recovery and password changes revoke all sessions. The app removes the reset token from the URL and requires the user to enter a new password before consuming the link.
- Access to private uploads, metadata and rendered clips requires the owner. Every active account can view licensed previews of the configured festival. Account libraries and GPS remain private. Moderators and admins can review media and the dashboard. Only admins manage classifier settings. A signed playback URL is a temporary capability. Treat it as sensitive and refresh the authorized resource when it expires. Previously delivered URLs can work until expiry.
- Closing an account removes identifying profile fields and credentials, blocks access, withdraws source videos from future replay and queues a manual erasure request. Authorized operators must monitor open `rights_requests`, resolve retention of original media, GPS, claims, derived assets, audit evidence and backups, and record fulfillment under the approved policy. Other contributors' exports are left intact. Personal JSON exports contain metadata. Use the media library for files.
- Current roles default to user. Provision a moderator or admin only through an approved Alembic change after enrolling a separate TOTP secret. Store the user-ID-to-base32-key mapping in `ADMIN_TOTP_KEYS` in a secret manager, one random key of at least 32 base32 characters per operator. Production Store operators in `STORE_ORGANIZER_IDS` or `STORE_STAFF_IDS` also require an enrolled key. Access fails closed without a key. Rotate or remove the key and revoke existing sessions on offboarding. No role-setting public API exists.

## Migration and policy review

Back up first. Check for legacy handles colliding under `lower(username)`. Revision `0008` stops atomically on collisions so owners can resolve them through a reviewed new migration. It revokes legacy sessions and preserves user IDs, password hashes, media and timestamps. It also handles the local development build that used the Rewards revision number for accounts by applying Rewards and retiring unused confirmation links. Short legacy passwords require **Forgot password**. Username-only records remain reserved. Existing accounts keep their actual agreement history.

Use `alembic revision -m "what changed"` and put raw SQL in `op.execute` in a new revision. Publish new agreement text as a new document with a new version, SHA-256 of exact UTF-8 bytes and an effective date. Grant the runtime DB role read-only access to documents and only the necessary read and insert access to acceptances. The API returns the latest effective content version. Keep historical acceptance rows. Restore a backup for rollback of this security migration.

**Professional review is required before launch.** Review the draft content agreement, terms and privacy notice for music copyright, performers, minors and bystanders, attribution, authorized audiences, sharing, geography, license duration, deletion, retention, backup treatment and existing collaborative clips. Set controller and support contacts, data-processing grounds and vendor disclosures. The limited non-exclusive content license excludes unrelated advertising, AI training and third-party commercial licensing. It does not grant blanket GDPR consent.

## Production deployment checklist

1. Set `CROWDLY_ENV=production` explicitly. Configure `DATABASE_URL`, `PUBLIC_API_URL`, `FRONTEND_URL` (or fallback `APP_BASE_URL`), `SESSION_SECRET` (e.g. `openssl rand -hex 48`) and `CORS_ORIGINS` with exact HTTPS origins. The frontend and API must be same-site. Serve Expo's web build over HTTPS with `EXPO_PUBLIC_API_URL` set at build time. Keep all secrets out of public variables. Disable all demo flags and use a separate migration role.
2. Use `MAIL_MODE=smtp`, `SMTP_HOST`, `SMTP_PORT` (587 STARTTLS or 465 implicit TLS), `SMTP_USER`, `SMTP_PASSWORD` and a verified `EMAIL_FROM`. Configure DNS sender authentication and test both delivery and bounce handling. Directory capture is refused in production. Messages run after commit in FastAPI background tasks. SMTP failures record an event and request ID without secrets. Alert on failures and provide recovery support. There is no durable automatic retry queue.
3. Set private `S3_ENDPOINT`, HTTPS `S3_PUBLIC_ENDPOINT`, `S3_BUCKET`, `S3_KEY` and `S3_SECRET`. Reject anonymous reads and listing. Keep Postgres, storage management, vision inference and the optional challenges integration private. Validate authorized and unsigned reads. Restrict changes to ACLs and avoid public bucket policies. Never expose the development stack via a tunnel.
4. Trust forwarded scheme and IP only from your TLS terminator. Restrict direct API access to it. Enforce body limits and connection throttles at the proxy, redact credentials and URL query strings from observability, rotate secrets, and schedule retention for expired tokens, sessions, mail and security events. Use one stable secret across workers. The PostgreSQL rate-limit table requires no separate service.
5. Tune optional timeout values in seconds. Defaults are 86400 for `SESSION_IDLE_TIMEOUT`, 2592000 for `SESSION_MAX_AGE`, 1800 for `PASSWORD_RESET_TOKEN_TTL` and 600 for `MEDIA_URL_TTL` (maximum 900). Review the offline password blocklist and operator MFA enrollment before granting elevated access.
6. Test restore from backup, account recovery, access controls, protected media and the rights queue in staging. Re-run dependency audits, review the legal text and validate production email delivery and alerts before routing users to the release.

## Validation

Use a **separate local test deployment**. Provision an empty local PostgreSQL database whose name begins with `crowdly_test_`. Set its `DATABASE_URL`, `S3_BUCKET=crowdly-auth-test`, private loopback S3 endpoints, `CROWDLY_ENV=development`, `MAIL_MODE=directory` and a private absolute `MAIL_DIR` shared with the test runner. Use these variables for both the test API and its commands. The tests create only synthetic accounts and media. Keep the production deployment separate.

```sh
uv sync --extra test
uv run --extra test alembic upgrade head
uv run --extra test python -m unittest discover -s tests -v
# With the isolated API on localhost:8000 and Expo on localhost:8081
python3 check.py
# Optional web test with Chrome and playwright-core on Node's module path
node ../frontend/src/player/auth.browser.cjs
```

From `frontend/` run `npm run typecheck`, `node --test src/player/montage.test.mjs` and `npm audit`. Check the Python environment with `pip-audit`. Direct HTTP tests cover invalid payloads, ownership and concurrent token use. The browser test signs up a disposable user, checks immediate session restoration and password recovery, exercises protected routes and closes that account.

## Festival development

The existing festival schedule is in `app/festival.json`. Put studio tracks in `data/songs/<songPlayId>.mp3`. Start `vision/api.py` separately and configure `VISION_URL` if needed. The classifier is skipped when unconfigured. See [the vision README](../vision/README.md).

Uploads are private to signed-out visitors until their owner opts them into public replay (`PUT /api/videos/{id}/sharing`); seeded demo videos start private too, so the guest map stays empty until each owner opts in.

### Demo settings

All are development-only. Compose sets the first five by default; put the others in `.env` when you need them.

| Setting | Default | Effect |
|---|---|---|
| `DEMO_NOW` | `2026-07-11T00:30:00+03:00` | Missions and the map replay the festival from this moment. Empty = real time |
| `DEMO_CLOCK` | `frozen` | `frozen` keeps the clock on `DEMO_NOW`; empty lets it run from the API start |
| `DEMO_FAKE_CHALLENGES` | `trenta` | These missions pass after `DEMO_FAKE_DELAY_S` (6 s) without TikTok or the model. Set it empty to have the model check them |
| `DEMO_CLIP_CHALLENGES` | `trenta` | (web) These missions can use the preloaded clip in `data/demo/<id>.*` instead of a picked video |
| `DEMO_TIME` | `2026-07-11T00:30:00+03:00` | (web) The festival moment the app shows |
| `ORGANIZER_OPEN=1` | off | The dashboard's read-only reports and the inference debug page open without signing in. Anyone who can reach the app then sees uploads, people and receipts. Refused in production |
| `STORE_ORGANIZER_IDS` | – | Comma-separated user IDs that manage Store offers (`STORE_STAFF_IDS` mark vouchers used). No two-factor needed in development |
| `ZERNIO_API_KEY`, `APP_URL` | – | TikTok connection through Zernio, and where the app runs (TikTok login returns there) |
| `VISION_URL`, `VLLM_URL`, `VLLM_MODEL`, `VISION_URL_PUBLIC` | – | Vision service and the model server on the GPU PC; see the vision README |
| `TAILNET_IP`, `COMPOSE_FILE` | – | Team access over Tailscale through `docker-compose.tailnet.yml` |

The optional demo assets in `backend/demo/` are private Git LFS footage with planted metadata and a commercial track. Never present them as real data. In a fresh local development deployment run `git lfs pull` and `CROWDLY_ENV=development python3 seed_demo.py` once. The helper asks for a password and affirmative permission. Only use material you may license. For an account with current consent, `python3 seed.py <folder> <username>` prompts for a password or reads `SEED_PASSWORD`. Duplicate uploads are rejected.
