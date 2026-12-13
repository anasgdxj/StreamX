import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Request, Response } from 'express';
import test, { after, before, beforeEach } from 'node:test';
import { dbQuery, ensureDbReady, resetTestDatabase } from '../../db/database.ts';
import { assertProductionConfiguration, createApiApp } from '../../../server.ts';
import { createRateLimiter, resetAllRateLimiters, strictCorsMiddleware } from '../middleware/security.ts';
import { isEligibleFirebaseIdentity } from '../middleware/authRbac.ts';
import { setAuthEmailTransportForTests } from '../services/emailService.ts';
import { signPlaybackSession, verifyPlaybackToken } from '../mediaRegistry.ts';
import { isPreviewUnproxiedPlaybackEnabled } from '../routes/apiV1.ts';
import { isAllowedMediaSourceUrl } from '../security/mediaSourceUrl.ts';
import {
  setPaymentProviderForTests,
  type CheckoutSessionRequest,
  type CheckoutSessionResult,
  type PaymentProviderAdapter,
  type VerifiedPaymentResult,
} from '../services/paymentProvider.ts';

process.env.STREAMX_PG_MEMORY = '1';
process.env.SESSION_SIGNING_SECRET = 'test-session-secret-phase2-32chars';
process.env.PLAYBACK_SIGNING_SECRET = 'test-playback-secret-phase2-32chars';

let baseUrl = '';
let closeServer: () => Promise<void>;


