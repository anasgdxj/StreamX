-- StreamX Phase 4: Persistent, revocable playback sessions

CREATE TABLE IF NOT EXISTS playback_sessions (
  session_id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('channel', 'movie', 'episode')),
  target_id TEXT NOT NULL,
  is_free_preview BOOLEAN NOT NULL DEFAULT FALSE,
  is_admin BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_verified_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_playback_sessions_user_active
  ON playback_sessions(user_id, expires_at DESC)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_playback_sessions_expiry
  ON playback_sessions(expires_at);
