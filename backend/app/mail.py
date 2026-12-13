"""Transactional messages. Only local development can write a private mail spool."""
import logging
import os
import secrets
import smtplib
import ssl
from email.message import EmailMessage
from html import escape
from pathlib import Path

from app.security import FRONTEND, PROD, log_event, setting

MODE = os.getenv("MAIL_MODE", "smtp" if PROD else "directory")
if MODE not in ("smtp", "directory") or (PROD and MODE != "smtp"):
    raise RuntimeError("Production requires SMTP delivery.")
FROM = setting("EMAIL_FROM", "Crowdly <local@crowdly.test>")
if MODE == "smtp":
    HOST = setting("SMTP_HOST")
    PORT = int(os.getenv("SMTP_PORT", "587"))
    USER = setting("SMTP_USER", "") if PROD else os.getenv("SMTP_USER")
    PASSWORD = setting("SMTP_PASSWORD") if USER else None
else:
    DIRECTORY = Path(os.getenv("MAIL_DIR", ".mail")).resolve()
    DIRECTORY.mkdir(parents=True, mode=0o700, exist_ok=True)
    if DIRECTORY.stat().st_mode & 0o077:
        raise RuntimeError("The development mail directory must be private (0700).")

MESSAGES = {
    "reset": ("Reset your password", "Use the button below to choose a new password. No change has been made yet."),
    "welcome": ("Welcome to Crowdly", "Your account is ready. Explore the festival and share your moments."),
    "password_changed": ("Password changed", "Your password changed and all devices were signed out."),
    "email_changed": ("Email address changed", "Your sign-in email has changed. All devices were signed out."),
    "deleted": ("Account closed", "Your account is closed. Your personal data and contributions are queued for erasure review."),
    "new_session": ("New sign-in", "A new session was opened on your Crowdly account."),
}


def message(recipient, kind, token=None, ttl=None):
    title, copy = MESSAGES[kind]
    link = f"{FRONTEND}/profile#{kind}={token}" if token else f"{FRONTEND}/profile"
    label = title if token else "Open Crowdly"
    if token:
        copy += f" This one-time link expires in {ttl // 60} minutes."
    help_text = "If you did not request this, do not follow the link. Contact Crowdly support immediately."
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = FROM, recipient, f"Crowdly · {title}"
    msg.set_content(f"{copy}\n\n{link}\n\n{help_text}")
    msg.add_alternative(f"""<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
    <body style="background:#0a0a0a;color:#f7f7f7;font:16px/1.6 Arial,sans-serif;padding:20px">
    <main style="background:#151515;max-width:500px;margin:auto;border-radius:20px;padding:24px">
    <b style="font-size:27px">crowdly<span style="color:#c6ff38">.</span></b>
    <h1 style="font-size:24px">{title}</h1><p>{copy}</p>
    <a style="display:inline-block;background:#c6ff38;color:#0a0a0a;border-radius:40px;padding:13px 22px;text-decoration:none;font-weight:bold"
       href="{escape(link, quote=True)}">{label}</a><p style="color:#bbb;font-size:14px">{help_text}</p>
    </main></body></html>""", subtype="html")
    return msg


def deliver(msg):
    if MODE == "directory":
        path = DIRECTORY / (secrets.token_hex(16) + ".eml")
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as target:
            target.write(msg.as_bytes())
        return
    context = ssl.create_default_context()
    smtp = smtplib.SMTP_SSL(HOST, PORT, context=context, timeout=10) if PORT == 465 else smtplib.SMTP(HOST, PORT, timeout=10)
    with smtp:
        if PORT != 465:
            smtp.starttls(context=context)
        if USER:
            smtp.login(USER, PASSWORD)
        smtp.send_message(msg)


def send(request, user_id, recipient, kind, token=None, ttl=None):
    try:
        deliver(message(recipient, kind, token, ttl))
    except Exception:
        # SMTP exceptions can contain message bodies, addresses and server responses.
        logging.getLogger("crowdly.mail").error("Delivery failed (%s), request %s", kind, request.state.request_id)
        log_event(request, kind + "_mail_failed", user_id)
        return False
    return True
