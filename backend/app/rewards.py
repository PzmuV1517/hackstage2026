"""Spend verified mission points. A voucher row is the only debit and stock reservation."""
import os
import secrets
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, model_validator

from app.auth import current_user
from app.db import pool


def private(response: Response):
    response.headers["Cache-Control"] = "private, no-store"


router = APIRouter(prefix="/api/rewards", dependencies=[Depends(private)])


def role(user):
    for name in ("organizer", "staff"):
        if user["id"] in {s.strip() for s in os.getenv(f"STORE_{name.upper()}_IDS", "").split(",")}:
            return name
    return "attendee"


def staff(user=Depends(current_user)):
    if role(user) == "attendee":
        raise HTTPException(403, "Staff access required.")
    return user


def organizer(user=Depends(staff)):
    if role(user) != "organizer":
        raise HTTPException(403, "Organizer access required.")


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Offer(Input):
    title: str = Field(min_length=1, max_length=80)
    category: Literal["freebie", "perk", "discount"]
    description: str = Field(min_length=1, max_length=600)
    image: Literal["cup", "food", "lane", "hoodie", "soda", "vip", "stage", "squad", "stand", "night"]
    benefits: list[Annotated[str, StringConstraints(min_length=1, max_length=120)]] = Field(min_length=1, max_length=6)
    conditions: str = Field(min_length=1, max_length=400)
    location: str = Field(min_length=1, max_length=100)
    points: int = Field(strict=True, gt=0, le=1000000)
    capacity: int = Field(strict=True, ge=0, le=10000000)
    perUser: int = Field(strict=True, gt=0, le=1000)
    minClaims: int = Field(strict=True, ge=0, le=10000)
    startsAt: AwareDatetime
    endsAt: AwareDatetime
    active: bool = Field(strict=True)

    @model_validator(mode="after")
    def valid_dates(self):
        if self.endsAt <= self.startsAt:
            raise ValueError("The end must follow the start.")
        return self


class Edit(Offer):
    revision: int = Field(strict=True, gt=0)


class Purchase(Input):
    requestId: UUID
    revision: int = Field(strict=True, gt=0)
    previousCount: int = Field(strict=True, ge=0)


class Scan(Input):
    code: str = Field(min_length=1, max_length=100)


CATALOG = """
SELECT r.id, r.revision, r.title, r.category, r.description, r.image, r.benefits, r.conditions,
       r.location, r.points, r.capacity, r.per_user AS "perUser", r.min_claims AS "minClaims",
       r.starts_at AS "startsAt", r.ends_at AS "endsAt", r.active,
       (r.capacity - count(v.id)) AS remaining, count(v.used_at) AS used,
       count(v.id) FILTER (WHERE v.user_id = %s) AS claimed
FROM rewards r LEFT JOIN reward_vouchers v ON v.reward_id = r.id
"""
TICKET = """
SELECT id, reward_id AS "rewardId", title, location, conditions, points, starts_at AS "startsAt",
       ends_at AS "endsAt", issued_at AS "issuedAt", used_at AS "usedAt",
       CASE WHEN used_at IS NOT NULL THEN 'used'
            WHEN ends_at <= statement_timestamp() THEN 'expired' ELSE 'active' END AS status
"""


def wallet(conn, uid):
    return conn.execute("""
        SELECT COALESCE(sum(points + view_points), 0) AS earned, count(*) AS completed,
               (SELECT COALESCE(sum(points), 0) FROM reward_vouchers WHERE user_id = %s) AS spent
        FROM claims WHERE user_id = %s AND status = 'passed'""", (uid, uid)).fetchone()


@router.get("")
def store(user=Depends(current_user)):
    uid = user["id"] if user else None
    with pool.connection() as conn, conn.transaction():
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        balance = wallet(conn, uid)
        now = conn.execute("SELECT now() AS at").fetchone()["at"]
        offers = conn.execute(CATALOG + " WHERE r.active GROUP BY r.id ORDER BY r.created_at, r.id", (uid,)).fetchall()
        tickets = conn.execute(TICKET + """
            , CASE WHEN used_at IS NULL AND ends_at > statement_timestamp() THEN code END AS code
            FROM reward_vouchers WHERE user_id = %s ORDER BY issued_at DESC""", (uid,)).fetchall()
        demo = os.getenv("STORE_DEMO") == "1" or bool(os.getenv("DEMO_FAKE_CHALLENGES", "").strip())
        return {**balance, "available": balance["earned"] - balance["spent"], "role": role(user) if user else "attendee",
                "asOf": now, "items": offers, "vouchers": tickets, "demo": demo}


