# API contract

Single source of truth between `frontend/` and `backend/`. TypeScript shapes live in [`types.ts`](types.ts), and an example response for every endpoint lives in [`mocks/`](mocks/).
Changes go through a PR that touches only `contract/` and is approved by 1 FE + 1 BE (see `ORGANIZATION.md`).

## Conventions

- Base URL: `EXPO_PUBLIC_API_URL` (local: `http://<laptop-ip>:8000`). All paths start with `/api`.
- JSON, `camelCase`, IDs are strings.
- **Wall-clock times** are ISO 8601 strings with offset (`2025-07-10T22:15:00+03:00`).
- **Durations and offsets** are numbers in seconds (floats) and always end in `S` (`durationS`, `songStartS`).
- **Map positions** are `x`, `y` in `0..1` relative to the festival bounds (`x` = west→east, `y` = north→south, so `0,0` is the top-left of the map). The backend converts GPS to this, and the frontend never does geo math.
- **Media URLs** (`url`, `thumbnailUrl`, `audioUrl`) are absolute. Use them as-is.
- Errors: HTTP status + `{ "error": "message" }`.
- Lists: `{ "items": [...] }`.
- **Sessions** last 30 days. Native apps send `Authorization: Bearer <token>`. Browsers send `X-Crowdly-Client: web` and include credentials for session requests and protected routes. The API sets an HttpOnly cookie and returns `token: null` for browsers. Use HTTPS in deployment and list the web origin in `CORS_ORIGINS`.
- `Profile` includes the signed-in user's private email, name and birthday. Public `User` responses contain only id, username and creation time. Passwords and session tokens are never part of a profile.
- Sign-up requires an email, a username (1–32 letters, numbers, underscores, dots or hyphens), a name (1–100 characters), a birthday (`YYYY-MM-DD`, no future dates) and a password (8–128 characters). Email and username are unique ignoring case. Legacy username-only records are reserved and cannot sign in.

## Endpoints

| Method | Path | Body / query | Returns | Mock |
|---|---|---|---|---|
| POST | `/api/users` | `SignUp` | `Session` (201), duplicate email or username (409) | `session.json` |
| POST | `/api/sessions` | `SignIn` with email or username in `identifier` | `Session` (200), invalid credentials (401) | `session.json` |
| GET | `/api/sessions/current` | session required | `Profile` (200), invalid or expired session (401) | `profile.json` |
| DELETE | `/api/sessions/current` | current session | Revoke this session and clear the browser cookie (204) | no body |
| GET | `/api/users/{id}` | – | `User` | `user.json` |
| GET | `/api/users/{id}/videos` | owner's session required | `{ items: Video[] }`, newest first | `user-videos.json` |
| GET | `/api/festival` | – | `Festival` (bounds, stages, places) | `festival.json` |
| GET | `/api/performances` | – | `{ items: Performance[] }` with setlists | `performances.json` |
| GET | `/api/map` | `?at=<ISO>&windowS=300` | `MapSnapshot`: accepted videos recorded in `[at - windowS/2, at + windowS/2]` | `map.json` |
| GET | `/api/activity` | `?from=<ISO>&to=<ISO>&bucketS=60` | `{ items: ActivityBucket[] }` (timeline histogram + dashboard chart) | `activity.json` |
| POST | `/api/videos` | multipart: `file` (original video), optional `missionId`; session required | `Video` with `status: "processing"` (202) | `video-processing.json` |
| GET | `/api/videos/{id}` | – | `Video`. Poll every 3 s while `processing` | `video-accepted.json`, `video-rejected.json` |
| GET | `/api/song-plays/{id}/multicam` | – | `Multicam` | `multicam.json` |
| GET | `/api/missions` | `?userId=<id>` | `{ items: Mission[] }` | `missions.json` |
| POST | `/api/clips` | `{ "songPlayId": "..." }`; session required | `Clip` with `status: "rendering"` (202) | `clip-rendering.json` |
| GET | `/api/clips/{id}` | owner's session required | `Clip`. Poll every 3 s while `rendering` | `clip-ready.json` |
| GET | `/api/dashboard` | – | `Dashboard` (organizer) | `dashboard.json` |
| GET | `/api/videos` | `?status=&songPlayId=&limit=50` | `{ items: Video[] }` (organizer table) | `videos.json` |
| PATCH | `/api/videos/{id}` | `{ "status": "accepted" \| "rejected" }` | `Video` (organizer override) | `video-accepted.json` |
| GET | `/api/vision-settings` | – | `VisionSettings` (organizer). 503 if the vision classifier isn't running | `vision-settings.json` |
| PUT | `/api/vision-settings` | `{ "prompt": "..." }` (`""` restores the default) | `VisionSettings` (organizer). Applies to the next uploads | `vision-settings.json` |

## Video lifecycle

```
POST /api/videos ──► processing ──► accepted
                                └─► rejected (rejectReason)
```

`rejectReason` values:

| Value | Meaning (show the user something friendly) |
|---|---|
| `missing_metadata` | The file has no usable GPS/time and no AprilTag was found. Most likely the video was re-shared or compressed. Ask for the original from the camera roll |
| `outside_festival` | GPS/time is outside the festival area or dates |
| `not_festival` | The filter thinks it's not festival footage |
| `unusable` | Festival footage, but too dark, blurry, shaky or blocked to use |
| `no_song_match` | Couldn't sync it to any song in the setlist |
| `duplicate` | Already uploaded |
| `moderated` | Rejected by an organizer |
| `processing_failed` | Something crashed on our side. The user can try uploading again |

`tags` come from the vision classifier (e.g. `crowd`, `artist_on_stage`, `night`, `lasers`). They are free-form lowercase strings, set for accepted videos and for videos the classifier rejected (`not_festival`, `unusable`), and `[]` otherwise.

`location.source` is `"metadata"` (normal case) or `"apriltag"` (emergency fallback).

## Multicam player rules (FE2)

Each song play has one master track (`songPlay.audioUrl`, the studio recording). Videos are always **muted**.
Each camera covers the part of the song it is properly synced to:

- A camera is available at song time `t` when `songStartS <= t < songStartS + durationS`.
- The video position is `videoStartS + (t - songStartS)`.
- On a camera switch, seek the new video to that position and keep the audio playing.
- Hide or disable cameras that don't cover `t`.

A video can have several `segments` (one per song it covers). Only synced parts are listed, so never play outside them.

## Upload requirements (FE2 ⇄ BE3, test this in hour 1)

The backend needs the **original file with metadata** (creation time + GPS).
- Upload the file untouched: no compression or re-encoding. With `expo-image-picker`, use the passthrough export / current representation options and check that the uploaded file still has GPS.
- Videos downloaded from Instagram, TikTok or WhatsApp usually have the metadata stripped, so they'll be rejected with `missing_metadata` unless an AprilTag is visible.
- Test early on **both iOS and Android**, with BE3 running `ffprobe` / `exiftool` on what actually arrives.

## Not in the API yet

- Points: mission point values are random 1–100 generated on the page (`Math.random`). The backend does not store points yet.
- Organizer roles and access control for organizer endpoints.
