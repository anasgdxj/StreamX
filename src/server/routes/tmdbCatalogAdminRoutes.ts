import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { dbQuery, withDbTransaction } from '../../db/database.ts';
import { requireAuth, requirePermission } from '../middleware/authRbac.ts';
import { searchTmdbCatalog } from '../services/tmdbCatalogService.ts';

const searchSchema = z.object({
  query: z.string().trim().min(2).max(120),
  mediaType: z.enum(['movie', 'tv']),
  language: z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/).default('en-US'),
  page: z.number().int().min(1).max(50).default(1),
}).strict();

const reviewSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  notes: z.string().trim().max(1000).default(''),
}).strict();

function stableErrorCode(error: unknown): string {
  return error instanceof Error && /^[A-Z0-9_]{3,80}$/.test(error.message)
    ? error.message
    : 'TMDB_CATALOG_OPERATION_FAILED';
}

function auditId(): string {
  return 'log_' + crypto.randomUUID();
}

export function createTmdbCatalogAdminRouter(): Router {
  const router = Router();
  router.use(requireAuth, requirePermission('admin:access'));

  router.get('/catalog/staging', requirePermission('catalog:write'), async (req, res) => {
    const requestedStatus = typeof req.query.status === 'string' ? req.query.status : '';
    const validStatuses = new Set(['pending_review', 'approved', 'rejected']);
    if (requestedStatus && !validStatuses.has(requestedStatus)) {
      res.status(400).json({ error: 'INVALID_TMDB_REVIEW_STATUS' });
      return;
    }

    try {
      const result = await dbQuery(
        "SELECT id,external_id,media_type,language,title,original_title,overview,release_date," +
          "poster_path,backdrop_path,popularity,vote_average,vote_count,review_status," +
          "review_notes,reviewed_at,last_seen_at FROM provider_catalog_staging " +
          "WHERE provider_id=(SELECT id FROM content_providers WHERE slug='tmdb' LIMIT 1) " +
          "AND ($1='' OR review_status=$1) " +
          "ORDER BY CASE WHEN review_status='pending_review' THEN 0 ELSE 1 END,last_seen_at DESC LIMIT 250",
        [requestedStatus],
      );
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({
        items: result.rows,
        metadataOnly: true,
        watchable: false,
        note: 'Metadata review does not grant distribution or video playback rights.',
      });
    } catch (error) {
      console.error('List TMDB catalog staging failed:', error);
      res.status(503).json({ error: 'TMDB_STAGING_UNAVAILABLE' });
    }
  });

  router.post('/catalog/search', requirePermission('catalog:write'), async (req, res) => {
    const parsed = searchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_TMDB_SEARCH_PAYLOAD', details: parsed.error.flatten() });
      return;
    }

    // Enable only after written commercial permission is obtained from TMDB.
    // This operator-controlled gate is not itself evidence of a legal licence.
    if (process.env.TMDB_COMMERCIAL_APPROVED?.trim().toLowerCase() !== 'true') {
      res.status(409).json({
        error: 'TMDB_COMMERCIAL_APPROVAL_REQUIRED',
        requiredSetting: 'TMDB_COMMERCIAL_APPROVED=true',
        credentialRequired: 'TMDB_BEARER_TOKEN',
      });
      return;
    }

    const accessToken = process.env.TMDB_BEARER_TOKEN?.trim() || '';
    if (!accessToken) {
      res.status(409).json({
        error: 'TMDB_CREDENTIAL_MISSING',
        requiredEnvVar: 'TMDB_BEARER_TOKEN',
      });
      return;
    }

    try {
      const providerResult = await dbQuery<{ id: string; status: string }>(
        "SELECT id,status FROM content_providers WHERE slug='tmdb' AND provider_type IN ('metadata','hybrid') LIMIT 1",
      );
      const provider = providerResult.rows[0];
      if (!provider) {
        res.status(503).json({ error: 'TMDB_PROVIDER_NOT_REGISTERED' });
        return;
      }
      if (provider.status === 'paused' || provider.status === 'disabled') {
        res.status(409).json({ error: 'TMDB_PROVIDER_DISABLED' });
        return;
      }

      const runId = 'sync_' + crypto.randomUUID();
      const activeRunId = await withDbTransaction(async (tx) => {
        await tx.query('SELECT id FROM content_providers WHERE id=$1 FOR UPDATE', [provider.id]);
        await tx.query(
          "UPDATE provider_sync_runs SET status='failed',finished_at=NOW(),error_code='SYNC_STALE_TIMEOUT'," +
            "error_summary='Previous metadata search exceeded the 20-minute execution window' " +
            "WHERE provider_id=$1 AND sync_kind='catalog' AND status='running' " +
            "AND started_at < NOW() - INTERVAL '20 minutes'",
          [provider.id],
        );
        const active = await tx.query<{ id: string }>(
          "SELECT id FROM provider_sync_runs WHERE provider_id=$1 AND sync_kind='catalog' AND status='running' LIMIT 1",
          [provider.id],
        );
        if (active.rows[0]) return active.rows[0].id;
        await tx.query(
          "INSERT INTO provider_sync_runs (id,provider_id,sync_kind,status) VALUES ($1,$2,'catalog','running')",
          [runId, provider.id],
        );
        return null;
      });
      if (activeRunId) {
        res.status(409).json({ error: 'TMDB_CATALOG_SYNC_ALREADY_RUNNING', runId: activeRunId });
        return;
      }

      try {
        const result = await searchTmdbCatalog({
          query: parsed.data.query,
          mediaType: parsed.data.mediaType,
          language: parsed.data.language,
          page: parsed.data.page,
          accessToken,
        });

        const counts = await withDbTransaction(async (tx) => {
          let created = 0;
          let updated = 0;
          for (const item of result.items) {
            const existing = await tx.query<{ id: string }>(
              "SELECT id FROM provider_catalog_staging WHERE provider_id=$1 AND external_id=$2 " +
                "AND media_type=$3 AND language=$4 LIMIT 1",
              [provider.id, item.externalId, item.mediaType, parsed.data.language],
            );
            const id = existing.rows[0]?.id || 'stage_' + crypto.randomUUID();
            await tx.query(
              "INSERT INTO provider_catalog_staging " +
                "(id,provider_id,external_id,media_type,language,title,original_title,overview,release_date," +
                "poster_path,backdrop_path,popularity,vote_average,vote_count,adult,metadata_payload) " +
                "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb) " +
                "ON CONFLICT (provider_id,external_id,media_type,language) DO UPDATE SET " +
                "title=EXCLUDED.title,original_title=EXCLUDED.original_title,overview=EXCLUDED.overview," +
                "release_date=EXCLUDED.release_date,poster_path=EXCLUDED.poster_path," +
                "backdrop_path=EXCLUDED.backdrop_path,popularity=EXCLUDED.popularity," +
                "vote_average=EXCLUDED.vote_average,vote_count=EXCLUDED.vote_count,adult=EXCLUDED.adult," +
                "metadata_payload=EXCLUDED.metadata_payload,last_seen_at=NOW(),updated_at=NOW()",
              [id,provider.id,item.externalId,item.mediaType,parsed.data.language,item.title,item.originalTitle,
                item.overview,item.releaseDate,item.posterPath,item.backdropPath,item.popularity,item.voteAverage,
                item.voteCount,item.adult,JSON.stringify(item.metadataPayload)],
            );
            if (existing.rows[0]) updated += 1;
            else created += 1;
          }
          return { created, updated };
        });

        await withDbTransaction(async (tx) => {
          await tx.query(
            "UPDATE provider_sync_runs SET status='succeeded',finished_at=NOW(),records_seen=$1," +
              "records_created=$2,records_updated=$3,records_skipped=$4,error_code='' WHERE id=$5",
            [result.items.length,counts.created,counts.updated,0,runId],
          );
          await tx.query(
            "UPDATE content_providers SET last_synced_at=NOW(),last_sync_status='success'," +
              "last_sync_error_code='',status='active',updated_at=NOW() WHERE id=$1",
            [provider.id],
          );
          await tx.query(
            "INSERT INTO admin_audit_logs " +
              "(id,actor_user_id,actor_email,actor_role,action,target_type,target_id,details,ip_address) " +
              "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
            [auditId(),req.principal!.userId,req.principal!.email,req.principal!.role,'IMPORT_TMDB_CATALOG_METADATA',
              'content_provider',provider.id,
              'media=' + parsed.data.mediaType + ' language=' + parsed.data.language +
                ' created=' + counts.created + ' updated=' + counts.updated,
              (req.ip || '').slice(0,64)],
          );
        });

        res.json({
          ok: true,
          provider: 'tmdb',
          page: result.page,
          totalPages: result.totalPages,
          totalResults: result.totalResults,
          recordsSeen: result.items.length,
          recordsCreated: counts.created,
          recordsUpdated: counts.updated,
          reviewStatus: 'pending_review',
          metadataOnly: true,
          watchable: false,
          rightsGranted: false,
        });
      } catch (syncError) {
        const errorCode = stableErrorCode(syncError);
        await withDbTransaction(async (tx) => {
          await tx.query(
            "UPDATE provider_sync_runs SET status='failed',finished_at=NOW(),error_code=$1," +
              "error_summary='TMDB metadata search failed' WHERE id=$2",
            [errorCode,runId],
          );
          await tx.query(
            "UPDATE content_providers SET last_sync_status='failed',last_sync_error_code=$1,updated_at=NOW() WHERE id=$2",
            [errorCode,provider.id],
          );
        });
        res.status(502).json({ error: errorCode });
      }
    } catch (error) {
      console.error('TMDB catalog search failed:', error);
      res.status(503).json({ error: 'TMDB_CATALOG_SEARCH_UNAVAILABLE' });
    }
  });

  router.patch('/catalog/staging/:itemId/review', requirePermission('roles:manage'), async (req, res) => {
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_TMDB_REVIEW_PAYLOAD', details: parsed.error.flatten() });
      return;
    }

    const reviewStatus = parsed.data.decision === 'approve' ? 'approved' : 'rejected';
    try {
      const updated = await withDbTransaction(async (tx) => {
        const result = await tx.query<{ id: string }>(
          "UPDATE provider_catalog_staging SET review_status=$1,review_notes=$2,reviewed_by_user_id=$3," +
            "reviewed_at=NOW(),updated_at=NOW() WHERE id=$4 AND review_status='pending_review' " +
            "AND provider_id=(SELECT id FROM content_providers WHERE slug='tmdb' LIMIT 1) RETURNING id",
          [reviewStatus,parsed.data.notes,req.principal!.userId,req.params.itemId],
        );
        if (!result.rows[0]) return false;
        await tx.query(
          "INSERT INTO admin_audit_logs " +
            "(id,actor_user_id,actor_email,actor_role,action,target_type,target_id,details,ip_address) " +
            "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
          [auditId(),req.principal!.userId,req.principal!.email,req.principal!.role,
            reviewStatus === 'approved' ? 'APPROVE_TMDB_METADATA' : 'REJECT_TMDB_METADATA',
            'provider_catalog_staging',req.params.itemId,'review_status=' + reviewStatus,
            (req.ip || '').slice(0,64)],
        );
        return true;
      });
      if (!updated) {
        const exists = await dbQuery<{ id: string }>(
          "SELECT id FROM provider_catalog_staging WHERE id=$1 " +
            "AND provider_id=(SELECT id FROM content_providers WHERE slug='tmdb' LIMIT 1)",
          [req.params.itemId],
        );
        res.status(exists.rows[0] ? 409 : 404).json({
          error: exists.rows[0] ? 'TMDB_ITEM_ALREADY_REVIEWED' : 'TMDB_STAGING_ITEM_NOT_FOUND',
        });
        return;
      }

      res.json({
        ok: true,
        itemId: req.params.itemId,
        reviewStatus,
        metadataApprovedOnly: true,
        watchable: false,
        rightsGranted: false,
        promotionPerformed: false,
      });
    } catch (error) {
      console.error('Review TMDB catalog metadata failed:', error);
      res.status(503).json({ error: 'TMDB_METADATA_REVIEW_UNAVAILABLE' });
    }
  });

  return router;
}