@router.post("/{reward_id}/redeem")
def redeem(reward_id: UUID, body: Purchase, user=Depends(current_user)):
    uid = user["id"]
    with pool.connection() as conn, conn.transaction():
        # Always lock in this order. A user cannot spend the same points across two offers
        # and two buyers cannot take the last place. Re-read totals after acquiring locks.
        conn.execute("SELECT id FROM users WHERE id = %s FOR UPDATE", (uid,))
        existing = conn.execute("""SELECT id, reward_id FROM reward_vouchers
                                   WHERE user_id = %s AND request_id = %s""", (uid, body.requestId)).fetchone()
        if existing:
            if existing["reward_id"] != reward_id:
                raise HTTPException(409, "That request already belongs to another reward.")
            return {"voucherId": existing["id"]}
        offer = conn.execute("SELECT * FROM rewards WHERE id = %s FOR UPDATE", (reward_id,)).fetchone()
        if not offer or not offer["active"]:
            raise HTTPException(409, "This offer is no longer available.")
        if offer["revision"] != body.revision:
            raise HTTPException(409, "This offer changed. Review the new terms.")
        counts = conn.execute("""SELECT count(*) AS issued, count(*) FILTER (WHERE user_id = %s) AS mine
                                 FROM reward_vouchers WHERE reward_id = %s""", (uid, reward_id)).fetchone()
        if counts["mine"] != body.previousCount or counts["mine"] >= offer["per_user"]:
            raise HTTPException(409, "Already redeemed. Check My Rewards.")
        if counts["issued"] >= offer["capacity"]:
            raise HTTPException(409, "Sold out.")
        balance = wallet(conn, uid)
        if balance["completed"] < offer["min_claims"]:
            raise HTTPException(403, "Complete more verified missions to unlock this reward.")
        if balance["earned"] - balance["spent"] < offer["points"]:
            raise HTTPException(409, "Not enough points.")
        voucher = conn.execute("""
            INSERT INTO reward_vouchers (user_id, reward_id, request_id, code, title, location,
                                         conditions, points, starts_at, ends_at)
            SELECT %s, id, %s, %s, title, location, conditions, points, starts_at, ends_at
            FROM rewards WHERE id = %s AND starts_at <= clock_timestamp() AND ends_at > clock_timestamp()
            RETURNING id""", (uid, body.requestId, secrets.token_urlsafe(24), reward_id)).fetchone()
        if not voucher:
            raise HTTPException(409, "Outside the redemption period.")
        return {"voucherId": voucher["id"]}


@router.get("/manage", dependencies=[Depends(organizer)])
def manage():
    with pool.connection() as conn:
        return {"items": conn.execute(CATALOG + " GROUP BY r.id ORDER BY r.created_at, r.id", (None,)).fetchall()}


@router.post("/manage", status_code=201, dependencies=[Depends(organizer)])
def create(body: Offer):
    with pool.connection() as conn:
        return conn.execute("""
            INSERT INTO rewards (title, category, description, image, benefits, conditions, location, points,
                                 capacity, per_user, min_claims, starts_at, ends_at, active)
            VALUES (%(title)s, %(category)s, %(description)s, %(image)s, %(benefits)s, %(conditions)s,
                    %(location)s, %(points)s, %(capacity)s, %(perUser)s, %(minClaims)s, %(startsAt)s,
                    %(endsAt)s, %(active)s) RETURNING id""", body.model_dump()).fetchone()


@router.put("/manage/{reward_id}", dependencies=[Depends(organizer)])
def edit(reward_id: UUID, body: Edit):
    with pool.connection() as conn, conn.transaction():
        offer = conn.execute("SELECT revision FROM rewards WHERE id = %s FOR UPDATE", (reward_id,)).fetchone()
        if not offer or offer["revision"] != body.revision:
            raise HTTPException(409, "This offer changed. Refresh before editing.")
        sold = conn.execute("SELECT count(*) AS n FROM reward_vouchers WHERE reward_id = %s", (reward_id,)).fetchone()
        if body.capacity < sold["n"]:
            raise HTTPException(409, "Capacity cannot be lower than the number already issued.")
        return conn.execute("""
            UPDATE rewards SET revision = revision + 1, title = %(title)s, category = %(category)s,
              description = %(description)s, image = %(image)s, benefits = %(benefits)s, conditions = %(conditions)s,
              location = %(location)s, points = %(points)s, capacity = %(capacity)s, per_user = %(perUser)s,
              min_claims = %(minClaims)s, starts_at = %(startsAt)s, ends_at = %(endsAt)s, active = %(active)s
            WHERE id = %(id)s RETURNING id""", {**body.model_dump(), "id": reward_id}).fetchone()


@router.post("/inspect", dependencies=[Depends(staff)])
def inspect_ticket(body: Scan):
    with pool.connection() as conn:
        ticket = conn.execute(TICKET + " FROM reward_vouchers WHERE code = %s", (body.code,)).fetchone()
        if not ticket:
            raise HTTPException(404, "Unknown voucher.")
        return ticket


@router.post("/use")
def use_ticket(body: Scan, user=Depends(staff)):
    with pool.connection() as conn:
        ticket = conn.execute("""
            UPDATE reward_vouchers SET used_at = clock_timestamp(), used_by = %s
            WHERE code = %s AND used_at IS NULL AND starts_at <= clock_timestamp() AND ends_at > clock_timestamp()
            RETURNING id""", (user["id"], body.code)).fetchone()
        if not ticket:
            raise HTTPException(409, "Invalid, expired or already used voucher.")
        return ticket
