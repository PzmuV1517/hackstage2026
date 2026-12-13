"""Deployment settings, transport policy and shared request protections."""
import hashlib
import hmac
import json
import os
import secrets
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import HTTPException, Request
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse

from app.db import one, q

ENV = os.getenv("CROWDLY_ENV", "production")
if ENV not in {"development", "production"}:
    raise RuntimeError("Set CROWDLY_ENV to development or production.")
PROD = ENV == "production"


def setting(key, local=""):
    value = os.getenv(key) or ("" if PROD else local)
    if not value:
        raise RuntimeError(f"Configure {key} before starting Crowdly.")
    return value


def origin(value):
    parsed = urlsplit(value)
    if (parsed.scheme not in ({"https"} if PROD else {"https", "http"}) or not parsed.hostname
            or parsed.username is not None or "*" in value or parsed.query or parsed.fragment or parsed.path not in ("", "/")):
        raise RuntimeError("Provide exact trusted origins, with HTTPS in production.")
    return value.rstrip("/")


FRONTEND = origin(os.getenv("FRONTEND_URL") or setting("APP_BASE_URL", "http://localhost:8081"))
PUBLIC_API = origin(setting("PUBLIC_API_URL", "http://localhost:8000"))
ORIGINS = {origin(s.strip()) for s in os.getenv("CORS_ORIGINS", FRONTEND).split(",")}
if FRONTEND not in ORIGINS:
    raise RuntimeError("FRONTEND_URL is missing from CORS_ORIGINS.")
SECRET = setting("SESSION_SECRET", secrets.token_urlsafe(48)).encode()
if len(SECRET) < 32 or len(set(SECRET)) < 12:
    raise RuntimeError("SESSION_SECRET must be a high entropy random secret.")
STORE_OPERATORS = {uid.strip() for key in ("STORE_ORGANIZER_IDS", "STORE_STAFF_IDS")
                   for uid in os.getenv(key, "").split(",") if uid.strip()}
MFA_KEYS = json.loads(os.getenv("ADMIN_TOTP_KEYS", "{}"))
if not isinstance(MFA_KEYS, dict) or any(
        not isinstance(value, str) or len(value) < 32 or set(value.upper()) - set("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")
        for value in MFA_KEYS.values()):
    raise RuntimeError("ADMIN_TOTP_KEYS must map privileged user IDs to TOTP secrets.")
if PROD:
    for key in ("S3_KEY", "S3_SECRET"):
        if setting(key) == "any":
            raise RuntimeError("Configure private storage credentials.")
    origin(setting("S3_PUBLIC_ENDPOINT"))
    if os.getenv("DEMO_FAKE_CHALLENGES"):
        raise RuntimeError("Disable demo challenge results in production.")
    if os.getenv("ORGANIZER_OPEN"):
        raise RuntimeError("Disable the open organizer dashboard in production.")


def seconds(name, default):
    value = int(os.getenv(name, default))
    if value <= 0:
        raise RuntimeError(f"{name} must be positive.")
    return value


SESSION_AGE = seconds("SESSION_MAX_AGE", 30 * 86400)
IDLE = seconds("SESSION_IDLE_TIMEOUT", 86400)
RESET_TTL = seconds("PASSWORD_RESET_TOKEN_TTL", 1800)
MEDIA_TTL = min(900, seconds("MEDIA_URL_TTL", 600))
COOKIE = "crowdly_session"
MAX_UPLOAD = 1024**3

# Optional local supplement to the bundled leaked-password dictionary. No network lookups.
def load_blocklist():
    filename = os.getenv("PASSWORD_BLOCKLIST_FILE")
    if not filename:
        return set()
    with Path(filename).open() as source:
        values = {bytes.fromhex(line.strip()) for line in source if line.strip()}
    if not values or any(len(value) != 32 for value in values):
        raise RuntimeError("Expected one SHA-256 password hash per line.")
    return values


BLOCKLIST = load_blocklist()


