"""One opaque, server-revocable session per device. No browser-readable secrets."""
import hashlib
import re
import secrets
import time
import unicodedata
from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

import pyotp
from argon2 import PasswordHasher, Type
from argon2.exceptions import VerificationError
from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from fastapi.security import APIKeyCookie, HTTPBearer
from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr, StrictBool, StringConstraints, field_validator
from zxcvbn.frequency_lists import FREQUENCY_LISTS

from app import mail, security as sec
from app.db import one, pool, q
from app.security import browser, digest, fail, limited, log_event, throttle

router = APIRouter(prefix="/api", tags=["Accounts"])
passwords = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1, type=Type.ID)
dummy_hash = passwords.hash(secrets.token_urlsafe(32))
common = set(FREQUENCY_LISTS["passwords"]) | {"crowdly", "password", "letmein", "qwerty", "festival",
                                             "correcthorsebatterystaple", "thisisapassword", "iloveyou"}
Username = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32,
                                          pattern=r"^[\p{L}\p{M}\p{N}_.-]+$")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Password = Annotated[SecretStr, Field(min_length=8, max_length=256)]
Credential = Annotated[SecretStr, Field(min_length=1, max_length=256)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")

    @field_validator("email", check_fields=False)
    @classmethod
    def normalize_email(cls, value):
        if len(value) > 254:
            raise ValueError("Invalid email.")
        return value.lower()

    @field_validator("username", "identifier", mode="before", check_fields=False)
    @classmethod
    def normalize(cls, value):
        return unicodedata.normalize("NFC", value.strip()) if isinstance(value, str) else value

    @field_validator("*", mode="before")
    @classmethod
    def no_nul(cls, value):
        if isinstance(value, str) and "\0" in value:
            raise ValueError("Invalid character.")
        return value


class Acceptance(Input):
    accepted: StrictBool
    version: str = Field(min_length=1, max_length=32)


class RightsRequest(Input):
    kind: Literal["access", "correction", "erasure", "restriction", "content"]


class EmailInput(Input):
    email: EmailStr


class SignUp(EmailInput):
    agreement: Acceptance
    username: Username
    name: Name | None = None
    birthday: date | None = None
    password: Password

    @field_validator("birthday", mode="before")
    @classmethod
    def valid_birthday(cls, value):
        if value is not None and (not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value)
                                  or date.fromisoformat(value) > date.today()):
            raise ValueError("Enter a valid birthday.")
        return value


class SignIn(Input):
    identifier: Annotated[str, StringConstraints(min_length=1, max_length=254)]
    password: Credential
    otp: str | None = Field(default=None, pattern=r"^[0-9]{6}$")


class Reset(Input):
    token: SecretStr = Field(min_length=1, max_length=128)
    password: Password


class Reauth(Input):
    currentPassword: Credential


class AgreementRecord(Acceptance):
    acceptedAt: datetime


class PrivateProfile(BaseModel):
    id: str
    username: str
    email: str
    name: str
    birthday: date | None
    createdAt: datetime
    avatarUrl: str | None
    role: Literal["user", "moderator", "admin"]
    currentAgreementVersion: str
    agreement: AgreementRecord | None


class Session(BaseModel):
    profile: PrivateProfile
    token: str | None


def new_hash(password):
    raw = password.get_secret_value()
    simple = re.sub(r"[\W_]", "", unicodedata.normalize("NFKC", raw).casefold())
    core = simple.strip("0123456789")
    if (hashlib.sha256(raw.encode()).digest() in sec.BLOCKLIST or simple in common or core in common
            or len(set(raw)) < 3 or re.fullmatch(r"(.{1,12})\1+.{0,2}", simple)
            or simple in ("1234567890" * 26) or simple in ("0987654321" * 26)):
        fail(422, "INVALID_INPUT", "Choose a less common password or a longer unique passphrase.")
    return passwords.hash(raw)


