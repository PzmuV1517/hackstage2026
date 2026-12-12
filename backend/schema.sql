-- psql "$DATABASE_URL" -f schema.sql   (safe to re-run)
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY DEFAULT 'u_' || substr(md5(random()::text), 1, 10),
  username text UNIQUE NOT NULL CHECK (length(username) BETWEEN 1 AND 32),
  created_at timestamptz NOT NULL DEFAULT now()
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
  mission_id text, -- generated mission id (pipeline/missions.py decides completion)
  preview_key text -- 720p H.264 copy for playback
);
-- migrations for databases created before missions were generated / previews existed
ALTER TABLE videos DROP CONSTRAINT IF EXISTS videos_mission_id_fkey;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS preview_key text;
DROP TABLE IF EXISTS missions;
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
