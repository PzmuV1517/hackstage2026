"""TikTok challenges: linked TikTok accounts (through Zernio) and challenge claims with points"""
from alembic import op

revision = "0006"
down_revision = "0005"


def upgrade():
    op.execute("""
ALTER TABLE users ADD COLUMN IF NOT EXISTS zernio_profile_id text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tiktok_account_id text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tiktok_username text;
CREATE TABLE IF NOT EXISTS claims (
  id text PRIMARY KEY DEFAULT 'cl_' || substr(md5(random()::text), 1, 10),
  user_id text NOT NULL REFERENCES users ON DELETE CASCADE,
  challenge_id text NOT NULL,
  status text NOT NULL DEFAULT 'accepted' CHECK (status IN ('accepted', 'checking', 'not_found', 'passed', 'failed')),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  tiktok_post_id text UNIQUE,
  post_url text,
  reason text,
  points int NOT NULL DEFAULT 0,
  views int NOT NULL DEFAULT 0,
  view_points int NOT NULL DEFAULT 0,
  stats_at timestamptz,
  UNIQUE (user_id, challenge_id)
);
""")


def downgrade():
    op.execute("""
DROP TABLE claims;
ALTER TABLE users DROP COLUMN zernio_profile_id, DROP COLUMN tiktok_account_id, DROP COLUMN tiktok_username;
""")
