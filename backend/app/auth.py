"""Profile registration, password verification and opaque sessions."""
import hashlib
import os
import secrets
from datetime import date
from typing import Annotated, Literal

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field, SecretStr, StrictBool, StringConstraints, field_validator

from app.db import one, pool, q

router = APIRouter(prefix="/api")
passwords = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1)
dummy_hash = passwords.hash(secrets.token_urlsafe())
cookie = "crowdly_session"
session_seconds = 30 * 24 * 3600
CONTENT_VERSION = "1.0"


class Acceptance(BaseModel):
    accepted: StrictBool
    version: str

    @field_validator("accepted")
    @classmethod
    def affirmative(cls, value):
        if not value:
            raise ValueError("The Content Usage Agreement is required.")
        return value

    @field_validator("version")
    @classmethod
    def current_version(cls, value):
        if value != CONTENT_VERSION:
            raise ValueError("Update Crowdly to review the current agreement.")
        return value


class RightsRequest(BaseModel):
    kind: Literal["access", "correction", "erasure", "restriction", "content"]


class SignUp(BaseModel):
    agreement: Acceptance
    email: EmailStr
    username: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32, pattern=r"^[\w.\-]+$")]
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    birthday: date
    password: SecretStr = Field(min_length=8, max_length=128)

    @field_validator("birthday", mode="before")
    @classmethod
    def valid_birthday(cls, value):
        if not isinstance(value, str) or len(value) != 10 or value[4] != "-" or value[7] != "-":
            raise ValueError("Use YYYY-MM-DD for your birthday.")
        if date.fromisoformat(value) > date.today():
            raise ValueError("Your birthday cannot be in the future.")
        return value


class SignIn(BaseModel):
    identifier: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=254)]
    password: SecretStr = Field(min_length=1, max_length=128)


def profile(row):
    agreement = one("""SELECT version, accepted, accepted_at AS "acceptedAt" FROM content_agreements
                       WHERE user_id = %s ORDER BY accepted_at DESC LIMIT 1""", row["id"])
    return {"id": row["id"], "username": row["username"], "createdAt": row["created_at"],
            "email": row["email"], "name": row["name"], "birthday": row["birthday"], "agreement": agreement}


def web(request):
    return request.headers.get("X-Crowdly-Client") == "web"


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def session_hash(request):
    if web(request):
        token = request.cookies.get(cookie, "")
    else:
        scheme, _, token = request.headers.get("Authorization", "").partition(" ")
        if scheme.lower() != "bearer":
            return None
    return digest(token) if token else None


def current_user(request: Request):
    user = one("""SELECT u.id, u.username, u.created_at, u.email, u.name, u.birthday
                  FROM sessions s JOIN users u ON u.id = s.user_id
                  WHERE s.token_hash = %s AND s.expires_at > now()""", session_hash(request))
    if not user:
        raise HTTPException(401, "Please sign in again.")
    return user


def content_user(user=Depends(current_user)):
    if not one("SELECT 1 FROM content_agreements WHERE user_id = %s AND version = %s AND accepted",
               user["id"], CONTENT_VERSION):
        raise HTTPException(403, "Accept the current Content Usage Agreement in Profile settings to continue.")
    return user


def record_acceptance(conn, user, agreement):
    conn.execute("""INSERT INTO content_agreements (user_id, version, accepted) VALUES (%s, %s, %s)
                    ON CONFLICT (user_id, version) DO NOTHING""", (user["id"], agreement.version, agreement.accepted))


@router.post("/sessions/current/agreement")
def accept_agreement(body: Acceptance, response: Response, user=Depends(current_user)):
    with pool.connection() as conn:
        record_acceptance(conn, user, body)
    response.headers["Cache-Control"] = "no-store"
    return profile(user)


@router.post("/rights-requests", status_code=204)
def request_review(body: RightsRequest, user=Depends(current_user)):
    q("INSERT INTO rights_requests (user_id, kind) VALUES (%s, %s) ON CONFLICT DO NOTHING", user["id"], body.kind)


def start_session(user, request, response):
    token = secrets.token_urlsafe(32)
    q("DELETE FROM sessions WHERE expires_at <= now()")
    q("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (%s, %s, now() + %s * interval '1 second')",
      digest(token), user["id"], session_seconds)
    response.headers["Cache-Control"] = "no-store"
    if web(request):
        secure = request.url.scheme == "https" or os.getenv("PUBLIC_API_URL", "").startswith("https://")
        response.set_cookie(cookie, token, max_age=session_seconds, path="/api", httponly=True, secure=secure, samesite="lax")
        token = None
    return {"profile": profile(user), "token": token}


@router.post("/users", status_code=201)
def sign_up(body: SignUp, request: Request, response: Response):
    password_hash = passwords.hash(body.password.get_secret_value())
    with pool.connection() as conn, conn.transaction():
        user = conn.execute("""INSERT INTO users (username, email, name, birthday, password_hash)
                             SELECT %s, %s, %s, %s, %s
                             WHERE NOT EXISTS (SELECT 1 FROM users WHERE lower(username) = lower(%s))
                             ON CONFLICT DO NOTHING RETURNING *""",
                            (body.username, body.email, body.name, body.birthday, password_hash, body.username)).fetchone()
        if not user:
            raise HTTPException(409, "That username or email is already in use.")
        record_acceptance(conn, user, body.agreement)
    return start_session(user, request, response)


@router.post("/sessions")
def sign_in(body: SignIn, request: Request, response: Response):
    user = one("""SELECT * FROM users WHERE password_hash IS NOT NULL
                  AND (lower(username) = lower(%s) OR lower(email) = lower(%s))""",
               body.identifier, body.identifier)
    try:
        passwords.verify(user["password_hash"] if user else dummy_hash, body.password.get_secret_value())
    except VerifyMismatchError:
        raise HTTPException(401, "Incorrect email, username or password.") from None
    if not user:
        raise HTTPException(401, "Incorrect email, username or password.")
    return start_session(user, request, response)


@router.get("/sessions/current")
def restore_session(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return profile(current_user(request))


@router.delete("/sessions/current", status_code=204)
def sign_out(request: Request, response: Response):
    q("DELETE FROM sessions WHERE token_hash = %s", session_hash(request))
    if web(request):
        response.delete_cookie(cookie, path="/api")
