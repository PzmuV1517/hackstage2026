"""Run with STORE_TEST_DATABASE_URL set to a migrated disposable *_store_test database."""
import os
import secrets
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient


def now():
    return datetime.now(timezone.utc)


def offer(**changes):
    return dict({"title": "Fast Lane Entry", "category": "perk", "image": "lane",
                 "description": "Skip the line.", "location": "Main Entrance",
                 "benefits": ["Shorter wait"], "conditions": "One entry", "points": 60,
                 "capacity": 4, "perUser": 1, "minClaims": 1, "active": True,
                 "startsAt": (now() - timedelta(days=1)).isoformat(),
                 "endsAt": (now() + timedelta(days=2)).isoformat()}, **changes)


def purchase(**changes):
    return dict({"requestId": str(uuid4()), "revision": 1, "previousCount": 0}, **changes)


@unittest.skipUnless(os.getenv("STORE_TEST_DATABASE_URL", "").endswith("_store_test"), "requires isolated test DB")
class Rewards(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # The Store uses real sessions, mission approval and PostgreSQL. No object store or social API is involved.
        env = patch.dict(os.environ, DATABASE_URL=os.environ["STORE_TEST_DATABASE_URL"],
                         S3_ENDPOINT="http://127.0.0.1:1", ZERNIO_API_KEY="", DEMO_FAKE_CHALLENGES="",
                         STORE_ORGANIZER_IDS="", STORE_STAFF_IDS="")
        env.start()
        cls.addClassCleanup(env.stop)
        with patch("boto3.client"):
            from app.main import app, tiktok
        cls.scan = {"code": tiktok.CHALLENGES["popup"]["code"]}
        cls.client = TestClient(app).__enter__()
        cls.addClassCleanup(cls.client.__exit__, None, None, None)

    def account(self, permission=None):
        uid = uuid4().hex[:16]
        result = self.client.post("/api/users", json={
            "username": uid, "name": "Store Test", "email": uid + "@example.org",
            "birthday": "2000-01-01", "password": secrets.token_hex(18),
            "agreement": {"accepted": True, "version": "1.0"}})
        self.assertEqual(result.status_code, 201, result.text[:50])
        if permission:
            os.environ["STORE_" + permission + "_IDS"] = result.json()["profile"]["id"]
        return {"Authorization": "Bearer " + result.json()["token"]}

    def setUp(self):
        self.admin = self.account("ORGANIZER")
        self.staff = self.account("STAFF")
        self.user = self.account()
        self.earn(self.user)

    def earn(self, user):
        for _ in range(2):
            r = self.client.post("/api/challenges/popup/scan", headers=user, json=self.scan)
            self.assertEqual(r.status_code, 200)
        self.assertEqual(self.state(user)["earned"], 100)

    def state(self, user):
        return self.client.get("/api/rewards", headers=user).json()

    def create(self, **changes):
        r = self.client.post("/api/rewards/manage", headers=self.admin, json=offer(**changes))
        self.assertEqual(r.status_code, 201, r.text)
        return r.json()["id"]

    def buy(self, reward, user=None, body=None):
        return self.client.post(f"/api/rewards/{reward}/redeem", headers=user or self.user, json=body or purchase())

    def test_purchase_history_permissions_and_use(self):
        self.assertEqual(self.client.get("/api/rewards").status_code, 401)
        for headers in [self.staff, self.user]:
            self.assertEqual(self.client.get("/api/rewards/manage", headers=headers).status_code, 403)
            self.assertEqual(self.client.post("/api/rewards/manage", headers=headers, json=offer()).status_code, 403)
        rid = self.create()
        req = purchase()
        receipt = self.buy(rid, body=req)
        self.assertEqual(receipt.status_code, 200)
        self.assertEqual(self.buy(rid, body=req).json(), receipt.json())
        self.assertEqual(self.buy(rid, body=purchase(previousCount=1)).status_code, 409)
        self.assertEqual(self.buy(self.create(), body=req).status_code, 409)
        self.assertEqual(self.buy(self.create(points=41)).status_code, 409)
        state = self.state(self.user)
        self.assertEqual((state["earned"], state["spent"], state["available"]), (100, 60, 40))
        self.assertEqual(len(state["vouchers"]), 1)
        self.assertEqual(next(r for r in state["items"] if r["id"] == rid)["remaining"], 3)
        self.assertFalse(self.state(self.staff)["vouchers"])
        ticket = state["vouchers"][0]
        self.assertEqual(receipt.json()["voucherId"], ticket["id"])
        code = {"code": ticket["code"]}
        for action in ["inspect", "use"]:
            self.assertEqual(self.client.post("/api/rewards/" + action, json=code, headers=self.user).status_code, 403)
        inspected = self.client.post("/api/rewards/inspect", json=code, headers=self.staff).json()
        self.assertEqual(inspected["status"], "active")
        with ThreadPoolExecutor(2) as workers:
            outcomes = workers.map(lambda _: self.client.post("/api/rewards/use", json=code, headers=self.staff).status_code, range(2))
            self.assertEqual(sorted(outcomes), [200, 409])
        self.assertEqual(self.client.post("/api/rewards/use", json=code, headers=self.staff).status_code, 409)
        used = self.state(self.user)["vouchers"][0]
        self.assertEqual(used["status"], "used")
        self.assertIsNone(used["code"])
        stats = self.client.get("/api/rewards/manage", headers=self.admin).json()["items"]
        self.assertEqual(next(r for r in stats if r["id"] == rid)["used"], 1)

    def test_unavailable_and_eligibility(self):
        for config, expected in [({"capacity": 0}, 409), ({"points": 101}, 409), ({"active": False}, 409),
                                 ({"minClaims": 2}, 403), ({"endsAt": (now() - timedelta(hours=1)).isoformat()}, 409),
                                 ({"startsAt": (now() + timedelta(hours=1)).isoformat()}, 409)]:
            self.assertEqual(self.buy(self.create(**config)).status_code, expected)
        self.assertEqual(self.buy(self.create(), body=purchase(points=1)).status_code, 422)
        self.assertEqual(self.state(self.user)["available"], 100)

    def test_challenge_credits_once_even_after_spending(self):
        from app import tiktok
        url = "/api/challenges/trenta"
        with patch.object(tiktok, "FAKE", {"trenta"}), patch.object(tiktok, "FAKE_DELAY_S", 0):
            self.client.post(url + "/accept", headers=self.user).raise_for_status()
            self.assertEqual(self.state(self.user)["earned"], 100)
            self.client.post(url + "/claim", headers=self.user).raise_for_status()
            expected = 100 + tiktok.CHALLENGES["trenta"]["points"]
            self.assertEqual(self.state(self.user)["earned"], expected)
            self.assertEqual(self.buy(self.create(points=expected, minClaims=2)).status_code, 200)
            self.client.post(url + "/claim", headers=self.user).raise_for_status()
        claims = self.client.get("/api/challenges", headers=self.user).json()
        self.assertEqual(claims["points"], expected)
        self.assertEqual(self.state(self.user)["available"], 0)

    def test_concurrent_inventory_and_balance(self):
        other = self.account()
        self.earn(other)
        last = self.create(capacity=1, points=5)
        with ThreadPoolExecutor(4) as workers:
            outcomes = workers.map(lambda u: self.buy(last, u).status_code, [self.user, other])
            self.assertEqual(sorted(outcomes), [200, 409])
            outcomes = workers.map(lambda r: self.buy(r).status_code, [self.create(), self.create()])
            self.assertEqual(sorted(outcomes), [200, 409])
            repeated = self.create(perUser=3, points=10)
            req = purchase()
            replies = list(workers.map(lambda _: self.buy(repeated, body=req).json(), range(4)))
            self.assertEqual(len({r["voucherId"] for r in replies}), 1)
            self.assertEqual(self.buy(repeated).status_code, 409)
            self.assertEqual(self.buy(repeated, body=purchase(previousCount=1)).status_code, 200)
        self.assertIn(self.state(self.user)["available"], [15, 20])

    def test_edits_and_expiry(self):
        end = now() + timedelta(seconds=3)
        rid = self.create(endsAt=end.isoformat())
        self.assertEqual(self.buy(rid).status_code, 200)
        code = self.state(self.user)["vouchers"][0]["code"]
        def edit(**changes):
            return self.client.put("/api/rewards/manage/" + rid, headers=self.admin, json={**offer(**changes), "revision": 1})
        self.assertEqual(edit(capacity=0).status_code, 409)
        self.assertEqual(edit(title="New deal", points=5).status_code, 200)
        self.assertEqual(edit().status_code, 409)
        self.assertEqual(self.buy(rid).status_code, 409)
        time.sleep(max(0, (end - now()).total_seconds()) + 0.1)
        ticket = self.state(self.user)["vouchers"][0]
        self.assertEqual((ticket["title"], ticket["status"], ticket["points"]), ("Fast Lane Entry", "expired", 60))
        self.assertEqual(self.client.post("/api/rewards/use", headers=self.admin, json={"code": code}).status_code, 409)