def matches(row, password):
    try:
        passwords.verify(row["password_hash"] if row and row["password_hash"] else dummy_hash, password.get_secret_value())
    except (VerificationError, ValueError):
        return False
    return bool(row and row["password_hash"])


def profile(row):
    agreement = one("""SELECT version, accepted, accepted_at AS "acceptedAt" FROM content_agreements
                       WHERE user_id = %s ORDER BY accepted_at DESC LIMIT 1""", row["id"])
    return {"id": row["id"], "username": row["username"], "createdAt": row["created_at"],
            "email": row["email"], "name": row["name"] or row["username"], "birthday": row["birthday"],
            "avatarUrl": row["avatar_url"], "role": row["role"],
            "agreement": agreement, "currentAgreementVersion": current_document()["version"]}


def session_hash(request):
    if browser(request):
        token = request.cookies.get(sec.COOKIE, "")
    else:
        scheme, _, token = request.headers.get("Authorization", "").partition(" ")
        if scheme.lower() != "bearer":
            return None
    return digest(token) if token else None


def current_user(request: Request,
                 cookie=Depends(APIKeyCookie(name=sec.COOKIE, auto_error=False,
                                             description="Web only. Send X-Crowdly-Client: web and include credentials.")),
                 bearer=Depends(HTTPBearer(auto_error=False, description="Opaque native app session"))):
    token = cookie if browser(request) else bearer.credentials if bearer else None
    return authenticated_user(digest(token) if token else None)


def optional_user(request: Request,
                  cookie=Depends(APIKeyCookie(name=sec.COOKIE, auto_error=False)),
                  bearer=Depends(HTTPBearer(auto_error=False))):
    """The signed-in user, or None without a session (for routes that also serve guests)."""
    token = cookie if browser(request) else bearer.credentials if bearer else None
    return authenticated_user(digest(token)) if token else None


def requires_mfa(user):
    return user["role"] != "user" or (sec.PROD and user["id"] in sec.STORE_OPERATORS)


def authenticated_user(token_hash):
    if not token_hash:
        fail(401, "SESSION_EXPIRED", "Please sign in again.")
    user = one("""UPDATE sessions s SET last_activity_at=now() FROM users u
                  WHERE s.user_id=u.id AND s.token_hash=%s AND s.revoked_at IS NULL
                    AND s.expires_at>now() AND s.last_activity_at>now()-make_interval(secs=>%s)
                    AND u.account_status='active'
                  RETURNING u.id,u.username,u.created_at,u.email,u.name,u.birthday,
                            u.avatar_url,u.role,s.id AS session_id,s.mfa_at""", token_hash, sec.IDLE)
    if not user:
        fail(401, "SESSION_EXPIRED", "Please sign in again.")
    if requires_mfa(user) and (not user["mfa_at"] or user["id"] not in sec.MFA_KEYS):
        fail(403, "FORBIDDEN", "Administrator access requires MFA.")
    return user


def moderator(user=Depends(current_user)):
    if user["role"] not in ("moderator", "admin"):
        fail(403, "FORBIDDEN", "Organizer access required.")
    return user


def admin(user=Depends(moderator)):
    if user["role"] != "admin":
        fail(403, "FORBIDDEN", "Administrator access required.")
    return user


def content_user(user=Depends(current_user)):
    if not one("""SELECT 1 FROM content_agreements a JOIN current_content d ON d.id=a.agreement_id
                  WHERE a.user_id=%s AND a.accepted""", user["id"]):
        fail(403, "AGREEMENT_REQUIRED", "Accept the current Content Usage Agreement in Profile settings to continue.")
    return user


def authorize_upload(request):
    user = content_user(authenticated_user(session_hash(request)))
    throttle(request, "upload", 100, account=user["id"], account_limit=30)


@router.get("/agreements/current")
def current_document():
    doc = one("""SELECT id,version,agreement_type AS "agreementType",document,
                 document_hash AS "documentHash",effective_at AS "effectiveAt" FROM current_content""")
    if not doc:
        fail(503, "AGREEMENT_REQUIRED", "Agreement unavailable. Please try again later.")
    return doc


