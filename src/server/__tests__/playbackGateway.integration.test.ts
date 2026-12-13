import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test, { after, before } from 'node:test';
import { dbQuery, ensureDbReady, resetTestDatabase } from '../../db/database.ts';
import { createApiApp } from '../../../server.ts';
import {
  detectPlaybackManifestKind,
  isAllowedGatewayUrl,
  isPublicMediaIp,
  isPlaybackGatewayConfigured,
  resolvePlaybackBaseResourceUrl,
  rewriteDashManifest,
  rewriteHlsManifest,
  signPlaybackResource,
  verifyPlaybackResource,
} from '../services/playbackGateway.ts';

process.env.NODE_ENV = 'test';
process.env.STREAMX_PG_MEMORY = '1';
process.env.SESSION_SIGNING_SECRET = 'gateway-test-session-secret-32-chars';
process.env.PLAYBACK_SIGNING_SECRET = 'gateway-test-playback-secret-32-chars';

let baseUrl = '';
let closeServer: () => Promise<void>;

async function api(
  method: string,
  pathname: string,
  options?: { token?: string; body?: unknown; headers?: Record<string, string> },
) {
  const headers: Record<string, string> = { ...(options?.headers ?? {}) };
  if (options?.token) headers.Authorization = 'Bearer ' + options.token;
  let body: string | undefined;
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const response = await fetch(baseUrl + pathname, { method, headers, body });
  const responseText = await response.text();
  let json: Record<string, unknown> = {};
  try {
    json = responseText ? JSON.parse(responseText) as Record<string, unknown> : {};
  } catch {
    json = { raw: responseText };
  }
  return { status: response.status, json };
}

async function registerAndLogin(email: string) {
  const registration = await api('POST', '/api/v1/auth/register', {
    body: { email, password: 'GatewayPass!2026', displayName: 'Gateway Test User', preferredLang: 'en' },
  });
  assert.equal(registration.status, 201);
  const verification = await api('POST', '/api/v1/auth/verify-email', {
    body: { token: String(registration.json.devVerificationToken || '') },
  });
  assert.equal(verification.status, 200);
  const login = await api('POST', '/api/v1/auth/login', {
    body: {
      email,
      password: 'GatewayPass!2026',
      deviceId: 'dev-' + email,
      deviceName: 'Gateway Test Browser',
      platform: 'web',
    },
  });
  assert.equal(login.status, 200);
  return {
    userId: String((login.json.user as Record<string, unknown>).uid),
    token: String(login.json.token),
    deviceId: 'dev-' + email,
  };
}

