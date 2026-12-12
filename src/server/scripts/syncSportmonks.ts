import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { closeDatabase, dbQuery, ensureDbReady, withDbTransaction } from '../../db/database.ts';
import { syncSportmonksFixtures } from '../services/sportmonksService.ts';

dotenv.config();

function dateInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function addDays(dateText: string, days: number): string {
  const value = new Date(`${dateText}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function stableErrorCode(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  return /^[A-Z0-9_]{3,80}$/.test(message) ? message : 'SPORTMONKS_SYNC_FAILED';
}

async function main(): Promise<void> {
  await ensureDbReady();
  const providerResult = await dbQuery<{ id: string; status: string; credential_env_var: string }>(
    `SELECT id,status,credential_env_var FROM content_providers
     WHERE slug='sportmonks' AND provider_type IN ('sports_data','hybrid') LIMIT 1`,
  );
  const provider = providerResult.rows[0];
  if (!provider) throw new Error('SPORTMONKS_PROVIDER_NOT_REGISTERED');
  if (provider.status === 'paused' || provider.status === 'disabled') throw new Error('SPORTMONKS_PROVIDER_DISABLED');
  const token = provider.credential_env_var ? process.env[provider.credential_env_var]?.trim() : '';
  if (!token) throw new Error('SPORTMONKS_CREDENTIAL_MISSING');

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
    process.stdout.write(JSON.stringify({ ok: true, skipped: true, reason: 'SPORTMONKS_SYNC_ALREADY_RUNNING', runId: activeRunId }) + '\n');
    return;
  }

  try {
    const timeZone = process.env.STREAMX_SPORTS_TIMEZONE?.trim() || 'Europe/Istanbul';
    const today = dateInTimeZone(new Date(), timeZone);
    const tomorrow = addDays(today, 1);
    const result = await syncSportmonksFixtures({
      providerId: provider.id,
      token,
      startDate: today,
      endDate: tomorrow,
    });
    await withDbTransaction(async (tx) => {
      await tx.query(
        `UPDATE provider_sync_runs SET status=$1,finished_at=NOW(),records_seen=$2,
         records_created=$3,records_updated=$4,records_skipped=$5,error_code=$6 WHERE id=$7`,
        [result.liveScoresWarning ? 'partial' : 'succeeded',result.recordsSeen,result.recordsCreated,
          result.recordsUpdated,result.recordsSkipped,result.liveScoresWarning || '',runId],
      );
      await tx.query(
        `UPDATE content_providers SET last_synced_at=NOW(),last_sync_status=$1,last_sync_error_code=$2,
         status=CASE WHEN $1='success' THEN 'active' WHEN $1='partial' THEN 'configured' ELSE status END,updated_at=NOW() WHERE id=$3`,
        [result.liveScoresWarning ? 'partial' : 'success',result.liveScoresWarning || '',provider.id],
      );
    });
    process.stdout.write(JSON.stringify({ ok: true, runId, provider: 'sportmonks', ...result, videoBroadcastRightsGranted: false }) + '\n');
  } catch (error) {
    const errorCode = stableErrorCode(error);
    await withDbTransaction(async (tx) => {
      await tx.query(
        `UPDATE provider_sync_runs SET status='failed',finished_at=NOW(),error_code=$1,
         error_summary='Scheduled sports-data synchronization failed' WHERE id=$2`, [errorCode,runId],
      );
      await tx.query(
        `UPDATE content_providers SET last_sync_status='failed',last_sync_error_code=$1,updated_at=NOW() WHERE id=$2`,
        [errorCode,provider.id],
      );
    });
    throw new Error(errorCode);
  }
}

main()
  .catch((error: unknown) => {
    process.stderr.write(`${stableErrorCode(error)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });
