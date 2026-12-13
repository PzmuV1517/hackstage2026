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
- Errors carry `{ error: string, code: string }`. Clients can handle `INVALID_CREDENTIALS`, `INVALID_INPUT`, `AGREEMENT_REQUIRED`, `AGREEMENT_VERSION_OUTDATED`, `SESSION_EXPIRED`, `ACCOUNT_DISABLED`, `RATE_LIMITED`, `MFA_REQUIRED`, `PASSWORD_RESET_REQUIRED`, `FORBIDDEN`, `TOKEN_EXPIRED`, `TOKEN_INVALID`, `NOT_FOUND` and `UNAVAILABLE`. Validation never echoes submitted credentials. Lists use `{ items: [...] }`.
- Unless marked public, all routes require a live session and an active account. Web requests include credentials and `X-Crowdly-Client: web`. Mutations require an exact trusted Origin. The host-only HttpOnly cookie is scoped to `/api`. Web sessions return `token: null`. Native clients use the same opaque session as a Bearer credential in SecureStore. Default limits are 24 hours idle and 30 days absolute. A new login rotates the presented session.
- Privileged sign-in requires `otp` from an enrolled authenticator. Organizer endpoints require moderator or admin, vision settings require admin. The server never accepts role, status or user ID as authority.
- Registration takes email, username (1–32 letters, marks, digits, dot, hyphen or underscore), password (8–256 characters) and `agreement: { accepted: true, version: string }`. Name and birthday (YYYY-MM-DD) remain on the form. Account identifiers are unique ignoring case. Username-only legacy records are reserved. Registration signs in immediately. Duplicate usernames and email addresses return 409 without modifying an existing account. Email addresses are unconfirmed and must never establish identity or grant privileges.
- `Profile` is private and includes the latest acceptance and current agreement version. Require current acceptance for uploads, posted clip claims and new renders. Agreement documents are versioned, with SHA-256 over the UTF-8 document. A new version needs explicit acceptance. Never infer license permissions from existing media.
- Only share current licensed, accepted festival previews. Other viewers do not receive upload or capture timestamps, GPS data, originals, private libraries or exports. Signed URLs expire. Re-fetch the authorized resource to renew. Studio audio uses signed `/media/songs/{id}.mp3` URLs. Deletion excludes future reuse while prior collaborative exports may require manual rights review.
- Owner libraries include the festival name and start time for accepted recordings and completed exports when known. Count distinct editions by name and start. Only ready clips with media count as stitches. Legacy records can have missing dates, thumbnails, source counts or durations. Deleting a recording removes its sync segments and stored media, but does not recall distributed copies or previously rendered clips.

## Endpoints