def validate_acceptance(body):
    if not body.accepted:
        fail(422, "AGREEMENT_REQUIRED", "Accept the Content Usage Agreement to continue.")
    if body.version != current_document()["version"]:
        fail(422, "AGREEMENT_VERSION_OUTDATED", "Review the latest Content Usage Agreement.")


def record_acceptance(conn, user, agreement):
    doc = conn.execute("SELECT id FROM current_content WHERE version=%s", (agreement.version,)).fetchone()
    if not doc or not agreement.accepted:
        fail(422, "AGREEMENT_VERSION_OUTDATED", "Review the latest Content Usage Agreement.")
    conn.execute("""INSERT INTO content_agreements (user_id,version,accepted,agreement_id) VALUES (%s,%s,true,%s)
                    ON CONFLICT (user_id,version) DO NOTHING""", (user["id"], agreement.version, doc["id"]))


@router.post("/sessions/current/agreement", response_model=PrivateProfile)
def accept_agreement(body: Acceptance, request: Request, user=Depends(current_user)):
    validate_acceptance(body)
    with pool.connection() as conn, conn.transaction():
        record_acceptance(conn, user, body)
        log_event(request, "content_accepted", user["id"], conn)
    return profile(user)


@router.get("/account/agreements")
def history(user=Depends(current_user)):
    return {"items": q("""SELECT a.id,a.version,a.accepted,a.accepted_at AS "acceptedAt",a.agreement_id AS "agreementId",
                          d.document,d.document_hash AS "documentHash" FROM content_agreements a
                          LEFT JOIN agreement_documents d ON d.id=a.agreement_id
                          WHERE a.user_id=%s ORDER BY a.accepted_at DESC""", user["id"])}


@router.post("/rights-requests", status_code=204)
def request_review(body: RightsRequest, user=Depends(current_user)):
    q("INSERT INTO rights_requests (user_id, kind) VALUES (%s, %s) ON CONFLICT DO NOTHING", user["id"], body.kind)


def invalidate(conn, user_id):
    conn.execute("UPDATE auth_tokens SET used_at=now() WHERE user_id=%s AND used_at IS NULL", (user_id,))


def consume_reset(conn, body):
    hashed = digest(body.token.get_secret_value())
    user = conn.execute("""SELECT u.* FROM users u JOIN auth_tokens t ON t.user_id=u.id
                           WHERE t.token_hash=%s AND t.token_type='reset' AND u.account_status='active'
                             AND t.used_at IS NULL FOR UPDATE OF u""", (hashed,)).fetchone()
    token = conn.execute("""UPDATE auth_tokens SET used_at=now() WHERE token_hash=%s AND token_type='reset'
                            AND used_at IS NULL RETURNING expires_at<=clock_timestamp() AS expired""", (hashed,)).fetchone()
    if not user or not token:
        fail(400, "TOKEN_INVALID", "This link is invalid or has already been used.")
    if token["expired"]:
        fail(400, "TOKEN_EXPIRED", "This link has expired. Request a new one.")
    return user


def revoke_all(conn, uid):
    conn.execute("UPDATE sessions SET revoked_at=now() WHERE user_id=%s AND revoked_at IS NULL", (uid,))


def start_session(conn, user, request, step=None):
    token = secrets.token_urlsafe(32)
    conn.execute("UPDATE sessions SET revoked_at=now() WHERE token_hash=%s AND revoked_at IS NULL", (session_hash(request),))
    conn.execute("""INSERT INTO sessions(token_hash,user_id,device_information,expires_at,mfa_at)
                    VALUES(%s,%s,%s,now()+make_interval(secs=>%s),CASE WHEN %s THEN now() END)""",
                 (digest(token),user["id"],device(request),sec.SESSION_AGE,step is not None))
    conn.execute("UPDATE users SET last_login_at=now(),last_mfa_step=%s WHERE id=%s", (step,user["id"]))
    log_event(request, "login", user["id"], conn)
    return token