before(async () => {
  process.env.PLAYBACK_GATEWAY_SECRET = 'gateway-encryption-secret-with-32-plus-characters';
  process.env.STREAMX_PUBLIC_API_URL = 'https://api.streamx.test/';
  process.env.STREAMX_MEDIA_HOSTS = 'test-streams.mux.dev,bitdash-a.akamaihd.net';
  delete process.env.STREAMX_ENFORCE_CONTENT_RIGHTS;
  delete process.env.STREAMX_TRUST_CF_IP_COUNTRY;
  await resetTestDatabase();
  await ensureDbReady();
  const server = createApiApp().listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address() as AddressInfo;
  baseUrl = 'http://127.0.0.1:' + address.port;
  closeServer = () => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

after(async () => {
  await closeServer();
  await resetTestDatabase();
});

test('secure playback gateway encrypts and rewrites manifests, enforces sessions, and rechecks entitlements', async () => {
  const sessionId = '11111111-1111-4111-8111-111111111111';
  const expiresAt = Date.now() + 60_000;

  assert.equal(isAllowedGatewayUrl('https://media.example.com/master.m3u8'), false);
  assert.equal(isAllowedGatewayUrl('https://test-streams.mux.dev/master.m3u8'), true);
  assert.equal(isAllowedGatewayUrl('http://test-streams.mux.dev/master.m3u8'), false);
  assert.equal(isAllowedGatewayUrl('https://test-streams.mux.dev:8443/master.m3u8'), false);
  assert.equal(isPublicMediaIp('8.8.8.8'), true);
  assert.equal(isPublicMediaIp('127.0.0.1'), false);
  assert.equal(isPublicMediaIp('169.254.169.254'), false);
  assert.equal(isPublicMediaIp('192.0.2.1'), false);
  assert.equal(isPublicMediaIp('::1'), false);
  assert.equal(isPublicMediaIp('2001:4860:4860::8888'), true);
  assert.equal(isPublicMediaIp('64:ff9b::a9fe:a9fe'), false);
  assert.equal(isPublicMediaIp('3fff::1'), false);

  const signingSecret = process.env.PLAYBACK_SIGNING_SECRET;
  process.env.PLAYBACK_SIGNING_SECRET = process.env.PLAYBACK_GATEWAY_SECRET;
  assert.equal(isPlaybackGatewayConfigured(), false);
  process.env.PLAYBACK_SIGNING_SECRET = signingSecret || '';

  const capability = signPlaybackResource({
    mode: 'resource',
    sessionId,
    upstreamUrl: 'https://test-streams.mux.dev/master.m3u8',
    expiresAt,
  });
  assert.equal(verifyPlaybackResource(capability)?.upstreamUrl, 'https://test-streams.mux.dev/master.m3u8');
  assert.equal(verifyPlaybackResource(capability + 'tampered'), null);

  assert.equal(
    detectPlaybackManifestKind(
      new URL('https://test-streams.mux.dev/opaque'),
      'application/octet-stream',
      Buffer.from('#EXTM3U'),
    ),
    'hls',
  );
  assert.equal(
    detectPlaybackManifestKind(
      new URL('https://test-streams.mux.dev/opaque'),
      'application/octet-stream',
      Buffer.from('<?xml version="1.0"?><MPD type="static">'),
    ),
    'dash',
  );

  const hls = [
    '#EXTM3U',
    '#EXT-X-KEY:METHOD=AES-128,URI="keys/key.bin"',
    '#EXT-X-FOO:SERVER-URI="steering.json"',
    '#EXTINF:6,',
    'segments/0001.ts',
  ].join('\n');
  const rewrittenHls = rewriteHlsManifest(
    hls,
    'https://test-streams.mux.dev/live/master.m3u8',
    sessionId,
    expiresAt,
    'https://api.streamx.test',
  );
  assert.equal(rewrittenHls.includes('test-streams.mux.dev'), false);
  const hlsTokens = [...rewrittenHls.matchAll(/playback\/resource\/([A-Za-z0-9._-]+)/g)].map((match) => match[1]);
  assert.equal(hlsTokens.length, 3);
  assert.equal(verifyPlaybackResource(hlsTokens[0])?.upstreamUrl, 'https://test-streams.mux.dev/live/keys/key.bin');
  assert.equal(verifyPlaybackResource(hlsTokens[1])?.upstreamUrl, 'https://test-streams.mux.dev/live/steering.json');
  assert.equal(verifyPlaybackResource(hlsTokens[2])?.upstreamUrl, 'https://test-streams.mux.dev/live/segments/0001.ts');

  const dash = '<?xml version="1.0"?><MPD type="static"><Period><AdaptationSet><Representation><SegmentTemplate media="https://bitdash-a.akamaihd.net/vod/chunk-$Number%05d$.m4s" initialization="init.mp4" /></Representation></AdaptationSet></Period></MPD>';
  const rewrittenDash = rewriteDashManifest(
    dash,
    'https://bitdash-a.akamaihd.net/vod/manifest.mpd',
    sessionId,
    expiresAt,
    'https://api.streamx.test',
  );
  assert.equal(rewrittenDash.includes('bitdash-a.akamaihd.net'), false);
  assert.equal(rewrittenDash.includes('chunk-$Number%05d$.m4s'), true);
  const dashTemplateToken = rewrittenDash.match(/playback\/base\/([A-Za-z0-9._-]+)\/chunk-/)?.[1];
  assert.ok(dashTemplateToken);
  assert.equal(verifyPlaybackResource(dashTemplateToken)?.upstreamUrl, 'https://bitdash-a.akamaihd.net/vod/');
  assert.equal(
    resolvePlaybackBaseResourceUrl('https://bitdash-a.akamaihd.net/vod/?sig=abc', 'chunk-1.m4s'),
    'https://bitdash-a.akamaihd.net/vod/chunk-1.m4s?sig=abc',
  );
  assert.throws(
    () => resolvePlaybackBaseResourceUrl(
      'https://bitdash-a.akamaihd.net/vod/?sig=abc',
      'chunk-1.m4s?sig=attacker',
    ),
    /MEDIA_RESOURCE_QUERY_OVERRIDE_BLOCKED/,
  );
  assert.throws(
    () => resolvePlaybackBaseResourceUrl('https://bitdash-a.akamaihd.net/vod/', '../private.mpd'),
    /MEDIA_RESOURCE_PATH_OUTSIDE_BASE/,
  );
  assert.throws(
    () => rewriteDashManifest(
      '<MPD><Period><ContentProtection schemeIdUri="urn:uuid:test" /></Period></MPD>',
      'https://bitdash-a.akamaihd.net/manifest.mpd',
      sessionId,
      expiresAt,
      'https://api.streamx.test',
    ),
    /DASH_DRM_UNSUPPORTED/,
  );

  const guestAuthorization = await api('POST', '/api/v1/playback/authorize', {
    body: {
      targetType: 'channel',
      targetId: 'ch_streamx_news_intl',
      deviceId: 'gateway-guest-device',
    },
  });
  assert.equal(guestAuthorization.status, 200);
  assert.equal(guestAuthorization.json.authorized, true);
  assert.equal(String(guestAuthorization.json.streamUrl).startsWith('https://api.streamx.test/api/v1/playback/resource/'), true);
  assert.equal(String(guestAuthorization.json.streamUrl).includes('test-streams.mux.dev'), false);
  const guestResourcePath = new URL(String(guestAuthorization.json.streamUrl)).pathname;
  const guestPlaybackToken = String(guestAuthorization.json.playbackToken);
  const missingBearer = await api('GET', guestResourcePath);
  assert.equal(missingBearer.status, 401);
  assert.equal(missingBearer.json.raw, 'INVALID_PLAYBACK_CREDENTIAL');

  const guestRevocation = await api('POST', '/api/v1/playback/revoke', { token: guestPlaybackToken });
  assert.equal(guestRevocation.status, 200);
  assert.equal(guestRevocation.json.revoked, true);
  const afterGuestRevocation = await api('GET', guestResourcePath, { token: guestPlaybackToken });
  assert.equal(afterGuestRevocation.status, 401);
  assert.equal(afterGuestRevocation.json.raw, 'PLAYBACK_SESSION_REVOKED_OR_EXPIRED');

  const paidViewer = await registerAndLogin('gateway-paid@streamx.test');
  await dbQuery(
    "INSERT INTO subscriptions (id, user_id, plan_id, status, payment_provider, expires_at) VALUES ('gateway-paid-subscription', $1, 'plan_essential_monthly', 'active', 'admin_grant', NOW() + INTERVAL '30 days')",
    [paidViewer.userId],
  );
  const paidAuthorization = await api('POST', '/api/v1/playback/authorize', {
    token: paidViewer.token,
    body: {
      targetType: 'channel',
      targetId: 'ch_arabia_cinema',
      deviceId: paidViewer.deviceId,
    },
  });
  assert.equal(paidAuthorization.status, 200);
  assert.equal(String(paidAuthorization.json.streamUrl).includes('bitdash-a.akamaihd.net'), false);
  const paidResourcePath = new URL(String(paidAuthorization.json.streamUrl)).pathname;
  const paidPlaybackToken = String(paidAuthorization.json.playbackToken);
  await dbQuery(
    "UPDATE subscriptions SET status='expired', expires_at=NOW() - INTERVAL '1 minute' WHERE id='gateway-paid-subscription'",
  );
  const expiredEntitlement = await api('GET', paidResourcePath, { token: paidPlaybackToken });
  assert.equal(expiredEntitlement.status, 403);
  assert.equal(expiredEntitlement.json.raw, 'SUBSCRIPTION_REQUIRED');

  await dbQuery(
    "UPDATE subscriptions SET status='active', expires_at=NOW() + INTERVAL '30 days' WHERE id='gateway-paid-subscription'",
  );
  const secondPaidAuthorization = await api('POST', '/api/v1/playback/authorize', {
    token: paidViewer.token,
    body: {
      targetType: 'channel',
      targetId: 'ch_arabia_cinema',
      deviceId: paidViewer.deviceId,
    },
  });
  assert.equal(secondPaidAuthorization.status, 200);
  const secondPaidResourcePath = new URL(String(secondPaidAuthorization.json.streamUrl)).pathname;
  const secondPaidPlaybackToken = String(secondPaidAuthorization.json.playbackToken);
  const logout = await api('POST', '/api/v1/auth/logout', { token: paidViewer.token });
  assert.equal(logout.status, 200);
  const afterAuthLogout = await api('GET', secondPaidResourcePath, { token: secondPaidPlaybackToken });
  assert.equal(afterAuthLogout.status, 401);
  assert.equal(afterAuthLogout.json.raw, 'AUTH_SESSION_REVOKED_OR_EXPIRED');

  const suspendedViewer = await registerAndLogin('gateway-suspended@streamx.test');
  await dbQuery(
    "INSERT INTO subscriptions (id, user_id, plan_id, status, payment_provider, expires_at) VALUES ('gateway-suspended-subscription', $1, 'plan_essential_monthly', 'active', 'admin_grant', NOW() + INTERVAL '30 days')",
    [suspendedViewer.userId],
  );
  const suspendedAuthorization = await api('POST', '/api/v1/playback/authorize', {
    token: suspendedViewer.token,
    body: {
      targetType: 'channel',
      targetId: 'ch_arabia_cinema',
      deviceId: suspendedViewer.deviceId,
    },
  });
  assert.equal(suspendedAuthorization.status, 200);
  const suspendedResourcePath = new URL(String(suspendedAuthorization.json.streamUrl)).pathname;
  const suspendedPlaybackToken = String(suspendedAuthorization.json.playbackToken);
  await dbQuery("UPDATE users SET status='suspended' WHERE id=$1", [suspendedViewer.userId]);
  const suspendedAccountPlayback = await api('GET', suspendedResourcePath, { token: suspendedPlaybackToken });
  assert.equal(suspendedAccountPlayback.status, 403);
  assert.equal(suspendedAccountPlayback.json.raw, 'ACCOUNT_NOT_ACTIVE');

  const previousAdminEmail = process.env.STREAMX_SUPER_ADMIN_EMAIL;
  const previousTmdbToken = process.env.TMDB_BEARER_TOKEN;
  const previousTmdbFlag = process.env.TMDB_COMMERCIAL_APPROVED;
  const previousSportsToken = process.env.SPORTMONKS_TOKEN;
  process.env.STREAMX_SUPER_ADMIN_EMAIL = 'gateway-admin@streamx.test';
  process.env.TMDB_BEARER_TOKEN = 'tmdb-secret-must-not-be-returned';
  process.env.TMDB_COMMERCIAL_APPROVED = 'true';
  process.env.SPORTMONKS_TOKEN = 'sportmonks-secret-must-not-be-returned';
  try {
    const admin = await registerAndLogin('gateway-admin@streamx.test');
    await dbQuery("UPDATE users SET role_id='role_super_admin' WHERE id=$1", [admin.userId]);
    const readiness = await api('GET', '/api/v1/admin/supply/readiness', { token: admin.token });
    assert.equal(readiness.status, 200);
    assert.equal((readiness.json.playbackGateway as Record<string, unknown>).configured, true);
    assert.equal((readiness.json.tmdb as Record<string, unknown>).searchEnabled, true);
    assert.equal((readiness.json.tmdb as Record<string, unknown>).writtenCommercialPermissionMustBeVerifiedSeparately, true);
    assert.equal((readiness.json.sportsData as Record<string, unknown>).tokenConfigured, true);
    assert.equal((readiness.json.sportsData as Record<string, unknown>).configurationComplete, true);
    assert.equal(JSON.stringify(readiness.json).includes('tmdb-secret-must-not-be-returned'), false);
    assert.equal(JSON.stringify(readiness.json).includes('sportmonks-secret-must-not-be-returned'), false);
    assert.equal(JSON.stringify(readiness.json).includes('gateway-encryption-secret'), false);
  } finally {
    if (previousAdminEmail === undefined) delete process.env.STREAMX_SUPER_ADMIN_EMAIL;
    else process.env.STREAMX_SUPER_ADMIN_EMAIL = previousAdminEmail;
    if (previousTmdbToken === undefined) delete process.env.TMDB_BEARER_TOKEN;
    else process.env.TMDB_BEARER_TOKEN = previousTmdbToken;
    if (previousTmdbFlag === undefined) delete process.env.TMDB_COMMERCIAL_APPROVED;
    else process.env.TMDB_COMMERCIAL_APPROVED = previousTmdbFlag;
    if (previousSportsToken === undefined) delete process.env.SPORTMONKS_TOKEN;
    else process.env.SPORTMONKS_TOKEN = previousSportsToken;
  }
});
