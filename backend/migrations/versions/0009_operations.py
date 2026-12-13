"""Festival operations, media permissions and auditable mission decisions."""
import os
from urllib.parse import urlparse

import sqlalchemy as sa
from alembic import context, op

revision = "0009"
down_revision = "0008"


def upgrade():
    op.execute("""
    CREATE TABLE venue_edits (
      key text PRIMARY KEY, category text NOT NULL CHECK(category IN ('stage','place','performance')),
      payload jsonb NOT NULL, editor text NOT NULL REFERENCES users, edited_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE field_missions (
      id text PRIMARY KEY DEFAULT 'field_'||gen_random_uuid()::text,
      title text NOT NULL, instructions text NOT NULL, site text NOT NULL,
      starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
      points integer NOT NULL CHECK(points BETWEEN 0 AND 500), enabled boolean NOT NULL,
      version integer NOT NULL DEFAULT 1, editor text NOT NULL REFERENCES users
    );
    CREATE TABLE field_decisions (
      video_id text PRIMARY KEY REFERENCES videos ON DELETE CASCADE, reviewer text NOT NULL REFERENCES users,
      approved boolean NOT NULL, reason text NOT NULL, reviewed_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE operations_log (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      operator text NOT NULL REFERENCES users, subject text NOT NULL,
      action text NOT NULL, reason text NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX operations_by_subject ON operations_log(subject, occurred_at DESC);
    CREATE TABLE sponsors (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE, description text NOT NULL,
      starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
      missions text[] NOT NULL, rewards uuid[] NOT NULL
    );
    CREATE TABLE reels (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, owner_id text NOT NULL REFERENCES users,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE reel_parts (
      reel_id uuid NOT NULL REFERENCES reels ON DELETE CASCADE, position integer NOT NULL,
      video_id text NOT NULL REFERENCES videos ON DELETE CASCADE,
      from_s float8 NOT NULL CHECK(from_s>=0), to_s float8 NOT NULL CHECK(to_s>from_s),
      PRIMARY KEY(reel_id,position)
    );
    CREATE TABLE video_details (
      video_id text PRIMARY KEY REFERENCES videos ON DELETE CASCADE, width integer, height integer,
      public_replay boolean NOT NULL DEFAULT false, processed_at timestamptz
    );
    CREATE FUNCTION video_processed() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF OLD.status='processing' AND NEW.status<>'processing' THEN
        INSERT INTO video_details(video_id,processed_at) VALUES(NEW.id,now())
          ON CONFLICT(video_id) DO UPDATE SET processed_at=excluded.processed_at;
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER video_processed AFTER UPDATE OF status ON videos FOR EACH ROW EXECUTE FUNCTION video_processed();
    ALTER TABLE claims ADD COLUMN completed_at timestamptz;
    CREATE FUNCTION claim_completed() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.status='passed' AND (TG_OP='INSERT' OR OLD.status<>'passed') THEN
        NEW.completed_at=now();
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER claim_completed BEFORE INSERT OR UPDATE OF status ON claims FOR EACH ROW EXECUTE FUNCTION claim_completed();
    CREATE INDEX claims_by_time ON claims(completed_at) WHERE status='passed';
    CREATE INDEX videos_by_festival ON videos(festival_start,uploaded_at DESC);
    CREATE INDEX videos_by_mission ON videos(mission_id,user_id) WHERE mission_id IS NOT NULL;
    CREATE INDEX vouchers_by_date ON reward_vouchers(issued_at);
    CREATE INDEX segments_by_video ON segments(video_id);
    CREATE VIEW operations_videos AS
      SELECT v.id,v.user_id,v.status,v.reject_reason,v.uploaded_at,v.captured_at,v.duration_s,v.x,v.y,
        v.mission_id,v.festival_name,v.festival_start,v.thumb_key,v.preview_key,v.tags,u.username,
        d.width,d.height,d.processed_at,d.public_replay,
        (u.account_status='active' AND v.preview_key IS NOT NULL AND EXISTS (
          SELECT 1 FROM content_agreements a JOIN current_content c ON c.id=a.agreement_id
          WHERE a.user_id=v.user_id AND a.accepted)) AS authorized
      FROM videos v JOIN users u ON v.user_id=u.id LEFT JOIN video_details d ON d.video_id=v.id
      WHERE u.account_status<>'deleted';
    """)
    # Explicit, one-time local enrollment only. Normal upgrades never create accounts.
    enrollment = context.get_x_argument(as_dictionary=True).get("enroll-local")
    if enrollment:
        enroll(enrollment)


def enroll(uid):
    from app import auth, security
    from pydantic import SecretStr

    if (security.PROD or urlparse(os.environ["DATABASE_URL"]).hostname not in ("db", "localhost", "127.0.0.1")
            or uid not in security.MFA_KEYS or uid not in security.STORE_OPERATORS):
        raise RuntimeError("Requires local development, an enrolled MFA key and explicit Store access.")
    password = input()
    if not 16 <= len(password) <= 256:
        raise RuntimeError("Provide a generated local password via standard input.")
    digest = auth.new_hash(SecretStr(password))
    op.execute(sa.text("""INSERT INTO users (id,username,email,name,password_hash,role,onboarding_completed_at)
        VALUES (:uid,'festival_ops','festival_ops@localhost.invalid','Festival Operations',:pw,'admin',now())""")
        .bindparams(uid=uid, pw=digest))


def downgrade():
    op.execute("""
    DROP VIEW operations_videos;
    DROP TRIGGER video_processed ON videos;
    DROP FUNCTION video_processed();
    DROP TRIGGER claim_completed ON claims;
    DROP FUNCTION claim_completed();
    ALTER TABLE claims DROP COLUMN completed_at;
    DROP INDEX videos_by_festival, videos_by_mission, vouchers_by_date, segments_by_video;
    DROP TABLE video_details, reel_parts, reels, sponsors, operations_log, field_decisions, field_missions, venue_edits;
    """)