test('Production CORS does not trust request or forwarded host headers', () => {
  const keys = ['NODE_ENV', 'APP_URL', 'CORS_ORIGINS'] as const;
  const previous = new Map(keys.map((key) => [key, process.env[key]]));
  try {
    process.env.NODE_ENV = 'production';
    process.env.APP_URL = 'https://streamx.example.com';
    process.env.CORS_ORIGINS = 'https://tv.example.com';

    const run = (origin: string) => {
      let statusCode = 200;
      const headers = new Map<string, string>();
      const req = {
        headers: { origin, 'x-forwarded-host': 'attacker.example.com' },
        method: 'GET',
        get: (name: string) => (name === 'host' ? 'streamx.example.com' : undefined),
      } as unknown as Request;
      const res = {
        setHeader: (name: string, value: string) => headers.set(name, value),
        status(code: number) {
          statusCode = code;
          return this;
        },
        json: () => undefined,
      } as unknown as Response;
      let nextCalled = false;
      strictCorsMiddleware(req, res, () => {
        nextCalled = true;
      });
      return { statusCode, nextCalled, headers };
    };

    assert.deepEqual(
      { statusCode: run('https://attacker.example.com').statusCode, nextCalled: run('https://attacker.example.com').nextCalled },
      { statusCode: 403, nextCalled: false },
    );
    assert.equal(run('https://streamx.example.com').nextCalled, true);
    assert.equal(run('https://tv.example.com').nextCalled, true);
  } finally {
    for (const key of keys) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('Firebase identity sync requires a verified email and stable identity', () => {
  assert.equal(
    isEligibleFirebaseIdentity({
      uid: 'firebase-user-1',
      email: 'member@example.com',
      email_verified: true,
    }),
    true,
  );
  assert.equal(
    isEligibleFirebaseIdentity({
      uid: 'firebase-user-1',
      email: 'member@example.com',
      email_verified: false,
    }),
    false,
  );
  assert.equal(
    isEligibleFirebaseIdentity({
      uid: '',
      email: 'member@example.com',
      email_verified: true,
    }),
    false,
  );
  assert.equal(
    isEligibleFirebaseIdentity({
      uid: 'firebase-user-1',
      email: 'not-an-email',
      email_verified: true,
    }),
    false,
  );
});

test('Production configuration accepts valid Resend sender email addresses', () => {
  const keys = [
    'NODE_ENV',
    'PGSSL',
    'SESSION_SIGNING_SECRET',
    'PLAYBACK_SIGNING_SECRET',
    'RESEND_API_KEY',
    'STREAMX_EMAIL_FROM',
    'STREAMX_SUPER_ADMIN_EMAIL',
  ] as const;
  const previous = new Map(keys.map((key) => [key, process.env[key]]));
  try {
    process.env.NODE_ENV = 'production';
    process.env.PGSSL = 'true';
    process.env.SESSION_SIGNING_SECRET = 's'.repeat(40);
    process.env.PLAYBACK_SIGNING_SECRET = 'p'.repeat(40);
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.STREAMX_EMAIL_FROM = 'noreply@example.com';
    process.env.STREAMX_SUPER_ADMIN_EMAIL = 'owner@example.com';

    assert.doesNotThrow(() => assertProductionConfiguration());

    process.env.PGSSL = 'false';
    assert.throws(() => assertProductionConfiguration(), /PGSSL=true/);
    process.env.PGSSL = 'true';

    process.env.STREAMX_EMAIL_FROM = 'not-an-email';
    assert.throws(() => assertProductionConfiguration(), /STREAMX_EMAIL_FROM/);
  } finally {
    for (const key of keys) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('Google-only production auth does not require a custom email sender', () => {
  const keys = [
    'NODE_ENV',
    'PGSSL',
    'SESSION_SIGNING_SECRET',
    'PLAYBACK_SIGNING_SECRET',
    'STREAMX_EMAIL_PASSWORD_AUTH_ENABLED',
    'RESEND_API_KEY',
    'STREAMX_EMAIL_FROM',
    'STREAMX_SUPER_ADMIN_EMAIL',
  ] as const;
  const previous = new Map(keys.map((key) => [key, process.env[key]]));
  try {
    process.env.NODE_ENV = 'production';
    process.env.PGSSL = 'true';
    process.env.SESSION_SIGNING_SECRET = 's'.repeat(40);
    process.env.PLAYBACK_SIGNING_SECRET = 'p'.repeat(40);
    process.env.STREAMX_EMAIL_PASSWORD_AUTH_ENABLED = 'false';
    process.env.STREAMX_SUPER_ADMIN_EMAIL = 'owner@example.com';
    delete process.env.RESEND_API_KEY;
    delete process.env.STREAMX_EMAIL_FROM;

    assert.doesNotThrow(() => assertProductionConfiguration());
    process.env.STREAMX_EMAIL_PASSWORD_AUTH_ENABLED = 'maybe';
    assert.throws(() => assertProductionConfiguration(), /STREAMX_EMAIL_PASSWORD_AUTH_ENABLED/);
  } finally {
    for (const key of keys) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('Google-only auth mode blocks every email/password endpoint', async () => {
  const previous = process.env.STREAMX_EMAIL_PASSWORD_AUTH_ENABLED;
  process.env.STREAMX_EMAIL_PASSWORD_AUTH_ENABLED = 'false';
  try {
    for (const path of [
      '/api/v1/auth/register',
      '/api/v1/auth/login',
      '/api/v1/auth/verify-email',
      '/api/v1/auth/resend-verification',
      '/api/v1/auth/forgot-password',
      '/api/v1/auth/reset-password',
    ]) {
      const response = await api('POST', path, { body: {} });
      assert.equal(response.status, 404, path);
      assert.equal(response.json.error, 'EMAIL_PASSWORD_AUTH_DISABLED', path);
    }
  } finally {
    if (previous === undefined) delete process.env.STREAMX_EMAIL_PASSWORD_AUTH_ENABLED;
    else process.env.STREAMX_EMAIL_PASSWORD_AUTH_ENABLED = previous;
  }
});

test('Rate limiter bounds client-key storage with a shared overflow bucket', () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 1, maxKeys: 2 });
  const run = (ip: string) => {
    let passed = false;
    let statusCode = 200;
    let responseBody: unknown;
    const response = {
      setHeader: () => undefined,
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(body: unknown) {
        responseBody = body;
        return this;
      },
    } as unknown as Response;
    limiter({ ip } as Request, response, () => {
      passed = true;
    });
    return { passed, statusCode, responseBody };
  };

  assert.equal(run('192.0.2.1').passed, true);
  assert.equal(run('192.0.2.2').passed, true);
  assert.equal(run('198.51.100.1').passed, true);
  assert.equal(run('198.51.100.1').statusCode, 429);
  assert.equal(run('203.0.113.1').statusCode, 429);
});

test('Media source URL validation blocks unsafe origins and requires production host allowlist', () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousHosts = process.env.STREAMX_MEDIA_HOSTS;
  try {
    process.env.NODE_ENV = 'test';
    delete process.env.STREAMX_MEDIA_HOSTS;

    assert.equal(isAllowedMediaSourceUrl('https://media.example.com/master.m3u8'), true);
    assert.equal(isAllowedMediaSourceUrl('http://media.example.com/master.m3u8'), false);
    assert.equal(isAllowedMediaSourceUrl('https://127.0.0.1/private.m3u8'), false);
    assert.equal(isAllowedMediaSourceUrl('https://localhost/master.m3u8'), false);
    assert.equal(isAllowedMediaSourceUrl('https://user:pass@media.example.com/master.m3u8'), false);
    assert.equal(isAllowedMediaSourceUrl('https://media.example.com:8443/master.m3u8'), false);
    assert.equal(isAllowedMediaSourceUrl('https://media.example.com:443/master.m3u8'), false);
    assert.equal(isAllowedMediaSourceUrl('https://@media.example.com/master.m3u8'), false);

    process.env.NODE_ENV = 'production';
    assert.equal(isAllowedMediaSourceUrl('https://media.example.com/master.m3u8'), false);
    process.env.STREAMX_MEDIA_HOSTS = 'cdn.example.com, media.example.com';
    assert.equal(isAllowedMediaSourceUrl('https://media.example.com/master.m3u8'), true);
    assert.equal(isAllowedMediaSourceUrl('https://other.example.com/master.m3u8'), false);
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousHosts === undefined) delete process.env.STREAMX_MEDIA_HOSTS;
    else process.env.STREAMX_MEDIA_HOSTS = previousHosts;
  }
});

test('Playback token claims are bounded and production requires a configured signing secret', () => {
  const now = Date.now();
  const valid = {
    uid: 'user-1',
    targetType: 'movie',
    targetId: 'title_demo_1',
    deviceId: 'device-1',
    expiresAt: now + 60_000,
    sessionId: '11111111-1111-4111-8111-111111111111',
  };

  const token = signPlaybackSession(valid);
  assert.equal(verifyPlaybackToken(token)?.targetId, valid.targetId);
  assert.equal(verifyPlaybackToken(token + 'tamper'), null);
  assert.equal(verifyPlaybackToken('x'.repeat(2049)), null);

  assert.throws(
    () => signPlaybackSession({ ...valid, targetType: 'external' }),
    /INVALID_PLAYBACK_SESSION_CLAIMS/,
  );
  assert.throws(
    () => signPlaybackSession({ ...valid, expiresAt: now + 3 * 60 * 60 * 1000 }),
    /INVALID_PLAYBACK_SESSION_CLAIMS/,
  );

  const previousNodeEnv = process.env.NODE_ENV;
  const previousSecret = process.env.PLAYBACK_SIGNING_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.PLAYBACK_SIGNING_SECRET;
    assert.throws(() => signPlaybackSession(valid), /PLAYBACK_SIGNING_SECRET_NOT_CONFIGURED/);
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousSecret === undefined) delete process.env.PLAYBACK_SIGNING_SECRET;
    else process.env.PLAYBACK_SIGNING_SECRET = previousSecret;
  }
});

async function api(
  method: string,
  pathname: string,
  options?: { token?: string; body?: unknown; headers?: Record<string, string>; rawBody?: string },
) {
  const headers: Record<string, string> = { ...(options?.headers ?? {}) };
  if (options?.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  let body: string | undefined;
  if (options?.rawBody !== undefined) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    body = options.rawBody;
  } else if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const res = await fetch(`${baseUrl}${pathname}`, { method, headers, body });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = { raw: text };
  }
  return {
    status: res.status,
    json,
    headers: {
      cacheControl: res.headers.get('cache-control'),
      pragma: res.headers.get('pragma'),
      referrerPolicy: res.headers.get('referrer-policy'),
    },
  };
}

async function registerAndLogin(email: string, password = 'StrongPass!2026', displayName = 'StreamX User') {
  const reg = await api('POST', '/api/v1/auth/register', {
    body: { email, password, displayName, preferredLang: 'en' },
  });
  assert.equal(reg.status, 201);
  const verifyToken = String(reg.json.devVerificationToken || '');
  assert.ok(verifyToken.length >= 16);

  const verified = await api('POST', '/api/v1/auth/verify-email', {
    body: { token: verifyToken },
  });
  assert.equal(verified.status, 200);
  assert.equal(verified.json.emailVerified, true);

  const login = await api('POST', '/api/v1/auth/login', {
    body: { email, password, deviceId: `dev-${email}`, deviceName: 'Test Browser', platform: 'web' },
  });
  assert.equal(login.status, 200);
  return {
    userId: String((login.json.user as Record<string, unknown>).uid),
    token: String(login.json.token),
  };
}

before(async () => {
  const app = createApiApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
  closeServer = () =>
    new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
});

beforeEach(async () => {
  resetAllRateLimiters();
  await resetTestDatabase();
  await ensureDbReady();
});

after(async () => {
  await closeServer();
  await resetTestDatabase();
});

test('Auth email delivery: verification and password reset codes are sent through the configured transport', async () => {
  const delivered: Array<{ to: string; subject: string; text: string }> = [];
  setAuthEmailTransportForTests(async (message) => {
    delivered.push(message);
  });

  try {
    const reg = await api('POST', '/api/v1/auth/register', {
      body: {
        email: 'mailbox@streamx.test',
        password: 'MailboxPass!2026',
        displayName: 'Mailbox User',
        preferredLang: 'en',
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.json.emailSent, true);
    assert.equal(delivered.length, 1);
    assert.match(delivered[0].subject, /Verify your email/);
    assert.match(delivered[0].text, /24 hours/);
    assert.ok(delivered[0].text.includes('\n\n'), 'verification email text should separate paragraphs');

    const verifyToken = String(reg.json.devVerificationToken || '');
    assert.ok(verifyToken.length >= 16);

    const resent = await api('POST', '/api/v1/auth/resend-verification', {
      body: { email: 'mailbox@streamx.test' },
    });
    assert.equal(resent.status, 200);
    assert.equal(resent.json.emailSent, true);
    assert.equal(delivered.length, 2);
    const staleVerify = await api('POST', '/api/v1/auth/verify-email', { body: { token: verifyToken } });
    assert.equal(staleVerify.status, 400);

    const currentVerifyToken = String(resent.json.devVerificationToken || '');
    assert.ok(currentVerifyToken.length >= 16);
    const verify = await api('POST', '/api/v1/auth/verify-email', { body: { token: currentVerifyToken } });
    assert.equal(verify.status, 200);

    const forgot = await api('POST', '/api/v1/auth/forgot-password', {
      body: { email: 'mailbox@streamx.test' },
    });
    assert.equal(forgot.status, 200);
    assert.equal(delivered.length, 3);
    assert.match(delivered[2].subject, /Reset your password/);
    assert.match(delivered[2].text, /20 minutes/);

    const resetToken = String(forgot.json.devResetToken || '');
    assert.ok(resetToken.length >= 16);
    const reset = await api('POST', '/api/v1/auth/reset-password', {
      body: { token: resetToken, newPassword: 'MailboxPass!2027' },
    });
    assert.equal(reset.status, 200);
  } finally {
    setAuthEmailTransportForTests(null);
  }
});

test('Auth: unverified accounts cannot create sessions', async () => {
  const reg = await api('POST', '/api/v1/auth/register', {
    body: {
      email: 'unverified@streamx.test',
      password: 'UnverifiedPass!2026',
      displayName: 'Unverified User',
      preferredLang: 'en',
    },
  });
  assert.equal(reg.status, 201);
  const login = await api('POST', '/api/v1/auth/login', {
    body: { email: 'unverified@streamx.test', password: 'UnverifiedPass!2026' },
  });
  assert.equal(login.status, 403);
  assert.equal(login.json.error, 'EMAIL_NOT_VERIFIED');
});

test('Auth: registration, email verification, 5-attempt brute-force lockout, and password reset revoking sessions', async () => {
  const { userId, token } = await registerAndLogin('viewer@streamx.test', 'InitialPass!99', 'Viewer One');

  const meRes = await api('GET', '/api/v1/auth/me', { token });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.json.emailVerified, true);
  assert.equal(meRes.json.role, 'user');

  // 5 consecutive wrong password attempts lock the account (423)
  for (let i = 1; i <= 4; i++) {
    const fail = await api('POST', '/api/v1/auth/login', {
      body: { email: 'viewer@streamx.test', password: 'WrongPassword!' },
    });
    assert.equal(fail.status, 401);
  }
  const locked = await api('POST', '/api/v1/auth/login', {
    body: { email: 'viewer@streamx.test', password: 'WrongPassword!' },
  });
  assert.equal(locked.status, 423);
  assert.equal(locked.json.error, 'ACCOUNT_LOCKED');

  // Even the valid password is rejected while locked
  const stillLocked = await api('POST', '/api/v1/auth/login', {
    body: { email: 'viewer@streamx.test', password: 'InitialPass!99' },
  });
  assert.equal(stillLocked.status, 423);

  // Forgot + reset password unlocks account & revokes previous active sessions
  const forgot = await api('POST', '/api/v1/auth/forgot-password', {
    body: { email: 'viewer@streamx.test' },
  });
  assert.equal(forgot.status, 200);
  const resetToken = String(forgot.json.devResetToken || '');
  assert.ok(resetToken.length >= 16);

  const reset = await api('POST', '/api/v1/auth/reset-password', {
    body: { token: resetToken, newPassword: 'RotatedPass!2026' },
  });
  assert.equal(reset.status, 200);

  // Prior session token must be revoked now
  const revokedSession = await api('GET', '/api/v1/auth/me', { token });
  assert.equal(revokedSession.status, 401);

  // New password logs in cleanly
  const newLogin = await api('POST', '/api/v1/auth/login', {
    body: { email: 'viewer@streamx.test', password: 'RotatedPass!2026', deviceId: 'dev-viewer@streamx.test' },
  });
  assert.equal(newLogin.status, 200);
  assert.equal(String((newLogin.json.user as Record<string, unknown>).uid), userId);
});

test('Password login rejects administratively locked accounts without creating a session', async () => {
  const { userId } = await registerAndLogin('admin-locked@streamx.test', 'LockedPass!2026', 'Locked User');

  await dbQuery("UPDATE users SET status = 'locked' WHERE id = $1", [userId]);
  const before = await dbQuery<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM user_sessions WHERE user_id = $1',
    [userId],
  );

  const login = await api('POST', '/api/v1/auth/login', {
    body: { email: 'admin-locked@streamx.test', password: 'LockedPass!2026', deviceId: 'dev-admin-locked' },
  });

  assert.equal(login.status, 403);
  assert.equal(login.json.error, 'ACCOUNT_LOCKED_BY_ADMIN');

  const after = await dbQuery<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM user_sessions WHERE user_id = $1',
    [userId],
  );
  assert.equal(after.rows[0]?.count, before.rows[0]?.count);
});

test('Public catalog & episodes never expose protected media_sources streamUrl', async () => {
  const catalog = await api('GET', '/api/v1/catalog');
  assert.equal(catalog.status, 200);
  const serialized = JSON.stringify(catalog.json);
  assert.equal(serialized.includes('streamUrl'), false);
  assert.equal(serialized.includes('.m3u8'), false);
  assert.equal(serialized.includes('.mpd'), false);

  const episodes = await api('GET', '/api/v1/titles/title_bosphorus_horizon/episodes');
  assert.equal(episodes.status, 200);
  assert.equal(JSON.stringify(episodes.json).includes('streamUrl'), false);
  assert.equal(JSON.stringify(episodes.json).includes('.m3u8'), false);
});

