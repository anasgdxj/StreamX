import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { dbQuery, withDbTransaction } from '../../db/database.ts';
import { canAuthorizeDevice, computeWatchProgress } from '../../utils/streamxLogic.ts';
import { requireAuth } from '../middleware/authRbac.ts';
import { getActiveSubscriptionSummary } from './authRoutes.ts';

const deviceRegisterSchema = z.object({
  deviceId: z.string().trim().min(2).max(120),
  deviceName: z.string().trim().min(1).max(120),
  platform: z.enum(['web', 'android', 'android_tv', 'ios', 'desktop']),
});

const profilePatchSchema = z.object({
  displayName: z.string().trim().min(2).max(80).optional(),
  preferredLang: z.enum(['ar', 'en', 'tr']).optional(),
  preferredCurrency: z.enum(['USD', 'TRY', 'EUR']).optional(),
});

const favoriteToggleSchema = z.object({
  itemId: z.string().trim().min(1).max(120),
  itemType: z.enum(['channel', 'movie', 'series']),
});

const watchProgressSchema = z.object({
  itemId: z.string().trim().min(1).max(120),
  itemType: z.enum(['channel', 'movie', 'series']),
  episodeId: z.string().trim().max(120).optional(),
  titleSnapshot: z.string().trim().min(1).max(160),
  posterUrl: z.string().trim().max(512).optional(),
  progressSeconds: z.number().min(0).max(86400),
  durationSeconds: z.number().min(0).max(86400),
});

const lastChannelSchema = z.object({
  channelId: z.string().trim().min(1).max(120),
});