| Method | Path | Body / query | Returns | Mock |
|---|---|---|---|---|
| POST | `/api/users` | public `SignUp` | `Session` (201), identifier unavailable (409) | `session.json` |
| POST | `/api/sessions` | public `SignIn` with email or username in `identifier` | `Session` (200), invalid credentials (401) | `session.json` |
| GET | `/api/sessions/current` | session required | `Profile` (200), invalid or expired session (401) | `profile.json` |
| POST | `/api/sessions/current/agreement` | `Acceptance`, session required | `Profile` (200), idempotent for a version | `profile.json` |
| POST | `/api/auth/forgot-password` | public `{ email }` | generic 204 | – |
| POST | `/api/auth/reset-password` | public `{ token, password }` | 204, revokes sessions | – |
| GET | `/api/auth/sessions` | – | `{ items: DeviceSession[] }` | – |
| DELETE | `/api/auth/sessions/{id}` | own session UUID | 204 | – |
| POST | `/api/auth/logout-all` | – | 204 | – |
| PATCH | `/api/account/profile` | `ProfileEdit` with currentPassword | `Profile` | – |
| POST | `/api/account/change-password` | `{ currentPassword, password }` | 204, sign in again | – |
| POST | `/api/account/change-email` | `{ currentPassword, email }` | 204, updates immediately, revokes sessions and reset links, alerts old address | – |
| POST | `/api/account/export` | `{ currentPassword }` | owner JSON, profile, sessions, events, contributions, claims, requests and agreement history | – |
| DELETE | `/api/account` | `{ currentPassword }` | 204, closed, rights review queued | – |
| GET | `/api/agreements/current` | public | `AgreementDocument` | – |
| GET | `/api/account/agreements` | – | `{ items: HistoricalAgreement[] }` | – |
| POST | `/api/rights-requests` | `{ kind: RightsRequest }`, session required | Queued for manual review (204), one open request per kind | no body |
| DELETE | `/api/sessions/current` | current session | Revoke this session and clear the browser cookie (204) | no body |
| GET | `/api/users/{id}` | – | `User` | `user.json` |
| GET | `/api/users/{id}/videos` | owner's session required | `{ items: LibraryVideo[] }`, newest first | `user-videos.json` |
| GET | `/api/users/{id}/clips` | owner's session required | `{ items: LibraryClip[] }`, newest first | `user-clips.json` |
| DELETE | `/api/videos/{id}` | owner's session required | 204, 404 if unavailable, 409 while processing | no body |
| DELETE | `/api/clips/{id}` | owner's session required | 204, 404 if unavailable, 409 while rendering | no body |
| GET | `/api/festival` | public | `Festival` (bounds, stages, places) | `festival.json` |
| GET | `/api/performances` | – | `{ items: Performance[] }` with setlists | `performances.json` |
| GET | `/api/map` | `?at=<ISO>&windowS=300` | `MapSnapshot`: accepted videos recorded in `[at - windowS/2, at + windowS/2]` | `map.json` |
| GET | `/api/activity` | `?from=<ISO>&to=<ISO>&bucketS=60` | `{ items: ActivityBucket[] }` (timeline histogram + dashboard chart) | `activity.json` |
| POST | `/api/videos` | Multipart `file` (original video), optional `missionId` and optional `category`. Requires a session and current content agreement. | `Video` with `status: "processing"` (202) | `video-processing.json` |
| GET | `/api/videos/{id}` | – | `Video`. Poll every 3 s while `processing` | `video-accepted.json`, `video-rejected.json` |
| GET | `/api/replay` | – | `{ items: ReplayMoment[] }`: licensed previews grouped by song or by stage within 10 minutes, newest first. Moment times use minute precision. Only the owner sees the recording timestamp. | `replay.json` |
| GET | `/api/song-plays/{id}/multicam` | – | `Multicam` | `multicam.json` |
| GET | `/api/missions` | current session | `{ items: Mission[] }` | `missions.json` |
| POST | `/api/clips` | `{ songPlayId: string, edit?: ClipEdit }`, session required | `Clip` with `status: "rendering"` (202) | `clip-rendering.json` |
| GET | `/api/clips/{id}` | owner's session required | `Clip`. Poll every 3 s while `rendering` | `clip-ready.json` |
| GET | `/api/dashboard` | – | `Dashboard` (organizer) | `dashboard.json` |
| GET | `/api/videos` | `?status=&songPlayId=&limit=50` | `{ items: Video[] }` (organizer table) | `videos.json` |
| PATCH | `/api/videos/{id}` | `{ "status": "accepted" \| "rejected" }` | `Video` (organizer override) | `video-accepted.json` |
| GET | `/api/vision-settings` | – | `VisionSettings` (organizer). 503 if the vision classifier isn't running | `vision-settings.json` |
| PUT | `/api/vision-settings` | `{ "prompt": "..." }` (`""` restores the default) | `VisionSettings` (organizer). Applies to the next uploads | `vision-settings.json` |
| GET | `/api/challenges` | session required | `ChallengeList`: every challenge with your claim, your total points, your TikTok link | `challenges.json` |
| GET | `/api/rewards` | session required | `RewardStore` with balances, active catalog, access level and private tickets | `rewards.json` |
| POST | `/api/rewards/{id}/redeem` | session, `Redemption` | `{ voucherId: string }` | |
| GET | `/api/rewards/manage` | organizer | `{ items: Reward[] }`, including inactive offers and statistics | |
| POST | `/api/rewards/manage` | organizer, `RewardOffer` | 201, `{ id: string }` | |
| PUT | `/api/rewards/manage/{id}` | organizer, `RewardOffer & { revision: number }` | `{ id: string }` | |
| POST | `/api/rewards/inspect` | staff or organizer, `{ code: string }` | `Omit<Voucher, 'code'>` | |
| POST | `/api/rewards/use` | staff or organizer, `{ code: string }` | `{ id: string }` | |
| POST | `/api/challenges/{id}/accept` | session required | `Challenge` with `claim.status: "accepted"` | `challenge.json` |
| POST | `/api/challenges/{id}/claim` | session required. Optional multipart `file`. With TikTok connected: after posting, `file` is the video they posted (TikTok only shares the cover, so this is what gets judged once the cover matches one of its frames); if no matching post exists, `file` is judged directly (no views bonus). Without TikTok: `file` is required and is judged directly against the mission (same points, no views bonus) | `Challenge` with `claim.status: "checking"` (202). Poll `/api/challenges` until it is `passed`, `failed` or `not_found`. 409 if not accepted, or no TikTok and no `file` | `challenge.json` |
| POST | `/api/challenges/{id}/scan` | `{ code }`, session required, only for `kind: "qr"` | `Challenge` with `claim.status: "passed"`. 422 for a wrong code | `challenge.json` |
| POST | `/api/tiktok/connect` | session required | `{ url }`: open it; TikTok login runs on Zernio and returns to the app at `/upload?tiktok=connected` or `?tiktok=error`. 503 if TikTok isn't configured | – |
| DELETE | `/api/tiktok` | session required | 204, unlinks TikTok | – |

