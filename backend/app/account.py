"""Private account mutations. Sensitive requests must prove the password again."""
from contextlib import contextmanager

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from psycopg.errors import UniqueViolation
from pydantic import AnyHttpUrl, Field, field_validator

from app import auth, mail
from app.db import one, pool
from app.security import fail, log_event, throttle

router = APIRouter(prefix="/api/account", tags=["Account management"])


class Edit(auth.Reauth):
    username: auth.Username | None = None
    name: auth.Name | None = None
    avatarUrl: AnyHttpUrl | None = Field(default=None, max_length=2048)

    @field_validator("avatarUrl")
    @classmethod
    def avatar(cls, url):
        if url and (url.scheme != "https" or url.username or url.password or url.fragment):
            raise ValueError("Provide an HTTPS image URL without credentials.")
        return url


class ChangePassword(auth.Reauth):
    password: auth.Password


class ChangeEmail(auth.Reauth, auth.EmailInput):
    pass


@contextmanager
def authenticated(request, user, body):
    throttle(request, "reauth", account=user["id"])
    credentials = one("SELECT password_hash FROM users WHERE id=%s", user["id"])
    if not auth.matches(credentials, body.currentPassword):
        log_event(request, "reauth_failed", user["id"])
        fail(403, "INVALID_CREDENTIALS", "Check your current password.")
    with pool.connection() as conn, conn.transaction():
        row = conn.execute("""SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id
                              WHERE u.id=%s AND s.id=%s AND s.revoked_at IS NULL AND s.expires_at>now()
                              AND u.account_status='active' AND u.password_hash=%s FOR UPDATE OF u,s""",
                           (user["id"], user["session_id"], credentials["password_hash"])).fetchone()
        if not row:
            fail(401, "SESSION_EXPIRED", "Please sign in again.")
        yield conn, row


@router.patch("/profile", response_model=auth.PrivateProfile)
def edit_profile(body: Edit, request: Request, user=Depends(auth.current_user)):
    with authenticated(request, user, body) as (conn, row):
        avatar = row["avatar_url"]
        if "avatarUrl" in body.model_fields_set:
            avatar = str(body.avatarUrl) if body.avatarUrl else None
        try:
            updated = conn.execute("""UPDATE users SET username=%s,name=%s,avatar_url=%s,updated_at=now()
                                      WHERE id=%s RETURNING *""",
                                   (body.username or row["username"], body.name or row["name"], avatar, row["id"])).fetchone()
        except UniqueViolation:
            fail(409, "INVALID_INPUT", "That username is unavailable.")
        log_event(request, "profile_updated", row["id"], conn)
    return auth.profile(updated)


@router.post("/change-password", status_code=204)
def change_password(body: ChangePassword, request: Request, response: Response, bg: BackgroundTasks,
                    user=Depends(auth.current_user)):
    with authenticated(request, user, body) as (conn, row):
        auth.replace_password(conn, request, row, auth.new_hash(body.password))
    auth.clear_cookie(response)
    bg.add_task(mail.send, request, row["id"], row["email"], "password_changed")


@router.post("/change-email", status_code=204)
def change_email(body: ChangeEmail, request: Request, response: Response, bg: BackgroundTasks,
                 user=Depends(auth.current_user)):
    throttle(request, "email_change", account=user["id"], account_limit=3)
    with authenticated(request, user, body) as (conn, row):
        if row["email"].lower() == body.email:
            fail(422, "INVALID_INPUT", "Enter a different address.")
        try:
            conn.execute("UPDATE users SET email=%s,updated_at=now() WHERE id=%s", (body.email, row["id"]))
        except UniqueViolation:
            fail(409, "INVALID_INPUT", "That email address is unavailable.")
        auth.invalidate(conn, row["id"])
        auth.revoke_all(conn, row["id"])
        log_event(request, "email_changed", row["id"], conn)
    auth.clear_cookie(response)
    bg.add_task(mail.send, request, row["id"], row["email"], "email_changed")


@router.post("/export")
def export_data(body: auth.Reauth, request: Request, user=Depends(auth.current_user)):
    throttle(request, "export", account=user["id"], account_limit=3)
    with authenticated(request, user, body) as (conn, row):
        uid = (row["id"],)
        log_event(request, "account_export", row["id"], conn)
        data = {
            "lastLoginAt": row["last_login_at"], "onboardingCompletedAt": row["onboarding_completed_at"],
            "updatedAt": row["updated_at"],
            "videos": conn.execute("""SELECT id,status,reject_reason,uploaded_at,captured_at,duration_s,lat,lng,
                                      mission_id,festival_name,tags FROM videos WHERE user_id=%s""", uid).fetchall(),
            "clips": conn.execute("""SELECT id,song_play_id,status,created_at,duration_s,source_count,festival_name
                                     FROM clips WHERE user_id=%s""", uid).fetchall(),
            "claims": conn.execute("""SELECT challenge_id,status,accepted_at,points,post_url,views,view_points
                                      FROM claims WHERE user_id=%s""", uid).fetchall(),
            "requests": conn.execute("SELECT kind,requested_at,resolved_at FROM rights_requests WHERE user_id=%s", uid).fetchall(),
            "events": conn.execute("SELECT event_type,occurred_at FROM security_events WHERE user_id=%s", uid).fetchall(),
        }
    return {**data, "profile": auth.profile(row), "agreements": auth.history(user)["items"],
            "sessions": auth.devices(user)["items"]}


@router.delete("", status_code=204)
def delete_account(body: auth.Reauth, request: Request, response: Response, bg: BackgroundTasks,
                   user=Depends(auth.current_user)):
    with authenticated(request, user, body) as (conn, row):
        uid = row["id"]
        auth.invalidate(conn, uid)
        auth.revoke_all(conn, uid)
        conn.execute("""UPDATE users SET account_status='deleted',deleted_at=now(),updated_at=now(),
                        username='deleted_' || left(replace(gen_random_uuid()::text,'-',''),24),
                        email=NULL,password_hash=NULL,name=NULL,birthday=NULL,avatar_url=NULL,
                        tiktok_username=NULL,tiktok_account_id=NULL,zernio_profile_id=NULL WHERE id=%s""", (uid,))
        # Excluded from the shared library immediately. Keep evidence and other creators' renders
        # intact until a reviewer resolves retention and third-party rights.
        conn.execute("INSERT INTO rights_requests(user_id,kind) VALUES(%s,'erasure') ON CONFLICT DO NOTHING", (uid,))
        log_event(request, "account_deleted", uid, conn)
    auth.clear_cookie(response)
    bg.add_task(mail.send, request, uid, row["email"], "deleted")
