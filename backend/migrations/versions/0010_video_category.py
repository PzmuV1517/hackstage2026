"""Optional contributor-selected video category."""

from alembic import op

revision = "0010"
down_revision = "0009"


def upgrade():
    op.execute("""
        ALTER TABLE video_details ADD COLUMN category text CHECK (category IN (
            'artist_performance', 'crowd_energy', 'festival_experience',
            'special_moments', 'personal_pov', 'other'
        ))
    """)


def downgrade():
    op.execute("ALTER TABLE video_details DROP COLUMN category")
