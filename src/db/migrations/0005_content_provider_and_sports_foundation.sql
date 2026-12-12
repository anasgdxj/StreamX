-- StreamX content supply foundation.
-- Provider credentials remain in Render environment variables, never in PostgreSQL.
-- A catalog item is not publishable for paid playback without an active rights record.

CREATE TABLE IF NOT EXISTS content_providers (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  provider_type TEXT NOT NULL CHECK (provider_type IN ('metadata', 'sports_data', 'streaming', 'hybrid')),
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'configured', 'active', 'paused', 'disabled')),
  credential_env_var TEXT NOT NULL DEFAULT '',
  documentation_url TEXT NOT NULL DEFAULT '',
  territory_codes TEXT[] NOT NULL DEFAULT '{}',
  capabilities JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_synced_at TIMESTAMPTZ,
  last_sync_status TEXT NOT NULL DEFAULT 'never' CHECK (last_sync_status IN ('never', 'success', 'partial', 'failed')),
  last_sync_error_code TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS content_rights (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES content_providers(id) ON DELETE RESTRICT,
  target_type TEXT NOT NULL CHECK (target_type IN ('channel', 'movie', 'series', 'episode', 'sports_event')),
  target_id TEXT NOT NULL,
  territory_code TEXT NOT NULL,
  rights_status TEXT NOT NULL DEFAULT 'pending' CHECK (rights_status IN ('pending', 'active', 'expired', 'revoked')),
  valid_from TIMESTAMPTZ,
  valid_until TIMESTAMPTZ,
  allowed_platforms TEXT[] NOT NULL DEFAULT '{}',
  allows_subscription_streaming BOOLEAN NOT NULL DEFAULT FALSE,
  allows_live_streaming BOOLEAN NOT NULL DEFAULT FALSE,
  allows_download BOOLEAN NOT NULL DEFAULT FALSE,
  contract_reference TEXT NOT NULL DEFAULT '',
  evidence_url TEXT NOT NULL DEFAULT '',
  reviewed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until > valid_from),
  UNIQUE (provider_id, target_type, target_id, territory_code)
);

CREATE INDEX IF NOT EXISTS idx_content_rights_target ON content_rights(target_type, target_id, territory_code, rights_status);
CREATE INDEX IF NOT EXISTS idx_content_rights_expiry ON content_rights(valid_until) WHERE rights_status = 'active';

CREATE TABLE IF NOT EXISTS provider_catalog_mappings (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES content_providers(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('channel', 'movie', 'series', 'episode')),
  target_id TEXT NOT NULL,
  external_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider_id, external_id, target_type)
);

CREATE INDEX IF NOT EXISTS idx_provider_catalog_target ON provider_catalog_mappings(target_type, target_id);

CREATE TABLE IF NOT EXISTS provider_sync_runs (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES content_providers(id) ON DELETE CASCADE,
  sync_kind TEXT NOT NULL CHECK (sync_kind IN ('catalog', 'sports_fixtures', 'sports_results', 'availability', 'rights')),
  status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'partial', 'failed', 'cancelled')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  records_seen INTEGER NOT NULL DEFAULT 0 CHECK (records_seen >= 0),
  records_created INTEGER NOT NULL DEFAULT 0 CHECK (records_created >= 0),
  records_updated INTEGER NOT NULL DEFAULT 0 CHECK (records_updated >= 0),
  records_skipped INTEGER NOT NULL DEFAULT 0 CHECK (records_skipped >= 0),
  error_code TEXT NOT NULL DEFAULT '',
  error_summary TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_provider_sync_runs_provider ON provider_sync_runs(provider_id, started_at DESC);

-- Sports fixtures and scores are separate from video rights and stream delivery.
CREATE TABLE IF NOT EXISTS sports_competitions (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES content_providers(id) ON DELETE RESTRICT,
  external_id TEXT NOT NULL,
  name TEXT NOT NULL,
  country_name TEXT NOT NULL DEFAULT '',
  season_label TEXT NOT NULL DEFAULT '',
  competition_type TEXT NOT NULL DEFAULT 'league',
  logo_url TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider_id, external_id)
);

CREATE TABLE IF NOT EXISTS sports_teams (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES content_providers(id) ON DELETE RESTRICT,
  external_id TEXT NOT NULL,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL DEFAULT '',
  country_name TEXT NOT NULL DEFAULT '',
  logo_url TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider_id, external_id)
);

CREATE TABLE IF NOT EXISTS sports_fixtures (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES content_providers(id) ON DELETE RESTRICT,
  external_id TEXT NOT NULL,
  competition_id TEXT REFERENCES sports_competitions(id) ON DELETE SET NULL,
  home_team_id TEXT NOT NULL REFERENCES sports_teams(id) ON DELETE RESTRICT,
  away_team_id TEXT NOT NULL REFERENCES sports_teams(id) ON DELETE RESTRICT,
  starts_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'halftime', 'finished', 'postponed', 'cancelled', 'suspended')),
  home_score INTEGER CHECK (home_score IS NULL OR home_score >= 0),
  away_score INTEGER CHECK (away_score IS NULL OR away_score >= 0),
  elapsed_minute INTEGER CHECK (elapsed_minute IS NULL OR elapsed_minute BETWEEN 0 AND 150),
  round_label TEXT NOT NULL DEFAULT '',
  venue_name TEXT NOT NULL DEFAULT '',
  timezone_name TEXT NOT NULL DEFAULT 'UTC',
  last_score_update_at TIMESTAMPTZ,
  provider_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider_id, external_id),
  CHECK (home_team_id <> away_team_id)
);

CREATE INDEX IF NOT EXISTS idx_sports_fixtures_kickoff ON sports_fixtures(starts_at, status);
CREATE INDEX IF NOT EXISTS idx_sports_fixtures_competition ON sports_fixtures(competition_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_sports_fixtures_live ON sports_fixtures(status, starts_at) WHERE status IN ('live', 'halftime');

CREATE TABLE IF NOT EXISTS sports_fixture_events (
  id TEXT PRIMARY KEY,
  fixture_id TEXT NOT NULL REFERENCES sports_fixtures(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL REFERENCES content_providers(id) ON DELETE RESTRICT,
  external_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  elapsed_minute INTEGER CHECK (elapsed_minute IS NULL OR elapsed_minute BETWEEN 0 AND 150),
  team_id TEXT REFERENCES sports_teams(id) ON DELETE SET NULL,
  player_name TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  occurred_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider_id, external_id)
);

CREATE INDEX IF NOT EXISTS idx_sports_fixture_events_fixture ON sports_fixture_events(fixture_id, elapsed_minute);

-- A sports event may be linked to a licensed sports channel. Match data never implies broadcast rights.
CREATE TABLE IF NOT EXISTS sports_broadcast_links (
  id TEXT PRIMARY KEY,
  fixture_id TEXT NOT NULL REFERENCES sports_fixtures(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE RESTRICT,
  rights_id TEXT REFERENCES content_rights(id) ON DELETE RESTRICT,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (fixture_id, channel_id)
);


-- Register the first sports-data integration as planned. No credential or paid plan is provisioned.
INSERT INTO content_providers
  (id, slug, display_name, provider_type, status, credential_env_var, documentation_url, territory_codes, capabilities)
VALUES
  ('provider_sportmonks', 'sportmonks', 'Sportmonks Football', 'sports_data', 'planned',
   'SPORTMONKS_TOKEN', 'https://docs.sportmonks.com/v3/', ARRAY[]::text[],
   '{"fixtures":true,"live_scores":true,"events":true,"competitions":true}'::jsonb)
ON CONFLICT (slug) DO NOTHING;
