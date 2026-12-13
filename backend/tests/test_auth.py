"""Run with python -m unittest discover -s tests against a local, migrated crowdly_test_* DB."""
import hashlib
import json
import os
import re
import secrets
import subprocess
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from email import policy
from email.parser import BytesParser
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit
from urllib.error import HTTPError
from urllib.request import urlopen

import pyotp
from fastapi import HTTPException
from fastapi.testclient import TestClient

db = urlsplit(os.getenv("DATABASE_URL", ""))
if not (os.getenv("CROWDLY_ENV") == "development" and os.getenv("MAIL_MODE") == "directory"
        and db.hostname in {"localhost", "127.0.0.1"} and db.path.startswith("/crowdly_test_")
        and not db.query and os.getenv("S3_BUCKET", "").startswith("crowdly-auth-test")
        and urlsplit(os.getenv("S3_ENDPOINT", "")).hostname in {"localhost", "127.0.0.1"}):
    raise unittest.SkipTest("Requires an isolated loopback test deployment. See README.")

from app import auth, mail, security as sec
from app.db import one
from app.festival import FESTIVAL, SONG_PLAYS
from app.main import app

WEB = {"X-Crowdly-Client": "web", "Origin": sec.FRONTEND}


def mailbox(email):
    for path in mail.DIRECTORY.glob("*.eml"):
        msg = BytesParser(policy=policy.default).parsebytes(path.read_bytes())
        if msg["To"] == email:
            yield msg.get_body(preferencelist=("plain",)).get_content()


def link(email, kind):
    for text in mailbox(email):
        match = re.search(fr"{re.escape(sec.FRONTEND)}/profile#{kind}=([\w-]{{43}})", text)
        if match:
            return match[1]
    raise AssertionError("Expected an email in the private development capture")


def signup():
    name = "test_" + secrets.token_hex(7)
    return dict(username=name, email=name + "@example.com", name="Test User", birthday="2001-01-01",
                password=secrets.token_urlsafe(55), agreement=dict(accepted=True, version=auth.current_document()["version"]))


