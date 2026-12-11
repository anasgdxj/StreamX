# Secure Playback Gateway — Production Acceptance Design

## Current release gate

Production playback must remain disabled. The current authorization endpoint deliberately returns `503 SECURE_PLAYBACK_DELIVERY_NOT_CONFIGURED` in production because returning a signed session token alongside an upstream HLS/DASH URL does not protect the manifest, segments, initialization fragments, or encryption keys.

Do not remove this guard until every requirement below is implemented and verified end-to-end.

## Implemented session controls (not a delivery gateway)

The current branch now persists playback sessions in PostgreSQL. Each signed token carries an opaque session ID, and the API records the associated account (when present), device, target, preview/admin flags, expiry, and revocation state. The verification endpoint rejects missing, expired, mismatched, or revoked session records; for paid non-admin sessions it also re-checks the active subscription and registered device. The session owner can revoke the token through the dedicated revoke endpoint.

These controls improve entitlement/session revocation, but they do not proxy or protect upstream media resources. The authorization response still contains an upstream stream URL in non-production environments. Production playback must remain disabled until a delivery provider or gateway returns only provider-owned protected playback URLs and protects every manifest, segment, initialization fragment, and key.

## Trust model

The browser, Android client, TV client, catalog payload, and incoming playback request are untrusted. A client may request playback only for a catalog asset identified by `targetType` and `targetId`. It must never choose an arbitrary upstream URL or supply a proxy destination.

The gateway resolves the asset's stored media source on the server. It then independently checks:
- the authenticated account and session;
- current subscription entitlement (or an explicitly enabled free-preview entitlement);
- the registered device and current plan device limit;
- the source/asset relationship and its active publication state;
- the signed playback session and its expiration.

A playback token must be bound to the user, device, target, and opaque asset identifiers. Do not place the upstream URL inside the client-visible token.

## Upstream request safety

A production fetcher must:
1. Accept only HTTPS URLs on exact, administrator-configured hostnames.
2. Reject user-info, fragments, non-approved ports, IP literals, localhost, private, loopback, link-local, multicast, reserved, and metadata-service addresses.
3. Resolve both A and AAAA records before connecting; reject the host if any answer is non-public.
4. Pin the connection to the validated address while preserving the original hostname for TLS SNI and certificate verification. Re-check DNS at the configured TTL and prevent DNS rebinding between validation and connect.
5. Disable redirects. If a provider requires redirects, validate every hop with the same hostname, DNS, and address policy before following it.
6. Apply connection/read timeouts, response-size limits for manifests and keys, bounded concurrency, and per-account/device rate limits.
7. Restrict methods and headers. Do not forward cookies, Authorization headers, or arbitrary client headers to the upstream.
8. Validate upstream status, content type, and response size before forwarding. Handle cancellation and client disconnects without leaving upstream streams open.

URL admission at catalog-write time is only a first filter; it is not proof that a URL is safe to fetch later.

## HLS requirements

Use a parser that understands HLS syntax; do not rewrite playlists with broad regular expressions. Resolve every relative URI against the current manifest URL and rewrite all resource references to gateway-owned opaque asset paths.

The implementation must cover, at minimum:
- master-playlist variant and rendition URI lines;
- `EXT-X-KEY` and `EXT-X-SESSION-KEY` URI attributes;
- `EXT-X-MAP` URI attributes;
- `EXT-X-I-FRAME-STREAM-INF` URI attributes;
- media segment lines, including nested playlists and byte-range playlists;
- LL-HLS parts, preload hints, and rendition reports if the selected provider emits them.

Every rewritten resource must be independently authorized. Encryption keys must never be exposed through the catalog API or direct upstream URLs. If key delivery or a playlist feature cannot be safely rewritten, reject that asset rather than partially proxying it.

## DASH requirements

Parse XML with external entity resolution disabled. Rewrite `BaseURL`, `SegmentTemplate` media/initialization references, and `SegmentURL` media/index references to gateway-owned asset paths. Handle inherited BaseURL and nested Period/AdaptationSet/Representation scopes correctly. Do not use regex-based XML rewriting.

DRM license requests require a separate provider-specific contract and authorization path. Do not proxy arbitrary license URLs or arbitrary POST requests.

## Client-facing contract

The player receives only:
- a gateway manifest URL;
- a short-lived session token or signed URL that is scoped to that session;
- expiry metadata and the supported playback protocol.

It must not receive `media_sources.stream_url`, a provider origin, or upstream query credentials. Tokens should be short-lived, integrity-protected, rotated by key ID, and rejected for a different user, device, target, asset, or HTTP method.

The gateway must return non-cacheable authorization errors. Public cache layers must not cache private manifests, segments, or keys across users. Any shared segment cache must be keyed by immutable content identity and must not bypass entitlement checks.

## Required verification

Before enabling production playback, add automated integration tests for:
- user, subscription, device, expiry, and target mismatch;
- revoked/expired sessions and entitlement changes;
- host allowlist mismatch, private IPv4/IPv6, DNS rebinding, and redirect-to-private-host attempts;
- malformed, oversized, and recursively nested HLS manifests;
- every supported HLS URI attribute and relative path variant;
- DASH BaseURL inheritance and SegmentTemplate/SegmentURL rewriting;
- upstream timeout, 4xx/5xx, bad content type, oversized body, and client disconnect;
- no upstream URL, key URL, or credential leaks in JSON, logs, or error messages;
- concurrent segment requests and bounded memory/concurrency.

## Preferred delivery decision

Prefer a licensed streaming provider or CDN that natively issues user/device-scoped signed playback URLs and supports the required HLS/DASH features. Implement a custom gateway only when the deployment platform can guarantee pinned upstream connections and the full manifest/segment rewrite contract above.

A hostname allowlist plus a signed API token is not sufficient. Keep production playback closed until a provider or gateway satisfies this document.
