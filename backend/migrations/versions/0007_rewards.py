"""Store inventory and one-use vouchers. Earnings stay on the original claims."""
from alembic import op

revision = "0007"
down_revision = "0006"


def upgrade():
    op.execute("""
CREATE TABLE rewards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    revision int NOT NULL DEFAULT 1,
    title text NOT NULL,
    category text NOT NULL CHECK (category IN ('freebie', 'perk', 'discount')),
    description text NOT NULL,
    image text NOT NULL,
    benefits text[] NOT NULL,
    conditions text NOT NULL,
    location text NOT NULL,
    points int NOT NULL CHECK (points > 0),
    capacity int NOT NULL CHECK (capacity >= 0),
    per_user int NOT NULL CHECK (per_user > 0),
    min_claims int NOT NULL CHECK (min_claims >= 0),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
    active boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- One immutable purchase is the debit, the inventory reservation and the ticket.
-- Later price, venue and expiry edits must not change previously issued tickets.
CREATE TABLE reward_vouchers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id text NOT NULL REFERENCES users,
    reward_id uuid NOT NULL REFERENCES rewards,
    request_id uuid NOT NULL,
    code text NOT NULL UNIQUE,
    title text NOT NULL,
    location text NOT NULL,
    conditions text NOT NULL,
    points int NOT NULL CHECK (points > 0),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    used_at timestamptz,
    used_by text REFERENCES users,
    CHECK ((used_at IS NULL) = (used_by IS NULL)),
    UNIQUE (user_id, request_id)
);
CREATE INDEX reward_vouchers_stock ON reward_vouchers (reward_id, user_id);
""")


def downgrade():
    op.execute("DROP TABLE reward_vouchers; DROP TABLE rewards;")
