"""Private profile fields and revocable sign-in sessions."""
from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade():
    op.execute("""
ALTER TABLE users ADD COLUMN email text, ADD COLUMN name text,
    ADD COLUMN birthday date, ADD COLUMN password_hash text;
CREATE UNIQUE INDEX users_email_lower ON users (lower(email));
-- Old username-only rows can have case variants. Keep all existing uploads intact.
CREATE UNIQUE INDEX users_login_lower ON users (lower(username)) WHERE password_hash IS NOT NULL;
CREATE TABLE sessions (
    token_hash text PRIMARY KEY,
    user_id text NOT NULL REFERENCES users ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expiry ON sessions (expires_at);
""")


def downgrade():
    op.execute("""
DROP TABLE sessions;
DROP INDEX users_login_lower, users_email_lower;
ALTER TABLE users DROP COLUMN email, DROP COLUMN name, DROP COLUMN birthday, DROP COLUMN password_hash;
""")