test('RBAC: enforces 5-tier permissions on backend and records immutable admin_audit_logs', async () => {
  const superAdmin = await registerAndLogin('super@streamx.test', 'SuperPass!2026', 'Super Admin');
  const manager = await registerAndLogin('cm@streamx.test', 'ManagerPass!2026', 'Content Manager');
  const support = await registerAndLogin('sup@streamx.test', 'SupportPass!2026', 'Support Agent');
  const admin = await registerAndLogin('adm@streamx.test', 'AdminPass!2026', 'Platform Admin');
  const normalUser = await registerAndLogin('member@streamx.test', 'MemberPass!2026', 'Normal Member');

  // Bootstrap super_admin role directly in PostgreSQL
  await dbQuery(`UPDATE users SET role_id = 'role_super_admin' WHERE id = $1`, [superAdmin.userId]);

  // A database role alone cannot authenticate a non-owner as super-admin in production.
  const previousConfiguredOwner = process.env.STREAMX_SUPER_ADMIN_EMAIL;
  process.env.STREAMX_SUPER_ADMIN_EMAIL = 'configured-owner@streamx.test';
  const nonOwnerSuperAdminDash = await api('GET', '/api/v1/admin/dashboard', { token: superAdmin.token });
  assert.equal(nonOwnerSuperAdminDash.status, 401);
  if (previousConfiguredOwner === undefined) delete process.env.STREAMX_SUPER_ADMIN_EMAIL;
  else process.env.STREAMX_SUPER_ADMIN_EMAIL = previousConfiguredOwner;

  // Standard user must be denied admin dashboard (403)
  const userDash = await api('GET', '/api/v1/admin/dashboard', { token: normalUser.token });
  assert.equal(userDash.status, 403);

  // Super Admin promotes manager, support, and admin via RBAC endpoint
  for (const [uid, role] of [
    [manager.userId, 'content_manager'],
    [support.userId, 'support'],
    [admin.userId, 'admin'],
  ] as const) {
    const promote = await api('PATCH', `/api/v1/admin/users/${uid}/access`, {
      token: superAdmin.token,
      body: { role },
    });
    assert.equal(promote.status, 200);
  }

  // A super-admin cannot mint another super-admin: only the configured, verified owner may hold that role.
  const previousOwnerEmail = process.env.STREAMX_SUPER_ADMIN_EMAIL;
  process.env.STREAMX_SUPER_ADMIN_EMAIL = 'super@streamx.test';
  const unauthorizedSuperAdmin = await api('PATCH', `/api/v1/admin/users/${normalUser.userId}/access`, {
    token: superAdmin.token,
    body: { role: 'super_admin' },
  });
  assert.equal(unauthorizedSuperAdmin.status, 409);
  assert.equal(unauthorizedSuperAdmin.json.error, 'SUPER_ADMIN_MUST_BE_VERIFIED_OWNER');

  // The configured owner cannot accidentally remove their own root access or lock themselves out.
  const ownerDemotion = await api('PATCH', `/api/v1/admin/users/${superAdmin.userId}/access`, {
    token: superAdmin.token,
    body: { role: 'admin' },
  });
  assert.equal(ownerDemotion.status, 409);
  assert.equal(ownerDemotion.json.error, 'OWNER_ROLE_IMMUTABLE');
  const ownerLockout = await api('PATCH', `/api/v1/admin/users/${superAdmin.userId}/access`, {
    token: superAdmin.token,
    body: { status: 'suspended' },
  });
  assert.equal(ownerLockout.status, 409);
  assert.equal(ownerLockout.json.error, 'OWNER_STATUS_IMMUTABLE');
  if (previousOwnerEmail === undefined) delete process.env.STREAMX_SUPER_ADMIN_EMAIL;
  else process.env.STREAMX_SUPER_ADMIN_EMAIL = previousOwnerEmail;

  // Content Manager CAN create channels/titles/episodes, CANNOT generate codes or change roles
  const cmChannel = await api('POST', '/api/v1/admin/channels', {
    token: manager.token,
    body: {
      id: 'ch_test_cinema',
      nameAr: 'سينما الاختبار',
      nameEn: 'Test Cinema Live',
      nameTr: 'Test Sinema',
      countryId: 'tr',
      categoryId: 'cinema',
      streamType: 'hls',
      channelNumber: 55,
      isFreePreview: false,
      licenseHolder: 'StreamX Rights',
      streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    },
  });
  assert.equal(cmChannel.status, 201);

  const cmCodeForbidden = await api('POST', '/api/v1/admin/codes', {
    token: manager.token,
    body: { planId: 'plan_cinema_4k_monthly', durationDays: 30 },
  });
  assert.equal(cmCodeForbidden.status, 403);

  // Support CAN generate activation codes, CANNOT modify catalog or roles
  const supCode = await api('POST', '/api/v1/admin/codes', {
    token: support.token,
    body: { planId: 'plan_cinema_4k_monthly', durationDays: 30 },
  });
  assert.equal(supCode.status, 201);
  assert.ok(String(supCode.json.plainCode).startsWith('SX-'));

  const supChannelForbidden = await api('POST', '/api/v1/admin/channels', {
    token: support.token,
    body: {
      nameAr: 'محظور',
      nameEn: 'Forbidden',
      nameTr: 'Yasak',
      countryId: 'tr',
      categoryId: 'cinema',
      streamType: 'hls',
      channelNumber: 99,
      isFreePreview: false,
      licenseHolder: 'None',
    },
  });
  assert.equal(supChannelForbidden.status, 403);

  // Admin CAN grant subscriptions, CANNOT alter roles (roles:manage is super_admin only)
  const adminRoleForbidden = await api('PATCH', `/api/v1/admin/users/${normalUser.userId}/access`, {
    token: admin.token,
    body: { role: 'super_admin' },
  });
  assert.equal(adminRoleForbidden.status, 403);

  // Partial subscription grants must fail instead of returning a misleading success response.
  const grantWithoutPlan = await api('PATCH', `/api/v1/admin/users/${normalUser.userId}/access`, {
    token: admin.token,
    body: { grantDays: 30 },
  });
  assert.equal(grantWithoutPlan.status, 400);
  assert.equal(grantWithoutPlan.json.error, 'SUBSCRIPTION_GRANT_REQUIRES_PLAN_AND_DURATION');

  const grantWithoutDuration = await api('PATCH', `/api/v1/admin/users/${normalUser.userId}/access`, {
    token: admin.token,
    body: { planId: 'plan_essential_monthly' },
  });
  assert.equal(grantWithoutDuration.status, 400);
  assert.equal(grantWithoutDuration.json.error, 'SUBSCRIPTION_GRANT_REQUIRES_PLAN_AND_DURATION');

  const partialGrantSubscriptions = await dbQuery<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM subscriptions WHERE user_id = $1',
    [normalUser.userId],
  );
  assert.equal(Number(partialGrantSubscriptions.rows[0].count), 0);

  // Deleting a series must also remove every episode's protected media source.
  await dbQuery(
    `INSERT INTO series (id, slug, title_ar, title_en, title_tr, release_year, episode_duration_minutes, country_id, stream_type, license_holder)
     VALUES ('series_cleanup_test', 'series-cleanup-test', 'اختبار', 'Cleanup Test', 'Temizlik Testi', 2026, 30, 'tr', 'hls', 'Licensed Test')`,
  );
  await dbQuery(
    `INSERT INTO seasons (id, series_id, season_number, title_ar, title_en, title_tr)
     VALUES ('season_cleanup_test', 'series_cleanup_test', 1, 'الموسم 1', 'Season 1', '1. Sezon')`,
  );
  await dbQuery(
    `INSERT INTO episodes (id, series_id, season_id, season_number, episode_number, title_ar, title_en, title_tr, duration_minutes, stream_type)
     VALUES ('episode_cleanup_test', 'series_cleanup_test', 'season_cleanup_test', 1, 1, 'الحلقة 1', 'Episode 1', 'Bölüm 1', 30, 'hls')`,
  );
  await dbQuery(
    `INSERT INTO media_sources (id, target_type, target_id, stream_type, stream_url, license_note)
     VALUES ('media_cleanup_test', 'episode', 'episode_cleanup_test', 'hls', 'https://media.example.com/test.m3u8', 'Licensed Test')`,
  );
  const deleteSeries = await api('DELETE', '/api/v1/admin/titles/series_cleanup_test', { token: manager.token });
  assert.equal(deleteSeries.status, 200);
  const orphanedSources = await dbQuery<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM media_sources WHERE target_type = 'episode' AND target_id = 'episode_cleanup_test'`,
  );
  assert.equal(Number(orphanedSources.rows[0].count), 0);

  // Audit logs exist in PostgreSQL for admin actions
  const dash = await api('GET', '/api/v1/admin/dashboard', { token: superAdmin.token });
  assert.equal(dash.status, 200);
  const logs = dash.json.auditLogs as Array<{ action: string }>;
  assert.ok(logs.some((l) => l.action === 'SAVE_CHANNEL'));
  assert.ok(logs.some((l) => l.action === 'CREATE_ACTIVATION_CODE'));
  assert.ok(logs.some((l) => l.action === 'UPDATE_USER_ACCESS'));
});

test('Subscriptions, Activation Codes, Expired/Cancelled blocking, and Device Limit playback gate', async () => {
  const admin = await registerAndLogin('owner@streamx.test', 'OwnerPass!2026', 'Owner');
  await dbQuery(`UPDATE users SET role_id = 'role_super_admin' WHERE id = $1`, [admin.userId]);

  const adminPaidContentPlay = await api('POST', '/api/v1/playback/authorize', {
    token: admin.token,
    body: { targetType: 'channel', targetId: 'ch_arabia_cinema', deviceId: 'admin-preview-device' },
  });
  assert.equal(adminPaidContentPlay.status, 200);
  assert.equal(adminPaidContentPlay.json.authorized, true);
  assert.ok(String(adminPaidContentPlay.json.streamUrl).includes('.m3u8'));

  const viewer = await registerAndLogin('subviewer@streamx.test', 'ViewerPass!2026', 'Sub Viewer');

  // Unauthenticated playback for paid channel -> 401
  const unauthPlay = await api('POST', '/api/v1/playback/authorize', {
    body: { targetType: 'channel', targetId: 'ch_arabia_cinema', deviceId: 'dev-1' },
  });
  assert.equal(unauthPlay.status, 401);

  // Authenticated without subscription -> 403 SUBSCRIPTION_REQUIRED
  const unpaidPlay = await api('POST', '/api/v1/playback/authorize', {
    token: viewer.token,
    body: { targetType: 'channel', targetId: 'ch_arabia_cinema', deviceId: 'dev-1' },
  });
  assert.equal(unpaidPlay.status, 403);
  assert.equal(unpaidPlay.json.error, 'SUBSCRIPTION_REQUIRED');

  // Free preview playback succeeds even without subscription
  const freePlay = await api('POST', '/api/v1/playback/authorize', {
    token: viewer.token,
    body: { targetType: 'channel', targetId: 'ch_streamx_news_intl', deviceId: 'dev-1' },
  });
  assert.equal(freePlay.status, 200);
  assert.ok(String(freePlay.json.streamUrl).includes('.m3u8'));

  // Generate and redeem single-use activation code (Essential Monthly -> max 2 devices)
  const createdCode = await api('POST', '/api/v1/admin/codes', {
    token: admin.token,
    body: { planId: 'plan_essential_monthly', durationDays: 30 },
  });
  assert.equal(createdCode.status, 201);
  const plainCode = String(createdCode.json.plainCode);

  const redeem1 = await api('POST', '/api/v1/subscriptions/redeem-code', {
    token: viewer.token,
    body: { code: plainCode },
  });
  assert.equal(redeem1.status, 200);
  assert.equal(redeem1.json.planId, 'plan_essential_monthly');

  // Duplicate code redemption must fail
  const redeem2 = await api('POST', '/api/v1/subscriptions/redeem-code', {
    token: viewer.token,
    body: { code: plainCode },
  });
  assert.equal(redeem2.status, 400);
  assert.equal(redeem2.json.error, 'CODE_ALREADY_USED');

  // Two different valid vouchers redeemed simultaneously must stack sequentially,
  // rather than both extending the same pre-transaction expiry timestamp.
  const concurrentCodes = await Promise.all([
    api('POST', '/api/v1/admin/codes', {
      token: admin.token,
      body: { planId: 'plan_essential_monthly', durationDays: 30 },
    }),
    api('POST', '/api/v1/admin/codes', {
      token: admin.token,
      body: { planId: 'plan_essential_monthly', durationDays: 30 },
    }),
  ]);
  assert.deepEqual(concurrentCodes.map((result) => result.status), [201, 201]);
  const concurrentRedemptions = await Promise.all(
    concurrentCodes.map((result) =>
      api('POST', '/api/v1/subscriptions/redeem-code', {
        token: viewer.token,
        body: { code: String(result.json.plainCode) },
      }),
    ),
  );
  assert.deepEqual(concurrentRedemptions.map((result) => result.status), [200, 200]);
  const stackedSubscriptions = await dbQuery<{ starts_at: string; expires_at: string }>(
    `SELECT starts_at::text, expires_at::text
     FROM subscriptions
     WHERE user_id = $1 AND status = 'active'
     ORDER BY starts_at ASC, created_at ASC`,
    [viewer.userId],
  );
  const expirySpanMs =
    Date.parse(stackedSubscriptions.rows.at(-1)!.expires_at) -
    Date.parse(stackedSubscriptions.rows[0].expires_at);
  assert.ok(expirySpanMs >= 59 * 24 * 60 * 60 * 1000, 'concurrent grants must stack at least 60 days');
  for (let index = 1; index < stackedSubscriptions.rows.length; index += 1) {
    const previousExpiry = Date.parse(stackedSubscriptions.rows[index - 1].expires_at);
    const nextStart = Date.parse(stackedSubscriptions.rows[index].starts_at);
    assert.ok(
      nextStart >= previousExpiry - 1000,
      'stacked subscriptions must start only after the previous subscription expires',
    );
  }

  // A missing device identity must not pass playback request validation.
  const missingDevice = await api('POST', '/api/v1/playback/authorize', {
    token: viewer.token,
    body: { targetType: 'channel', targetId: 'ch_arabia_cinema' },
  });
  assert.equal(missingDevice.status, 400);
  assert.equal(missingDevice.json.error, 'INVALID_PLAYBACK_REQUEST');

  // A client-supplied but unregistered device must not consume an entitlement.
  const unregisteredDevice = await api('POST', '/api/v1/playback/authorize', {
    token: viewer.token,
    body: { targetType: 'channel', targetId: 'ch_arabia_cinema', deviceId: 'unregistered-tv' },
  });
  assert.equal(unregisteredDevice.status, 403);
  assert.equal(unregisteredDevice.json.error, 'DEVICE_NOT_REGISTERED');

  // Playback now authorized only for the registered device.
  const paidPlay = await api('POST', '/api/v1/playback/authorize', {
    token: viewer.token,
    body: { targetType: 'channel', targetId: 'ch_arabia_cinema', deviceId: `dev-${'subviewer@streamx.test'}` },
  });
  assert.equal(paidPlay.status, 200);
  assert.ok(String(paidPlay.json.playbackToken).length > 16);
  assert.ok(String(paidPlay.json.streamUrl).includes('.m3u8'));

  // Concurrent device registrations must not exceed the two-device plan limit.
  const concurrentRegistrations = await Promise.all([
    api('POST', '/api/v1/account/devices/register', {
      token: viewer.token,
      body: { deviceId: 'tv-living-room', deviceName: 'Android TV', platform: 'android_tv' },
    }),
    api('POST', '/api/v1/account/devices/register', {
      token: viewer.token,
      body: { deviceId: 'phone-3rd-device', deviceName: 'Extra Phone', platform: 'android' },
    }),
  ]);
  assert.deepEqual(concurrentRegistrations.map((result) => result.status).sort(), [200, 403]);
  const rejectedRegistration = concurrentRegistrations.find((result) => result.status === 403);
  assert.equal(rejectedRegistration?.json.error, 'DEVICE_LIMIT_REACHED');

  // Password login must not bypass the same plan device limit.
  const overLimitLogin = await api('POST', '/api/v1/auth/login', {
    body: {
      email: 'subviewer@streamx.test',
      password: 'ViewerPass!2026',
      deviceId: 'login-bypass-third-device',
      deviceName: 'Extra Android TV',
      platform: 'android_tv',
    },
  });
  assert.equal(overLimitLogin.status, 403);
  assert.equal(overLimitLogin.json.error, 'DEVICE_LIMIT_REACHED');
  const registeredDeviceCount = await dbQuery<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM user_devices WHERE user_id = $1',
    [viewer.userId],
  );
  assert.equal(registeredDeviceCount.rows[0].count, 2);

  // Expired subscription blocks playback
  await dbQuery(`UPDATE subscriptions SET expires_at = NOW() - INTERVAL '1 day' WHERE user_id = $1`, [
    viewer.userId,
  ]);
  const expiredPlay = await api('POST', '/api/v1/playback/authorize', {
    token: viewer.token,
    body: { targetType: 'channel', targetId: 'ch_arabia_cinema', deviceId: `dev-${'subviewer@streamx.test'}` },
  });
  assert.equal(expiredPlay.status, 403);
  assert.equal(expiredPlay.json.error, 'SUBSCRIPTION_REQUIRED');

  // Restore active expiry, then cancel subscription -> also blocks playback
  await dbQuery(`UPDATE subscriptions SET expires_at = NOW() + INTERVAL '20 days' WHERE user_id = $1`, [
    viewer.userId,
  ]);
  const cancelRes = await api('POST', '/api/v1/subscriptions/cancel', { token: viewer.token });
  assert.equal(cancelRes.status, 200);
  const cancelledPlay = await api('POST', '/api/v1/playback/authorize', {
    token: viewer.token,
    body: { targetType: 'channel', targetId: 'ch_arabia_cinema', deviceId: `dev-${'subviewer@streamx.test'}` },
  });
  assert.equal(cancelledPlay.status, 403);
});

test('Payments & Webhooks: Idempotency-Key checkout, HMAC webhook verification, and duplicate event protection', async () => {
  const testWebhookSecret = 'whsec_test_secret_streamx_phase2';
  let providerSessionCreations = 0;

  const mockProvider: PaymentProviderAdapter = {
    name: 'stripe',
    isConfigured: () => true,
    async createCheckoutSession(req: CheckoutSessionRequest): Promise<CheckoutSessionResult> {
      providerSessionCreations += 1;
      return {
        providerSessionId: `cs_test_${req.idempotencyKey}`,
        checkoutUrl: `https://checkout.stripe.test/pay/${req.idempotencyKey}`,
      };
    },
    async verifySession(): Promise<VerifiedPaymentResult | null> {
      return null;
    },
    parseAndVerifyWebhook(rawBody: Buffer, signatureHeader: string): VerifiedPaymentResult | null {
      const expected = crypto.createHmac('sha256', testWebhookSecret).update(rawBody).digest('hex');
      if (signatureHeader !== expected) {
        throw new Error('INVALID_WEBHOOK_SIGNATURE');
      }
      const parsed = JSON.parse(rawBody.toString('utf8')) as {
        eventId: string;
        sessionId: string;
        paymentId: string;
        userId: string;
        planId: string;
        amountCents: number;
      };
      return {
        verified: true,
        providerEventId: parsed.eventId,
        providerSessionId: parsed.sessionId,
        providerPaymentId: parsed.paymentId,
        userId: parsed.userId,
        planId: parsed.planId,
        amountCents: parsed.amountCents,
        currency: 'USD',
      };
    },
  };
  setPaymentProviderForTests(mockProvider);

  const buyer = await registerAndLogin('buyer@streamx.test', 'BuyerPass!2026', 'Buyer');

  // Create checkout twice with the exact same Idempotency-Key -> only 1 provider call
  const chk1 = await api('POST', '/api/v1/payments/create-checkout', {
    token: buyer.token,
    headers: { 'Idempotency-Key': 'idem_order_quarterly_001' },
    body: { planId: 'plan_cinema_quarterly', currency: 'USD' },
  });
  assert.equal(chk1.status, 200);
  const chk2 = await api('POST', '/api/v1/payments/create-checkout', {
    token: buyer.token,
    headers: { 'Idempotency-Key': 'idem_order_quarterly_001' },
    body: { planId: 'plan_cinema_quarterly', currency: 'USD' },
  });
  assert.equal(chk2.status, 200);
  assert.equal(chk2.json.idempotentReplay, true);
  assert.equal(providerSessionCreations, 1);

  // Prepare signed webhook payload
  const webhookPayload = JSON.stringify({
    eventId: 'evt_test_paid_001',
    sessionId: chk1.json.sessionId,
    paymentId: 'pi_test_paid_001',
    userId: buyer.userId,
    planId: 'plan_cinema_quarterly',
    amountCents: 3299,
  });
  const validSig = crypto.createHmac('sha256', testWebhookSecret).update(webhookPayload).digest('hex');

  // Invalid signature rejected with 400 and does NOT activate subscription
  const badWebhook = await api('POST', '/api/v1/payments/webhook/stripe', {
    headers: { 'stripe-signature': 'tampered-signature' },
    rawBody: webhookPayload,
  });
  assert.equal(badWebhook.status, 400);

  const stillNoSub = await api('GET', '/api/v1/subscriptions/current', { token: buyer.token });
  assert.equal((stillNoSub.json.current as Record<string, unknown>).subscriptionStatus, 'none');

  // A valid signature is not enough: amount must match the pending local checkout.
  const mismatchedAmountPayload = JSON.stringify({
    eventId: 'evt_test_wrong_amount_001',
    sessionId: chk1.json.sessionId,
    paymentId: 'pi_test_wrong_amount_001',
    userId: buyer.userId,
    planId: 'plan_cinema_quarterly',
    amountCents: 1,
  });
  const mismatchedAmountSig = crypto
    .createHmac('sha256', testWebhookSecret)
    .update(mismatchedAmountPayload)
    .digest('hex');
  const mismatchedAmountWebhook = await api('POST', '/api/v1/payments/webhook/stripe', {
    headers: { 'stripe-signature': mismatchedAmountSig },
    rawBody: mismatchedAmountPayload,
  });
  assert.equal(mismatchedAmountWebhook.status, 500);
  const noSubAfterMismatch = await api('GET', '/api/v1/subscriptions/current', { token: buyer.token });
  assert.equal((noSubAfterMismatch.json.current as Record<string, unknown>).subscriptionStatus, 'none');

  // Valid signed webhook activates subscription only when it matches the pending checkout.
  const goodWebhook = await api('POST', '/api/v1/payments/webhook/stripe', {
    headers: { 'stripe-signature': validSig },
    rawBody: webhookPayload,
  });
  assert.equal(goodWebhook.status, 200);
  assert.equal(goodWebhook.json.duplicate, false);

  const activeSub1 = await api('GET', '/api/v1/subscriptions/current', { token: buyer.token });
  const cur1 = activeSub1.json.current as Record<string, unknown>;
  assert.equal(cur1.subscriptionStatus, 'active');
  assert.equal(cur1.subscriptionPlanId, 'plan_cinema_quarterly');

  // Replaying exact same webhook event is idempotent and does NOT duplicate subscription
  const replayWebhook = await api('POST', '/api/v1/payments/webhook/stripe', {
    headers: { 'stripe-signature': validSig },
    rawBody: webhookPayload,
  });
  assert.equal(replayWebhook.status, 200);
  assert.equal(replayWebhook.json.duplicate, true);

  const subCountRes = await dbQuery<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM subscriptions WHERE user_id = $1', [
    buyer.userId,
  ]);
  assert.equal(Number(subCountRes.rows[0].cnt), 1);
});

