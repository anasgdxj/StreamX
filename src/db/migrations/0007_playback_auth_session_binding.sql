ALTER TABLE playback_sessions
  ADD COLUMN IF NOT EXISTS auth_session_id TEXT
  REFERENCES user_sessions(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_playback_sessions_auth_session_active
  ON playback_sessions(auth_session_id, expires_at DESC)
  WHERE revoked_at IS NULL AND auth_session_id IS NOT NULL;