export function createAccountRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/overview', async (req, res) => {
    const userId = req.principal!.userId;
    try {
      const [profileRes, devicesRes, favsRes, historyRes, notifsRes, subsRes, subSummary] = await Promise.all([
        dbQuery<{ last_channel_id: string | null }>(
          'SELECT last_channel_id FROM user_profiles WHERE user_id = $1 LIMIT 1',
          [userId],
        ),
        dbQuery<{ device_id: string; device_name: string; platform: string; last_active_at: string; created_at: string }>(
          'SELECT device_id, device_name, platform, last_active_at, created_at FROM user_devices WHERE user_id = $1 ORDER BY last_active_at DESC LIMIT 25',
          [userId],
        ),
        dbQuery<{ item_id: string; item_type: string; created_at: string }>(
          'SELECT item_id, item_type, created_at FROM favorites WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100',
          [userId],
        ),
        dbQuery<{
          item_id: string;
          item_type: string;
          episode_id: string | null;
          title_snapshot: string;
          poster_url: string;
          progress_seconds: number;
          duration_seconds: number;
          completed: boolean;
          updated_at: string;
        }>(
          'SELECT item_id, item_type, episode_id, title_snapshot, poster_url, progress_seconds, duration_seconds, completed, updated_at FROM watch_history WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 40',
          [userId],
        ),
        dbQuery<{
          id: string;
          title_ar: string;
          title_en: string;
          title_tr: string;
          body_ar: string;
          body_en: string;
          body_tr: string;
          kind: string;
          is_read: boolean;
          created_at: string;
        }>(
          'SELECT id, title_ar, title_en, title_tr, body_ar, body_en, body_tr, kind, is_read, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30',
          [userId],
        ),
        dbQuery<{
          id: string;
          plan_id: string;
          status: string;
          payment_provider: string;
          provider_ref: string;
          starts_at: string;
          expires_at: string;
          created_at: string;
        }>(
          'SELECT id, plan_id, status, payment_provider, provider_ref, starts_at, expires_at, created_at FROM subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20',
          [userId],
        ),
        getActiveSubscriptionSummary(userId),
      ]);

      res.json({
        lastChannelId: profileRes.rows[0]?.last_channel_id || null,
        subscription: subSummary,
        devices: devicesRes.rows.map((d) => ({
          deviceId: d.device_id,
          deviceName: d.device_name,
          platform: d.platform,
          lastActiveAt: Date.parse(d.last_active_at),
          createdAt: Date.parse(d.created_at),
        })),
        favorites: favsRes.rows.map((f) => ({
          itemId: f.item_id,
          itemType: f.item_type,
          createdAt: Date.parse(f.created_at),
        })),
        watchHistory: historyRes.rows.map((h) => ({
          itemId: h.item_id,
          itemType: h.item_type,
          episodeId: h.episode_id || undefined,
          titleSnapshot: h.title_snapshot,
          posterUrl: h.poster_url || undefined,
          progressSeconds: h.progress_seconds,
          durationSeconds: h.duration_seconds,
          completed: Boolean(h.completed),
          updatedAt: Date.parse(h.updated_at),
        })),
        notifications: notifsRes.rows.map((n) => ({
          id: n.id,
          titleAr: n.title_ar,
          titleEn: n.title_en,
          titleTr: n.title_tr,
          bodyAr: n.body_ar,
          bodyEn: n.body_en,
          bodyTr: n.body_tr,
          kind: n.kind,
          isRead: Boolean(n.is_read),
          createdAt: Date.parse(n.created_at),
        })),
        subscriptions: subsRes.rows.map((s) => ({
          id: s.id,
          uid: userId,
          planId: s.plan_id,
          status: s.status,
          paymentProvider: s.payment_provider,
          providerRef: s.provider_ref,
          amount: 0,
          currency: 'USD',
          startsAt: Date.parse(s.starts_at),
          expiresAt: Date.parse(s.expires_at),
          createdAt: Date.parse(s.created_at),
        })),
      });
    } catch (err) {
      console.error('Account overview error:', err);
      res.status(500).json({ error: 'ACCOUNT_OVERVIEW_FAILED' });
    }
  });

  router.patch('/profile', async (req, res) => {
    const parsed = profilePatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_PROFILE_INPUT' });
      return;
    }
    try {
      await dbQuery(
        `UPDATE user_profiles
         SET display_name = COALESCE($1, display_name),
             preferred_lang = COALESCE($2, preferred_lang),
             preferred_currency = COALESCE($3, preferred_currency),
             updated_at = NOW()
         WHERE user_id = $4`,
        [
          parsed.data.displayName ?? null,
          parsed.data.preferredLang ?? null,
          parsed.data.preferredCurrency ?? null,
          req.principal!.userId,
        ],
      );
      res.json({ ok: true });
    } catch (err) {
      console.error('Profile update error:', err);
      res.status(500).json({ error: 'PROFILE_UPDATE_FAILED' });
    }
  });

  router.post('/devices/register', async (req, res) => {
    const parsed = deviceRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_DEVICE_INPUT' });
      return;
    }
    const userId = req.principal!.userId;
    const isAdminRole = req.principal!.permissions.has('admin:access');
    try {
      // Resolve the plan before opening the transaction; do not issue nested
      // database-pool queries while holding a transaction connection.
      const subSummary = isAdminRole ? null : await getActiveSubscriptionSummary(userId);
      const registration = await withDbTransaction(async (tx) => {
        // Serialize registrations per account so concurrent requests cannot
        // exceed the plan's device limit.
        await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);

        if (!isAdminRole && subSummary) {
          const devRes = await tx.query<{ device_id: string }>(
            'SELECT device_id FROM user_devices WHERE user_id = $1',
            [userId],
          );
          const existingIds = devRes.rows.map((d) => d.device_id);
          if (!canAuthorizeDevice(existingIds, parsed.data.deviceId, subSummary.maxDevices)) {
            return { allowed: false as const, maxDevices: subSummary.maxDevices };
          }
        }

        await tx.query(
          `INSERT INTO user_devices (id, user_id, device_id, device_name, platform, last_ip, last_active_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (user_id, device_id)
           DO UPDATE SET device_name = EXCLUDED.device_name, platform = EXCLUDED.platform, last_ip = EXCLUDED.last_ip, last_active_at = NOW()`,
          [
            `dev_${crypto.randomUUID()}`,
            userId,
            parsed.data.deviceId,
            parsed.data.deviceName,
            parsed.data.platform,
            (req.ip || '').slice(0, 64),
          ],
        );
        return { allowed: true as const };
      });

      if (!registration.allowed) {
        res.status(403).json({
          error: 'DEVICE_LIMIT_REACHED',
          maxDevices: registration.maxDevices,
        });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Device register error:', err);
      res.status(500).json({ error: 'DEVICE_REGISTER_FAILED' });
    }
  });

  router.delete('/devices/:deviceId', async (req, res) => {
    const deviceId = String(req.params.deviceId || '').slice(0, 120);
    try {
      await dbQuery('DELETE FROM user_devices WHERE user_id = $1 AND device_id = $2', [
        req.principal!.userId,
        deviceId,
      ]);
      res.json({ ok: true });
    } catch (err) {
      console.error('Device delete error:', err);
      res.status(500).json({ error: 'DEVICE_DELETE_FAILED' });
    }
  });

  router.post('/favorites/toggle', async (req, res) => {
    const parsed = favoriteToggleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_FAVORITE_INPUT' });
      return;
    }
    const userId = req.principal!.userId;
    try {
      const existing = await dbQuery<{ id: string }>(
        'SELECT id FROM favorites WHERE user_id = $1 AND item_id = $2 LIMIT 1',
        [userId, parsed.data.itemId],
      );
      if (existing.rows.length > 0) {
        await dbQuery('DELETE FROM favorites WHERE id = $1', [existing.rows[0].id]);
        res.json({ saved: false });
        return;
      }
      await dbQuery(
        'INSERT INTO favorites (id, user_id, item_type, item_id) VALUES ($1, $2, $3, $4)',
        [`fav_${crypto.randomUUID()}`, userId, parsed.data.itemType, parsed.data.itemId],
      );
      res.json({ saved: true });
    } catch (err) {
      console.error('Favorite toggle error:', err);
      res.status(500).json({ error: 'FAVORITE_TOGGLE_FAILED' });
    }
  });

  router.post('/watch-history', async (req, res) => {
    const parsed = watchProgressSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_WATCH_PROGRESS' });
      return;
    }
    const computed = computeWatchProgress(
      parsed.data.progressSeconds,
      parsed.data.durationSeconds,
    );
    try {
      await dbQuery(
        `INSERT INTO watch_history (id, user_id, item_type, item_id, episode_id, title_snapshot, poster_url, progress_seconds, duration_seconds, completed, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
         ON CONFLICT (user_id, item_id)
         DO UPDATE SET
           episode_id = COALESCE(EXCLUDED.episode_id, watch_history.episode_id),
           title_snapshot = EXCLUDED.title_snapshot,
           poster_url = COALESCE(NULLIF(EXCLUDED.poster_url, ''), watch_history.poster_url),
           progress_seconds = EXCLUDED.progress_seconds,
           duration_seconds = EXCLUDED.duration_seconds,
           completed = EXCLUDED.completed,
           updated_at = NOW()`,
        [
          `wh_${crypto.randomUUID()}`,
          req.principal!.userId,
          parsed.data.itemType,
          parsed.data.itemId,
          parsed.data.episodeId ?? null,
          parsed.data.titleSnapshot,
          parsed.data.posterUrl ?? '',
          computed.progressSeconds,
          computed.durationSeconds,
          computed.completed,
        ],
      );
      if (parsed.data.itemType === 'channel') {
        await dbQuery(
          'UPDATE user_profiles SET last_channel_id = $1, updated_at = NOW() WHERE user_id = $2',
          [parsed.data.itemId, req.principal!.userId],
        );
      }
      res.json({ ok: true, ...computed });
    } catch (err) {
      console.error('Watch history save error:', err);
      res.status(500).json({ error: 'WATCH_HISTORY_SAVE_FAILED' });
    }
  });

  router.post('/last-channel', async (req, res) => {
    const parsed = lastChannelSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_CHANNEL_ID' });
      return;
    }
    try {
      const ch = await dbQuery<{ id: string }>(
        'SELECT id FROM channels WHERE id = $1 AND is_active = TRUE LIMIT 1',
        [parsed.data.channelId],
      );
      if (!ch.rows[0]) {
        res.status(404).json({ error: 'CHANNEL_NOT_FOUND' });
        return;
      }
      await dbQuery(
        'UPDATE user_profiles SET last_channel_id = $1, updated_at = NOW() WHERE user_id = $2',
        [parsed.data.channelId, req.principal!.userId],
      );
      res.json({ ok: true, lastChannelId: parsed.data.channelId });
    } catch (err) {
      console.error('Last channel update error:', err);
      res.status(500).json({ error: 'LAST_CHANNEL_SAVE_FAILED' });
    }
  });

  router.post('/notifications/:id/read', async (req, res) => {
    const id = String(req.params.id || '').slice(0, 120);
    try {
      await dbQuery('UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2', [
        id,
        req.principal!.userId,
      ]);
      res.json({ ok: true });
    } catch (err) {
      console.error('Notification read error:', err);
      res.status(500).json({ error: 'NOTIFICATION_UPDATE_FAILED' });
    }
  });

  return router;
}
