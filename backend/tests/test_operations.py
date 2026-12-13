"""Operations API integration. test_auth enforces the isolated DB and storage guards before app import."""

import json
import os
import secrets
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pyotp
import test_auth as accounts
from app import programs, security
from app.db import one
from app.festival import FESTIVAL


class Operations(unittest.TestCase):
    def setUp(self):
        self.client = accounts.TestClient(accounts.app, base_url="http://localhost:8000", client=("127.0.0.1", 50000))
        self.addCleanup(self.client.close)
        self.enterContext(patch.object(security, "SECRET", secrets.token_bytes(40)))
        self.enterContext(patch.dict(security.MFA_KEYS, {}))
        self.attendee, self.owner = self.account()
        self.admin, self.uid = self.account("admin")
        self.stage = FESTIVAL["stages"][0]
        self.window = dict(startsAt=FESTIVAL["startsAt"], endsAt=FESTIVAL["endsAt"])
        start = datetime.fromisoformat(self.window["startsAt"]) + timedelta(hours=2)
        self.enterContext(patch.object(programs, "event_time", return_value=start))
        self.mission = dict(
            **self.window,
            title="Stage lights",
            instructions="Film the lighting from your spot.",
            safe=True,
            enabled=True,
            points=75,
            site=self.stage["id"],
        )

    def req(self, method, path, headers=None, body=None, status=200):
        result = self.client.request(method, "/api/" + path, headers=headers, json=body)
        self.assertEqual(result.status_code, status, f"{method} {path}: {result.status_code}")
        return result.json() if status != 204 else None

    def account(self, role="user"):
        body = accounts.signup()
        session = self.req("POST", "users", body=body, status=201)
        uid = session["profile"]["id"]
        if role != "user":
            # Privileged fixture is confined to the guarded throwaway database.
            one("UPDATE users SET role=%s WHERE id=%s", role, uid)
            key = security.MFA_KEYS[uid] = pyotp.random_base32()
            credentials = dict(identifier=body["username"], password=body["password"])
            result = self.req("POST", "sessions", body=credentials, status=403)
            self.assertEqual(result["code"], "MFA_REQUIRED")
            session = self.req("POST", "sessions", body=dict(credentials, otp=pyotp.TOTP(key).now()))
        return {"Authorization": "Bearer " + session["token"]}, uid

    def media(self):
        # Metadata fixture only. No real uploads, consent, or media in this test deployment.
        return one(
            """INSERT INTO videos (user_id,status,storage_key,preview_key,duration_s,festival_name,
                    festival_start,captured_at,x,y) VALUES (%s,'accepted','test','test-preview',30,%s,%s,%s,%s,%s)
                    RETURNING id""",
            self.owner,
            FESTIVAL["name"],
            FESTIVAL["startsAt"],
            programs.event_time(),
            self.stage["x"],
            self.stage["y"],
        )["id"]

    def post(self, endpoint, body, status=200):
        return self.req("POST", "operations/" + endpoint + "?event=current", self.admin, body, status)

    def report(self, extra=""):
        return self.req("GET", "operations/snapshot?event=current" + extra, self.admin)

    def test_video_category_is_optional_and_filters_the_library(self):
        original = b"original video bytes"

        def finish(_id, path):
            with open(path, "rb") as source:
                self.assertEqual(source.read(), original)
            os.unlink(path)

        def upload(fields, expected):
            with patch("app.main.process_video", side_effect=finish):
                result = self.client.post("/api/videos", headers=self.attendee, data=fields,
                                          files={"file": ("angle.mov", original, "video/quicktime")})
            self.assertEqual(result.status_code, expected)
            return result.json()

        library = "operations/library?event=current"
        upload({"category": "unknown"}, 422)
        self.req("GET", library + "&category=unknown", self.admin, status=422)
        plain = upload({}, 202)
        self.assertIsNone(plain["category"])
        clip = upload({"category": "crowd_energy", "missionId": "crowd"}, 202)
        self.assertEqual(clip["missionId"], "crowd")
        self.assertEqual(clip["category"], "crowd_energy")
        # The processing trigger also writes video_details when the status changes.
        one("UPDATE videos SET status='rejected',reject_reason='missing_metadata' WHERE id=%s RETURNING id", clip["id"])
        self.assertEqual(self.req("GET", "videos/" + clip["id"], self.attendee)["category"], "crowd_energy")
        match = self.req("GET", library + "&video=" + clip["id"] + "&category=crowd_energy", self.admin)
        self.assertEqual(match["count"], 1)
        self.assertEqual(match["rows"][0]["category"], "crowd_energy")
        for vid, category in ((clip["id"], "other"), (plain["id"], "crowd_energy")):
            result = self.req("GET", library + "&video=" + vid + "&category=" + category, self.admin)
            self.assertEqual(result["count"], 0)
        self.assertEqual(self.req("GET", library + "&video=" + plain["id"], self.admin)["count"], 1)

    def test_local_dashboard_uses_existing_session_for_reports_only(self):
        web = accounts.WEB
        catalog = "operations/catalog"
        self.req("GET", catalog, web, status=401)
        self.req("POST", "users", web, accounts.signup(), 201)
        with patch.dict(os.environ, ORGANIZER_DEMO="0"):
            self.req("GET", catalog, web, status=403)
        with patch.dict(os.environ, ORGANIZER_DEMO="1"):
            self.assertEqual(self.req("GET", catalog, web)["store"], "attendee")
            self.assertEqual(self.req("GET", "sessions/current", web)["role"], "user")
            self.req("GET", "operations/snapshot?event=current", web)
            self.req("GET", "operations/library?event=current", web)
            self.req("GET", "dashboard", web, status=403)
            self.req("GET", "operations/snapshot?event=past", web, status=403)
            self.req("GET", "operations/staff?event=current", web, status=403)
            self.req("GET", "operations/download/clip?event=current", web, status=403)
            self.req("POST", "operations/missions?event=current", web, self.mission, 403)
            self.req("POST", "operations/moderation?event=current", web,
                     dict(ids=["clip"], approved=True, reason="Review"), 403)
            self.req("GET", catalog, self.attendee, status=403)
            self.req("GET", catalog, {**web, "Origin": "https://external.invalid"}, status=403)
            self.req("GET", catalog, {**web, "Host": "external.invalid"}, status=403)
            self.req("GET", catalog, {**web, "X-Forwarded-For": "127.0.0.1"}, status=403)
            with patch.object(security, "PUBLIC_API", "https://external.invalid"):
                self.req("GET", catalog, web, status=403)
            with patch.object(security, "FRONTEND", "https://external.invalid"):
                self.req("GET", catalog, web, status=403)
            with patch.object(security, "PROD", True):
                self.client.base_url = "https://localhost:8000"
                denied = self.req("GET", catalog, web, status=403)
                self.assertEqual(denied["error"], "Organizer access required.")
                self.req("GET", "operations/snapshot?event=current", web, status=403)
                self.req("GET", catalog, self.admin)
                self.req("GET", "operations/staff?event=current", self.admin)

    def test_local_dashboard_checks_the_peer_in_addition_to_browser_headers(self):
        web = accounts.WEB
        self.req("POST", "users", web, accounts.signup(), 201)
        with patch.dict(os.environ, ORGANIZER_DEMO="1", ORGANIZER_DEMO_DOCKER_GATEWAY="172.20.0.1"):
            for peer, status in (("172.20.0.1", 200), ("172.20.0.2", 403), ("203.0.113.5", 403)):
                with accounts.TestClient(accounts.app, base_url="http://localhost:8000",
                                         client=(peer, 50000), cookies=self.client.cookies) as client:
                    response = client.get("/api/operations/catalog", headers=web)
                    self.assertEqual(response.status_code, status)

    def test_scopes_and_time(self):
        self.req("GET", "operations/catalog", status=401)
        self.req("GET", "operations/catalog", self.attendee, status=403)
        mod, _ = self.account("moderator")
        self.req("GET", "operations/catalog", mod)
        self.req("GET", "dashboard", mod)
        self.req("POST", "operations/missions?event=current", mod, self.mission, 403)
        self.req("GET", "operations/staff?event=current", mod, status=403)
        self.req("GET", "operations/snapshot?event=current&range=custom", self.admin, status=422)
        archive = dict(
            id="past",
            name="Archive",
            operators=[self.uid],
            timezone="Europe/Bucharest",
            startsAt="2024-07-01T00:00:00Z",
            endsAt="2024-07-05T00:00:00Z",
        )
        with patch.dict(os.environ, FESTIVAL_ARCHIVES=json.dumps([archive])):
            self.req("GET", "operations/snapshot?event=past", mod, status=403)
            self.assertEqual(len(self.req("GET", "operations/catalog", self.admin)["editions"]), 2)
            result = self.req("GET", "operations/snapshot?event=past", self.admin)
            self.assertIsNone(result["kpis"]["redeemed"]["value"])
            self.assertEqual(result["kpis"]["uploads"]["value"], 0)
            self.req("POST", "operations/missions?event=past", self.admin, self.mission, 403)

    def test_visibility_approval_and_collections(self):
        before = self.report()["kpis"]["uploads"]["value"]
        vid = self.media()
        public = "public/videos/" + vid
        sharing = "videos/" + vid + "/sharing"
        self.req("GET", public, status=404)
        self.req("PUT", sharing, self.admin, {"public": True}, 404)
        self.req("PUT", sharing, self.attendee, {"public": True})
        preview = self.req("GET", public)
        self.assertFalse(preview["userId"])
        self.assertIsNone(preview["capturedAt"])
        summary = self.report()
        self.assertEqual(summary["kpis"]["uploads"]["value"], before + 1)
        nearest = self.req("GET", "operations/library?event=current&zone=" + self.stage["id"], self.admin)
        self.assertEqual(
            next(z["count"] for z in summary["zones"] if z["site"] == self.stage["id"]), nearest["count"]
        )
        self.assertEqual(
            self.report("&range=custom&since=2022-01-01T00:00Z&until=2022-02-01T00:00Z")["kpis"]["uploads"][
                "value"
            ],
            0,
        )
        self.req("GET", "operations/download/" + vid + "?event=current", self.admin)
        reel = self.post("reels", dict(title="Review", picks=[dict(video=vid, start=1, end=3)]))

        def reels():
            return {r["id"] for r in self.req("GET", "operations/reels?event=current", self.admin)["items"]}

        self.assertIn(reel["id"], reels())
        change = dict(ids=[vid], approved=False, reason="Review needed")
        self.post("moderation", change)
        self.assertNotIn(reel["id"], reels())
        self.req("GET", public, status=404)
        self.req("GET", "operations/download/" + vid + "?event=current", self.admin, status=404)
        self.post("moderation", dict(change, approved=True))
        self.req("GET", public)
        self.req("PUT", sharing, self.attendee, {"public": False})
        self.req("GET", public, status=404)

    def test_mission_review_awards_once(self):
        self.post("missions", dict(self.mission, safe=False), 422)
        self.post("missions", dict(self.mission, title="Race to the barrier"), 422)
        task = self.post("missions", self.mission)["id"]
        edit = dict(self.mission, id=task, version=1, enabled=False)
        self.post("missions", edit)
        self.post("missions", edit, 409)
        video = self.media()
        attach = "videos/" + video + "/mission"
        self.req("POST", attach, self.attendee, {"mission": task}, 409)
        self.post("missions", dict(edit, version=2, enabled=True))
        self.assertIn(task, [m["id"] for m in self.req("GET", "public/missions")["items"]])
        self.req("POST", attach, self.attendee, {"mission": task})
        self.post("missions", dict(edit, version=3, points=40), 409)
        review = dict(video=video, approved=True, reason="Visible lights")
        self.req("POST", "operations/review?event=current", self.attendee, review, 403)
        self.post("review", review)
        self.post("review", review, 409)
        self.assertEqual(self.req("GET", "rewards", self.attendee)["earned"], 75)
        task_row = next(t for t in self.report()["tasks"] if t["id"] == task)
        self.assertEqual([task_row[k] for k in ("participants", "completions", "paid", "pending")], [1, 1, 75, 0])
        self.assertTrue(
            next(m["completed"] for m in self.req("GET", "missions", self.attendee)["items"] if m["id"] == task)
        )
        name = "Campaign " + secrets.token_hex(4)
        now = datetime.now(timezone.utc)
        self.post(
            "sponsors",
            dict(
                name=name,
                description="Test",
                startsAt=(now - timedelta(hours=1)).isoformat(),
                endsAt=(now + timedelta(hours=1)).isoformat(),
                missions=[task],
                rewards=[],
            ),
        )
        campaigns = self.req("GET", "operations/sponsors?event=current", self.admin)["items"]
        self.assertEqual(next(row["completions"] for row in campaigns if row["name"] == name), 1)

    def test_program_and_community(self):
        stage = self.post("program", dict(category="stage", name="QA " + secrets.token_hex(5), x=0.3, y=0.7))
        self.assertIn(stage["id"], [s["id"] for s in self.req("GET", "festival")["stages"]])
        show = dict(category="performance", artist="Test", stageId=stage["id"], **self.window)
        result = self.post("program", show)
        self.post("program", show, 409)
        self.assertIn(result["id"], [s["id"] for s in self.req("GET", "public/performances")["items"]])
        block = dict(member=self.owner, disable=True, reason="Isolated test")
        self.post("access", dict(block, member=self.uid), 403)
        self.post("access", block)
        self.req("GET", "sessions/current", self.attendee, status=401)
        self.post("access", dict(block, disable=False))
        history = self.req("GET", "operations/history?event=current&member=" + self.owner, self.admin)
        self.assertEqual(history["count"], 2)