test('Phase 3 APIs: EPG schedules, title details + seasons + similar, lastChannelId, resume playback & Media3 contract', async () => {
  const viewer = await registerAndLogin('p3viewer@streamx.test', 'ViewerPass!2026', 'P3 Viewer');

  // EPG endpoint exposes schedule without stream URLs
  const epg = await api('GET', '/api/v1/channels/epg');
  assert.equal(epg.status, 200);
  const epgChannels = epg.json.channels as Record<string, Array<Record<string, unknown>>>;
  assert.ok(Array.isArray(epgChannels.ch_streamx_news_intl));
  assert.ok(epgChannels.ch_streamx_news_intl.length >= 2);
  assert.equal(JSON.stringify(epg.json).includes('.m3u8'), false);

  // Title detail returns metadata, seasons, episodes, similarTitles, and never exposes streamUrl
  const detail = await api('GET', '/api/v1/titles/title_bosphorus_horizon');
  assert.equal(detail.status, 200);
  const detTitle = detail.json.title as Record<string, unknown>;
  assert.equal(detTitle.id, 'title_bosphorus_horizon');
  assert.ok(Array.isArray(detail.json.seasons) && detail.json.seasons.length > 0);
  assert.ok(Array.isArray(detail.json.episodes) && detail.json.episodes.length > 0);
  assert.ok(Array.isArray(detail.json.similarTitles) && detail.json.similarTitles.length > 0);
  assert.equal(JSON.stringify(detail.json).includes('streamUrl'), false);
  assert.equal(JSON.stringify(detail.json).includes('.m3u8'), false);

  const missing = await api('GET', '/api/v1/titles/nonexistent_title_xyz');
  assert.equal(missing.status, 404);

  // Persist lastChannelId
  const saveCh = await api('POST', '/api/v1/account/last-channel', {
    token: viewer.token,
    body: { channelId: 'ch_streamx_news_intl' },
  });
  assert.equal(saveCh.status, 200);
  assert.equal(saveCh.json.lastChannelId, 'ch_streamx_news_intl');

  const meRes = await api('GET', '/api/v1/auth/me', { token: viewer.token });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.json.lastChannelId, 'ch_streamx_news_intl');

  // Record movie watch progress and confirm playback/authorize returns resumePositionSeconds & Media3 descriptor
  const saveProgress = await api('POST', '/api/v1/account/watch-history', {
    token: viewer.token,
    body: {
      itemId: 'title_big_buck_family',
      itemType: 'movie',
      titleSnapshot: 'Big Buck Bunny',
      progressSeconds: 245,
      durationSeconds: 596,
    },
  });
  assert.equal(saveProgress.status, 200);

  const playRes = await api('POST', '/api/v1/playback/authorize', {
    token: viewer.token,
    body: { targetType: 'movie', targetId: 'title_big_buck_family', deviceId: `dev-${'p3viewer@streamx.test'}` },
  });
  assert.equal(playRes.status, 200);
  assert.equal(playRes.json.resumePositionSeconds, 245);
  const exo = playRes.json.exoPlayerMedia as Record<string, unknown>;
  assert.equal(exo.mediaId, 'title_big_buck_family');
  assert.equal(exo.mimeType, 'application/x-mpegURL');
  assert.equal(exo.startPositionMs, 245000);
  assert.equal(exo.isLive, false);

  // Verify signed playbackToken succeeds on valid token and fails 401 on tampered token
  const playbackToken = String(playRes.json.playbackToken);
  const validVerify = await api('GET', '/api/v1/playback/verify-token', {
    token: playbackToken,
  });
  assert.equal(validVerify.status, 200);
  assert.match(String(validVerify.headers.cacheControl), /no-store/);
  assert.equal(validVerify.headers.referrerPolicy, 'no-referrer');
  assert.equal(validVerify.json.valid, true);
  assert.equal(validVerify.json.targetId, 'title_big_buck_family');
  const activeSession = await dbQuery<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM playback_sessions WHERE session_id = $1 AND revoked_at IS NULL',
    [String(playRes.json.sessionId)],
  );
  assert.equal(Number(activeSession.rows[0].count), 1);

  const revokePlayback = await api('POST', '/api/v1/playback/revoke', { token: playbackToken });
  assert.equal(revokePlayback.status, 200);
  assert.equal(revokePlayback.json.revoked, true);
  const revokedVerify = await api('GET', '/api/v1/playback/verify-token', { token: playbackToken });
  assert.equal(revokedVerify.status, 401);
  assert.equal(revokedVerify.json.error, 'PLAYBACK_SESSION_REVOKED_OR_EXPIRED');

  // Credentials in query strings are rejected to avoid URL/log/history leakage.
  const queryTokenVerify = await api(
    'GET',
    `/api/v1/playback/verify-token?token=${encodeURIComponent(playbackToken)}`,
  );
  assert.equal(queryTokenVerify.status, 400);
  assert.equal(queryTokenVerify.json.error, 'PLAYBACK_TOKEN_MUST_USE_AUTHORIZATION_HEADER');

  const tamperedVerify = await api('GET', '/api/v1/playback/verify-token', {
    token: playbackToken + 'tamper',
  });
  assert.equal(tamperedVerify.status, 401);
});