## Custom clips

Omit `edit` for the automatic portrait cut. For a custom MP4, send `edit.shots` in playback order, `edit.aspectRatio` (`original` for the first camera, `9:16`, `16:9` or `1:1`) and `edit.watermark` (boolean). Each shot has `videoId`, `songStartS` on the reference track and `durationS`. Repeated sources are allowed. Each range must fit an accepted camera segment for this song. The server checks offsets, adds uploader credits to MP4 metadata and uses the corresponding studio audio for each cut.

An edit accepts 1–24 shots of at least 0.25 seconds each, up to 120 seconds total. Invalid edits return 422. Poll the existing clip endpoint for the result.

## Video lifecycle

A contributor can send one optional `category` with the original file. The accepted values are `artist_performance`, `crowd_energy`, `festival_experience`, `special_moments`, `personal_pov` and `other`. The library's `category` filter accepts the same values. Unknown values return 422. Omit the field for an uncategorized video or the filter for all recordings.

The owner's video response and organizer footage include the selection. Older recordings may omit the field or return null. Shared Replay responses hide it. Category is independent of classifier tags and mission association.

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
| `unusable` | Festival footage, but too dark, blurry or blocked to use |
| `no_song_match` | No longer used: videos without a song match are accepted (no segments: map and Replay, no multicam) |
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

## Rewards Store

The API server uses these Store defaults.

```dotenv
# Comma-separated Crowdly user IDs. Leave empty to deny Store administration.
STORE_ORGANIZER_IDS=
STORE_STAFF_IDS=
# Enable only in an isolated demo environment to label test vouchers.
STORE_DEMO=0
```

Run `alembic upgrade head` in the backend before enabling the Store. Migration 0007 creates an empty catalog. Configure `STORE_ORGANIZER_IDS` and `STORE_STAFF_IDS` with comma-separated **user IDs** from existing Crowdly accounts on the API server. Restart the API after changing permissions. Both lists default to empty. Organizers can manage inventory and validate tickets. Staff can inspect and use tickets. Regular accounts have no administrative access. These roles apply to Store routes only. Production staff and organizers also require an enrolled authenticator.

Open `/organizer/rewards` after signing in. An organizer sets the points cost, total capacity, per-attendee limit, minimum number of passed claims, cover, benefits, conditions, location, activation and time window. Send offset-aware ISO timestamps. The server uses its own clock with an inclusive start and exclusive end. The Store displays festival dates in Europe/Bucharest. A revision conflict or a capacity smaller than the number already issued returns 409. Deactivation and edits affect future purchases only.

The existing verified challenge claims are the earnings history. Each passed claim contributes its stored points once plus the highest earned view bonus. Unpriced location missions and display-only previews do not earn points. Spending never changes progression. Each issued voucher accounts for its original cost and one reserved unit, including after use or expiry. The server calculates available points as earned minus spent.

