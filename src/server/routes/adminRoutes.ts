import crypto from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { dbQuery, withDbTransaction, type DbExecutor } from '../../db/database.ts';
import { hashActivationCode } from '../../utils/streamxLogic.ts';
import { requireAuth, requirePermission, type RbacRoleSlug } from '../middleware/authRbac.ts';
import { activateOrExtendSubscriptionTx } from './subscriptionRoutes.ts';
import { isAllowedMediaSourceUrl } from '../security/mediaSourceUrl.ts';

async function insertAuditLog(
  txOrDb: DbExecutor | { query: typeof dbQuery },
  req: Request,
  action: string,
  targetType: string,
  targetId: string,
  details: string,
) {
  const p = req.principal!;
  await txOrDb.query(
    `INSERT INTO admin_audit_logs (id, actor_user_id, actor_email, actor_role, action, target_type, target_id, details, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      `log_${crypto.randomUUID()}`,
      p.userId,
      p.email.slice(0, 254),
      p.role,
      action.slice(0, 120),
      targetType.slice(0, 64),
      targetId.slice(0, 128),
      details.slice(0, 500),
      (req.ip || '').slice(0, 64),
    ],
  );
}

const channelSchema = z.object({
  id: z.string().trim().regex(/^[a-zA-Z0-9_-]{2,80}$/).optional(),
  nameAr: z.string().trim().min(1).max(160),
  nameEn: z.string().trim().min(1).max(160),
  nameTr: z.string().trim().min(1).max(160),
  descriptionAr: z.string().trim().max(1000).optional(),
  descriptionEn: z.string().trim().max(1000).optional(),
  descriptionTr: z.string().trim().max(1000).optional(),
  countryId: z.string().trim().min(1).max(64),
  categoryId: z.string().trim().min(1).max(64),
  posterUrl: z.string().trim().max(512).optional(),
  streamType: z.enum(['hls', 'dash']),
  channelNumber: z.number().int().min(1).max(9999),
  isFreePreview: z.boolean().default(false),
  isFeatured: z.boolean().default(false),
  licenseHolder: z.string().trim().min(2).max(200),
  streamUrl: z.string().trim().url().max(1000).optional().or(z.literal('')),
});

const titleSchema = z.object({
  id: z.string().trim().regex(/^[a-zA-Z0-9_-]{2,80}$/).optional(),
  kind: z.enum(['movie', 'series']),
  titleAr: z.string().trim().min(1).max(160),
  titleEn: z.string().trim().min(1).max(160),
  titleTr: z.string().trim().min(1).max(160),
  synopsisAr: z.string().trim().max(2000).optional(),
  synopsisEn: z.string().trim().max(2000).optional(),
  synopsisTr: z.string().trim().max(2000).optional(),
  posterUrl: z.string().trim().max(512).optional(),
  backdropUrl: z.string().trim().max(512).optional(),
  releaseYear: z.number().int().min(1900).max(2100),
  durationMinutes: z.number().int().min(1).max(600),
  ageRating: z.string().trim().max(16).optional(),
  countryId: z.string().trim().min(1).max(64),
  genreIds: z.array(z.string().trim().min(1).max(64)).max(6).optional(),
  streamType: z.enum(['hls', 'dash']),
  isFeatured: z.boolean().default(false),
  isFreePreview: z.boolean().default(false),
  seasonCount: z.number().int().min(1).max(50).optional(),
  licenseHolder: z.string().trim().min(2).max(200),
  streamUrl: z.string().trim().url().max(1000).optional().or(z.literal('')),
});

const episodeSchema = z.object({
  id: z.string().trim().regex(/^[a-zA-Z0-9_-]{2,80}$/).optional(),
  seriesId: z.string().trim().min(1).max(80),
  seasonNumber: z.number().int().min(1).max(50),
  episodeNumber: z.number().int().min(1).max(500),
  titleAr: z.string().trim().min(1).max(160),
  titleEn: z.string().trim().min(1).max(160),
  titleTr: z.string().trim().min(1).max(160),
  synopsisEn: z.string().trim().max(2000).optional(),
  durationMinutes: z.number().int().min(1).max(600),
  thumbnailUrl: z.string().trim().max(512).optional(),
  streamType: z.enum(['hls', 'dash']),
  isFreePreview: z.boolean().default(false),
  streamUrl: z.string().trim().url().max(1000),
  licenseNote: z.string().trim().max(200).optional(),
});

const countrySchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9_-]{2,32}$/),
  code: z.string().trim().min(2).max(8),
  nameAr: z.string().trim().min(1).max(120),
  nameEn: z.string().trim().min(1).max(120),
  nameTr: z.string().trim().min(1).max(120),
  region: z.string().trim().max(64).optional(),
});

const categorySchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9_-]{2,64}$/),
  nameAr: z.string().trim().min(1).max(120),
  nameEn: z.string().trim().min(1).max(120),
  nameTr: z.string().trim().min(1).max(120),
  kind: z.enum(['live', 'movie', 'series', 'all']),
});

const planSchema = z.object({
  id: z.string().trim().regex(/^[a-zA-Z0-9_-]{2,80}$/).optional(),
  nameAr: z.string().trim().min(1).max(120),
  nameEn: z.string().trim().min(1).max(120),
  nameTr: z.string().trim().min(1).max(120),
  descriptionEn: z.string().trim().max(500).optional(),
  billingCycle: z.enum(['monthly', 'quarterly', 'annual']),
  durationDays: z.number().int().min(1).max(730).optional(),
  priceUsd: z.number().min(0).max(5000),
  priceTry: z.number().min(0).max(200000),
  priceEur: z.number().min(0).max(5000).optional(),
  maxDevices: z.number().int().min(1).max(20),
  maxQuality: z.enum(['HD', '4K']),
});

const createCodeSchema = z.object({
  planId: z.string().trim().min(2).max(80),
  durationDays: z.number().int().min(1).max(1095),
});

const updateUserAccessSchema = z.object({
  role: z.enum(['super_admin', 'admin', 'content_manager', 'support', 'user']).optional(),
  status: z.enum(['active', 'suspended', 'locked']).optional(),
  grantDays: z.number().int().min(1).max(730).optional(),
  planId: z.string().trim().min(2).max(80).optional(),
});

const notifySchema = z.object({
  userId: z.string().trim().min(2).max(120),
  titleAr: z.string().trim().min(1).max(160),
  titleEn: z.string().trim().min(1).max(160),
  titleTr: z.string().trim().min(1).max(160),
  bodyAr: z.string().trim().min(1).max(600),
  bodyEn: z.string().trim().min(1).max(600),
  bodyTr: z.string().trim().min(1).max(600),
  kind: z.enum(['system', 'billing', 'release']).default('billing'),
});

const ROLE_ID_BY_SLUG: Record<RbacRoleSlug, string> = {
  super_admin: 'role_super_admin',
  admin: 'role_admin',
  content_manager: 'role_content_manager',
  support: 'role_support',
  user: 'role_user',
};

export function createAdminRouter(): Router {
  const router = Router();
  router.use(requireAuth, requirePermission('admin:access'));

  // GET /api/v1/admin/dashboard
  router.get('/dashboard', async (req, res) => {
    const perms = req.principal!.permissions;
    try {
      const [usersRes, codesRes, subsRes, paymentsRes, logsRes, sourcesRes] = await Promise.all([
        perms.has('users:read')
          ? dbQuery<{
              id: string;
              email: string;
              display_name: string | null;
              role_slug: RbacRoleSlug;
              status: string;
              email_verified: boolean;
              sub_status: string | null;
              sub_plan_id: string | null;
              sub_expires_at: string | null;
              max_devices: number | null;
            }>(
              `SELECT u.id, u.email, up.display_name, r.slug AS role_slug, u.status, u.email_verified,
                      s.status AS sub_status, s.plan_id AS sub_plan_id, s.expires_at AS sub_expires_at,
                      sp.max_devices
               FROM users u
               JOIN roles r ON r.id = u.role_id
               LEFT JOIN user_profiles up ON up.user_id = u.id
               LEFT JOIN LATERAL (
                 SELECT status, plan_id, expires_at
                 FROM subscriptions
                 WHERE user_id = u.id
                 ORDER BY expires_at DESC
                 LIMIT 1
               ) s ON TRUE
               LEFT JOIN subscription_plans sp ON sp.id = s.plan_id
               ORDER BY u.created_at DESC
               LIMIT 100`,
            )
          : Promise.resolve({ rows: [], rowCount: 0 }),
        perms.has('codes:manage')
          ? dbQuery<{
              id: string;
              code_hash: string;
              code_preview: string;
              plan_id: string;
              duration_days: number;
              status: string;
              redeemed_by_user_id: string | null;
              redeemed_at: string | null;
              created_at: string;
            }>(
              'SELECT id, code_hash, code_preview, plan_id, duration_days, status, redeemed_by_user_id, redeemed_at, created_at FROM activation_codes ORDER BY created_at DESC LIMIT 100',
            )
          : Promise.resolve({ rows: [], rowCount: 0 }),
        perms.has('subscriptions:manage') || perms.has('payments:read')
          ? dbQuery<{
              id: string;
              user_id: string;
              plan_id: string;
              status: string;
              payment_provider: string;
              provider_ref: string;
              starts_at: string;
              expires_at: string;
            }>(
              'SELECT id, user_id, plan_id, status, payment_provider, provider_ref, starts_at, expires_at FROM subscriptions ORDER BY created_at DESC LIMIT 100',
            )
          : Promise.resolve({ rows: [], rowCount: 0 }),
        perms.has('payments:read')
          ? dbQuery<{
              id: string;
              user_id: string;
              plan_id: string;
              provider: string;
              status: string;
              amount_cents: number;
              currency: string;
              created_at: string;
            }>(
              'SELECT id, user_id, plan_id, provider, status, amount_cents, currency, created_at FROM payments ORDER BY created_at DESC LIMIT 100',
            )
          : Promise.resolve({ rows: [], rowCount: 0 }),
        perms.has('audit:read')
          ? dbQuery<{
              id: string;
              actor_user_id: string | null;
              actor_email: string;
              actor_role: string;
              action: string;
              target_type: string;
              target_id: string;
              details: string;
              created_at: string;
            }>(
              'SELECT id, actor_user_id, actor_email, actor_role, action, target_type, target_id, details, created_at FROM admin_audit_logs ORDER BY created_at DESC LIMIT 100',
            )
          : Promise.resolve({ rows: [], rowCount: 0 }),
        perms.has('catalog:write')
          ? dbQuery<{
              id: string;
              target_type: string;
              target_id: string;
              stream_type: string;
              stream_url: string;
              license_note: string;
              is_free_preview: boolean;
            }>(
              'SELECT id, target_type, target_id, stream_type, stream_url, license_note, is_free_preview FROM media_sources ORDER BY target_type, target_id LIMIT 150',
            )
          : Promise.resolve({ rows: [], rowCount: 0 }),
      ]);

      const [accountCount, subscriberCount, channelCount, titleCount, sourceCount, voucherCount, paymentCount, auditCount] =
        await Promise.all([
          perms.has('users:read')
            ? dbQuery<{ count: string | number }>('SELECT COUNT(*)::int AS count FROM users')
            : Promise.resolve({ rows: [{ count: null as unknown as number }], rowCount: 1 }),
          perms.has('users:read')
            ? dbQuery<{ count: string | number }>(
                "SELECT COUNT(DISTINCT u.id)::int AS count FROM users u JOIN roles r ON r.id = u.role_id JOIN subscriptions s ON s.user_id = u.id WHERE r.slug = 'user' AND u.status = 'active' AND s.status = 'active' AND s.starts_at <= NOW() AND s.expires_at > NOW()",
              )
            : Promise.resolve({ rows: [{ count: null as unknown as number }], rowCount: 1 }),
          dbQuery<{ count: string | number }>('SELECT COUNT(*)::int AS count FROM channels WHERE is_active = TRUE'),
          dbQuery<{ count: string | number }>(
            'SELECT ((SELECT COUNT(*) FROM movies WHERE is_active = TRUE) + (SELECT COUNT(*) FROM series WHERE is_active = TRUE))::int AS count',
          ),
          perms.has('catalog:write')
            ? dbQuery<{ count: string | number }>('SELECT COUNT(*)::int AS count FROM media_sources')
            : Promise.resolve({ rows: [{ count: null as unknown as number }], rowCount: 1 }),
          perms.has('codes:manage')
            ? dbQuery<{ count: string | number }>('SELECT COUNT(*)::int AS count FROM activation_codes')
            : Promise.resolve({ rows: [{ count: null as unknown as number }], rowCount: 1 }),
          perms.has('payments:read')
            ? dbQuery<{ count: string | number }>("SELECT COUNT(*)::int AS count FROM payments WHERE status = 'succeeded'")
            : Promise.resolve({ rows: [{ count: null as unknown as number }], rowCount: 1 }),
          perms.has('audit:read')
            ? dbQuery<{ count: string | number }>('SELECT COUNT(*)::int AS count FROM admin_audit_logs')
            : Promise.resolve({ rows: [{ count: null as unknown as number }], rowCount: 1 }),
        ]);
      const metric = (result: { rows: Array<{ count: string | number | null }> }) => {
        const value = result.rows[0]?.count;
        return value === null || value === undefined ? null : Number(value);
      };

      res.json({
        stats: {
          registeredAccounts: metric(accountCount),
          activeSubscribers: metric(subscriberCount),
          liveChannels: metric(channelCount),
          titles: metric(titleCount),
          registeredStreamSources: metric(sourceCount),
          activationVouchers: metric(voucherCount),
          verifiedPayments: metric(paymentCount),
          auditEvents: metric(auditCount),
        },
        role: req.principal!.role,
        permissions: Array.from(perms),
        users: usersRes.rows.map((u) => ({
          uid: u.id,
          email: u.email,
          displayName: u.display_name || undefined,
          role: u.role_slug,
          status: u.status,
          emailVerified: Boolean(u.email_verified),
          preferredLang: 'ar',
          subscriptionStatus:
            u.sub_status === 'active' && u.sub_expires_at && Date.parse(u.sub_expires_at) <= Date.now()
              ? 'expired'
              : (u.sub_status || 'none'),
          subscriptionPlanId: u.sub_plan_id || undefined,
          subscriptionExpiresAt: u.sub_expires_at ? Date.parse(u.sub_expires_at) : null,
          maxDevices: u.max_devices ?? 1,
        })),
        codes: codesRes.rows.map((c) => ({
          id: c.id,
          codeHash: c.code_hash,
          codePreview: c.code_preview,
          planId: c.plan_id,
          durationDays: c.duration_days,
          status: c.status,
          redeemedByUid: c.redeemed_by_user_id || undefined,
          redeemedAt: c.redeemed_at ? Date.parse(c.redeemed_at) : undefined,
          createdAt: Date.parse(c.created_at),
        })),
        subscriptions: subsRes.rows.map((s) => ({
          id: s.id,
          uid: s.user_id,
          planId: s.plan_id,
          status: s.status,
          paymentProvider: s.payment_provider,
          providerRef: s.provider_ref,
          amount: 0,
          currency: 'USD',
          startsAt: Date.parse(s.starts_at),
          expiresAt: Date.parse(s.expires_at),
        })),
        payments: paymentsRes.rows.map((p) => ({
          id: p.id,
          userId: p.user_id,
          planId: p.plan_id,
          provider: p.provider,
          status: p.status,
          amount: p.amount_cents / 100,
          currency: p.currency,
          createdAt: Date.parse(p.created_at),
        })),
        auditLogs: logsRes.rows.map((l) => ({
          id: l.id,
          actorUid: l.actor_user_id || '',
          actorEmail: l.actor_email,
          actorRole: l.actor_role,
          action: l.action,
          targetType: l.target_type,
          targetId: l.target_id,
          details: l.details,
          createdAt: Date.parse(l.created_at),
        })),
        mediaSources: sourcesRes.rows.map((m) => ({
          id: m.id,
          targetType: m.target_type,
          targetId: m.target_id,
          streamType: m.stream_type,
          streamUrl: m.stream_url,
          licenseNote: m.license_note,
          isFreePreview: Boolean(m.is_free_preview),
        })),
      });
    } catch (err) {
      console.error('Admin dashboard error:', err);
      res.status(500).json({ error: 'ADMIN_DASHBOARD_FAILED' });
    }
  });

  // Channels CRUD
  router.post('/channels', requirePermission('catalog:write'), async (req, res) => {
    const parsed = channelSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_CHANNEL_PAYLOAD' });
      return;
    }
    const d = parsed.data;
    if (d.streamUrl && !isAllowedMediaSourceUrl(d.streamUrl)) {
      res.status(400).json({ error: 'UNSAFE_MEDIA_SOURCE_URL' });
      return;
    }
    const id = d.id || `ch_${Date.now()}`;

    try {
      await withDbTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO channels (
            id, slug, name_ar, name_en, name_tr, description_ar, description_en, description_tr,
            country_id, category_id, poster_url, stream_type, channel_number, is_free_preview, is_featured, license_holder, is_active
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, TRUE)
          ON CONFLICT (id) DO UPDATE SET
            name_ar = EXCLUDED.name_ar, name_en = EXCLUDED.name_en, name_tr = EXCLUDED.name_tr,
            country_id = EXCLUDED.country_id, category_id = EXCLUDED.category_id,
            poster_url = COALESCE(NULLIF(EXCLUDED.poster_url, ''), channels.poster_url),
            stream_type = EXCLUDED.stream_type, channel_number = EXCLUDED.channel_number,
            is_free_preview = EXCLUDED.is_free_preview, is_featured = EXCLUDED.is_featured,
            license_holder = EXCLUDED.license_holder, updated_at = NOW()`,
          [
            id,
            id,
            d.nameAr,
            d.nameEn,
            d.nameTr,
            d.descriptionAr || '',
            d.descriptionEn || '',
            d.descriptionTr || '',
            d.countryId,
            d.categoryId,
            d.posterUrl || '/src/assets/images/studio_live_broadcast_1796992182505.jpg',
            d.streamType,
            d.channelNumber,
            d.isFreePreview,
            d.isFeatured,
            d.licenseHolder,
          ],
        );

        if (d.streamUrl) {
          await tx.query(
            `INSERT INTO media_sources (id, target_type, target_id, stream_type, stream_url, license_note, is_free_preview)
             VALUES ($1, 'channel', $2, $3, $4, $5, $6)
             ON CONFLICT (target_type, target_id) DO UPDATE SET
               stream_type = EXCLUDED.stream_type, stream_url = EXCLUDED.stream_url,
               license_note = EXCLUDED.license_note, is_free_preview = EXCLUDED.is_free_preview, updated_at = NOW()`,
            [`channel_${id}`, id, d.streamType, d.streamUrl, d.licenseHolder, d.isFreePreview],
          );
        }

        await insertAuditLog(tx, req, 'SAVE_CHANNEL', 'channel', id, d.nameEn);
      });

      res.status(201).json({ ok: true, id });
    } catch (err) {
      console.error('Save channel error:', err);
      res.status(500).json({ error: 'SAVE_CHANNEL_FAILED' });
    }
  });

  router.delete('/channels/:id', requirePermission('catalog:write'), async (req, res) => {
    const id = String(req.params.id || '').slice(0, 80);
    try {
      await withDbTransaction(async (tx) => {
        await tx.query('DELETE FROM media_sources WHERE target_type = $1 AND target_id = $2', ['channel', id]);
        await tx.query('DELETE FROM channels WHERE id = $1', [id]);
        await insertAuditLog(tx, req, 'DELETE_CHANNEL', 'channel', id, 'Deleted channel');
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete channel error:', err);
      res.status(500).json({ error: 'DELETE_CHANNEL_FAILED' });
    }
  });

  // Movies & Series CRUD
  router.post('/titles', requirePermission('catalog:write'), async (req, res) => {
    const parsed = titleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_TITLE_PAYLOAD' });
      return;
    }
    const d = parsed.data;
    if (d.streamUrl && !isAllowedMediaSourceUrl(d.streamUrl)) {
      res.status(400).json({ error: 'UNSAFE_MEDIA_SOURCE_URL' });
      return;
    }
    const id = d.id || `title_${Date.now()}`;
    const genres = d.genreIds?.length ? d.genreIds : ['drama'];

    try {
      await withDbTransaction(async (tx) => {
        if (d.kind === 'movie') {
          await tx.query(
            `INSERT INTO movies (
              id, slug, title_ar, title_en, title_tr, synopsis_ar, synopsis_en, synopsis_tr,
              poster_url, backdrop_url, release_year, duration_minutes, age_rating, country_id,
              stream_type, is_featured, is_free_preview, license_holder, is_active
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, TRUE)
            ON CONFLICT (id) DO UPDATE SET
              title_ar = EXCLUDED.title_ar, title_en = EXCLUDED.title_en, title_tr = EXCLUDED.title_tr,
              synopsis_en = EXCLUDED.synopsis_en, release_year = EXCLUDED.release_year,
              duration_minutes = EXCLUDED.duration_minutes, country_id = EXCLUDED.country_id,
              stream_type = EXCLUDED.stream_type, is_free_preview = EXCLUDED.is_free_preview,
              license_holder = EXCLUDED.license_holder, updated_at = NOW()`,
            [
              id,
              id,
              d.titleAr,
              d.titleEn,
              d.titleTr,
              d.synopsisAr || d.synopsisEn || '',
              d.synopsisEn || '',
              d.synopsisTr || d.synopsisEn || '',
              d.posterUrl || '/src/assets/images/poster_desert_mirage_1796992182995.jpg',
              d.backdropUrl || d.posterUrl || '/src/assets/images/backdrop_mediterranean_noir_1796992182434.jpg',
              d.releaseYear,
              d.durationMinutes,
              d.ageRating || '13+',
              d.countryId,
              d.streamType,
              d.isFeatured,
              d.isFreePreview,
              d.licenseHolder,
            ],
          );
          for (const g of genres) {
            await tx.query('INSERT INTO movie_genres (movie_id, genre_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
              id,
              g,
            ]);
          }
          if (d.streamUrl) {
            await tx.query(
              `INSERT INTO media_sources (id, target_type, target_id, stream_type, stream_url, license_note, is_free_preview)
               VALUES ($1, 'movie', $2, $3, $4, $5, $6)
               ON CONFLICT (target_type, target_id) DO UPDATE SET
                 stream_type = EXCLUDED.stream_type, stream_url = EXCLUDED.stream_url,
                 license_note = EXCLUDED.license_note, is_free_preview = EXCLUDED.is_free_preview, updated_at = NOW()`,
              [`movie_${id}`, id, d.streamType, d.streamUrl, d.licenseHolder, d.isFreePreview],
            );
          }
        } else {
          await tx.query(
            `INSERT INTO series (
              id, slug, title_ar, title_en, title_tr, synopsis_ar, synopsis_en, synopsis_tr,
              poster_url, backdrop_url, release_year, episode_duration_minutes, age_rating, country_id,
              stream_type, is_featured, is_free_preview, season_count, license_holder, is_active
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, TRUE)
            ON CONFLICT (id) DO UPDATE SET
              title_ar = EXCLUDED.title_ar, title_en = EXCLUDED.title_en, title_tr = EXCLUDED.title_tr,
              synopsis_en = EXCLUDED.synopsis_en, release_year = EXCLUDED.release_year,
              episode_duration_minutes = EXCLUDED.episode_duration_minutes, country_id = EXCLUDED.country_id,
              stream_type = EXCLUDED.stream_type, is_free_preview = EXCLUDED.is_free_preview,
              season_count = EXCLUDED.season_count, license_holder = EXCLUDED.license_holder, updated_at = NOW()`,
            [
              id,
              id,
              d.titleAr,
              d.titleEn,
              d.titleTr,
              d.synopsisAr || d.synopsisEn || '',
              d.synopsisEn || '',
              d.synopsisTr || d.synopsisEn || '',
              d.posterUrl || '/src/assets/images/poster_levant_courtyard_1796992181962.jpg',
              d.backdropUrl || d.posterUrl || '/src/assets/images/hero_bosphorus_twilight_1796992181270.jpg',
              d.releaseYear,
              d.durationMinutes,
              d.ageRating || '13+',
              d.countryId,
              d.streamType,
              d.isFeatured,
              d.isFreePreview,
              d.seasonCount ?? 1,
              d.licenseHolder,
            ],
          );
          for (const g of genres) {
            await tx.query('INSERT INTO series_genres (series_id, genre_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
              id,
              g,
            ]);
          }
          await tx.query(
            `INSERT INTO seasons (id, series_id, season_number, title_ar, title_en, title_tr, release_year)
             VALUES ($1, $2, 1, 'الموسم الأول', 'Season 1', '1. Sezon', $3)
             ON CONFLICT (series_id, season_number) DO NOTHING`,
            [`season_${id}_1`, id, d.releaseYear],
          );
        }

        await insertAuditLog(tx, req, 'SAVE_TITLE', d.kind, id, d.titleEn);
      });

      res.status(201).json({ ok: true, id });
    } catch (err) {
      console.error('Save title error:', err);
      res.status(500).json({ error: 'SAVE_TITLE_FAILED' });
    }
  });

  router.delete('/titles/:id', requirePermission('catalog:write'), async (req, res) => {
    const id = String(req.params.id || '').slice(0, 80);
    try {
      await withDbTransaction(async (tx) => {
        await tx.query(
          `DELETE FROM media_sources
           WHERE (target_type = 'movie' AND target_id = $1)
              OR (
                target_type = 'episode'
                AND target_id IN (SELECT id FROM episodes WHERE series_id = $1)
              )`,
          [id],
        );
        await tx.query('DELETE FROM movies WHERE id = $1', [id]);
        await tx.query('DELETE FROM series WHERE id = $1', [id]);
        await insertAuditLog(tx, req, 'DELETE_TITLE', 'title', id, 'Deleted movie or series');
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete title error:', err);
      res.status(500).json({ error: 'DELETE_TITLE_FAILED' });
    }
  });

  router.post('/episodes', requirePermission('catalog:write'), async (req, res) => {
    const parsed = episodeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_EPISODE_PAYLOAD' });
      return;
    }
    const d = parsed.data;
    if (!isAllowedMediaSourceUrl(d.streamUrl)) {
      res.status(400).json({ error: 'UNSAFE_MEDIA_SOURCE_URL' });
      return;
    }
    const epId = d.id || `ep_${d.seriesId}_s${d.seasonNumber}e${d.episodeNumber}`;
    const seasonId = `season_${d.seriesId}_${d.seasonNumber}`;

    try {
      await withDbTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO seasons (id, series_id, season_number, title_ar, title_en, title_tr)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (series_id, season_number) DO NOTHING`,
          [
            seasonId,
            d.seriesId,
            d.seasonNumber,
            `الموسم ${d.seasonNumber}`,
            `Season ${d.seasonNumber}`,
            `${d.seasonNumber}. Sezon`,
          ],
        );

        const seasonRow = await tx.query<{ id: string }>(
          'SELECT id FROM seasons WHERE series_id = $1 AND season_number = $2 LIMIT 1',
          [d.seriesId, d.seasonNumber],
        );
        const resolvedSeasonId = seasonRow.rows[0]?.id || seasonId;

        await tx.query(
          `INSERT INTO episodes (
            id, series_id, season_id, season_number, episode_number, title_ar, title_en, title_tr,
            synopsis_en, duration_minutes, thumbnail_url, stream_type, is_free_preview
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
          ON CONFLICT (id) DO UPDATE SET
            title_ar = EXCLUDED.title_ar, title_en = EXCLUDED.title_en, title_tr = EXCLUDED.title_tr,
            duration_minutes = EXCLUDED.duration_minutes, stream_type = EXCLUDED.stream_type,
            is_free_preview = EXCLUDED.is_free_preview, updated_at = NOW()`,
          [
            epId,
            d.seriesId,
            resolvedSeasonId,
            d.seasonNumber,
            d.episodeNumber,
            d.titleAr,
            d.titleEn,
            d.titleTr,
            d.synopsisEn || '',
            d.durationMinutes,
            d.thumbnailUrl || '/src/assets/images/hero_bosphorus_twilight_1796992181270.jpg',
            d.streamType,
            d.isFreePreview,
          ],
        );

        await tx.query(
          `INSERT INTO media_sources (id, target_type, target_id, stream_type, stream_url, license_note, is_free_preview)
           VALUES ($1, 'episode', $2, $3, $4, $5, $6)
           ON CONFLICT (target_type, target_id) DO UPDATE SET
             stream_type = EXCLUDED.stream_type, stream_url = EXCLUDED.stream_url,
             license_note = EXCLUDED.license_note, is_free_preview = EXCLUDED.is_free_preview, updated_at = NOW()`,
          [`episode_${epId}`, epId, d.streamType, d.streamUrl, d.licenseNote || 'Licensed Episode', d.isFreePreview],
        );

        await insertAuditLog(tx, req, 'SAVE_EPISODE', 'episode', epId, `${d.seriesId} S${d.seasonNumber}E${d.episodeNumber}`);
      });

      res.status(201).json({ ok: true, id: epId });
    } catch (err) {
      console.error('Save episode error:', err);
      res.status(500).json({ error: 'SAVE_EPISODE_FAILED' });
    }
  });

  // Countries & Categories
  router.post('/countries', requirePermission('catalog:write'), async (req, res) => {
    const parsed = countrySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_COUNTRY_PAYLOAD' });
      return;
    }
    const d = parsed.data;
    try {
      await dbQuery(
        `INSERT INTO countries (id, code, name_ar, name_en, name_tr, region, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code, name_ar = EXCLUDED.name_ar, name_en = EXCLUDED.name_en, name_tr = EXCLUDED.name_tr, updated_at = NOW()`,
        [d.id, d.code.toUpperCase(), d.nameAr, d.nameEn, d.nameTr, d.region || 'MENA'],
      );
      await insertAuditLog({ query: dbQuery }, req, 'SAVE_COUNTRY', 'country', d.id, d.nameEn);
      res.status(201).json({ ok: true, id: d.id });
    } catch (err) {
      console.error('Save country error:', err);
      res.status(500).json({ error: 'SAVE_COUNTRY_FAILED' });
    }
  });

  router.post('/categories', requirePermission('catalog:write'), async (req, res) => {
    const parsed = categorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_CATEGORY_PAYLOAD' });
      return;
    }
    const d = parsed.data;
    try {
      await dbQuery(
        `INSERT INTO channel_categories (id, slug, name_ar, name_en, name_tr, kind, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         ON CONFLICT (id) DO UPDATE SET name_ar = EXCLUDED.name_ar, name_en = EXCLUDED.name_en, name_tr = EXCLUDED.name_tr, kind = EXCLUDED.kind, updated_at = NOW()`,
        [d.id, d.id, d.nameAr, d.nameEn, d.nameTr, d.kind],
      );
      await dbQuery(
        `INSERT INTO genres (id, slug, name_ar, name_en, name_tr, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)
         ON CONFLICT (id) DO UPDATE SET name_ar = EXCLUDED.name_ar, name_en = EXCLUDED.name_en, name_tr = EXCLUDED.name_tr`,
        [d.id, d.id, d.nameAr, d.nameEn, d.nameTr],
      );
      await insertAuditLog({ query: dbQuery }, req, 'SAVE_CATEGORY', 'category', d.id, d.nameEn);
      res.status(201).json({ ok: true, id: d.id });
    } catch (err) {
      console.error('Save category error:', err);
      res.status(500).json({ error: 'SAVE_CATEGORY_FAILED' });
    }
  });

  // Plans
  router.post('/plans', requirePermission('plans:write'), async (req, res) => {
    const parsed = planSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_PLAN_PAYLOAD' });
      return;
    }
    const d = parsed.data;
    const id = d.id || `plan_${Date.now()}`;
    const durationDays =
      d.durationDays ?? (d.billingCycle === 'annual' ? 365 : d.billingCycle === 'quarterly' ? 90 : 30);

    try {
      await dbQuery(
        `INSERT INTO subscription_plans (
          id, slug, name_ar, name_en, name_tr, description_en, billing_cycle, duration_days,
          price_usd, price_try, price_eur, max_devices, max_quality, includes_live_tv, is_active
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, TRUE, TRUE)
        ON CONFLICT (id) DO UPDATE SET
          name_ar = EXCLUDED.name_ar, name_en = EXCLUDED.name_en, name_tr = EXCLUDED.name_tr,
          billing_cycle = EXCLUDED.billing_cycle, duration_days = EXCLUDED.duration_days,
          price_usd = EXCLUDED.price_usd, price_try = EXCLUDED.price_try, price_eur = EXCLUDED.price_eur,
          max_devices = EXCLUDED.max_devices, max_quality = EXCLUDED.max_quality, updated_at = NOW()`,
        [
          id,
          id,
          d.nameAr,
          d.nameEn,
          d.nameTr,
          d.descriptionEn || '',
          d.billingCycle,
          durationDays,
          d.priceUsd,
          d.priceTry,
          d.priceEur ?? d.priceUsd,
          d.maxDevices,
          d.maxQuality,
        ],
      );
      await insertAuditLog({ query: dbQuery }, req, 'SAVE_PLAN', 'plan', id, d.nameEn);
      res.status(201).json({ ok: true, id });
    } catch (err) {
      console.error('Save plan error:', err);
      res.status(500).json({ error: 'SAVE_PLAN_FAILED' });
    }
  });

  // Activation Codes
  router.post('/codes', requirePermission('codes:manage'), async (req, res) => {
    const parsed = createCodeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_CODE_PAYLOAD' });
      return;
    }

    const seg = () => crypto.randomBytes(2).toString('hex').toUpperCase();
    const plainCode = `SX-${new Date().getFullYear()}-${seg()}-${seg()}`;
    const codeHash = await hashActivationCode(plainCode);
    const codePreview = `${plainCode.slice(0, 7)}••••${plainCode.slice(-4)}`;
    const id = `code_${crypto.randomUUID()}`;

    try {
      await dbQuery(
        `INSERT INTO activation_codes (id, code_hash, code_preview, plan_id, duration_days, status, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5, 'active', $6)`,
        [id, codeHash, codePreview, parsed.data.planId, parsed.data.durationDays, req.principal!.userId],
      );
      await insertAuditLog(
        { query: dbQuery },
        req,
        'CREATE_ACTIVATION_CODE',
        'activation_code',
        codeHash,
        `${codePreview} (${parsed.data.planId}, ${parsed.data.durationDays}d)`,
      );
      res.status(201).json({
        ok: true,
        plainCode,
        record: {
          id,
          codeHash,
          codePreview,
          planId: parsed.data.planId,
          durationDays: parsed.data.durationDays,
          status: 'active',
          createdAt: Date.now(),
        },
      });
    } catch (err) {
      console.error('Create code error:', err);
      res.status(500).json({ error: 'CREATE_CODE_FAILED' });
    }
  });

  router.post('/codes/:codeHash/revoke', requirePermission('codes:manage'), async (req, res) => {
    const codeHash = String(req.params.codeHash || '').slice(0, 128);
    try {
      await dbQuery(
        "UPDATE activation_codes SET status = 'revoked' WHERE code_hash = $1 AND status = 'active'",
        [codeHash],
      );
      await insertAuditLog({ query: dbQuery }, req, 'REVOKE_ACTIVATION_CODE', 'activation_code', codeHash, 'Revoked');
      res.json({ ok: true });
    } catch (err) {
      console.error('Revoke code error:', err);
      res.status(500).json({ error: 'REVOKE_CODE_FAILED' });
    }
  });

  // User Role, Status & Subscription Grants (Strict RBAC enforcement per field)
  router.patch('/users/:userId/access', requirePermission('users:read'), async (req, res) => {
    const parsed = updateUserAccessSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_USER_ACCESS_PAYLOAD' });
      return;
    }

    const targetUserId = String(req.params.userId || '').slice(0, 120);
    const perms = req.principal!.permissions;
    const d = parsed.data;

    // A subscription grant is one atomic operation: duration and plan must be supplied together.
    if ((d.grantDays === undefined) !== (d.planId === undefined)) {
      res.status(400).json({ error: 'SUBSCRIPTION_GRANT_REQUIRES_PLAN_AND_DURATION' });
      return;
    }

    if (d.role && !perms.has('roles:manage')) {
      res.status(403).json({ error: 'FORBIDDEN_ROLES_MANAGE_REQUIRED' });
      return;
    }
    if (d.status && !perms.has('users:write')) {
      res.status(403).json({ error: 'FORBIDDEN_USERS_WRITE_REQUIRED' });
      return;
    }
    if (d.grantDays && !perms.has('subscriptions:manage')) {
      res.status(403).json({ error: 'FORBIDDEN_SUBSCRIPTIONS_MANAGE_REQUIRED' });
      return;
    }

    try {
      const outcome = await withDbTransaction(async (tx) => {
        const targetResult = await tx.query<{
          id: string;
          email: string;
          email_verified: boolean;
        }>(
          'SELECT id, email, email_verified FROM users WHERE id = $1 FOR UPDATE',
          [targetUserId],
        );
        const target = targetResult.rows[0];
        if (!target) return { error: 'USER_NOT_FOUND' as const };

        const ownerEmail = process.env.STREAMX_SUPER_ADMIN_EMAIL?.trim().toLowerCase() || '';
        const isConfiguredOwner = Boolean(ownerEmail) && target.email.trim().toLowerCase() === ownerEmail;

        if (isConfiguredOwner && d.role && d.role !== 'super_admin') {
          return { error: 'OWNER_ROLE_IMMUTABLE' as const };
        }
        if (isConfiguredOwner && d.status && d.status !== 'active') {
          return { error: 'OWNER_STATUS_IMMUTABLE' as const };
        }
        if (d.role === 'super_admin' && (!isConfiguredOwner || !target.email_verified)) {
          return { error: 'SUPER_ADMIN_MUST_BE_VERIFIED_OWNER' as const };
        }

        if (d.role) {
          const roleId = ROLE_ID_BY_SLUG[d.role];
          await tx.query('UPDATE users SET role_id = $1, updated_at = NOW() WHERE id = $2', [
            roleId,
            targetUserId,
          ]);
        }
        if (d.status) {
          await tx.query('UPDATE users SET status = $1, updated_at = NOW() WHERE id = $2', [
            d.status,
            targetUserId,
          ]);
        }
        if (d.grantDays && d.planId) {
          await activateOrExtendSubscriptionTx(tx, {
            userId: targetUserId,
            planId: d.planId,
            durationDays: d.grantDays,
            paymentProvider: 'admin_grant',
            providerRef: req.principal!.userId,
          });
        }
        await insertAuditLog(
          tx,
          req,
          'UPDATE_USER_ACCESS',
          'user',
          targetUserId,
          `role=${d.role ?? 'unchanged'} status=${d.status ?? 'unchanged'} grantDays=${d.grantDays ?? 0}`,
        );
        return { error: null };
      });

      if (outcome.error === 'USER_NOT_FOUND') {
        res.status(404).json({ error: outcome.error });
        return;
      }
      if (outcome.error) {
        res.status(409).json({ error: outcome.error });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Update user access error:', err);
      res.status(500).json({ error: 'UPDATE_USER_ACCESS_FAILED' });
    }
  });

  router.post('/notifications', requirePermission('notifications:send'), async (req, res) => {
    const parsed = notifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_NOTIFICATION_PAYLOAD' });
      return;
    }
    const d = parsed.data;
    try {
      await dbQuery(
        `INSERT INTO notifications (id, user_id, title_ar, title_en, title_tr, body_ar, body_en, body_tr, kind)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [`notif_${crypto.randomUUID()}`, d.userId, d.titleAr, d.titleEn, d.titleTr, d.bodyAr, d.bodyEn, d.bodyTr, d.kind],
      );
      await insertAuditLog({ query: dbQuery }, req, 'SEND_NOTIFICATION', 'user', d.userId, d.titleEn);
      res.status(201).json({ ok: true });
    } catch (err) {
      console.error('Send notification error:', err);
      res.status(500).json({ error: 'SEND_NOTIFICATION_FAILED' });
    }
  });

  return router;
}