test('Unproxied playback preview switch requires the explicit flag and exact UI origin', () => {
  const keys = ['APP_URL', 'CORS_ORIGINS', 'STREAMX_ENABLE_PREVIEW_UNPROXIED_PLAYBACK'] as const;
  const previous = new Map(keys.map((key) => [key, process.env[key]]));
  try {
    delete process.env.STREAMX_ENABLE_PREVIEW_UNPROXIED_PLAYBACK;
    process.env.APP_URL = 'https://streamx-ui-preview.onrender.com';
    process.env.CORS_ORIGINS = 'https://streamx-ui-preview.onrender.com';
    assert.equal(isPreviewUnproxiedPlaybackEnabled(), false);

    process.env.STREAMX_ENABLE_PREVIEW_UNPROXIED_PLAYBACK = 'true';
    assert.equal(isPreviewUnproxiedPlaybackEnabled(), true);

    process.env.APP_URL = 'https://streamx.example.com';
    assert.equal(isPreviewUnproxiedPlaybackEnabled(), false);

    process.env.APP_URL = 'https://streamx-ui-preview.onrender.com';
    process.env.CORS_ORIGINS = 'https://attacker.example.com';
    assert.equal(isPreviewUnproxiedPlaybackEnabled(), false);
  } finally {
    for (const key of keys) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('Production playback authorization fails closed before exposing any upstream media URL', async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousFlag = process.env.STREAMX_ENABLE_PREVIEW_UNPROXIED_PLAYBACK;
  const previousAppUrl = process.env.APP_URL;
  const previousCorsOrigins = process.env.CORS_ORIGINS;
  const previousGatewaySecret = process.env.PLAYBACK_GATEWAY_SECRET;
  const previousPublicApiUrl = process.env.STREAMX_PUBLIC_API_URL;
  const previousMediaHosts = process.env.STREAMX_MEDIA_HOSTS;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.STREAMX_ENABLE_PREVIEW_UNPROXIED_PLAYBACK;
    delete process.env.PLAYBACK_GATEWAY_SECRET;
    delete process.env.STREAMX_PUBLIC_API_URL;
    delete process.env.STREAMX_MEDIA_HOSTS;
    const response = await api('POST', '/api/v1/playback/authorize', {
      body: {
        targetType: 'channel',
        targetId: 'ch_streamx_news_intl',
        deviceId: 'production-test-device',
      },
    });
    assert.equal(response.status, 503);
    assert.match(String(response.headers.cacheControl), /no-store/);
    assert.equal(response.json.error, 'SECURE_PLAYBACK_GATEWAY_NOT_CONFIGURED');
    assert.equal(JSON.stringify(response.json).includes('https://'), false);
    assert.equal(JSON.stringify(response.json).includes('.m3u8'), false);
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousFlag === undefined) delete process.env.STREAMX_ENABLE_PREVIEW_UNPROXIED_PLAYBACK;
    else process.env.STREAMX_ENABLE_PREVIEW_UNPROXIED_PLAYBACK = previousFlag;
    if (previousAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = previousAppUrl;
    if (previousCorsOrigins === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = previousCorsOrigins;
    if (previousGatewaySecret === undefined) delete process.env.PLAYBACK_GATEWAY_SECRET;
    else process.env.PLAYBACK_GATEWAY_SECRET = previousGatewaySecret;
    if (previousPublicApiUrl === undefined) delete process.env.STREAMX_PUBLIC_API_URL;
    else process.env.STREAMX_PUBLIC_API_URL = previousPublicApiUrl;
    if (previousMediaHosts === undefined) delete process.env.STREAMX_MEDIA_HOSTS;
    else process.env.STREAMX_MEDIA_HOSTS = previousMediaHosts;
  }
});

test('Content supply admin APIs keep provider secrets server-side and require evidence before rights activation', async () => {
  const previousOwner = process.env.STREAMX_SUPER_ADMIN_EMAIL;
  const previousProviderKey = process.env.STREAMX_TEST_PROVIDER_KEY;
  const previousSportmonksToken = process.env.SPORTMONKS_TOKEN;
  const playbackEnvKeys = ['APP_URL','CORS_ORIGINS','STREAMX_ENABLE_PREVIEW_UNPROXIED_PLAYBACK','STREAMX_DEFAULT_TERRITORY_CODE','STREAMX_TRUST_CF_IP_COUNTRY','STREAMX_ENFORCE_CONTENT_RIGHTS'] as const;
  const previousPlaybackEnv = new Map(playbackEnvKeys.map((key) => [key, process.env[key]]));
  const previousFetch = globalThis.fetch;
  process.env.STREAMX_SUPER_ADMIN_EMAIL = 'supply-owner@streamx.test';
  delete process.env.STREAMX_TEST_PROVIDER_KEY;
  delete process.env.SPORTMONKS_TOKEN;
  try {
    const owner = await registerAndLogin('supply-owner@streamx.test');
    await dbQuery("UPDATE users SET role_id = 'role_super_admin' WHERE id = $1", [owner.userId]);
    const forbidden = await api('GET', '/api/v1/admin/supply/providers');
    assert.equal(forbidden.status, 401);

    const invalidSyncRange = await api('POST', '/api/v1/admin/supply/sports/sync', {
      token: owner.token, body: { startDate: '2026-12-12', endDate: '2027-02-20' },
    });
    assert.equal(invalidSyncRange.status, 400);
    const impossibleSyncDate = await api('POST', '/api/v1/admin/supply/sports/sync', {
      token: owner.token, body: { startDate: '2026-99-99', endDate: '2026-99-99' },
    });
    assert.equal(impossibleSyncDate.status, 400);
    const syncBeforeCredential = await api('POST', '/api/v1/admin/supply/sports/sync', {
      token: owner.token, body: { startDate: '2026-12-12', endDate: '2026-12-12' },
    });
    assert.equal(syncBeforeCredential.status, 409);
    assert.equal(syncBeforeCredential.json.error, 'SPORTMONKS_CREDENTIAL_MISSING');

    const missingSecret = await api('POST', '/api/v1/admin/supply/providers', {
      token: owner.token,
      body: {
        slug: 'test-sports-provider', displayName: 'Test Sports Provider', providerType: 'sports_data',
        credentialEnvVar: 'STREAMX_TEST_PROVIDER_KEY', territoryCodes: ['TR'], capabilities: { fixtures: true },
      },
    });
    assert.equal(missingSecret.status, 201);
    assert.equal((missingSecret.json.provider as Record<string, unknown>).status, 'planned');

    const testProviderId = String((missingSecret.json.provider as Record<string, unknown>).id);
    const seededProvider = await dbQuery<{ id: string }>("SELECT id FROM content_providers WHERE slug='sportmonks'");
    assert.equal(seededProvider.rows.length, 1);
    const providerId = seededProvider.rows[0].id;

    const syncWithoutSecret = await api('POST', '/api/v1/admin/supply/sports/sync', {
      token: owner.token, body: { startDate: '2026-12-12', endDate: '2026-12-12' },
    });
    assert.equal(syncWithoutSecret.status, 409);
    assert.equal(syncWithoutSecret.json.error, 'SPORTMONKS_CREDENTIAL_MISSING');
    process.env.STREAMX_TEST_PROVIDER_KEY = 'test-secret-value';
    process.env.SPORTMONKS_TOKEN = 'test-secret-value';
    const validatedProvider = await api('POST', `/api/v1/admin/supply/providers/${testProviderId}/validate`, { token: owner.token });
    assert.equal(validatedProvider.status, 200);
    assert.equal(validatedProvider.json.credentialConfigured, true);
    globalThis.fetch = (async (input, init) => {
      const requestUrl = new URL(String(input));
      if (requestUrl.hostname === '127.0.0.1' || requestUrl.hostname === 'localhost') return previousFetch(input, init);
      assert.equal(requestUrl.hostname, 'api.sportmonks.com');
      assert.equal(new Headers(init?.headers).get('authorization'), 'test-secret-value');
      const inplay = requestUrl.pathname.endsWith('/livescores/inplay');
      const cursorPage = requestUrl.searchParams.get('cursor') === 'cursor-page-2';
      return new Response(JSON.stringify({
        data: cursorPage ? [] : [{
          id: 880001, starting_at: '2026-12-12 18:00:00', starting_at_timestamp: 1797098400, timezone: 'UTC',
          league: { id: 880, name: 'Test League', type: 'league' },
          state: inplay ? { state: 'INPLAY_1ST_HALF', name: '1st Half' } : { state: 'FT', name: 'Full Time' },
          minute: inplay ? 36 : 90,
          participants: [
            { id: 881, name: 'Home Test FC', short_code: 'HTF', meta: { location: 'home' } },
            { id: 882, name: 'Away Test FC', short_code: 'ATF', meta: { location: 'away' } },
          ],
          scores: [
            { description: 'CURRENT', score: { goals: inplay ? 3 : 2, participant: 'home' } },
            { description: 'CURRENT', score: { goals: inplay ? 2 : 1, participant: 'away' } },
          ],
          events: [{ id: 883, minute: inplay ? 36 : 74, participant_id: 881, type: { name: 'Goal' }, player_name: 'Test Player' }],
        }],
        pagination: { has_more: !cursorPage && !inplay, ...( !cursorPage && !inplay ? { next_cursor: 'cursor-page-2' } : {} ) },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const synced = await api('POST', '/api/v1/admin/supply/sports/sync', {
      token: owner.token, body: { startDate: '2026-12-12', endDate: '2026-12-12' },
    });
    assert.equal(synced.status, 200);
    assert.equal(synced.json.recordsCreated, 1);
    assert.equal(synced.json.recordsUpdated, 1);
    assert.equal((synced.json.liveScores as Record<string, unknown>).recordsUpdated, 1);
    assert.equal(synced.json.videoBroadcastRightsGranted, false);
    const importedFixture = await dbQuery<{ status: string; home_score: number; away_score: number }>(
      "SELECT status,home_score,away_score FROM sports_fixtures WHERE external_id='880001'",
    );
    assert.equal(importedFixture.rows[0].status, 'live');
    assert.equal(importedFixture.rows[0].home_score, 3);
    assert.equal(importedFixture.rows[0].away_score, 2);
    const publicFixtures = await api('GET', '/api/v1/sports/fixtures?from=2026-12-11&to=2026-12-13');
    assert.equal(publicFixtures.status, 200);
    const invalidPublicDate = await api('GET', '/api/v1/sports/fixtures?from=2026-99-99&to=2026-12-12');
    assert.equal(invalidPublicDate.status, 400);
    const oversizedPublicRange = await api('GET', '/api/v1/sports/fixtures?from=2026-01-01&to=2026-12-12');
    assert.equal(oversizedPublicRange.status, 400);
    assert.equal(publicFixtures.json.videoStreamsIncluded, false);
    assert.equal((publicFixtures.json.fixtures as Array<Record<string, unknown>>).length, 1);
    const publicDefaultFixtures = await api('GET', '/api/v1/sports/fixtures');
    assert.equal(publicDefaultFixtures.status, 200);
    assert.equal((publicDefaultFixtures.json.fixtures as Array<Record<string, unknown>>).length, 1);
    assert.equal(publicDefaultFixtures.json.videoStreamsIncluded, false);
    assert.equal(JSON.stringify(publicFixtures.json).includes('streamUrl'), false);
    const importedEvent = await dbQuery<{ event_type: string }>(
      "SELECT event_type FROM sports_fixture_events WHERE external_id='883'",
    );
    assert.equal(importedEvent.rows[0].event_type, 'Goal');
    const publicFixtureId = String(((publicFixtures.json.fixtures as Array<Record<string, unknown>>)[0]).id);
    const publicFixtureDetails = await api('GET', `/api/v1/sports/fixtures/${publicFixtureId}`);
    assert.equal(publicFixtureDetails.status, 200);
    assert.equal(((publicFixtureDetails.json.fixture as Record<string, unknown>).events as Array<Record<string, unknown>>)[0].event_type, 'Goal');
    assert.equal(publicFixtureDetails.json.videoBroadcastRightsGranted, false);
    const repeatedSync = await api('POST', '/api/v1/admin/supply/sports/sync', {
      token: owner.token, body: { startDate: '2026-12-12', endDate: '2026-12-12' },
    });
    assert.equal(repeatedSync.status, 200);
    assert.equal(repeatedSync.json.recordsUpdated, 2);
    const fixtureCount = await dbQuery<{ count: number }>("SELECT COUNT(*)::int AS count FROM sports_fixtures WHERE external_id='880001'");
    assert.equal(fixtureCount.rows[0].count, 1);
    const syncRuns = await api('GET', '/api/v1/admin/supply/sports/sync-runs', { token: owner.token });
    assert.equal(syncRuns.status, 200);
    assert.equal((syncRuns.json.runs as Array<Record<string, unknown>>).length, 2);
    assert.equal((syncRuns.json.runs as Array<Record<string, unknown>>)[0].provider_name, 'Sportmonks Football');

    globalThis.fetch = (async (input, init) => {
      const requestUrl = new URL(String(input));
      if (requestUrl.hostname === '127.0.0.1' || requestUrl.hostname === 'localhost') return previousFetch(input, init);
      if (requestUrl.pathname.endsWith('/livescores/inplay')) return new Response('forbidden', { status: 403 });
      return new Response(JSON.stringify({ data: [], pagination: { has_more: false } }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    const partialSync = await api('POST', '/api/v1/admin/supply/sports/sync', {
      token: owner.token, body: { startDate: '2026-12-12', endDate: '2026-12-12' },
    });
    assert.equal(partialSync.status, 200);
    assert.equal(partialSync.json.liveScoresWarning, 'SPORTMONKS_AUTH_FAILED');
    const latestSync = await dbQuery<{ status: string; error_code: string }>(
      'SELECT status,error_code FROM provider_sync_runs ORDER BY started_at DESC LIMIT 1',
    );
    assert.equal(latestSync.rows[0].status, 'partial');
    assert.equal(latestSync.rows[0].error_code, 'SPORTMONKS_AUTH_FAILED');

    const rights = await api('POST', '/api/v1/admin/supply/rights', {
      token: owner.token,
      body: {
        providerId, targetType: 'sports_event', targetId: 'fixture_legal_test', territoryCode: 'TR',
        allowedPlatforms: ['web'], allowsLiveStreaming: true,
      },
    });
    assert.equal(rights.status, 201);
    const rightsId = String(rights.json.rightsId);

    const contentManager = await registerAndLogin('supply-manager@streamx.test');
    await dbQuery("UPDATE users SET role_id = 'role_content_manager' WHERE id = $1", [contentManager.userId]);
    const managerApproval = await api('POST', `/api/v1/admin/supply/rights/${rightsId}/approve`, {
      token: contentManager.token,
      body: { contractReference: 'contract-TR-2026-01', evidenceUrl: 'https://rights.example.test/contracts/1' },
    });
    assert.equal(managerApproval.status, 403);

    const unsafeApproval = await api('POST', `/api/v1/admin/supply/rights/${rightsId}/approve`, {
      token: owner.token, body: { contractReference: 'contract-1' },
    });
    assert.equal(unsafeApproval.status, 400);

    const approved = await api('POST', `/api/v1/admin/supply/rights/${rightsId}/approve`, {
      token: owner.token,
      body: { contractReference: 'contract-TR-2026-01', evidenceUrl: 'https://rights.example.test/contracts/1' },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.json.status, 'active');

    const videoRightsProvider = await api('POST', '/api/v1/admin/supply/providers', {
      token: owner.token,
      body: { slug: 'test-video-rights-provider', displayName: 'Test Video Rights Holder', providerType: 'streaming' },
    });
    assert.equal(videoRightsProvider.status, 201);
    const videoProviderId = String((videoRightsProvider.json.provider as Record<string, unknown>).id);

    process.env.STREAMX_ENFORCE_CONTENT_RIGHTS = 'true';
    delete process.env.STREAMX_DEFAULT_TERRITORY_CODE;
    delete process.env.STREAMX_TRUST_CF_IP_COUNTRY;

    const rightsCheckDevice = 'dev-supply-owner@streamx.test';
    const missingTerritory = await api('POST', '/api/v1/playback/authorize', {
      token: owner.token,
      body: { targetType: 'channel', targetId: 'ch_streamx_news_intl', deviceId: rightsCheckDevice },
    });
    assert.equal(missingTerritory.status, 503);
    assert.equal(missingTerritory.json.error, 'PLAYBACK_TERRITORY_NOT_CONFIGURED');
    const catalogMissingTerritory = await api('GET', '/api/v1/catalog');
    assert.equal(catalogMissingTerritory.status, 503);
    assert.equal(catalogMissingTerritory.json.error, 'CONTENT_CATALOG_TERRITORY_NOT_CONFIGURED');
    const epgMissingTerritory = await api('GET', '/api/v1/channels/epg');
    assert.equal(epgMissingTerritory.status, 503);
    assert.equal(epgMissingTerritory.json.error, 'CONTENT_CATALOG_TERRITORY_NOT_CONFIGURED');

    process.env.STREAMX_DEFAULT_TERRITORY_CODE = 'TR';
    const missingRights = await api('POST', '/api/v1/playback/authorize', {
      token: owner.token,
      body: { targetType: 'channel', targetId: 'ch_streamx_news_intl', deviceId: rightsCheckDevice },
    });
    assert.equal(missingRights.status, 403);
    assert.equal(missingRights.json.error, 'CONTENT_RIGHTS_NOT_ACTIVE_FOR_TERRITORY_OR_PLATFORM');

    const channelRights = await api('POST', '/api/v1/admin/supply/rights', {
      token: owner.token,
      body: {
        providerId: videoProviderId, targetType: 'channel', targetId: 'ch_streamx_news_intl', territoryCode: 'TR',
        allowedPlatforms: ['android'], allowsLiveStreaming: true,
      },
    });
    assert.equal(channelRights.status, 201);
    const channelRightsId = String(channelRights.json.rightsId);
    const channelRightsApproval = await api('POST', `/api/v1/admin/supply/rights/${channelRightsId}/approve`, {
      token: owner.token,
      body: { contractReference: 'broadcast-contract-TR-2026', evidenceUrl: 'https://rights.example.test/contracts/broadcast-1' },
    });
    assert.equal(channelRightsApproval.status, 200);

    const wrongPlatform = await api('POST', '/api/v1/playback/authorize', {
      token: owner.token,
      body: { targetType: 'channel', targetId: 'ch_streamx_news_intl', deviceId: rightsCheckDevice },
    });
    assert.equal(wrongPlatform.status, 403);

    await dbQuery("UPDATE content_rights SET allowed_platforms=$1,valid_until=NOW()-INTERVAL '1 second' WHERE id=$2", [['web'],channelRightsId]);
    const expiredRights = await api('POST', '/api/v1/playback/authorize', {
      token: owner.token,
      body: { targetType: 'channel', targetId: 'ch_streamx_news_intl', deviceId: rightsCheckDevice },
    });
    assert.equal(expiredRights.status, 403);

    await dbQuery("UPDATE content_rights SET valid_until=NOW()+INTERVAL '30 days' WHERE id=$1", [channelRightsId]);
    const allowedPlayback = await api('POST', '/api/v1/playback/authorize', {
      token: owner.token,
      body: { targetType: 'channel', targetId: 'ch_streamx_news_intl', deviceId: rightsCheckDevice },
    });
    assert.equal(allowedPlayback.status, 200);
    assert.equal(allowedPlayback.json.authorized, true);

    const authorizedCatalog = await api('GET', '/api/v1/catalog');
    assert.equal(authorizedCatalog.status, 200);
    const licensedChannels = authorizedCatalog.json.channels as Array<Record<string, unknown>>;
    const visibleTitles = authorizedCatalog.json.titles as Array<Record<string, unknown>>;
    assert.deepEqual(licensedChannels.map((channel) => channel.id), ['ch_streamx_news_intl']);
    assert.equal(visibleTitles.length, 0);

    const publicEpg = await api('GET', '/api/v1/channels/epg');
    assert.equal(publicEpg.status, 200);
    assert.deepEqual(Object.keys(publicEpg.json.channels as Record<string, unknown>), ['ch_streamx_news_intl']);

    const unlicensedSeries = await dbQuery<{ id: string }>('SELECT id FROM series ORDER BY id LIMIT 1');
    assert.ok(unlicensedSeries.rows[0]?.id);
    const hiddenSeriesDetails = await api('GET', `/api/v1/titles/${unlicensedSeries.rows[0].id}`);
    assert.equal(hiddenSeriesDetails.status, 404);
    const hiddenEpisodes = await api('GET', `/api/v1/titles/${unlicensedSeries.rows[0].id}/episodes`);
    assert.equal(hiddenEpisodes.status, 200);
    assert.equal((hiddenEpisodes.json.episodes as unknown[]).length, 0);

    const seriesRights = await api('POST', '/api/v1/admin/supply/rights', {
      token: owner.token,
      body: {
        providerId: videoProviderId, targetType: 'series', targetId: unlicensedSeries.rows[0].id, territoryCode: 'TR',
        allowedPlatforms: ['web'], allowsSubscriptionStreaming: true,
      },
    });
    assert.equal(seriesRights.status, 201);
    const seriesRightsApproval = await api('POST', `/api/v1/admin/supply/rights/${seriesRights.json.rightsId}/approve`, {
      token: owner.token,
      body: { contractReference: 'series-svod-TR-2026', evidenceUrl: 'https://rights.example.test/contracts/series-1' },
    });
    assert.equal(seriesRightsApproval.status, 200);

    const catalogWithSeriesRights = await api('GET', '/api/v1/catalog');
    assert.equal(catalogWithSeriesRights.status, 200);
    const nowVisibleSeries = (catalogWithSeriesRights.json.titles as Array<Record<string, unknown>>)
      .filter((title) => title.id === unlicensedSeries.rows[0].id);
    assert.equal(nowVisibleSeries.length, 1);

    const visibleSeriesDetails = await api('GET', `/api/v1/titles/${unlicensedSeries.rows[0].id}`);
    assert.equal(visibleSeriesDetails.status, 200);
    assert.ok((visibleSeriesDetails.json.episodes as unknown[]).length > 0);
    const visibleSeriesEpisodeList = await api('GET', `/api/v1/titles/${unlicensedSeries.rows[0].id}/episodes`);
    assert.equal(visibleSeriesEpisodeList.status, 200);
    assert.ok((visibleSeriesEpisodeList.json.episodes as unknown[]).length > 0);

    const episodeWithSource = await dbQuery<{ id: string; series_id: string }>(
      `SELECT e.id,e.series_id FROM episodes e JOIN media_sources m
       ON m.target_type='episode' AND m.target_id=e.id
       WHERE e.series_id=$1 AND e.is_active=TRUE ORDER BY e.season_number,e.episode_number LIMIT 1`,
      [unlicensedSeries.rows[0].id],
    );
    if (episodeWithSource.rows[0]) {
      const inheritedEpisodePlayback = await api('POST', '/api/v1/playback/authorize', {
        token: owner.token,
        body: { targetType: 'episode', targetId: episodeWithSource.rows[0].id, deviceId: rightsCheckDevice },
      });
      assert.equal(inheritedEpisodePlayback.status, 200);
      assert.equal(inheritedEpisodePlayback.json.authorized, true);
    }

    process.env.STREAMX_TRUST_CF_IP_COUNTRY = 'true';
    const missingTrustedCountry = await api('POST', '/api/v1/playback/authorize', {
      token: owner.token,
      body: { targetType: 'channel', targetId: 'ch_streamx_news_intl', deviceId: rightsCheckDevice },
    });
    assert.equal(missingTrustedCountry.status, 503);
    assert.equal(missingTrustedCountry.json.error, 'PLAYBACK_TERRITORY_NOT_CONFIGURED');
    const wrongTerritory = await api('POST', '/api/v1/playback/authorize', {
      token: owner.token,
      headers: { 'CF-IPCountry': 'US' },
      body: { targetType: 'channel', targetId: 'ch_streamx_news_intl', deviceId: rightsCheckDevice },
    });
    assert.equal(wrongTerritory.status, 403);

    const registry = await api('GET', '/api/v1/admin/supply/providers', { token: owner.token });
    assert.equal(registry.status, 200);
    assert.equal(JSON.stringify(registry.json).includes('STREAMX_TEST_PROVIDER_KEY'), false);
    assert.equal(JSON.stringify(registry.json).includes('SPORTMONKS_TOKEN'), false);
    assert.equal(JSON.stringify(registry.json).includes('test-secret-value'), false);
    const listedProviders = registry.json.providers as Array<Record<string, unknown>>;
    assert.equal(listedProviders.find((provider) => provider.slug === 'sportmonks')?.credential_configured, true);
    assert.equal(listedProviders.find((provider) => provider.slug === 'test-sports-provider')?.credential_configured, true);
    const rightsList = await api('GET', '/api/v1/admin/supply/rights', { token: owner.token });
    assert.equal(rightsList.status, 200);
    assert.equal((rightsList.json.rights as Array<Record<string, unknown>>)[0].rights_status, 'active');
    const fixtures = await api('GET', '/api/v1/admin/supply/sports/fixtures', { token: owner.token });
    assert.equal(fixtures.status, 200);
    assert.equal(fixtures.json.videoBroadcastsRequireSeparatelyApprovedRights, true);
  } finally {
    if (previousOwner === undefined) delete process.env.STREAMX_SUPER_ADMIN_EMAIL;
    else process.env.STREAMX_SUPER_ADMIN_EMAIL = previousOwner;
    if (previousProviderKey === undefined) delete process.env.STREAMX_TEST_PROVIDER_KEY;
    else process.env.STREAMX_TEST_PROVIDER_KEY = previousProviderKey;
    if (previousSportmonksToken === undefined) delete process.env.SPORTMONKS_TOKEN;
    else process.env.SPORTMONKS_TOKEN = previousSportmonksToken;
    for (const key of playbackEnvKeys) {
      const value = previousPlaybackEnv.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    globalThis.fetch = previousFetch;
  }
});


test('TMDB metadata search is commercially gated and review never creates playable media or rights', async () => {
  const previousOwner = process.env.STREAMX_SUPER_ADMIN_EMAIL;
  const previousApproval = process.env.TMDB_COMMERCIAL_APPROVED;
  const previousToken = process.env.TMDB_BEARER_TOKEN;
  const previousFetch = globalThis.fetch;
  const ownerEmail = 'tmdb-owner@streamx.test';
  process.env.STREAMX_SUPER_ADMIN_EMAIL = ownerEmail;
  delete process.env.TMDB_COMMERCIAL_APPROVED;
  delete process.env.TMDB_BEARER_TOKEN;

  let upstreamCalls = 0;
  globalThis.fetch = (async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    if (url.hostname === 'api.themoviedb.org') {
      upstreamCalls += 1;
      assert.equal(url.pathname, '/3/search/movie');
      assert.equal(url.searchParams.get('query'), 'Example Movie');
      assert.equal(url.searchParams.get('include_adult'), 'false');
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-tmdb-bearer-token');
      return new Response(JSON.stringify({
        page: 1,
        total_pages: 1,
        total_results: 2,
        results: [
          { id: 12345, title: 'Example Movie', original_title: 'Example Movie', adult: false, overview: 'Metadata only', release_date: '2026-01-01', vote_count: 12 },
          { id: 12346, title: 'Adult Example', adult: true, overview: 'Must be filtered' },
        ],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return previousFetch(input, init);
  }) as typeof fetch;

  try {
    const owner = await registerAndLogin(ownerEmail);
    await dbQuery("UPDATE users SET role_id = 'role_super_admin' WHERE id = $1", [owner.userId]);

    const approvalBlocked = await api('POST', '/api/v1/admin/supply/tmdb/catalog/search', {
      token: owner.token,
      body: { query: 'Example Movie', mediaType: 'movie', language: 'en-US', page: 1 },
    });
    assert.equal(approvalBlocked.status, 409);
    assert.equal(approvalBlocked.json.error, 'TMDB_COMMERCIAL_APPROVAL_REQUIRED');
    assert.equal(upstreamCalls, 0);

    process.env.TMDB_COMMERCIAL_APPROVED = 'true';
    const credentialBlocked = await api('POST', '/api/v1/admin/supply/tmdb/catalog/search', {
      token: owner.token,
      body: { query: 'Example Movie', mediaType: 'movie', language: 'en-US', page: 1 },
    });
    assert.equal(credentialBlocked.status, 409);
    assert.equal(credentialBlocked.json.error, 'TMDB_CREDENTIAL_MISSING');
    assert.equal(upstreamCalls, 0);

    process.env.TMDB_BEARER_TOKEN = 'test-tmdb-bearer-token';
    const imported = await api('POST', '/api/v1/admin/supply/tmdb/catalog/search', {
      token: owner.token,
      body: { query: 'Example Movie', mediaType: 'movie', language: 'en-US', page: 1 },
    });
    assert.equal(imported.status, 200);
    assert.equal(imported.json.recordsSeen, 1);
    assert.equal(imported.json.metadataOnly, true);
    assert.equal(imported.json.watchable, false);
    assert.equal(imported.json.rightsGranted, false);
    assert.equal(JSON.stringify(imported.json).includes('test-tmdb-bearer-token'), false);
    assert.equal(upstreamCalls, 1);

    const stored = await dbQuery<{ id: string; review_status: string; media_type: string }>(
      "SELECT id,review_status,media_type FROM provider_catalog_staging WHERE provider_id='provider_tmdb'",
    );
    assert.equal(stored.rows.length, 1);
    assert.equal(stored.rows[0].review_status, 'pending_review');
    assert.equal(stored.rows[0].media_type, 'movie');

    const listed = await api('GET', '/api/v1/admin/supply/tmdb/catalog/staging?status=pending_review', {
      token: owner.token,
    });
    assert.equal(listed.status, 200);
    assert.equal(listed.headers.cacheControl, 'private, no-store');
    assert.equal((listed.json.items as unknown[]).length, 1);
    assert.equal(listed.json.watchable, false);

    const approved = await api(
      'PATCH',
      '/api/v1/admin/supply/tmdb/catalog/staging/' + stored.rows[0].id + '/review',
      { token: owner.token, body: { decision: 'approve', notes: 'Metadata reviewed only.' } },
    );
    assert.equal(approved.status, 200);
    assert.equal(approved.json.reviewStatus, 'approved');
    assert.equal(approved.json.metadataApprovedOnly, true);
    assert.equal(approved.json.watchable, false);
    assert.equal(approved.json.rightsGranted, false);
    assert.equal(approved.json.promotionPerformed, false);

    const rights = await dbQuery<{ count: string }>('SELECT COUNT(*)::text AS count FROM content_rights');
    assert.equal(Number(rights.rows[0].count), 0);
    const stillOnlyStaging = await dbQuery<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM provider_catalog_staging WHERE review_status='approved'",
    );
    assert.equal(Number(stillOnlyStaging.rows[0].count), 1);

    const duplicateReview = await api(
      'PATCH',
      '/api/v1/admin/supply/tmdb/catalog/staging/' + stored.rows[0].id + '/review',
      { token: owner.token, body: { decision: 'approve' } },
    );
    assert.equal(duplicateReview.status, 409);
    assert.equal(duplicateReview.json.error, 'TMDB_ITEM_ALREADY_REVIEWED');
  } finally {
    if (previousOwner === undefined) delete process.env.STREAMX_SUPER_ADMIN_EMAIL;
    else process.env.STREAMX_SUPER_ADMIN_EMAIL = previousOwner;
    if (previousApproval === undefined) delete process.env.TMDB_COMMERCIAL_APPROVED;
    else process.env.TMDB_COMMERCIAL_APPROVED = previousApproval;
    if (previousToken === undefined) delete process.env.TMDB_BEARER_TOKEN;
    else process.env.TMDB_BEARER_TOKEN = previousToken;
    globalThis.fetch = previousFetch;
  }
});
