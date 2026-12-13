-- TMDB metadata is staged for review and is never published as playable media.
-- The commercial-approval environment gate is an operational safeguard, not proof of a licence.

CREATE TABLE IF NOT EXISTS provider_catalog_staging (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES content_providers(id) ON DELETE RESTRICT,
  external_id TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
  language TEXT NOT NULL,
  title TEXT NOT NULL,
  original_title TEXT NOT NULL DEFAULT '',
  overview TEXT NOT NULL DEFAULT '',
  release_date TEXT NOT NULL DEFAULT '',
  poster_path TEXT NOT NULL DEFAULT '',
  backdrop_path TEXT NOT NULL DEFAULT '',
  popularity DOUBLE PRECISION,
  vote_average DOUBLE PRECISION,
  vote_count INTEGER NOT NULL DEFAULT 0 CHECK (vote_count >= 0),
  adult BOOLEAN NOT NULL DEFAULT FALSE,
  metadata_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  review_status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (review_status IN ('pending_review', 'approved', 'rejected')),
  review_notes TEXT NOT NULL DEFAULT '',
  reviewed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider_id, external_id, media_type, language)
);

CREATE INDEX IF NOT EXISTS idx_provider_catalog_staging_review
  ON provider_catalog_staging(review_status, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_provider_catalog_staging_provider
  ON provider_catalog_staging(provider_id, media_type, last_seen_at DESC);

INSERT INTO content_providers
  (id, slug, display_name, provider_type, status, credential_env_var, documentation_url, territory_codes, capabilities)
VALUES
  ('provider_tmdb', 'tmdb', 'The Movie Database (TMDB)', 'metadata', 'planned',
   'TMDB_BEARER_TOKEN', 'https://developer.themoviedb.org/docs', ARRAY[]::text[],
   '{"movieSearch":true,"tvSearch":true,"metadataStaging":true,"playbackRights":false}'::jsonb)
ON CONFLICT (slug) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  credential_env_var = EXCLUDED.credential_env_var,
  documentation_url = EXCLUDED.documentation_url,
  capabilities = EXCLUDED.capabilities,
  updated_at = NOW();
