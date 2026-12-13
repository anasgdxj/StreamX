# TMDB catalog metadata staging

## Purpose

StreamX can receive movie and TV-series metadata from TMDB into a private staging queue. The integration does not create `movies` or `series` rows, does not attach a media source, and does not grant a playback entitlement or distribution right.

Metadata review and content licensing are separate decisions. An approved staging row remains a metadata draft until a future, separately reviewed publication workflow verifies the source contract, territories, platforms, validity dates, and an eligible HLS/DASH delivery source.

## Commercial permission gate

TMDB states that projects whose primary purpose is to generate revenue are commercial and require a commercial agreement. Do not use TMDB data, artwork, or API access for StreamX's commercial operation until written permission has been obtained and its permitted use is understood.

After written approval only, configure these variables on the API server:

- `TMDB_BEARER_TOKEN`: TMDB API Read Access Token. Keep it in server secrets; it is never written to PostgreSQL or returned to the browser.
- `TMDB_COMMERCIAL_APPROVED=true`: operator-controlled safety switch. This flag is not evidence of an agreement and must not be enabled before the written permission exists.

The checked-in example defaults to `TMDB_COMMERCIAL_APPROVED=false`. No key is included.

## Admin API

All routes are beneath `/api/v1/admin/supply/tmdb` and require an authenticated administrator.

- `GET /catalog/staging?status=pending_review`: list staged metadata.
- `POST /catalog/search`: search TMDB and upsert up to 20 results as `pending_review` drafts.
- `PATCH /catalog/staging/:itemId/review`: approve or reject metadata only. This action never publishes a title, creates a rights record, or attaches a stream.

Catalog search additionally requires `catalog:write`. Reviewing an item requires `roles:manage`. All review decisions are audited.

## Safety and operational behavior

- Search uses TMDB's fixed API hostname and Bearer header; clients cannot provide an arbitrary URL.
- Adult results are excluded.
- Search text, page, locale, provider status, and payload sizes are validated.
- The provider token is never returned, logged in audit details, or placed in query strings.
- Results are written only to `provider_catalog_staging`.
- Re-import updates metadata but does not silently reset a prior review decision.
- Failed syncs update the provider sync-run record with a sanitized error code.
- Approving metadata does not mean StreamX has rights to distribute the work or its artwork. It does not make an item playable.
- Metadata and artwork display must follow the approved commercial agreement and TMDB attribution requirements.

## Official references

- Authentication: https://developer.themoviedb.org/docs/authentication-application
- FAQ and commercial-use guidance: https://developer.themoviedb.org/docs/faq

TMDB's published attribution wording includes: "This product uses the TMDB API but is not endorsed or certified by TMDB." Any required logo and credits presentation must follow the agreement and current TMDB guidance.
