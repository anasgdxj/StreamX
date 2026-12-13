# StreamX Content Supply & Launch Integration

## Decision

StreamX will use a provider-neutral ingestion architecture. The platform must not depend on a single catalog vendor, and metadata, sports data, video delivery, and content rights are separate concerns.

The database foundation is migration `0005_content_provider_and_sports_foundation.sql`. Provider secrets belong in Render environment variables; never store API tokens in PostgreSQL or expose them to the browser.

## Provider lanes

### 1. Film and series metadata

Use a commercial metadata agreement before using a metadata API in a revenue-generating product. TMDB's own FAQ distinguishes commercial projects from non-commercial developer use and directs commercial products to its sales team. Metadata/image permission does not grant the right to stream the underlying film or series.

Candidate: TMDB commercial API, subject to written approval and the permitted territories, attribution, image, caching, and display terms.

Credential variable after approval: `TMDB_API_KEY` (server-side only).

### 2. Sports data

Recommended first integration: Sportmonks Football API. Its published offering includes fixtures, schedules, results, live scores, and match events; the provider publishes plan limits by selected leagues. Start with the competitions StreamX actually intends to cover, rather than importing every league.

Alternative: API-FOOTBALL. Its official documentation exposes fixtures, standings, events and live fixture updates; coverage varies by competition and must be checked before promising a league.

Credential variable after account selection: `SPORTMONKS_TOKEN` or `API_FOOTBALL_KEY` (server-side only). Do not configure both until there is a real failover requirement.

The first adapter is implemented at `src/server/services/sportmonksService.ts`. Migration `0005` pre-registers a planned provider with slug `sportmonks` and secret name `SPORTMONKS_TOKEN`; it does not create an account, purchase a plan, or add a credential. Configure that secret in the API service environment to enable synchronization. The admin sync action is `POST /api/v1/admin/supply/sports/sync` with `{ startDate, endDate }` (internal maximum 31 days). It follows cursor pagination (with offset-pagination fallback), separately refreshes the in-play livescores endpoint, upserts competitions/teams/fixtures/events, and records sync history in the admin panel. Public read-only routes expose match metadata and events without stream URLs. The provider token is sent in the Authorization header and is never returned to the browser or placed in a request URL/log.

A scheduled runner is also implemented as `npm run sports:sync` (`src/server/scripts/syncSportmonks.ts`). It syncs today and tomorrow in `STREAMX_SPORTS_TIMEZONE` (defaults to `Europe/Istanbul`) and refreshes in-play scores, with database locking, sync history, partial-failure reporting, and explicit connection cleanup. It is ready for a Render Cron Job, but no recurring service has been created or enabled. Render's current documentation says Cron Jobs have a minimum $1/month charge and are billed by active run time; a five-minute schedule is an optional operating decision, not a free background process. For an approved Render setup, the suggested command is `npm run sports:sync` on a `*/5 * * * *` UTC schedule, with the same database connection variables as the API plus the provider token. Render bills Cron Jobs by active run time and currently sets a $1/month minimum per Cron Job service, so this recurring service has deliberately not been created or enabled without spending approval. Until it is provisioned, the admin panel remains the manual trigger and the public match page refreshes its cached database view once per minute. For an operator-managed Render Cron Job, the same sync pipeline can be run with `npm run sports:sync`; set `STREAMX_SPORTS_TIMEZONE=Europe/Istanbul` (or the target operating timezone) and schedule it only after the account's plan and request quotas are confirmed. This repository change does not create or enable a recurring job.

Important: a sports-data API provides match information, not live television rights. Scores, lineups, fixtures, and match events can be displayed under the data provider's contract; video requires a separate broadcaster/distributor agreement.

### 3. Film, series, and live-channel video rights

This is a separate procurement track. StreamX needs a distributor, content aggregator, broadcaster, or rights holder that explicitly authorizes subscription streaming in the target territories and on the intended devices. The agreement must state:
- exact titles/channels/events and territories;
- SVOD/TVOD/AVOD or live retransmission rights as applicable;
- web, Android, and Android TV rights;
- permitted concurrent streams, resolution, DRM, geoblocking, and CDN;
- start/end dates, takedown obligations, reporting, and commercial terms.

No provider has been selected or contracted yet. The platform must therefore support provider onboarding and ingestion now, but must not invent a production catalog or expose sample streams as commercial titles.

### 4. Secure video delivery

Use a licensed delivery provider or implement a server/edge gateway that protects every HLS/DASH manifest, segment, initialization fragment, and encryption key. A signed API authorization token alone is insufficient. The current production API intentionally fails closed until this is complete.

## Publishing and rights policy

- Metadata can be imported into draft records.
- Assets and streams remain unpublished until a human admin records and approves a matching rights record for each territory and platform.
- A rights record must have an active status and valid time window before the item can be published or played.
- Production playback authorization now checks the exact target type/ID, territory, registered device platform, active status, and validity window before creating a playback session. A channel requires the live-streaming entitlement; a movie or episode requires the subscription-streaming entitlement. Admin subscription bypass does not bypass rights.
- A first single-market deployment must explicitly set `STREAMX_DEFAULT_TERRITORY_CODE` (for example `TR` only when the licence is valid for Türkiye). For per-viewer geography, `STREAMX_TRUST_CF_IP_COUNTRY=true` makes the API require Cloudflare's `CF-IPCountry` header instead; do not enable this until the Render origin is restricted so clients cannot bypass Cloudflare and spoof that header. If no trusted territory can be resolved, playback fails closed.
- Production currently remains closed earlier in the request with `503 SECURE_PLAYBACK_DELIVERY_NOT_CONFIGURED`; rights checks are an additional gate and do not replace the still-required secure HLS/DASH delivery gateway.
- Sports fixture data may be shown without a broadcast link; never label a match as watchable unless a separately licensed broadcast channel is linked.
- Provider outages must not fabricate fixtures, scores, availability, or stream status.
- Store provider IDs and sync history so catalog updates are repeatable and idempotent.
- API keys stay in server environment variables; redact credentials and full upstream URLs from logs.

## Launch order (payment intentionally last)

1. Complete catalog ingestion and admin workflows for movies, series, seasons, episodes, channels, genres, posters, and provider mappings.
2. Add sports competition/team/fixture ingestion and match-centre UI.
3. Add rights approval and territory/platform enforcement to publication and playback.
4. Integrate the selected licensed video delivery provider and verify protected playback on web and Android TV.
5. Run operational checks: backups, migrations, monitoring, takedown workflow, security tests, load tests, and legal pages.
6. Only then configure the payment adapter, webhooks, sandbox, and live checkout.

## Current external dependencies

- TMDB commercial API approval: not obtained.
- Film/series distributor and content rights: not obtained.
- Sportmonks integration code: implemented but not connected; its API account/plan and server token are not configured.
- Live sports broadcast rights: not obtained.
- Secure production playback gateway/provider: not complete.
- Payment provider: deliberately deferred.

This document describes integration readiness and does not represent that any provider account, license, API key, or broadcast right has been purchased or activated.
