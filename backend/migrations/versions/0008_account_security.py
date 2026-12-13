"""Private accounts, expiring credentials and versioned content licenses."""
from alembic import op

revision = "0008"
down_revision = "0007"


def upgrade():
    # A development build used revision 0007 for accounts before Rewards landed.
    # Preserve its users, consent history and reset links, and apply the missing revision.
    draft = op.get_bind().exec_driver_sql("""
        SELECT to_regclass('auth_tokens') IS NOT NULL AND to_regclass('licensed_videos') IS NOT NULL
           AND to_regclass('rewards') IS NULL
    """).scalar()
    if draft:
        op.get_context().script.get_revision("0007").module.upgrade()
        op.execute("UPDATE auth_tokens SET used_at=now(),pending_email=NULL WHERE token_type <> 'reset' AND used_at IS NULL")
    else:
        create_accounts()
    op.execute("""
CREATE OR REPLACE VIEW licensed_videos AS
    SELECT v.* FROM videos v JOIN users u ON v.user_id = u.id
    JOIN content_agreements a ON a.user_id = u.id AND a.accepted
    JOIN current_content d ON d.id = a.agreement_id
    WHERE v.status = 'accepted' AND u.account_status = 'active'
      AND v.preview_key IS NOT NULL;
""")


def create_accounts():
    op.execute("""
-- Fail atomically on ambiguous legacy handles. Never rename or merge their owners.
CREATE UNIQUE INDEX users_username_ci ON users (lower(username));
ALTER TABLE users ALTER COLUMN id SET DEFAULT 'u_' || gen_random_uuid()::text,
    ADD COLUMN avatar_url text,
    ADD COLUMN role text NOT NULL DEFAULT 'user' CHECK (role IN ('user','moderator','admin')),
    ADD COLUMN account_status text NOT NULL DEFAULT 'active' CHECK (account_status IN ('active','disabled','deleted')),
    ADD COLUMN onboarding_completed_at timestamptz,
    ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN last_login_at timestamptz,
    ADD COLUMN deleted_at timestamptz,
    ADD COLUMN last_mfa_step bigint;
ALTER TABLE sessions ADD COLUMN id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
    ADD COLUMN device_information text NOT NULL DEFAULT 'Unknown',
    ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN last_activity_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN mfa_at timestamptz,
    ADD COLUMN revoked_at timestamptz;
-- Rotate sessions issued before the new authentication policy.
UPDATE sessions SET revoked_at = now();
CREATE INDEX sessions_active ON sessions(user_id) WHERE revoked_at IS NULL;

CREATE TABLE auth_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id text NOT NULL REFERENCES users,
    token_hash text NOT NULL UNIQUE,
    token_type text NOT NULL CHECK (token_type = 'reset'),
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX active_token ON auth_tokens(user_id, token_type) WHERE used_at IS NULL;
CREATE INDEX token_expiry ON auth_tokens(expires_at);

CREATE TABLE agreement_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    agreement_type text NOT NULL DEFAULT 'content',
    version text NOT NULL,
    document text NOT NULL,
    document_hash text NOT NULL,
    effective_at timestamptz NOT NULL,
    UNIQUE(agreement_type, version), UNIQUE(id, version), UNIQUE(agreement_type, effective_at),
    CHECK (document_hash = encode(sha256(convert_to(document, 'UTF8')), 'hex'))
);
WITH original(body) AS (VALUES ($terms$Content Usage Agreement · Version 1.0

You retain ownership of your original recordings. Only upload footage you have the rights to share and license, including permissions for music, performances and people shown.

You grant Crowdly a limited, non-exclusive license to host, store, process and convert your uploaded recordings, create thumbnails, synchronize audio and video, and edit and combine footage for festival replays, multicam playback and collaborative clips.

This permission applies to existing and future uploads from the time you accept. Crowdly may display them and the resulting clips to authorized viewers. Export or share only where the underlying rights allow it. Respect contributor credits and keep private links within the intended audience.

This license excludes ads, unrelated promotion, third-party commercial licensing, AI training and unrelated processing of personal data. Those uses require separate permission or another applicable basis.

The proposed license lasts while you keep the recording on Crowdly. Delete an upload in Your moments to stop its use in future edits. Existing collaborative exports and copies already shared are not automatically removed. Request a content review in Settings for help with those copies.$terms$))
INSERT INTO agreement_documents (version, document, document_hash, effective_at)
SELECT '1.0', body, encode(sha256(convert_to(body, 'UTF8')), 'hex'),
       COALESCE((SELECT min(accepted_at) FROM content_agreements WHERE version = '1.0'), now())
FROM original;
ALTER TABLE content_agreements ADD COLUMN id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    ADD COLUMN agreement_id uuid,
    ADD FOREIGN KEY (agreement_id, version) REFERENCES agreement_documents(id, version);
UPDATE content_agreements SET agreement_id = (SELECT id FROM agreement_documents WHERE version = '1.0')
    WHERE version = '1.0';
-- Keep any unrecognized historical versions intact, require a document on all new acceptances.
ALTER TABLE content_agreements ADD CONSTRAINT recorded_document CHECK (agreement_id IS NOT NULL) NOT VALID;
CREATE VIEW current_content AS SELECT * FROM agreement_documents
    WHERE agreement_type = 'content' AND effective_at <= now() ORDER BY effective_at DESC LIMIT 1;
CREATE TABLE security_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id text REFERENCES users,
    event_type text NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    request_id uuid NOT NULL
);
CREATE INDEX events_by_user ON security_events(user_id, occurred_at);
CREATE TABLE auth_rate_limits (
    key_hash text PRIMARY KEY, attempts integer NOT NULL, expires_at timestamptz NOT NULL
);
CREATE INDEX rate_expiry ON auth_rate_limits(expires_at);
""")


def downgrade():
    raise RuntimeError("Restore a pre-upgrade backup to avoid dropping security and agreement history.")
