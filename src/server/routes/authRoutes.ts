import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { dbQuery, withDbTransaction } from '../../db/database.ts';
import { requireAuth, type RbacRoleSlug } from '../middleware/authRbac.ts';
import { createRateLimiter } from '../middleware/security.ts';
import { sendAuthEmail } from '../services/emailService.ts';
import { canAuthorizeDevice } from '../../utils/streamxLogic.ts';
import {
  generateRandomToken,
  hashPassword,
  sha256Hex,
  signSessionToken,
  verifyPassword,
} from '../security/crypto.ts';

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(2).max(80).optional(),
  preferredLang: z.enum(['ar', 'en', 'tr']).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
  deviceId: z.string().trim().min(1).max(120).optional(),
  deviceName: z.string().trim().min(1).max(120).optional(),
  platform: z.enum(['web', 'android', 'android_tv', 'ios', 'desktop']).optional(),
});

const verifyEmailSchema = z.object({
  token: z.string().trim().min(16).max(256),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(254),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(16).max(256),
  newPassword: z.string().min(8).max(128),
});

export async function getActiveSubscriptionSummary(userId: string) {
  const res = await dbQuery<{
    id: string;
    plan_id: string;
    status: string;
    expires_at: string;
    max_devices: number;
  }>(
    `SELECT s.id, s.plan_id, s.status, s.expires_at, sp.max_devices
     FROM subscriptions s
     JOIN subscription_plans sp ON sp.id = s.plan_id
     WHERE s.user_id = $1
     ORDER BY s.expires_at DESC
     LIMIT 1`,
    [userId],
  );
  const sub = res.rows[0];
  if (!sub) {
    return {
      subscriptionStatus: 'none' as const,
      subscriptionPlanId: null as string | null,
      activeSubscriptionId: null as string | null,
      subscriptionExpiresAt: null as number | null,
      maxDevices: 1,
    };
  }
  const expiresMs = Date.parse(sub.expires_at);
  const isExpired = sub.status === 'active' && expiresMs <= Date.now();
  const effectiveStatus = isExpired ? ('expired' as const) : (sub.status as 'active' | 'expired' | 'cancelled' | 'pending');
  return {
    subscriptionStatus: effectiveStatus,
    subscriptionPlanId: sub.plan_id,
    activeSubscriptionId: sub.id,
    subscriptionExpiresAt: Number.isFinite(expiresMs) ? expiresMs : null,
    maxDevices: effectiveStatus === 'active' ? sub.max_devices : 1,
  };
}