Send a fresh UUID `requestId` for a confirmed purchase, the displayed reward's `revision` and `previousCount` equal to its `claimed` count. Reuse that UUID if the response is lost. After success, fetch the Store again using the same session. Retrying the same purchase returns its original voucher ID. A changed offer, stale count, exhausted stock, insufficient points or out-of-window purchase returns 409. An unmet mission requirement returns 403. Requests are serialized per buyer and per offer.

The active QR payload is the opaque server-issued code. Keep it out of URLs, logs and analytics. Inspect before marking used. An unknown code returns 404 on inspection. An invalid, expired or previously consumed code returns 409 on use. Only the owner can fetch the active code. A used or expired ticket remains in My Rewards without a code.

`mocks/rewards.json` is an illustrative offline catalog. Local previews never authorize entry. For isolated server demonstrations, `STORE_DEMO=1` marks the Store as a test environment. Keep real inventory separate from demo databases and disable `DEMO_FAKE_CHALLENGES` for real offers.

For integration tests, install the backend test extra, migrate a disposable PostGIS database with a name ending in `_store_test`, set `STORE_TEST_DATABASE_URL` to that database and run `python -m unittest -v test_rewards` inside `backend/`. The suite creates test accounts and offers using the API.

## Guest browsing and festival operations

The authenticated routes above retain their session requirements. Guests may use `GET /api/festival` and the following GET paths under `/api/public`. They accept the same query parameters as their authenticated equivalents.

- `/map`, `/activity`, `/replay`, `/videos/{id}` and `/song-plays/{id}/multicam` include only accepted previews from the current festival with an active contributor, current consent and explicit owner permission for public Replay. Public video responses omit personal IDs, precise recording and upload timestamps, tags and mission links. Public positions use normalized map coordinates. A song without public cameras returns 404.
- `/performances` supplies the timetable with empty standalone audio URLs. The multicam player can request signed audio for an eligible moment.
- `/missions`, `/challenges` and `/rewards` expose objectives and the active catalog without personal progress, connected accounts, balances or vouchers. Zero-valued guest wallet fields convey no spending authority. Mutating a mission, spending points and accessing a personal library require authentication.
- Both mission feeds may include `eventTime` and `frozen` alongside `items` for development replay. Field missions additionally return instructions, points and the contributor's current review status.

The owner's video list includes `publicReplay`. Use `PUT /api/videos/{id}/sharing` with `{public: boolean}` to opt in or withdraw permission. New videos default to private for guests. Withdrawal prevents new signed links. Existing signed links expire separately. Use `POST /api/videos/{id}/mission` with `{mission: string}` to associate an approved, unassigned upload with an open field mission. New uploads continue to accept multipart `missionId`. Both require current content consent.

### Command Center

See [operations.ts](./operations.ts) for response types. All routes below are under `/api/operations`. The server enforces moderator or administrator MFA and sends private, non-cacheable responses. Development demo only: with `ORGANIZER_OPEN=1` (refused in production) the read-only report GETs (`catalog`, `snapshot`, `library`, `reels`, `submissions`, `receipts`, `sponsors`, `people`, `history`) answer without a session, as a read-only guest; every mutation and download still needs a moderator or administrator. Every request except catalog requires the authorized `event` identifier. This deployment manages one active festival, `current`. Server-side `FESTIVAL_ARCHIVES` may specify a JSON array of records with `id`, `name`, `startsAt`, `endsAt`, `timezone` and an `operators` list of authorized account IDs. Only listed operators can read that archive. Archive media must match both festival name and start. Archives never allow mutation or downloads. Active-only figures and map data are unavailable there.

Reporting GETs use `range=all|day|week|festival|custom`. All activity is the default. Day and week are rolling intervals. Custom requires offset-aware `since` and `until` with a minimum interval of one minute. Endpoints use inclusive starts and exclusive ends. Pages use a zero-based `offset` and return 12 records plus a total. Signed previews expire. Refetch the authorized resource to renew them.