def session_result(user, token, request, response):
    if browser(request):
        response.set_cookie(sec.COOKIE, token, max_age=sec.SESSION_AGE, path="/api",
                            httponly=True, secure=sec.PROD or request.url.scheme == "https", samesite="lax")
        token = None
    return {"profile": profile(user), "token": token}


@router.post("/users", status_code=201, response_model=Session)
def sign_up(body: SignUp, request: Request, response: Response, bg: BackgroundTasks):
    throttle(request, "register", 20, account=body.email, account_limit=5)
    validate_acceptance(body.agreement)
    hashed = new_hash(body.password)
    with pool.connection() as conn, conn.transaction():
        user = conn.execute("""INSERT INTO users(username,email,name,birthday,password_hash,onboarding_completed_at)
                               VALUES(%s,%s,%s,%s,%s,now()) ON CONFLICT DO NOTHING RETURNING *""",
                            (body.username,body.email,body.name or body.username,body.birthday,hashed)).fetchone()
        if not user:
            fail(409, "INVALID_INPUT", "That username or email address is unavailable.")
        record_acceptance(conn, user, body.agreement)
        log_event(request, "registered", user["id"], conn)
        token = start_session(conn, user, request)
    bg.add_task(mail.send, request, user["id"], user["email"], "welcome")
    return session_result(user, token, request, response)


@router.post("/auth/forgot-password", status_code=204)
def forgot(body: EmailInput, request: Request, bg: BackgroundTasks):
    throttle(request, "reset_request", 20)
    # Identical response and per-address cooldown whether or not an account exists.
    if limited("reset_cooldown", body.email, 1, 60) or limited("reset_address", body.email, 5, 3600):
        return
    with pool.connection() as conn, conn.transaction():
        user = conn.execute("""SELECT id,email FROM users WHERE lower(email)=%s AND account_status='active'
                               AND password_hash IS NOT NULL FOR UPDATE""", (body.email,)).fetchone()
        if not user:
            return
        invalidate(conn, user["id"])
        token = secrets.token_urlsafe(32)
        conn.execute("""INSERT INTO auth_tokens(user_id,token_hash,token_type,expires_at)
                        VALUES(%s,%s,'reset',now()+make_interval(secs=>%s))""",
                     (user["id"], digest(token), sec.RESET_TTL))
        log_event(request, "reset_requested", user["id"], conn)
    bg.add_task(mail.send, request, user["id"], user["email"], "reset", token, sec.RESET_TTL)


def replace_password(conn, request, user, hashed):
    conn.execute("UPDATE users SET password_hash=%s,updated_at=now() WHERE id=%s", (hashed,user["id"]))
    invalidate(conn, user["id"])
    revoke_all(conn, user["id"])
    log_event(request, "password_changed", user["id"], conn)


@router.post("/auth/reset-password", status_code=204)
def reset_password(body: Reset, request: Request, bg: BackgroundTasks):
    throttle(request, "reset")
    with pool.connection() as conn, conn.transaction():
        user = consume_reset(conn, body)
        replace_password(conn, request, user, new_hash(body.password))
    bg.add_task(mail.send, request, user["id"], user["email"], "password_changed")


def mfa_step(row, otp):
    if not requires_mfa(row):
        return None
    secret = sec.MFA_KEYS.get(row["id"])
    if not secret:
        fail(403, "FORBIDDEN", "Privileged accounts require a configured authenticator.")
    if not otp:
        fail(403, "MFA_REQUIRED", "Enter your authenticator code.")
    step = int(time.time()) // 30
    totp = pyotp.TOTP(secret)
    for counter in (step, step - 1):
        if counter > (row["last_mfa_step"] or 0) and totp.verify(otp, for_time=counter * 30):
            return counter
    fail(401, "INVALID_CREDENTIALS", "Invalid sign-in details.")


