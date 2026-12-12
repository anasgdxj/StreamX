# StreamX — Global Live TV, Movies & Series Platform (Phase 2 Production Architecture)

StreamX is a full-stack commercial streaming and subscription platform supporting **Arabic (RTL)**, **English**, and **Turkish**, adaptive **HLS (`.m3u8`)** and **MPEG-DASH (`.mpd`)** playback, server-enforced device session limits, PostgreSQL persistence, 5-tier RBAC administration, single-use activation codes, and Stripe checkout + signed webhook fulfillment.

## Architecture Overview

- **Frontend (`src/`)**: React 19 + TypeScript + Tailwind CSS v4 + `hls.js` + `dashjs` + unified `/api/v1/*` client (`src/lib/apiClient.ts`) with in-memory session token handling + optional Firebase Google Sign-In.
- **Database (`src/db/`)**: Full PostgreSQL schema and ordered SQL migrations (`src/db/migrations/0001_initial_schema.sql`, `0002_seed_rbac_and_catalog.sql`) covering 22+ core tables (`users`, `user_profiles`, `roles`, `permissions`, `role_permissions`, `user_sessions`, `auth_tokens`, `user_devices`, `subscriptions`, `subscription_plans`, `payments`, `webhook_events`, `activation_codes`, `channels`, `channel_categories`, `countries`, `movies`, `series`, `seasons`, `episodes`, `genres`, `movie_genres`, `series_genres`, `media_sources`, `watch_history`, `favorites`, `notifications`, `admin_audit_logs`, `schema_migrations`).
  - **External PostgreSQL**: Automatically connects via `pg.Pool` when `DATABASE_URL` or `PGHOST` / `PGUSER` / `PGDATABASE` environment variables are provided.
  - **Local PostgreSQL Engine**: Automatically falls back to the embedded PostgreSQL WASM engine (`@electric-sql/pglite` stored in `.streamx-pgdata/`, or in-memory during automated tests) when no external PostgreSQL server is configured, executing the exact same SQL DDL, constraints, transactions, and queries.
- **Backend (`server.ts`, `src/server/`)**: Modular Express API (`/api/v1/*`) designed for **Web**, **Android**, and **Android TV** clients:
  - **Auth & Sessions (`/api/v1/auth/*`)**: Email registration with Resend delivery, one-time email verification and password-reset codes, `scrypt` password hashing, 5-attempt / 15-minute brute-force lockout (`423`), verified-email login enforcement, password reset with full session revocation, verification-code resend, session listing/revocation, and optional Firebase ID token exchange.
  - **Account & Engagement (`/api/v1/account/*`)**: Profile language/currency settings, linked devices with slot enforcement, favorites, watch history progress, and notifications.
  - **Catalog & Playback (`/api/v1/catalog`, `/api/v1/playback/authorize`)**: Public catalog endpoints strip stream URLs. Development/test playback currently returns upstream URLs for integration testing. **Production playback intentionally fails closed with `503 SECURE_PLAYBACK_DELIVERY_NOT_CONFIGURED`** because a signed API token does not protect HLS/DASH manifests and segments hosted by a third party. Production playback must remain disabled until a server-side/edge gateway validates each manifest/segment request or a licensed provider supplies equivalent signed delivery.
  - **Subscriptions & Payments (`/api/v1/subscriptions/*`, `/api/v1/payments/*`)**: Monthly, Quarterly (3-month), and Annual plans; atomic activation-code redemption; `Idempotency-Key` checkout creation; HMAC-verified Stripe webhook (`/api/v1/payments/webhook/stripe`) with `webhook_events.event_id` idempotency.
  - **Admin Console & RBAC (`/api/v1/admin/*`)**: Backend-enforced 5-tier RBAC (`super_admin`, `admin`, `content_manager`, `support`, `user`) with immutable `admin_audit_logs`.

## Security Controls

