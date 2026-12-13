import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { dbQuery, withDbTransaction } from '../../db/database.ts';
import { requireAuth, requirePermission } from '../middleware/authRbac.ts';
import { syncSportmonksFixtures } from '../services/sportmonksService.ts';
import { isPlaybackGatewayConfigured } from '../services/playbackGateway.ts';
import { createTmdbCatalogAdminRouter } from './tmdbCatalogAdminRoutes.ts';

const providerSchema = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,62}$/),
  displayName: z.string().trim().min(2).max(120),
  providerType: z.enum(['metadata', 'sports_data', 'streaming', 'hybrid']),
  credentialEnvVar: z.string().trim().regex(/^[A-Z][A-Z0-9_]{2,99}$/).optional().default(''),
  documentationUrl: z.string().trim().url().max(500).optional().or(z.literal('')).default(''),
  territoryCodes: z.array(z.string().trim().regex(/^[A-Z0-9-]{2,8}$/)).max(100).default([]),
  capabilities: z.record(z.string(), z.unknown()).default({}),
});
const rightsSchema = z.object({
  providerId: z.string().trim().min(2).max(100),
  targetType: z.enum(['channel', 'movie', 'series', 'episode', 'sports_event']),
  targetId: z.string().trim().min(1).max(128),
  territoryCode: z.string().trim().regex(/^[A-Z0-9-]{2,8}$/),
  validFrom: z.string().datetime().optional(),
  validUntil: z.string().datetime().optional(),
  allowedPlatforms: z.array(z.enum(['web', 'android', 'android_tv', 'ios'])).max(10).default([]),
  allowsSubscriptionStreaming: z.boolean().default(false),
  allowsLiveStreaming: z.boolean().default(false),
  allowsDownload: z.boolean().default(false),
  contractReference: z.string().trim().max(200).optional().default(''),
  evidenceUrl: z.string().trim().url().max(1000).optional().or(z.literal('')).default(''),
  notes: z.string().trim().max(1000).optional().default(''),
}).refine((v) => !v.validFrom || !v.validUntil || Date.parse(v.validUntil) > Date.parse(v.validFrom), {
  message: 'validUntil must be after validFrom',
});

function auditId() {
  return `log_${crypto.randomUUID()}`;
}

