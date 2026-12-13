# StreamX secure HLS/DASH playback gateway

## Architecture

The playback authorization endpoint still performs the subscription, device, territory, platform, and content-rights checks before creating a playback session. When the gateway is configured, the response contains an opaque URL on the StreamX API origin rather than the upstream CDN URL.

The browser and Android player must send the session bearer token on every gateway request. The gateway then:

1. Decrypts an AES-256-GCM resource capability that binds an upstream URL to one playback session and its expiry.
2. Verifies the playback bearer token and the database-backed session on every manifest, key, initialization-fragment, and media-segment request. Custom-login playback sessions are bound to their originating user session, so logout, session revocation, and password-reset revocation stop subsequent media requests.
3. Rechecks account status and email verification, authentication-session revocation/expiry, playback-session revocation/expiry, device registration, subscription status, and (in production) active territory/platform rights.
4. Requires HTTPS and an exact hostname allowlist. Wildcards, IP-literal hosts, explicit ports, user-info, redirects, and non-HTTPS schemes are rejected.
5. Resolves DNS, rejects any private, loopback, link-local, reserved, multicast, or otherwise non-global address, and pins the HTTPS connection to the validated IP. TLS hostname verification and SNI remain enabled.
6. Does not follow redirects, forwards only an optional validated byte Range header, and does not forward the playback bearer credential upstream.
7. Detects manifests by extension, content type, and response signature so an extensionless HLS/DASH manifest is not accidentally streamed with upstream URLs intact. Rewrites HLS URI lines and URI/SERVER-URI attributes to opaque StreamX gateway paths. It rewrites supported DASH manifests through a protected BaseURL and preserves DASH template variables such as Number, Time, RepresentationID, and Bandwidth without exposing the upstream host.
8. Applies no-store response caching to protected playback resources and bounds manifest/segment sizes and upstream timeouts.

## API behavior

- POST /api/v1/playback/authorize: creates a session and returns a gateway URL when the gateway is configured.
- GET /api/v1/playback/resource/:resourceToken: serves a protected manifest or media resource.
- GET /api/v1/playback/base/:resourceToken/*: resolves relative DASH segment paths under a protected base URL.
- GET /api/v1/playback/verify-token: remains available for clients that need a standalone session verification.
- POST /api/v1/playback/revoke: revokes the database session. Subsequent resource requests fail.

The resource capability is encrypted; it does not reveal the upstream URL. It is not sufficient by itself: the bearer session token is required on each request.

## Required API environment

Set these values on the API service only:

- PLAYBACK_GATEWAY_SECRET: random secret with at least 32 characters, separate from PLAYBACK_SIGNING_SECRET.
- STREAMX_PUBLIC_API_URL: canonical public HTTPS origin of the API service, with no path, query, fragment, or non-default port.
- STREAMX_MEDIA_HOSTS: comma-separated exact hostnames that are authorized media origins. Do not use wildcard entries. Include every host used by manifests, variants, subtitles, keys, initialization fragments, and segments.

Example values (replace with real service and provider hostnames):

- STREAMX_PUBLIC_API_URL=https://streamx-api.example.com
- STREAMX_MEDIA_HOSTS=cdn.example.com,media.example.net

Do not add a hostname until its owner is an approved content provider and the distribution agreement permits StreamX to fetch and relay that content. A host allowlist is a network security control, not evidence of content rights.

The API process intentionally remains available when these settings are absent; production playback authorization fails closed with SECURE_PLAYBACK_GATEWAY_NOT_CONFIGURED. No paid CDN or proxy service is created automatically. The only unproxied exception is the explicitly enabled preview deployment: APP_URL and CORS_ORIGINS must both equal the fixed StreamX preview UI origin, and the incoming request Origin must match that exact origin. The production application origin cannot use this exception.

## Player compatibility and current limitations

- hls.js and dash.js send the bearer token only to the StreamX API origin. Rewritten manifest URLs stay on that origin.
- Android ExoPlayer receives the gateway URI and the Authorization: Bearer ... header in its Media3 descriptor.
- Native Safari HLS cannot attach this bearer header to native playlist and segment requests. The web player therefore blocks native-HLS playback through the gateway rather than falling back to an unauthenticated URL. A future secure-cookie transport is required for native Safari.
- DASH manifests with more than one BaseURL, xml:base, DRM/ContentProtection, dynamic BaseURL templates, or relative traversal paths are rejected rather than rewritten ambiguously. The current adapter supports one BaseURL or a root-derived base and absolute resource attributes. Complex multi-CDN MPDs require a dedicated parser/adapter before use.
- Provider-specific request headers/cookies, DRM license servers, FairPlay/Widevine/PlayReady license exchange, and key rotation are not implemented by this gateway. Do not add encrypted/DRM sources until the licensed provider integration and DRM contract are implemented.
- A resource URL is valid only while its playback session is valid. Session revocation and entitlement changes are checked on subsequent requests; already downloaded bytes cannot be recalled.

## Security verification

Automated tests cover:
- Encrypted resource tokens and tamper rejection.
- HLS URI and URI-attribute rewriting without exposing the upstream hostname.
- DASH BaseURL rewriting for the supported manifest shape.
- Exact hostname allowlisting and HTTPS-only URL policy.
- Public-address filtering for IPv4/IPv6 special-purpose ranges.
- Gateway authorization response contains only an opaque API-origin URL.
- Missing bearer token and revoked sessions cannot fetch a media resource.

A real provider end-to-end playback test is still required after an authorized media provider, a source URL, and production environment settings are supplied. The gateway implementation alone does not establish streaming rights.
