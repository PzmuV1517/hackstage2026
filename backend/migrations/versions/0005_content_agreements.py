"""Versioned content permissions, rights requests and private media metadata."""
from alembic import op

revision = "0005"
down_revision = "0004"


def upgrade():
    op.execute("""
CREATE TABLE content_agreements (
    user_id text NOT NULL REFERENCES users ON DELETE CASCADE,
    version text NOT NULL,
    accepted boolean NOT NULL CHECK (accepted),
    accepted_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, version)
);
CREATE TABLE rights_requests (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id text NOT NULL REFERENCES users ON DELETE CASCADE,
    kind text NOT NULL,
    requested_at timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz
);
CREATE UNIQUE INDEX open_rights_request ON rights_requests (user_id, kind) WHERE resolved_at IS NULL;
ALTER TABLE videos ADD COLUMN festival_name text, ADD COLUMN festival_start timestamptz;
ALTER TABLE clips ADD COLUMN festival_name text, ADD COLUMN festival_start timestamptz,
    ADD COLUMN created_at timestamptz, ADD COLUMN duration_s float8,
    ADD COLUMN source_count integer, ADD COLUMN thumb_key text;
-- No creation time was recorded for existing clips.
ALTER TABLE clips ALTER COLUMN created_at SET DEFAULT now();
CREATE INDEX clips_library ON clips (user_id, created_at DESC);
CREATE INDEX videos_library ON videos (user_id, uploaded_at DESC);
""")


def downgrade():
    op.execute("""
DROP INDEX clips_library, videos_library;
ALTER TABLE clips DROP COLUMN festival_name, DROP COLUMN festival_start, DROP COLUMN created_at,
    DROP COLUMN duration_s, DROP COLUMN source_count, DROP COLUMN thumb_key;
ALTER TABLE videos DROP COLUMN festival_name, DROP COLUMN festival_start;
DROP TABLE rights_requests, content_agreements;
""")