def device(request):
    agent = request.headers.get("user-agent", "").lower()
    return next((name for name in ("iPhone","iPad","Android","Windows","Macintosh","Linux")
                 if name.lower() in agent), "Browser" if browser(request) else "App")


def clear_cookie(response):
    response.delete_cookie(sec.COOKIE, path="/api", secure=sec.PROD, httponly=True, samesite="lax")


@router.post("/sessions", response_model=Session)
def sign_in(body: SignIn, request: Request, response: Response, bg: BackgroundTasks):
    throttle(request, "login", 60)
    column = "email" if "@" in body.identifier else "username"
    row = one(f"SELECT * FROM users WHERE lower({column})=lower(%s)", body.identifier)
    key = row["id"] if row else "unknown:" + body.identifier
    if limited("login", key, 10, 900):
        log_event(request, "login_limited", row and row["id"])
        fail(429, "RATE_LIMITED", "Too many attempts. Please try again later.")
    if not matches(row, body.password):
        log_event(request, "login_failed", row and row["id"])
        fail(401, "INVALID_CREDENTIALS", "Incorrect email, username or password.")
    with pool.connection() as conn, conn.transaction():
        # Serialize against password resets and mailbox changes after Argon2 verification.
        user = conn.execute("""SELECT * FROM users WHERE id=%s AND password_hash=%s AND email=%s
                               AND username=%s FOR UPDATE""", (row["id"], row["password_hash"], row["email"], row["username"])).fetchone()
        if not user:
            fail(401, "INVALID_CREDENTIALS", "Sign in again.")
        if user["account_status"] != "active":
            fail(403, "ACCOUNT_DISABLED", "Your account is unavailable.")
        if len(body.password.get_secret_value()) < 8:
            fail(403, "PASSWORD_RESET_REQUIRED", "Reset your password to meet the new 8-character minimum.")
        token = start_session(conn, user, request, mfa_step(user, body.otp))
        conn.execute("DELETE FROM auth_rate_limits WHERE key_hash=%s", (sec.mac("login:" + key.casefold()),))
    if row["last_login_at"]:
        bg.add_task(mail.send, request, row["id"], row["email"], "new_session")
    return session_result(user, token, request, response)


@router.get("/sessions/current", response_model=PrivateProfile)
def restore_session(user=Depends(current_user)):
    return profile(user)


@router.delete("/sessions/current", status_code=204)
def sign_out(request: Request, response: Response):
    row = one("UPDATE sessions SET revoked_at=now() WHERE token_hash=%s AND revoked_at IS NULL RETURNING user_id",
              session_hash(request))
    if row:
        log_event(request, "logout", row["user_id"])
    clear_cookie(response)


@router.get("/auth/sessions")
def devices(user=Depends(current_user)):
    return {"items": q("""SELECT id,device_information AS device,created_at AS "createdAt",
                          last_activity_at AS "lastActivityAt",expires_at AS "expiresAt",id=%s AS current
                          FROM sessions WHERE user_id=%s AND revoked_at IS NULL AND expires_at>now()
                          AND last_activity_at>now()-make_interval(secs=>%s) ORDER BY last_activity_at DESC""",
                       user["session_id"],user["id"],sec.IDLE)}


@router.delete("/auth/sessions/{id}", status_code=204)
def revoke(id: UUID, request: Request, response: Response, user=Depends(current_user)):
    if not one("UPDATE sessions SET revoked_at=now() WHERE user_id=%s AND id=%s AND revoked_at IS NULL RETURNING id",
               user["id"], id):
        fail(404, "FORBIDDEN", "Session unavailable.")
    if id == user["session_id"]:
        clear_cookie(response)
    log_event(request, "session_revoked", user["id"])


@router.post("/auth/logout-all", status_code=204)
def sign_out_all(request: Request, response: Response, user=Depends(current_user)):
    with pool.connection() as conn, conn.transaction():
        revoke_all(conn, user["id"])
        log_event(request, "logout_all", user["id"], conn)
    clear_cookie(response)