export function createAuthRouter(): Router {
  const router = Router();
  const authRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 25,
    code: 'AUTH_RATE_LIMIT_EXCEEDED',
  });

  const emailPasswordRoutes = new Set([
    '/register',
    '/verify-email',
    '/resend-verification',
    '/login',
    '/forgot-password',
    '/reset-password',
  ]);
  router.use((req, res, next) => {
    const enabled = process.env.STREAMX_EMAIL_PASSWORD_AUTH_ENABLED?.trim().toLowerCase() !== 'false';
    if (!enabled && emailPasswordRoutes.has(req.path)) {
      res.status(404).json({ error: 'EMAIL_PASSWORD_AUTH_DISABLED' });
      return;
    }
    next();
  });

  // POST /api/v1/auth/register
  router.post('/register', authRateLimit, async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_REGISTRATION_INPUT' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const displayName = (parsed.data.displayName || email.split('@')[0] || 'Member').slice(0, 80);
    const preferredLang = parsed.data.preferredLang ?? 'ar';

    try {
      const existing = await dbQuery<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1',
        [email],
      );
      if (existing.rows.length > 0) {
        res.status(409).json({ error: 'EMAIL_ALREADY_REGISTERED' });
        return;
      }

      const passwordHash = await hashPassword(parsed.data.password);
      const userId = `usr_${crypto.randomUUID()}`;
      const rawVerifyToken = generateRandomToken('ev_');
      const tokenHash = sha256Hex(rawVerifyToken);
      const verifyExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

      await withDbTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO users (id, email, password_hash, email_verified, role_id, status)
           VALUES ($1, $2, $3, FALSE, 'role_user', 'active')`,
          [userId, email, passwordHash],
        );
        await tx.query(
          `INSERT INTO user_profiles (user_id, display_name, preferred_lang, preferred_currency)
           VALUES ($1, $2, $3, $4)`,
          [userId, displayName, preferredLang, preferredLang === 'tr' ? 'TRY' : 'USD'],
        );
        await tx.query(
          `INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at)
           VALUES ($1, $2, 'email_verify', $3, $4)`,
          [`tok_${crypto.randomUUID()}`, userId, tokenHash, verifyExpiresAt],
        );
        await tx.query(
          `INSERT INTO notifications (id, user_id, title_ar, title_en, title_tr, body_ar, body_en, body_tr, kind)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'system')`,
          [
            `notif_${crypto.randomUUID()}`,
            userId,
            'مرحباً بك في StreamX',
            'Welcome to StreamX',
            'StreamX’e Hoş Geldiniz',
            'يرجى تأكيد بريدك الإلكتروني لتفعيل كافة مزايا الحساب.',
            'Please verify your email address to unlock all account protections.',
            'Tüm hesap korumalarını açmak için lütfen e-posta adresinizi doğrulayın.',
          ],
        );
      });

      const emailSent = await sendAuthEmail({
        to: email,
        token: rawVerifyToken,
        purpose: 'verify_email',
        language: preferredLang,
      });

      const responsePayload: Record<string, unknown> = {
        ok: true,
        userId,
        email,
        emailVerified: false,
        verificationRequired: true,
        emailSent,
      };
      if (process.env.NODE_ENV !== 'production') {
        responsePayload.devVerificationToken = rawVerifyToken;
      }
      res.status(201).json(responsePayload);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      console.error('Registration failed');
      if (message.startsWith('AUTH_EMAIL_')) {
        res.status(503).json({ error: 'EMAIL_DELIVERY_UNAVAILABLE' });
        return;
      }
      res.status(500).json({ error: 'REGISTRATION_FAILED' });
    }
  });

  // POST /api/v1/auth/verify-email
  router.post('/verify-email', authRateLimit, async (req, res) => {
    const parsed = verifyEmailSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_VERIFICATION_TOKEN' });
      return;
    }

    const tokenHash = sha256Hex(parsed.data.token);
    try {
      const updated = await withDbTransaction(async (tx) => {
        const tokRes = await tx.query<{ id: string; user_id: string; expires_at: string; used_at: string | null }>(
          `SELECT id, user_id, expires_at, used_at
           FROM auth_tokens
           WHERE token_hash = $1 AND purpose = 'email_verify'
           LIMIT 1 FOR UPDATE`,
          [tokenHash],
        );
        const tok = tokRes.rows[0];
        if (!tok || tok.used_at !== null || Date.parse(tok.expires_at) <= Date.now()) {
          return null;
        }
        await tx.query('UPDATE auth_tokens SET used_at = NOW() WHERE id = $1', [tok.id]);
        await tx.query('UPDATE users SET email_verified = TRUE, updated_at = NOW() WHERE id = $1', [tok.user_id]);
        return tok.user_id;
      });

      if (!updated) {
        res.status(400).json({ error: 'VERIFICATION_TOKEN_INVALID_OR_EXPIRED' });
        return;
      }
      res.json({ ok: true, emailVerified: true });
    } catch (err) {
      console.error('Email verification error:', err);
      res.status(500).json({ error: 'EMAIL_VERIFICATION_FAILED' });
    }
  });

  // POST /api/v1/auth/resend-verification
  router.post('/resend-verification', authRateLimit, async (req, res) => {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_EMAIL' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    try {
      const userRes = await dbQuery<{ id: string; email_verified: boolean; preferred_lang: 'ar' | 'en' | 'tr' | null }>(
        `SELECT u.id, u.email_verified, up.preferred_lang
         FROM users u LEFT JOIN user_profiles up ON up.user_id = u.id
         WHERE LOWER(u.email) = $1 LIMIT 1`,
        [email],
      );
      const user = userRes.rows[0];
      if (!user || user.email_verified) {
        res.json({ ok: true });
        return;
      }
      const rawToken = generateRandomToken('ev_');
      const tokenHash = sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      await withDbTransaction(async (tx) => {
        await tx.query(
          `UPDATE auth_tokens SET used_at = NOW()
           WHERE user_id = $1 AND purpose = 'email_verify' AND used_at IS NULL`,
          [user.id],
        );
        await tx.query(
          `INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at)
           VALUES ($1, $2, 'email_verify', $3, $4)`,
          [`tok_${crypto.randomUUID()}`, user.id, tokenHash, expiresAt],
        );
      });
      const emailSent = await sendAuthEmail({
        to: email,
        token: rawToken,
        purpose: 'verify_email',
        language: user.preferred_lang || 'ar',
      });
      const payload: Record<string, unknown> = { ok: true, emailSent };
      if (process.env.NODE_ENV !== 'production') payload.devVerificationToken = rawToken;
      res.json(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message.startsWith('AUTH_EMAIL_')) {
        console.error('Verification email delivery failed');
        res.json({ ok: true });
        return;
      }
      console.error('Verification resend request failed');
      res.status(500).json({ error: 'VERIFICATION_RESEND_FAILED' });
    }
  });

  // POST /api/v1/auth/login
  router.post('/login', authRateLimit, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_LOGIN_CREDENTIALS' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    try {
      const userRes = await dbQuery<{
        id: string;
        email: string;
        password_hash: string | null;
        email_verified: boolean;
        role_id: string;
        role_slug: RbacRoleSlug;
        status: string;
        failed_login_attempts: number;
        locked_until: string | null;
        display_name: string | null;
        preferred_lang: 'ar' | 'en' | 'tr' | null;
        last_channel_id: string | null;
      }>(
        `SELECT u.id, u.email, u.password_hash, u.email_verified, u.role_id, r.slug AS role_slug,
                u.status, u.failed_login_attempts, u.locked_until,
                up.display_name, up.preferred_lang, up.last_channel_id
         FROM users u
         JOIN roles r ON r.id = u.role_id
         LEFT JOIN user_profiles up ON up.user_id = u.id
         WHERE LOWER(u.email) = $1
         LIMIT 1`,
        [email],
      );

      const user = userRes.rows[0];
      if (!user || !user.password_hash) {
        res.status(401).json({ error: 'INVALID_EMAIL_OR_PASSWORD' });
        return;
      }

      if (user.status !== 'active') {
        res.status(403).json({
          error: user.status === 'suspended' ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_LOCKED_BY_ADMIN',
        });
        return;
      }

      if (user.locked_until && Date.parse(user.locked_until) > Date.now()) {
        res.status(423).json({
          error: 'ACCOUNT_LOCKED',
          lockedUntil: Date.parse(user.locked_until),
        });
        return;
      }

      const valid = await verifyPassword(parsed.data.password, user.password_hash);
      if (!valid) {
        const nextAttempts = user.failed_login_attempts + 1;
        const shouldLock = nextAttempts >= MAX_FAILED_LOGINS;
        const lockedUntilIso = shouldLock
          ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000).toISOString()
          : null;

        await dbQuery(
          `UPDATE users
           SET failed_login_attempts = $1,
               locked_until = $2,
               updated_at = NOW()
           WHERE id = $3`,
          [nextAttempts, lockedUntilIso, user.id],
        );

        if (shouldLock) {
          res.status(423).json({
            error: 'ACCOUNT_LOCKED',
            lockedUntil: Date.parse(lockedUntilIso!),
          });
          return;
        }
        res.status(401).json({ error: 'INVALID_EMAIL_OR_PASSWORD' });
        return;
      }

      if (!user.email_verified) {
        res.status(403).json({ error: 'EMAIL_NOT_VERIFIED' });
        return;
      }

      const sessionId = `ses_${crypto.randomUUID()}`;
      const expiresAtMs = Date.now() + SESSION_TTL_MS;
      const token = signSessionToken({ sid: sessionId, uid: user.id, exp: expiresAtMs });
      const tokenHash = sha256Hex(token);
      const deviceId = (parsed.data.deviceId || 'web').slice(0, 120);
      const deviceName = (parsed.data.deviceName || 'Web Browser').slice(0, 120);
      const platform = parsed.data.platform || 'web';

      const [permRes, subSummary] = await Promise.all([
        dbQuery<{ code: string }>(
          `SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = $1`,
          [user.role_id],
        ),
        getActiveSubscriptionSummary(user.id),
      ]);
      const isAdminRole = permRes.rows.some((permission) => permission.code === 'admin:access');

      const deviceAllowed = await withDbTransaction(async (tx) => {
        // Serialize login-time device admission with explicit device registration.
        await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [user.id]);
        if (!isAdminRole) {
          const devicesRes = await tx.query<{ device_id: string }>(
            'SELECT device_id FROM user_devices WHERE user_id = $1',
            [user.id],
          );
          const existingDeviceIds = devicesRes.rows.map((device) => device.device_id);
          if (!canAuthorizeDevice(existingDeviceIds, deviceId, subSummary.maxDevices)) {
            return false;
          }
        }

        await tx.query(
          `UPDATE users
           SET failed_login_attempts = 0, locked_until = NULL, last_login_at = NOW(), updated_at = NOW()
           WHERE id = $1`,
          [user.id],
        );
        await tx.query(
          `INSERT INTO user_sessions (id, user_id, token_hash, device_id, ip_address, user_agent, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            sessionId,
            user.id,
            tokenHash,
            deviceId,
            (req.ip || '').slice(0, 64),
            String(req.headers['user-agent'] || '').slice(0, 250),
            new Date(expiresAtMs).toISOString(),
          ],
        );
        await tx.query(
          `INSERT INTO user_devices (id, user_id, device_id, device_name, platform, last_ip, last_active_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (user_id, device_id)
           DO UPDATE SET device_name = EXCLUDED.device_name, platform = EXCLUDED.platform, last_ip = EXCLUDED.last_ip, last_active_at = NOW()`,
          [`dev_${crypto.randomUUID()}`, user.id, deviceId, deviceName, platform, (req.ip || '').slice(0, 64)],
        );
        return true;
      });

      if (!deviceAllowed) {
        res.status(403).json({ error: 'DEVICE_LIMIT_REACHED', maxDevices: subSummary.maxDevices });
        return;
      }

      res.json({
        token,
        expiresAt: expiresAtMs,
        user: {
          uid: user.id,
          email: user.email,
          emailVerified: Boolean(user.email_verified),
          displayName: user.display_name || user.email.split('@')[0],
          role: user.role_slug,
          permissions: permRes.rows.map((p) => p.code),
          preferredLang: user.preferred_lang || 'ar',
          lastChannelId: user.last_channel_id || null,
          ...subSummary,
        },
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'LOGIN_FAILED' });
    }
  });

  // POST /api/v1/auth/logout
  router.post('/logout', requireAuth, async (req, res) => {
    try {
      if (req.principal?.sessionId) {
        await dbQuery('UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1 AND user_id = $2', [
          req.principal.sessionId,
          req.principal.userId,
        ]);
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Logout error:', err);
      res.status(500).json({ error: 'LOGOUT_FAILED' });
    }
  });

  // POST /api/v1/auth/forgot-password
  router.post('/forgot-password', authRateLimit, async (req, res) => {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_EMAIL' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    try {
      const userRes = await dbQuery<{ id: string; preferred_lang: 'ar' | 'en' | 'tr' | null }>(
        `SELECT u.id, up.preferred_lang FROM users u
         LEFT JOIN user_profiles up ON up.user_id = u.id
         WHERE LOWER(u.email) = $1 LIMIT 1`,
        [email],
      );
      const user = userRes.rows[0];
      const payload: Record<string, unknown> = { ok: true };

      if (user) {
        const rawResetToken = generateRandomToken('pr_');
        const tokenHash = sha256Hex(rawResetToken);
        const expiresAt = new Date(Date.now() + 20 * 60 * 1000).toISOString();
        await withDbTransaction(async (tx) => {
          await tx.query(
            `UPDATE auth_tokens SET used_at = NOW()
             WHERE user_id = $1 AND purpose = 'password_reset' AND used_at IS NULL`,
            [user.id],
          );
          await tx.query(
            `INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at)
             VALUES ($1, $2, 'password_reset', $3, $4)`,
            [`tok_${crypto.randomUUID()}`, user.id, tokenHash, expiresAt],
          );
        });
        await sendAuthEmail({
          to: email,
          token: rawResetToken,
          purpose: 'password_reset',
          language: user.preferred_lang || 'ar',
        });
        if (process.env.NODE_ENV !== 'production') {
          payload.devResetToken = rawResetToken;
        }
      }
      res.json(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message.startsWith('AUTH_EMAIL_')) {
        console.error('Password reset email delivery failed');
        res.json({ ok: true });
        return;
      }
      console.error('Forgot password request failed');
      res.status(500).json({ error: 'PASSWORD_RESET_REQUEST_FAILED' });
    }
  });

  // POST /api/v1/auth/reset-password
  router.post('/reset-password', authRateLimit, async (req, res) => {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_PASSWORD_RESET_INPUT' });
      return;
    }

    const tokenHash = sha256Hex(parsed.data.token);
    try {
      const nextHash = await hashPassword(parsed.data.newPassword);
      const ok = await withDbTransaction(async (tx) => {
        const tokRes = await tx.query<{ id: string; user_id: string; expires_at: string; used_at: string | null }>(
          `SELECT id, user_id, expires_at, used_at
           FROM auth_tokens
           WHERE token_hash = $1 AND purpose = 'password_reset'
           LIMIT 1 FOR UPDATE`,
          [tokenHash],
        );
        const tok = tokRes.rows[0];
        if (!tok || tok.used_at !== null || Date.parse(tok.expires_at) <= Date.now()) {
          return false;
        }
        await tx.query('UPDATE auth_tokens SET used_at = NOW() WHERE id = $1', [tok.id]);
        await tx.query(
          `UPDATE users
           SET password_hash = $1, failed_login_attempts = 0, locked_until = NULL, updated_at = NOW()
           WHERE id = $2`,
          [nextHash, tok.user_id],
        );
        await tx.query(
          'UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
          [tok.user_id],
        );
        return true;
      });

      if (!ok) {
        res.status(400).json({ error: 'RESET_TOKEN_INVALID_OR_EXPIRED' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Reset password error:', err);
      res.status(500).json({ error: 'PASSWORD_RESET_FAILED' });
    }
  });

  // GET /api/v1/auth/me
  router.get('/me', requireAuth, async (req, res) => {
    const principal = req.principal!;
    try {
      const [profileRes, subSummary] = await Promise.all([
        dbQuery<{ display_name: string; avatar_url: string; preferred_lang: 'ar' | 'en' | 'tr'; preferred_currency: 'USD' | 'TRY' | 'EUR'; last_channel_id: string | null }>(
          'SELECT display_name, avatar_url, preferred_lang, preferred_currency, last_channel_id FROM user_profiles WHERE user_id = $1 LIMIT 1',
          [principal.userId],
        ),
        getActiveSubscriptionSummary(principal.userId),
      ]);
      const prof = profileRes.rows[0];
      res.json({
        uid: principal.userId,
        firebaseUid: principal.firebaseUid,
        email: principal.email,
        emailVerified: principal.emailVerified,
        displayName: prof?.display_name || principal.displayName,
        photoURL: prof?.avatar_url || '',
        role: principal.role,
        permissions: Array.from(principal.permissions),
        isAdmin: principal.permissions.has('admin:access'),
        preferredLang: prof?.preferred_lang || 'ar',
        preferredCurrency: prof?.preferred_currency || 'USD',
        lastChannelId: prof?.last_channel_id || null,
        ...subSummary,
      });
    } catch (err) {
      console.error('Auth me error:', err);
      res.status(500).json({ error: 'PROFILE_LOAD_FAILED' });
    }
  });

  // GET /api/v1/auth/sessions
  router.get('/sessions', requireAuth, async (req, res) => {
    try {
      const rows = await dbQuery<{
        id: string;
        device_id: string;
        ip_address: string;
        expires_at: string;
        created_at: string;
      }>(
        `SELECT id, device_id, ip_address, expires_at, created_at
         FROM user_sessions
         WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
         ORDER BY created_at DESC`,
        [req.principal!.userId],
      );
      res.json({
        sessions: rows.rows.map((s) => ({
          id: s.id,
          deviceId: s.device_id,
          ipAddress: s.ip_address,
          isCurrent: s.id === req.principal!.sessionId,
          expiresAt: Date.parse(s.expires_at),
          createdAt: Date.parse(s.created_at),
        })),
      });
    } catch (err) {
      console.error('List sessions error:', err);
      res.status(500).json({ error: 'SESSIONS_LOAD_FAILED' });
    }
  });

  // DELETE /api/v1/auth/sessions/:sessionId
  router.delete('/sessions/:sessionId', requireAuth, async (req, res) => {
    const sessionId = String(req.params.sessionId || '');
    try {
      await dbQuery('UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1 AND user_id = $2', [
        sessionId,
        req.principal!.userId,
      ]);
      res.json({ ok: true });
    } catch (err) {
      console.error('Revoke session error:', err);
      res.status(500).json({ error: 'SESSION_REVOKE_FAILED' });
    }
  });

  // POST /api/v1/auth/verify-admin (Phase 1 compatibility + RBAC check)
  router.post('/verify-admin', requireAuth, (req, res) => {
    const p = req.principal!;
    res.json({
      uid: p.userId,
      isAdmin: p.permissions.has('admin:access'),
      role: p.role,
      permissions: Array.from(p.permissions),
    });
  });

  return router;
}