def mac(value):
    return hmac.digest(SECRET, value.encode(), "sha256").hex()


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def fail(status, code, error):
    raise HTTPException(status, {"code": code, "error": error})


def log_event(request, event, user_id=None, conn=None):
    sql = "INSERT INTO security_events (user_id,event_type,request_id) VALUES (%s,%s,%s)"
    params = user_id, event, request.state.request_id
    if conn is None:
        q(sql, *params)
    else:
        conn.execute(sql, params)


def limited(scope, identity, maximum, window):
    # All API workers share this atomic rolling-expiry counter in Postgres.
    row = one("""INSERT INTO auth_rate_limits AS r (key_hash,attempts,expires_at)
                 VALUES (%s,1,now()+make_interval(secs=>%s))
                 ON CONFLICT (key_hash) DO UPDATE SET
                    attempts=CASE WHEN r.expires_at <= now() THEN 1 ELSE r.attempts+1 END,
                    expires_at=CASE WHEN r.expires_at <= now() THEN excluded.expires_at ELSE r.expires_at END
                 RETURNING attempts""", mac(scope + ":" + identity.casefold()), window)
    if secrets.randbelow(128) == 0:
        q("DELETE FROM auth_rate_limits WHERE expires_at < now()")
    return row["attempts"] > maximum


def throttle(request, action, limit=30, window=900, account=None, account_limit=8):
    ip = request.client.host if request.client else "unknown"
    if limited(action + ":ip", ip, limit, window) or (
            account is not None and limited(action + ":account", account, account_limit, window)):
        log_event(request, action + "_limited")
        fail(429, "RATE_LIMITED", "Too many attempts. Please try again later.")


def browser(request: Request):
    return request.headers.get("x-crowdly-client") == "web"


class RequestPolicy:
    def __init__(self, app, authorize_upload):
        self.app = app
        self.authorize_upload = authorize_upload

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        request = Request(scope)
        request.state.request_id = uuid4()
        headers = Headers(scope=scope)

        async def secured(message):
            if message["type"] == "http.response.start":
                out = MutableHeaders(scope=message)
                out["X-Request-ID"] = str(request.state.request_id)
                out["Cache-Control"] = "private, no-store"
                out["X-Content-Type-Options"] = "nosniff"
                out["Referrer-Policy"] = "no-referrer"
                out["X-Frame-Options"] = "DENY"
                if PROD:
                    out["Strict-Transport-Security"] = "max-age=31536000"
                    out["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
            await send(message)

        async def reject(status, code, error):
            await JSONResponse({"code": code, "error": error}, status)(scope, receive, secured)

        if PROD and scope["scheme"] != "https":
            return await reject(403, "FORBIDDEN", "HTTPS required.")
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            # Browser mutations need both the non-simple header and an exact trusted origin.
            # Native clients never authenticate via ambient cookies.
            if browser(request) or "origin" in headers or "sec-fetch-site" in headers or COOKIE in request.cookies:
                if not browser(request) or headers.get("origin") not in ORIGINS:
                    return await reject(403, "FORBIDDEN", "Untrusted request origin.")
        path = scope["path"]
        upload = request.method == "POST" and (path == "/api/videos" or (
            path.startswith("/api/challenges/") and path.endswith("/claim")))
        maximum = MAX_UPLOAD + 65536 if upload else 65536
        length = headers.get("content-length", "0")
        if not length.isdecimal() or len(length) > 16 or int(length) > maximum:
            return await reject(413, "INVALID_INPUT", "Request too large.")
        if upload:
            # FastAPI reads multipart bodies before resolving normal route dependencies.
            try:
                await run_in_threadpool(self.authorize_upload, request)
            except HTTPException as error:
                return await reject(error.status_code, **error.detail)
        received = 0

        async def bounded():
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > maximum:
                fail(413, "INVALID_INPUT", "Request too large.")
            return message

        await self.app(scope, bounded, secured)
