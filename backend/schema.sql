-- psql "$DATABASE_URL" -f schema.sql   (safe to re-run)
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY DEFAULT 'u_' || substr(md5(random()::text), 1, 10),
  username text UNIQUE NOT NULL CHECK (length(username) BETWEEN 1 AND 32),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS missions (
  id text PRIMARY KEY DEFAULT 'm_' || substr(md5(random()::text), 1, 10),
  title text NOT NULL,
  x float8 NOT NULL,
  y float8 NOT NULL,
  radius float8 NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS videos (
  id text PRIMARY KEY DEFAULT 'v_' || substr(md5(random()::text), 1, 10),
  user_id text NOT NULL REFERENCES users,
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'accepted', 'rejected')),
  reject_reason text,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  captured_at timestamptz,
  duration_s float8,
  storage_key text NOT NULL,
  thumb_key text,
  lat float8,
  lng float8,
  x float8,
  y float8,
  location_source text CHECK (location_source IN ('metadata', 'apriltag')),
  geom geography(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography) STORED,
  mission_id text REFERENCES missions
);
CREATE INDEX IF NOT EXISTS videos_captured_at ON videos (captured_at) WHERE status = 'accepted';

CREATE TABLE IF NOT EXISTS segments (
  video_id text NOT NULL REFERENCES videos ON DELETE CASCADE,
  song_play_id text NOT NULL, -- id from app/festival.json
  song_start_s float8 NOT NULL,
  video_start_s float8 NOT NULL,
  duration_s float8 NOT NULL
);
CREATE INDEX IF NOT EXISTS segments_song ON segments (song_play_id);

CREATE TABLE IF NOT EXISTS clips (
  id text PRIMARY KEY DEFAULT 'c_' || substr(md5(random()::text), 1, 10),
  user_id text NOT NULL REFERENCES users,
  song_play_id text NOT NULL,
  status text NOT NULL DEFAULT 'rendering' CHECK (status IN ('rendering', 'ready', 'failed')),
  storage_key text
);

-- ponytail: hand-written demo missions until BE3's missions.py generates them
INSERT INTO missions (id, title, x, y, radius, starts_at, ends_at) VALUES
  ('m_1', 'Film the crowd from the Coca-Cola stand', 0.2, 0.55, 0.05, '2026-07-10T22:00:00+03:00', '2026-07-11T03:00:00+03:00'),
  ('m_2', 'Record the next chorus from the left side of the stage', 0.3, 0.25, 0.06, '2026-07-10T23:30:00+03:00', '2026-07-11T00:30:00+03:00')
ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, x = EXCLUDED.x, y = EXCLUDED.y, radius = EXCLUDED.radius,
  starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at;