class Accounts(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        key = patch.object(sec, "SECRET", secrets.token_bytes(40))
        key.start()
        self.addCleanup(key.stop)

    def call(self, method, path, status, data=None, headers=None, **kw):
        result = self.client.request(method, "/api" + path, json=data, headers=headers, **kw)
        self.assertEqual(result.status_code, status, f"{method} {path} returned {result.status_code}")
        if status != 204:
            body = result.json()
            if status >= 400:
                self.assertIn("code", body)
                self.assertIn("error", body)
            return body

    def post(self, path, data, status=204, headers=None):
        return self.call("POST", path, status, data, headers)

    def register(self):
        body = signup()
        session = self.post("/users", body, 201)
        headers = {"Authorization": "Bearer " + session["token"]}
        self.assertEqual(self.call("GET", "/sessions/current", 200, headers=headers), session["profile"])
        self.call("DELETE", "/sessions/current", 204, headers=headers)
        return body

    def login(self, body, status=200, headers=None):
        return self.post("/sessions", {"identifier": body["username"], "password": body["password"]}, status, headers)

    def session(self, body):
        result = self.login(body)
        self.assertTrue(result["token"])
        return {"Authorization": "Bearer " + result["token"]}

    def test_registration_rejects_bad_input_without_leaking_passwords(self):
        body = signup()
        for change in ({"role": "admin"}, {"emailVerifiedAt": "now"}, {"username": "bad name"},
                       {"password": secrets.token_hex(7)}, {"password": secrets.token_hex(130)},
                       {"password": "password123456789"}, {"password": "12345678901234567890"}):
            result = self.post("/users", {**body, **change, "email": signup()["email"]}, 422)
            self.assertNotIn(change.get("password", body["password"]), json.dumps(result))
        self.assertFalse(one("SELECT id FROM users WHERE username=%s", body["username"]))

    def test_consent_validation_and_version_change(self):
        body = signup()
        agreement = body.pop("agreement")
        for change in ({}, {"agreement": {**agreement, "accepted": 1}}, {"agreement": {**agreement, "accepted": False}}):
            self.assertEqual(self.post("/users", {**body, **change}, 422)["code"], "AGREEMENT_REQUIRED")
        self.assertEqual(self.post("/users", {**body, "agreement": {**agreement, "version": "old"}}, 422)["code"],
                         "AGREEMENT_VERSION_OUTDATED")
        account = self.register()
        headers = self.session(account)
        for _ in range(2):
            self.post("/sessions/current/agreement", agreement, 200, headers)
        with patch.object(auth, "current_document", return_value={"version": "next"}):
            self.assertEqual(self.post("/sessions/current/agreement", agreement, 422, headers)["code"],
                             "AGREEMENT_VERSION_OUTDATED")
        entries = self.call("GET", "/account/agreements", 200, headers=headers)["items"]
        self.assertEqual(len(entries), 1)
        self.assertTrue(entries[0]["acceptedAt"])
        self.assertEqual(entries[0]["documentHash"], hashlib.sha256(entries[0]["document"].encode()).hexdigest())

    def test_unique_identifiers_and_generic_errors(self):
        body = self.register()
        self.post("/users", {**signup(), "username": body["username"].upper()}, 409)
        self.post("/users", {**signup(), "email": body["email"].upper()}, 409)
        self.assertEqual(len(list(mailbox(body["email"]))), 1)
        for name in (body["username"].upper(), body["email"].upper()):
            session = self.login({**body, "username": name})
            self.assertEqual(session["profile"]["role"], "user")
            self.assertNotIn("password", json.dumps(session["profile"]))
        self.assertEqual(self.login(signup(), 401), self.login({**body, "password": secrets.token_urlsafe()}, 401))
        self.call("GET", "/sessions/current", 401, headers={"X-User-Id": session["profile"]["id"]})

    def test_registration_signs_in_immediately_without_a_challenge(self):
        body = signup()
        result = self.post("/users", body, 201, WEB)
        self.assertIsNone(result["token"])
        profile = self.call("GET", "/sessions/current", 200, headers=WEB)
        self.assertEqual(result["profile"], profile)
        self.assertNotIn("emailVerifiedAt", profile)
        self.assertFalse(one("SELECT 1 FROM auth_tokens WHERE user_id=%s", profile["id"]))
        self.assertTrue(all("/profile#" not in msg for msg in mailbox(body["email"])))
        for path in ("/auth/resend-verification", "/auth/verify-email", "/account/verify-email-change"):
            self.post(path, {}, 404, WEB)
        self.call("GET", "/replay", 200, headers=WEB)

    def test_existing_account_without_agreement(self):
        # Model the pre-0005 state in this fixture only. Every protected operation runs unpatched.
        with patch.object(auth, "record_acceptance"):
            body = self.register()
        headers = self.session(body)
        self.assertIsNone(self.call("GET", "/sessions/current", 200, headers=headers)["agreement"])
        self.assertEqual(self.post("/clips", {"songPlayId": "unknown"}, 403, headers)["code"], "AGREEMENT_REQUIRED")
        denied = self.client.post("/api/videos", headers=headers, files={"file": ("sample.mp4", b"sample", "video/mp4")})
        self.assertEqual(denied.json()["code"], "AGREEMENT_REQUIRED")
        self.post("/sessions/current/agreement", body["agreement"], 200, headers)
        self.post("/clips", {"songPlayId": "unknown"}, 404, headers)

    def test_email_change_requires_password_and_invalidates_old_reset_links(self):
        body = self.register()
        headers = self.session(body)
        other = self.register()
        change = {"currentPassword": body["password"], "email": signup()["email"]}
        self.post("/account/change-email", {**change, "currentPassword": secrets.token_hex()}, 403, headers)
        self.post("/account/change-email", {**change, "email": other["email"].upper()}, 409, headers)
        self.post("/auth/forgot-password", {"email": body["email"]})
        self.post("/account/change-email", change, headers=headers)
        self.call("GET", "/sessions/current", 401, headers=headers)
        self.post("/auth/reset-password", {"token": link(body["email"], "reset"), "password": secrets.token_urlsafe()}, 400)
        self.assertTrue(any("sign-in email has changed" in msg for msg in mailbox(body["email"])))
        self.login({**body, "username": body["email"]}, 401)
        self.login({**body, "username": change["email"]})

    def test_secure_cookie_and_https_in_production_mode(self):
        body = self.register()
        with patch.object(sec, "PROD", True), TestClient(app, base_url="https://testserver") as client:
            self.call("GET", "/sessions/current", 403, headers=WEB)
            response = client.post("/api/sessions", headers=WEB, json={"identifier": body["email"], "password": body["password"]})
            self.assertEqual(response.status_code, 200)
            self.assertIsNone(response.json()["token"])
            cookie = response.headers["set-cookie"].lower()
            for flag in ("secure", "httponly", "samesite=lax", "max-age=", "path=/api"):
                self.assertIn(flag, cookie)
            self.assertNotIn("domain=", cookie)
            self.assertIn("strict-transport-security", response.headers)

    def test_expired_tokens_and_sessions(self):
        body = self.register()
        with patch.object(sec, "RESET_TTL", 1), patch.object(sec, "SESSION_AGE", 1):
            self.post("/auth/forgot-password", {"email": body["email"]})
            headers = self.session(body)
        idle = self.session(body)
        time.sleep(1.05)
        data = {"token": link(body["email"], "reset"), "password": secrets.token_urlsafe()}
        self.assertEqual(self.post("/auth/reset-password", data, 400)["code"], "TOKEN_EXPIRED")
        self.call("GET", "/sessions/current", 401, headers=headers)
        with patch.object(sec, "IDLE", 1):
            self.call("GET", "/sessions/current", 401, headers=idle)

    def test_web_cookie_refresh_rotation_csrf_and_logout(self):
        body = self.register()
        self.assertIsNone(self.login(body, headers=WEB)["token"])
        cookie = self.client.cookies[sec.COOKIE]
        profile = self.call("GET", "/sessions/current", 200, headers=WEB)
        self.assertEqual(profile, self.call("GET", "/sessions/current", 200, headers=WEB))
        self.call("DELETE", "/sessions/current", 403, headers={**WEB, "Origin": "https://untrusted.invalid"})
        self.call("DELETE", "/sessions/current", 403, headers={"Origin": sec.FRONTEND})
        self.login(body, headers=WEB)
        self.assertNotEqual(cookie, self.client.cookies[sec.COOKIE])
        self.call("GET", "/sessions/current", 401, headers={"Authorization": "Bearer " + cookie})
        self.call("DELETE", "/sessions/current", 204, headers=WEB)
        self.call("GET", "/sessions/current", 401, headers=WEB)

    def test_sessions_cannot_revoke_other_accounts(self):
        body = self.register()
        first, second, other = self.session(body), self.session(body), self.session(self.register())
        devices = self.call("GET", "/auth/sessions", 200, headers=first)["items"]
        self.assertEqual(len(devices), 2)
        self.assertNotIn("token", json.dumps(devices))
        path = "/auth/sessions/" + next(s["id"] for s in devices if not s["current"])
        self.call("DELETE", path, 404, headers=other)
        self.call("DELETE", path, 204, headers=first)
        self.call("GET", "/sessions/current", 401, headers=second)
        third = self.session(body)
        self.post("/auth/logout-all", {}, headers=first)
        for session in (first, third):
            self.call("GET", "/sessions/current", 401, headers=session)
        self.call("GET", "/sessions/current", 200, headers=other)

    def test_reset_atomic_recovery_revokes_all(self):
        body = self.register()
        sessions = [self.session(body), self.session(body)]
        for email in (body["email"], signup()["email"], body["email"]):
            self.post("/auth/forgot-password", {"email": email})
        token = link(body["email"], "reset")
        data = {"token": token, "password": secrets.token_urlsafe()}
        self.post("/auth/reset-password", {**data, "password": "short"}, 422)
        with ThreadPoolExecutor(2) as workers:
            statuses = list(workers.map(lambda _: self.client.post("/api/auth/reset-password", json=data).status_code, range(2)))
        self.assertEqual(sorted(statuses), [204, 400])
        for headers in sessions:
            self.call("GET", "/sessions/current", 401, headers=headers)
        self.login(body, 401)
        self.login({**body, "password": data["password"]})

    def test_rate_limits_share_username_and_email(self):
        body = self.register()
        for n in range(10):
            name = body["username"] if n % 2 else body["email"].upper()
            self.login({"username": name, "password": secrets.token_urlsafe()}, 401)
        self.assertEqual(self.login(body, 429)["code"], "RATE_LIMITED")

    def test_private_resources_and_privileges(self):
        user = self.register()
        headers = self.session(user)
        other = self.session(self.register())
        uid = self.call("GET", "/sessions/current", 200, headers=headers)["id"]
        for path in ("/videos", "/dashboard", "/vision-settings", "/users/" + uid + "/videos", "/users/" + uid + "/clips"):
            self.call("GET", path, 401)
            self.call("GET", path, 403, headers=other)
        self.call("PATCH", "/account/profile", 422, {"currentPassword": user["password"], "role": "admin"}, headers)
        self.call("GET", "/performances", 401)
        self.call("GET", "/replay", 401)
        self.call("GET", "/song-plays/unknown/multicam", 401)
        self.assertEqual(self.client.get("/media/songs/not-a-song.mp3").status_code, 403)
        # Real local S3 upload and signed owner URL. No festival recordings are used.
        with patch("app.main.process_video", side_effect=lambda _, path: os.unlink(path)):
            result = self.client.post("/api/videos", headers=headers, files={"file": ("sample.mp4", b"private-test", "video/mp4")})
        self.assertEqual(result.status_code, 202)
        video = result.json()
        self.assertIn("Signature", video["url"])
        self.assertIn(urlsplit(video["url"]).hostname, ("127.0.0.1", "localhost"))
        with urlopen(video["url"], timeout=4) as media:
            self.assertEqual(media.read(), b"private-test")
        with self.assertRaises(HTTPError) as denied:
            urlopen(video["url"].split("?")[0], timeout=4)
        self.assertIn(denied.exception.code, (401, 403))
        path = "/videos/" + video["id"]
        self.call("GET", path, 401)
        self.call("GET", path, 404, headers=other)
        self.call("DELETE", path, 404, headers=other)
        self.call("PATCH", path, 403, {"status": "accepted"}, other)
        self.call("GET", path, 200, headers=headers)

    def test_collaborative_preview_and_private_render(self):
        creator = self.register()
        owner, viewer = self.session(creator), self.session(self.register())
        song_id, song = next(iter(SONG_PLAYS.items()))
        bounds = FESTIVAL["bounds"]
        meta = {"lat": (bounds["north"] + bounds["south"]) / 2 + secrets.randbelow(1000000) * 1e-10, "lng": (bounds["east"] + bounds["west"]) / 2,
                "capturedAt": song["startsAtDt"], "durationS": 3}
        segments = [{"songPlayId": song_id, "songStartS": 0, "videoStartS": 0, "durationS": 3}]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "pattern.mp4"
            subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=160x90:rate=30",
                            "-f", "lavfi", "-i", "sine=frequency=440", "-t", "3", "-c:v", "libx264", "-c:a", "aac", path],
                           check=True)
            # Fixture metadata, classifier and alignment only. Exercise the real preview, render and S3 delivery.
            with (patch("app.pipeline.run.read_metadata", return_value=meta),
                  patch("app.pipeline.run.is_festival_footage", return_value=(True, None, [])),
                  patch("app.pipeline.run.sync_segments", return_value=segments)):
                upload = self.client.post("/api/videos", headers=owner, files={"file": (path.name, path.read_bytes(), "video/mp4")})
            self.assertEqual(upload.status_code, 202)
            vid = upload.json()["id"]
            original = self.call("GET", "/videos/" + vid, 200, headers=owner)
            self.assertEqual(original["status"], "accepted")
            self.assertIsNotNone(original["capturedAt"])
            public = self.call("GET", "/videos/" + vid, 200, headers=viewer)
            self.assertIsNone(public["capturedAt"])
            self.assertIn("/previews/", public["url"])
            def replay():
                items = self.call("GET", "/replay", 200, headers=viewer)["items"]
                return {v["videoId"]: v for item in items for v in item["videos"]}

            shared = replay()[vid]
            self.assertIsNone(shared["capturedAt"])
            self.assertIn("/previews/", shared["url"])
            cameras = self.call("GET", f"/song-plays/{song_id}/multicam", 200, headers=viewer)["cameras"]
            self.assertIn(vid, {cam["videoId"] for cam in cameras})
            edit = {"songPlayId": song_id, "edit": {"watermark": False, "aspectRatio": "original",
                    "shots": [{"videoId": vid, "songStartS": 0, "durationS": 1}]}}
            with patch.dict(song, audioPath=path):
                clip = self.post("/clips", edit, 202, viewer)
            clip_path = "/clips/" + clip["id"]
            self.call("GET", clip_path, 404, headers=owner)
            self.call("DELETE", clip_path, 404, headers=owner)
            result = self.call("GET", clip_path, 200, headers=viewer)
            self.assertEqual(result["status"], "ready")
            with urlopen(result["url"], timeout=4) as media:
                self.assertIn(b"ftyp", media.read(32))
            self.call("DELETE", "/account", 204, {"currentPassword": creator["password"]}, owner)
            self.call("GET", "/videos/" + vid, 404, headers=viewer)
            self.assertNotIn(vid, replay())
            self.post("/clips", edit, 422, viewer)
            self.call("GET", clip_path, 200, headers=viewer)
            self.call("DELETE", clip_path, 204, headers=viewer)

    def test_email_password_and_account_deletion(self):
        body = self.register()
        headers = self.session(body)
        new_email = signup()["email"]
        secret = {"currentPassword": body["password"]}
        for method, path in (("POST", "/account/export"), ("DELETE", "/account"), ("PATCH", "/account/profile")):
            self.call(method, path, 403, {"currentPassword": secrets.token_urlsafe()}, headers)
        data = self.post("/account/export", secret, 200, headers)
        self.assertNotIn(body["password"], json.dumps(data))
        self.assertNotIn("token_hash", json.dumps(data))
        self.post("/account/change-email", {**secret, "email": new_email}, headers=headers)
        self.call("GET", "/sessions/current", 401, headers=headers)
        headers = self.session({**body, "username": new_email})
        password = secrets.token_urlsafe()
        self.post("/account/change-password", {**secret, "password": password}, headers=headers)
        self.call("GET", "/sessions/current", 401, headers=headers)
        body["password"] = password
        headers = self.session(body)
        self.post("/auth/forgot-password", {"email": new_email})
        reset = link(new_email, "reset")
        self.call("DELETE", "/account", 204, {"currentPassword": password}, headers)
        self.call("GET", "/sessions/current", 401, headers=headers)
        self.login(body, 401)
        self.post("/auth/reset-password", {"token": reset, "password": secrets.token_urlsafe()}, 400)
        self.assertTrue(one("SELECT 1 FROM rights_requests WHERE kind='erasure' AND user_id=%s", data["profile"]["id"]))

    def test_email_transport_failure_records_no_secret(self):
        with patch.object(mail, "deliver", side_effect=OSError("test delivery failed")), self.assertLogs("crowdly.mail") as logs:
            body = self.register()
            self.post("/auth/forgot-password", {"email": body["email"]})
        self.assertNotIn(body["email"], str(logs.output))
        self.login(body)
        self.assertTrue(one("""SELECT 1 FROM security_events s JOIN users u ON u.id=s.user_id
                               WHERE email=%s AND event_type='reset_mail_failed'""", body["email"]))

    def test_privileged_mfa_fails_closed_and_rejects_reuse(self):
        row = dict(id=secrets.token_hex(), role="admin", last_mfa_step=None)
        with self.assertRaises(HTTPException):
            auth.mfa_step(row, None)
        with patch.object(sec, "PROD", True), patch.object(sec, "STORE_OPERATORS", {row["id"]}):
            with self.assertRaises(HTTPException):
                auth.mfa_step({**row, "role": "user"}, None)
        key = pyotp.random_base32()
        with patch.dict(sec.MFA_KEYS, {row["id"]: key}):
            otp = pyotp.TOTP(key).now()
            row["last_mfa_step"] = auth.mfa_step(row, otp)
            with self.assertRaises(HTTPException):
                auth.mfa_step(row, otp)

    def test_request_limits_and_openapi(self):
        self.assertEqual(self.client.post("/api/users", content=b"a" * 65537).status_code, 413)
        self.assertIn("/api/auth/reset-password", app.openapi()["paths"])
        self.assertIn("no-store", self.client.get("/api/agreements/current").headers["cache-control"])