- **Sliding-window rate limiting** on auth, billing, and API routes.
- **Strict input validation** using `zod` schemas and `$1, $2` parameterized SQL queries across all endpoints.
- **Media source URL admission control** rejects non-HTTPS URLs, credentials, explicit ports, fragments, IP literals, localhost/private-style hostnames; production additionally requires exact host matches in `STREAMX_MEDIA_HOSTS`. This is an ingestion safeguard, not a substitute for DNS-pinned fetching or a manifest/segment proxy.
- **CORS origin allowlist**: production trusts only explicit `APP_URL` and `CORS_ORIGINS` values; request `Host` and forwarded-host headers cannot expand the allowlist. Development may use the request host and localhost.
- **Media source confidentiality**: `media_sources` rows never leave public catalog endpoints. Production playback is disabled until secure delivery is implemented; do not enable direct upstream URLs as a workaround. Frontend cannot mutate subscription or payment state directly.
- **Production startup guard**: Production requires an external PostgreSQL connection, `STREAMX_SUPER_ADMIN_EMAIL`, `RESEND_API_KEY`, `STREAMX_EMAIL_FROM` (a sender address verified by Resend), and independent session/playback signing secrets of at least 32 characters. The configured owner email must be verified by Firebase before receiving the initial super-admin role.
- **Firebase identity linking**: Firebase ID-token exchange requires a verified email, rejects UID/email conflicts and ambiguous account matches, and locks the selected PostgreSQL account row while linking.
- **Transactional auth email**: Resend sends Arabic, English, or Turkish verification and password-reset codes. Verification codes expire after 24 hours; reset codes expire after 20 minutes. The API stores only SHA-256 token hashes, invalidates previous outstanding codes when a replacement is issued, and locks token rows while consuming them to prevent concurrent replay. Production never returns raw tokens in API responses.

## Local Setup, Migrations & Tests

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables (see `.env.example`):
   - `DATABASE_URL` or `PGHOST`/`PGPORT`/`PGUSER`/`PGPASSWORD`/`PGDATABASE` (required in production; local embedded PostgreSQL is development/test only)
   - `PGSSL=true` (required in production; database traffic remains encrypted). Keep `PGSSL_REJECT_UNAUTHORIZED=true` for externally trusted certificates. For Render internal PostgreSQL URLs that use self-signed private-network TLS certificates, set `PGSSL_REJECT_UNAUTHORIZED=false`; TLS remains enabled, but the certificate identity is not verified.
  - `FIREBASE_PROJECT_ID` (Firebase project used by the Admin SDK; set this to the same project used by the browser Firebase config).
   - `SESSION_SIGNING_SECRET` & `PLAYBACK_SIGNING_SECRET` (required in production; each at least 32 characters)
   - `STREAMX_SUPER_ADMIN_EMAIL` (required in production; verified Firebase email for initial super-admin)
   - `RESEND_API_KEY` and `STREAMX_EMAIL_FROM` (required in production; use a verified sender domain/address in Resend)
   - `STREAMX_MEDIA_HOSTS` (required before production catalog media URLs are accepted; exact comma-separated HTTPS hostnames)
   - `STRIPE_SECRET_KEY` & `STRIPE_WEBHOOK_SECRET` (required for live Stripe Checkout & webhooks)
   - `APP_URL` & `CORS_ORIGINS`
3. Run PostgreSQL migrations & initial RBAC/catalog seeding:
   ```bash
   npm run migrate
   ```
4. Run unit + full-stack backend integration tests:
   ```bash
   npm test
   ```
5. Start the full-stack server (Express + Vite on port `3000`):
   ```bash
   npm run dev
   ```
6. Build & start in production:
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```

## RBAC Roles Matrix

| Role | Access Scope |
| --- | --- |
| `super_admin` | Full system access including `roles:manage`, admin grants, catalog, plans, codes, audit logs |
| `admin` | Dashboard, users (`users:write`), subscriptions (`subscriptions:manage`), plans, codes, catalog, notifications |
| `content_manager` | Dashboard, Live TV channels, movies, series, episodes, countries, categories (`catalog:write`) |
| `support` | Dashboard, read users (`users:read`), create/revoke activation codes (`codes:manage`), send notifications |
| `user` | Standard subscriber/viewer account (`403` on all `/api/v1/admin/*` endpoints) |
