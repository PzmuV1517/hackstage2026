"""tags from the vision classifier"""
from alembic import op

revision = "0004"
down_revision = "0003"


def upgrade():
    op.execute("ALTER TABLE videos ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}'")


def downgrade():
    op.execute("ALTER TABLE videos DROP COLUMN tags")