export function createSupplyAdminRouter(): Router {
  const router = Router();
  router.use(requireAuth, requirePermission('admin:access'));

  router.use('/tmdb', createTmdbCatalogAdminRouter());

  router.get('/readiness', requirePermission('catalog:write'), async (_req, res) => {
    try {
      const [providers, rights, metadata] = await Promise.all([
        dbQuery<{ id: string; slug: string; credential_env_var: string }>(
          'SELECT id, slug, credential_env_var FROM content_providers ORDER BY slug',
        ),
        dbQuery<{ active: string; pending: string }>(
          "SELECT COUNT(*) FILTER (WHERE rights_status='active' AND (valid_from IS NULL OR valid_from <= NOW()) AND (valid_until IS NULL OR valid_until > NOW()))::text AS active, " +
          "COUNT(*) FILTER (WHERE rights_status='pending')::text AS pending FROM content_rights",
        ),
        dbQuery<{ pending_review: string; approved: string }>(
          "SELECT COUNT(*) FILTER (WHERE review_status='pending_review')::text AS pending_review, " +
          "COUNT(*) FILTER (WHERE review_status='approved')::text AS approved FROM provider_catalog_staging",
        ),
      ]);

      const mediaHosts = (process.env.STREAMX_MEDIA_HOSTS || '').split(',').map((host) => host.trim()).filter(Boolean);
      const gatewaySecret = process.env.PLAYBACK_GATEWAY_SECRET?.trim() || '';
      const signingSecret = process.env.PLAYBACK_SIGNING_SECRET?.trim() || '';
      const tmdbTokenConfigured = Boolean(process.env.TMDB_BEARER_TOKEN?.trim());
      const tmdbOperatorFlagEnabled = process.env.TMDB_COMMERCIAL_APPROVED === 'true';
      const sportmonksProvider = providers.rows.find((provider) => provider.slug === 'sportmonks');
      const sportmonksCredentialName = sportmonksProvider?.credential_env_var || 'SPORTMONKS_TOKEN';
      const sportmonksTokenConfigured = Boolean(process.env[sportmonksCredentialName]?.trim());
      const credentialsConfigured = providers.rows.filter((provider) =>
        Boolean(provider.credential_env_var && process.env[provider.credential_env_var]?.trim()),
      ).length;

      res.setHeader('Cache-Control', 'private, no-store');
      res.json({
        checkedAt: new Date().toISOString(),
        providers: {
          total: providers.rows.length,
          credentialsConfigured,
        },
        sportsData: {
          providerRegistered: Boolean(sportmonksProvider),
          tokenConfigured: sportmonksTokenConfigured,
          configurationComplete: Boolean(sportmonksProvider && sportmonksTokenConfigured),
          connectivityTested: false,
        },
        tmdb: {
          tokenConfigured: tmdbTokenConfigured,
          operatorFlagEnabled: tmdbOperatorFlagEnabled,
          searchEnabled: tmdbTokenConfigured && tmdbOperatorFlagEnabled,
          writtenCommercialPermissionMustBeVerifiedSeparately: true,
        },
        playbackGateway: {
          configured: isPlaybackGatewayConfigured(),
          secretConfigured: gatewaySecret.length >= 32 && gatewaySecret !== signingSecret,
          publicApiOriginConfigured: Boolean(process.env.STREAMX_PUBLIC_API_URL?.trim()),
          allowedMediaHostCount: mediaHosts.length,
        },
        rights: {
          active: Number(rights.rows[0]?.active || 0),
          pending: Number(rights.rows[0]?.pending || 0),
        },
        metadata: {
          pendingReview: Number(metadata.rows[0]?.pending_review || 0),
          approved: Number(metadata.rows[0]?.approved || 0),
        },
      });
    } catch (error) {
      console.error('Load supply readiness failed:', error);
      res.status(503).json({ error: 'SUPPLY_READINESS_UNAVAILABLE' });
    }
  });

  router.get('/providers', requirePermission('catalog:write'), async (_req, res) => {
    try {
      const result = await dbQuery<{
        id: string; slug: string; display_name: string; provider_type: string; status: string;
        credential_env_var: string; documentation_url: string; territory_codes: string[];
        capabilities: Record<string, unknown>; last_synced_at: string | null;
        last_sync_status: string; last_sync_error_code: string; created_at: string; updated_at: string;
      }>('SELECT * FROM content_providers ORDER BY display_name');
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ providers: result.rows.map((p) => {
        const { credential_env_var: envVarName, ...safeProvider } = p;
        return { ...safeProvider, credential_configured: Boolean(envVarName && process.env[envVarName]?.trim()) };
      }) });
    } catch (error) {
      console.error('List content providers failed:', error);
      res.status(503).json({ error: 'CONTENT_PROVIDER_REGISTRY_UNAVAILABLE' });
    }
  });

  router.post('/providers', requirePermission('catalog:write'), async (req, res) => {
    const parsed = providerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_PROVIDER_PAYLOAD', details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const credentialEnvVar = d.credentialEnvVar || (d.slug === 'sportmonks' ? 'SPORTMONKS_TOKEN' : '');
    const credentialConfigured = Boolean(credentialEnvVar && process.env[credentialEnvVar]?.trim());
    try {
      const id = `provider_${crypto.randomUUID()}`;
      await withDbTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO content_providers
           (id, slug, display_name, provider_type, status, credential_env_var, documentation_url, territory_codes, capabilities)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
          [id, d.slug, d.displayName, d.providerType, credentialConfigured ? 'configured' : 'planned',
            credentialEnvVar, d.documentationUrl, d.territoryCodes, JSON.stringify(d.capabilities)],
        );
        await tx.query(
          `INSERT INTO admin_audit_logs (id, actor_user_id, actor_email, actor_role, action, target_type, target_id, details, ip_address)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [auditId(), req.principal!.userId, req.principal!.email, req.principal!.role,
            'CREATE_CONTENT_PROVIDER', 'content_provider', id, `slug=${d.slug} type=${d.providerType}`, (req.ip || '').slice(0,64)],
        );
      });
      res.status(201).json({ ok: true, provider: { id, slug: d.slug, status: credentialConfigured ? 'configured' : 'planned', credentialConfigured } });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        res.status(409).json({ error: 'CONTENT_PROVIDER_SLUG_EXISTS' });
        return;
      }
      console.error('Create content provider failed:', error);
      res.status(500).json({ error: 'CONTENT_PROVIDER_CREATE_FAILED' });
    }
  });

  router.post('/providers/:providerId/validate', requirePermission('catalog:write'), async (req, res) => {
    try {
      const result = await dbQuery<{ id: string; credential_env_var: string; status: string }>(
        'SELECT id, credential_env_var, status FROM content_providers WHERE id = $1 LIMIT 1',
        [req.params.providerId],
      );
      const provider = result.rows[0];
      if (!provider) {
        res.status(404).json({ error: 'CONTENT_PROVIDER_NOT_FOUND' });
        return;
      }
      const configured = Boolean(provider.credential_env_var && process.env[provider.credential_env_var]?.trim());
      const nextStatus = configured ? 'configured' : 'planned';
      await dbQuery('UPDATE content_providers SET status = $1, updated_at = NOW() WHERE id = $2', [nextStatus, provider.id]);
      res.json({ ok: configured, status: nextStatus, credentialConfigured: configured,
        requiredEnvVar: provider.credential_env_var || null,
        message: configured ? 'Credential exists; provider connectivity has not yet been tested.' : 'Set the required server environment variable before syncing.' });
    } catch (error) {
      console.error('Validate provider configuration failed:', error);
      res.status(503).json({ error: 'CONTENT_PROVIDER_VALIDATION_UNAVAILABLE' });
    }
  });

  router.get('/rights', requirePermission('catalog:write'), async (req, res) => {
    const targetType = typeof req.query.targetType === 'string' ? req.query.targetType : '';
    try {
      const result = await dbQuery(
        `SELECT cr.*, cp.display_name AS provider_name
         FROM content_rights cr JOIN content_providers cp ON cp.id = cr.provider_id
         WHERE ($1 = '' OR cr.target_type = $1)
         ORDER BY cr.created_at DESC LIMIT 250`,
        [targetType],
      );
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ rights: result.rows });
    } catch (error) {
      console.error('List content rights failed:', error);
      res.status(503).json({ error: 'CONTENT_RIGHTS_UNAVAILABLE' });
    }
  });

  router.post('/rights', requirePermission('catalog:write'), async (req, res) => {
    const parsed = rightsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_CONTENT_RIGHTS_PAYLOAD', details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    try {
      const provider = await dbQuery<{ id: string }>('SELECT id FROM content_providers WHERE id = $1', [d.providerId]);
      if (!provider.rows[0]) {
        res.status(404).json({ error: 'CONTENT_PROVIDER_NOT_FOUND' });
        return;
      }
      const id = `rights_${crypto.randomUUID()}`;
      await withDbTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO content_rights
           (id,provider_id,target_type,target_id,territory_code,rights_status,valid_from,valid_until,allowed_platforms,
            allows_subscription_streaming,allows_live_streaming,allows_download,contract_reference,evidence_url,notes)
           VALUES ($1,$2,$3,$4,$5,'pending',$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [id,d.providerId,d.targetType,d.targetId,d.territoryCode,d.validFrom ?? null,d.validUntil ?? null,d.allowedPlatforms,
            d.allowsSubscriptionStreaming,d.allowsLiveStreaming,d.allowsDownload,d.contractReference,d.evidenceUrl,d.notes],
        );
        await tx.query(
          `INSERT INTO admin_audit_logs (id,actor_user_id,actor_email,actor_role,action,target_type,target_id,details,ip_address)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [auditId(),req.principal!.userId,req.principal!.email,req.principal!.role,'REGISTER_CONTENT_RIGHTS',
            'content_rights',id,`target=${d.targetType}:${d.targetId} territory=${d.territoryCode} status=pending`,(req.ip || '').slice(0,64)],
        );
      });
      res.status(201).json({ ok: true, rightsId: id, status: 'pending' });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        res.status(409).json({ error: 'CONTENT_RIGHTS_RECORD_EXISTS' });
        return;
      }
      console.error('Register content rights failed:', error);
      res.status(500).json({ error: 'CONTENT_RIGHTS_CREATE_FAILED' });
    }
  });

  router.post('/rights/:rightsId/approve', requirePermission('roles:manage'), async (req, res) => {
    const evidence = z.object({
      contractReference: z.string().trim().min(3).max(200),
      evidenceUrl: z.string().trim().url().max(1000),
    }).safeParse(req.body);
    if (!evidence.success) {
      res.status(400).json({ error: 'RIGHTS_APPROVAL_REQUIRES_CONTRACT_EVIDENCE' });
      return;
    }
    try {
      const result = await withDbTransaction(async (tx) => {
        const updated = await tx.query<{ id: string }>(
          `UPDATE content_rights SET rights_status='active', contract_reference=$1, evidence_url=$2,
           reviewed_by_user_id=$3, reviewed_at=NOW(), updated_at=NOW()
           WHERE id=$4 AND rights_status='pending'
             AND (valid_from IS NULL OR valid_from <= NOW())
             AND (valid_until IS NULL OR valid_until > NOW())
           RETURNING id`,
          [evidence.data.contractReference,evidence.data.evidenceUrl,req.principal!.userId,req.params.rightsId],
        );
        if (!updated.rows[0]) return false;
        await tx.query(
          `INSERT INTO admin_audit_logs (id,actor_user_id,actor_email,actor_role,action,target_type,target_id,details,ip_address)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [auditId(),req.principal!.userId,req.principal!.email,req.principal!.role,'APPROVE_CONTENT_RIGHTS',
            'content_rights',req.params.rightsId,'rights activated after contract evidence review',(req.ip || '').slice(0,64)],
        );
        return true;
      });
      if (!result) {
        res.status(409).json({ error: 'RIGHTS_NOT_PENDING_OR_OUTSIDE_VALIDITY_WINDOW' });
        return;
      }
      res.json({ ok: true, status: 'active' });
    } catch (error) {
      console.error('Approve content rights failed:', error);
      res.status(500).json({ error: 'CONTENT_RIGHTS_APPROVAL_FAILED' });
    }
  });

  router.post('/sports/sync', requirePermission('catalog:write'), async (req, res) => {
    const parsed = z.object({
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_SPORTS_SYNC_RANGE', maximumDays: 31 });
      return;
    }
    const startMs = Date.parse(`${parsed.data.startDate}T00:00:00Z`);
    const endMs = Date.parse(`${parsed.data.endDate}T00:00:00Z`);
    const rangeDays = (endMs - startMs) / 86_400_000;
    const validStartDate = Number.isFinite(startMs) && new Date(startMs).toISOString().slice(0, 10) === parsed.data.startDate;
    const validEndDate = Number.isFinite(endMs) && new Date(endMs).toISOString().slice(0, 10) === parsed.data.endDate;
    if (!validStartDate || !validEndDate || !Number.isFinite(rangeDays) || rangeDays < 0 || rangeDays > 31) {
      res.status(400).json({ error: 'SYNC_RANGE_MUST_BE_WITHIN_31_DAYS', maximumDays: 31 });
      return;
    }
    try {
      const providerResult = await dbQuery<{ id: string; status: string; credential_env_var: string }>(
        `SELECT id,status,credential_env_var FROM content_providers
         WHERE slug='sportmonks' AND provider_type IN ('sports_data','hybrid') LIMIT 1`,
      );
      const provider = providerResult.rows[0];
      if (!provider) {
        res.status(409).json({ error: 'SPORTMONKS_PROVIDER_NOT_REGISTERED' });
        return;
      }
      if (provider.status === 'paused' || provider.status === 'disabled') {
        res.status(409).json({ error: 'SPORTMONKS_PROVIDER_DISABLED' });
        return;
      }
      const credentialEnvVar = provider.credential_env_var || 'SPORTMONKS_TOKEN';
      const token = process.env[credentialEnvVar]?.trim() || '';
      if (!token) {
        res.status(409).json({ error: 'SPORTMONKS_CREDENTIAL_MISSING', requiredEnvVar: credentialEnvVar });
        return;
      }
      const runId = `sync_${crypto.randomUUID()}`;
      const activeRunId = await withDbTransaction(async (tx) => {
        await tx.query('SELECT id FROM content_providers WHERE id=$1 FOR UPDATE', [provider.id]);
        await tx.query(
          `UPDATE provider_sync_runs SET status='failed',finished_at=NOW(),error_code='SYNC_STALE_TIMEOUT',
           error_summary='Previous synchronization exceeded the 20-minute execution window'
           WHERE provider_id=$1 AND sync_kind='sports_fixtures' AND status='running'
             AND started_at < NOW() - INTERVAL '20 minutes'`, [provider.id],
        );
        const active = await tx.query<{ id: string }>(
          `SELECT id FROM provider_sync_runs WHERE provider_id=$1 AND sync_kind='sports_fixtures'
           AND status='running' LIMIT 1`, [provider.id],
        );
        if (active.rows[0]) return active.rows[0].id;
        await tx.query(
          `INSERT INTO provider_sync_runs (id,provider_id,sync_kind,status) VALUES ($1,$2,'sports_fixtures','running')`,
          [runId,provider.id],
        );
        return null;
      });
      if (activeRunId) {
        res.status(409).json({ error: 'SPORTMONKS_SYNC_ALREADY_RUNNING', runId: activeRunId });
        return;
      }
      try {
        const result = await syncSportmonksFixtures({
          providerId: provider.id, token,
          startDate: parsed.data.startDate, endDate: parsed.data.endDate,
        });
        await withDbTransaction(async (tx) => {
          await tx.query(
            `UPDATE provider_sync_runs SET status=$1,finished_at=NOW(),records_seen=$2,
             records_created=$3,records_updated=$4,records_skipped=$5,error_code=$6 WHERE id=$7`,
            [result.liveScoresWarning ? 'partial' : 'succeeded',result.recordsSeen,result.recordsCreated,result.recordsUpdated,
              result.recordsSkipped,result.liveScoresWarning || '',runId],
          );
          await tx.query(
            `UPDATE content_providers SET last_synced_at=NOW(),last_sync_status=$1,last_sync_error_code=$2,
             status=CASE WHEN $1='success' THEN 'active' WHEN $1='partial' THEN 'configured' ELSE status END,updated_at=NOW() WHERE id=$3`,
            [result.liveScoresWarning ? 'partial' : 'success',result.liveScoresWarning || '',provider.id],
          );
        });
        res.json({ ok: true, runId, provider: 'sportmonks', ...result, videoBroadcastRightsGranted: false });
      } catch (syncError) {
        const errorCode = syncError instanceof Error && /^[A-Z0-9_]{3,80}$/.test(syncError.message)
          ? syncError.message : 'SPORTMONKS_SYNC_FAILED';
        await withDbTransaction(async (tx) => {
          await tx.query(
            `UPDATE provider_sync_runs SET status='failed',finished_at=NOW(),error_code=$1,
             error_summary='Sports data provider synchronization failed' WHERE id=$2`, [errorCode,runId],
          );
          await tx.query(
            `UPDATE content_providers SET last_sync_status='failed',last_sync_error_code=$1,updated_at=NOW() WHERE id=$2`,
            [errorCode,provider.id],
          );
        });
        res.status(502).json({ error: errorCode, runId });
      }
    } catch (error) {
      console.error('Sports provider sync setup failed:', error);
      res.status(503).json({ error: 'SPORTS_SYNC_UNAVAILABLE' });
    }
  });

  router.get('/sports/sync-runs', requirePermission('catalog:write'), async (_req, res) => {
    try {
      const result = await dbQuery(
        `SELECT r.id,r.sync_kind,r.status,r.started_at,r.finished_at,r.records_seen,r.records_created,
                r.records_updated,r.records_skipped,r.error_code,r.error_summary,p.display_name AS provider_name
         FROM provider_sync_runs r JOIN content_providers p ON p.id=r.provider_id
         WHERE p.slug='sportmonks' ORDER BY r.started_at DESC LIMIT 20`,
      );
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ runs: result.rows });
    } catch (error) {
      console.error('List sports sync runs failed:', error);
      res.status(503).json({ error: 'SPORTS_SYNC_HISTORY_UNAVAILABLE' });
    }
  });

  router.get('/sports/competitions', requirePermission('catalog:write'), async (_req, res) => {
    try {
      const result = await dbQuery(
        'SELECT id,provider_id,external_id,name,country_name,season_label,competition_type,logo_url,is_active FROM sports_competitions ORDER BY name LIMIT 250',
      );
      res.json({ competitions: result.rows });
    } catch (error) {
      console.error('List sports competitions failed:', error);
      res.status(503).json({ error: 'SPORTS_DATA_UNAVAILABLE' });
    }
  });

  router.get('/sports/fixtures', requirePermission('catalog:write'), async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const allowed = new Set(['scheduled','live','halftime','finished','postponed','cancelled','suspended']);
    if (status && !allowed.has(status)) {
      res.status(400).json({ error: 'INVALID_FIXTURE_STATUS' });
      return;
    }
    try {
      const result = await dbQuery(
        `SELECT f.id,f.external_id,f.starts_at,f.status,f.home_score,f.away_score,f.elapsed_minute,
                c.name AS competition_name, ht.name AS home_team, at.name AS away_team
         FROM sports_fixtures f
         LEFT JOIN sports_competitions c ON c.id=f.competition_id
         JOIN sports_teams ht ON ht.id=f.home_team_id
         JOIN sports_teams at ON at.id=f.away_team_id
         WHERE ($1='' OR f.status=$1)
         ORDER BY CASE WHEN f.status IN ('live','halftime') THEN 0 ELSE 1 END,f.starts_at ASC LIMIT 250`,
        [status],
      );
      res.json({ fixtures: result.rows, videoBroadcastsRequireSeparatelyApprovedRights: true });
    } catch (error) {
      console.error('List sports fixtures failed:', error);
      res.status(503).json({ error: 'SPORTS_FIXTURES_UNAVAILABLE' });
    }
  });

  return router;
}