| GET path | Additional filters | Result |
| --- | --- | --- |
| `/catalog` | None | `Catalog` with editions and configured capabilities |
| `/snapshot` | Reporting period | `Snapshot` with indicators, activity, recent uploads, map cells, locations, schedule, mission and inventory aggregates |
| `/library` | `search`, `artist`, `stage`, `zone`, `performance`, `mission`, `video`, `contributor`, `category`, `status`, `hd`, `sort=newest\|oldest\|duration\|capture`, `offset` | `Page<Footage>` |
| `/download/{vid}` | Reporting period | Admin only, approved licensed preview URL valid for 60 seconds |
| `/submissions` | `mission`, `offset` | `Page<Review>` |
| `/receipts` | `status=active\|used\|expired`, `offset` | `Page<Receipt>` without voucher secrets |
| `/people` | `search`, `filter=registered\|contributors\|completed\|disabled`, `offset` | `Page<Attendee>` |
| `/history` | `member`, `offset` | `Page<History>` |
| `/staff` | Current event, admin only | Staff usernames, roles, Store access and enrollment flags |
| `/sponsors`, `/reels` | Reporting period | `items` of campaigns or approved highlight collections |

All POSTs below require admin access except moderation. Store catalog edits, redemptions and validation keep the independent Store allowlists, transaction rules and endpoints above.

| POST path | Body and effect |
| --- | --- |
| `/moderation` | `{ids, approved, reason}` for 1–50 recordings, moderator or admin. Processing failures and missing licenses cannot be overridden. |
| `/missions` | `{title, instructions, site, startsAt, endsAt, points, enabled, safe: true}`. Supply `id` and `version` to edit. Public activity areas only, 0–500 points, minimum 30 minutes inside the festival. Submitted terms are locked. |
| `/review` | `{video, approved, reason}`. Approval requires licensed footage by another contributor inside the specified time and zone. The decision and unique passed claim commit together. |
| `/program` | Optional existing `id` with `{category, name, x, y, kind?}` for stage or place, or `{category: "performance", artist, stageId, startsAt, endsAt}`. Preserves reference tracks and rejects time overlaps. |
| `/sponsors` | Optional existing `id` with `{name, description, startsAt, endsAt, missions, rewards}`. Arrays contain distinct existing IDs. |
| `/reels` | `{title, picks: [{video, start, end}]}`. Up to 50 authorized intervals in seconds. Saves an ordered collection without exporting or transferring advertising rights. |
| `/access` | `{member, disable, reason}`. Revokes sessions. Can restore only organizer-suspended attendees. Privileged and Store accounts are excluded. |

Unknown editions and disallowed actions return 403. Missing resources return 404, stale revisions and duplicate decisions return 409, invalid constraints return 422. The existing `/api/dashboard` diagnostics cover all activity at the active event and include optional `demo` and `vision` flags.

### Measurement rules

Registration uses attendee creation time. Contribution counts distinct uploaders. Upload, approval, location and coverage figures group by upload receipt time. The program and mission windows use festival time. Importing historical recordings today counts as uploads today. Each KPI compares the previous equal-length interval and includes 12 buckets. No percentage is defined for a zero baseline. Zones use the nearest mapped site. Stage attribution prioritizes recognized performances, then the nearest stage. Recording activity measures media coverage only.

Completed missions use the time of a passed claim. Migration `0009` leaves unknown legacy completion dates absent and reports their count. A participation is one contributor per objective, measured at challenge acceptance or on-site submission. Completion rates follow that cohort. Redemptions count voucher issues and points debited. Voucher usage rates use that issuance cohort. Campaign totals intersect the campaign window with the selected reporting period.

## TikTok challenges

Every challenge has a `phase`: `pre` (before the set), `during` or `post` (after it). The app labels missions Pre-set, During set and Post-set; generated on-site missions are always during a set.

Users post **natively on TikTok** with the challenge's hashtags (copy them in the app). On "I posted it" the server reads the user's own TikTok posts (through Zernio), takes the newest one carrying **every** hashtag of the challenge and posted after accepting, and asks the vision classifier whether it fulfils the challenge. `passed` pays `points`; afterwards every 1,000 TikTok views adds 10 points (`viewPoints`, at most 200 per post, refreshed about hourly). A TikTok post counts for one claim only.
