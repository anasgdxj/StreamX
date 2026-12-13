import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { Pool, type PoolClient } from 'pg';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbExecutor {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, 'migrations');

let pgPool: Pool | null = null;
let pgliteClient: PGlite | null = null;
let initPromise: Promise<void> | null = null;

function hasExternalPostgresConfig(): boolean {
  return Boolean(
    process.env.DATABASE_URL?.trim() ||
      (process.env.PGHOST?.trim() && process.env.PGUSER?.trim() && process.env.PGDATABASE?.trim()),
  );
}

async function getRawDriver(): Promise<{ kind: 'pg'; pool: Pool } | { kind: 'pglite'; db: PGlite }> {
  if (process.env.NODE_ENV === 'production' && !hasExternalPostgresConfig()) {
    throw new Error('PRODUCTION_REQUIRES_EXTERNAL_POSTGRES');
  }
  if (hasExternalPostgresConfig() && process.env.STREAMX_PG_MEMORY !== '1') {
    if (!pgPool) {
      if (process.env.DATABASE_URL?.trim()) {
        pgPool = new Pool({
          connectionString: process.env.DATABASE_URL.trim(),
          max: 15,
          idleTimeoutMillis: 30_000,
          ssl: process.env.PGSSL?.trim().toLowerCase() === 'true'
            ? { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED?.trim().toLowerCase() !== 'false' }
            : false,
        });
      } else {
        pgPool = new Pool({
          host: process.env.PGHOST!.trim(),
          port: Number(process.env.PGPORT || 5432),
          user: process.env.PGUSER!.trim(),
          password: process.env.PGPASSWORD ?? '',
          database: process.env.PGDATABASE!.trim(),
          max: 15,
          idleTimeoutMillis: 30_000,
          ssl: process.env.PGSSL?.trim().toLowerCase() === 'true'
            ? { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED?.trim().toLowerCase() !== 'false' }
            : false,
        });
      }
    }
    return { kind: 'pg', pool: pgPool };
  }

  if (!pgliteClient) {
    if (process.env.STREAMX_PG_MEMORY === '1') {
      pgliteClient = new PGlite();
    } else {
      const dataDir = process.env.STREAMX_PG_DIR?.trim() || path.resolve(process.cwd(), '.streamx-pgdata');
      pgliteClient = new PGlite(dataDir);
    }
    await pgliteClient.waitReady;
  }
  return { kind: 'pglite', db: pgliteClient };
}

export async function runPendingMigrations(): Promise<string[]> {
  const driver = await getRawDriver();
  const files = (await fs.readdir(MIGRATIONS_DIR))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const appliedNow: string[] = [];

  const execSql = async (sql: string, params?: unknown[]) => {
    if (driver.kind === 'pg') {
      return driver.pool.query(sql, params);
    }
    if (params && params.length > 0) {
      return driver.db.query(sql, params);
    }
    await driver.db.exec(sql);
    return { rows: [] as Record<string, unknown>[], rowCount: 0 };
  };

  await execSql(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const existingRes =
    driver.kind === 'pg'
      ? await driver.pool.query<{ version: string }>('SELECT version FROM schema_migrations')
      : await driver.db.query<{ version: string }>('SELECT version FROM schema_migrations');

  const appliedSet = new Set(existingRes.rows.map((r) => r.version));

  for (const file of files) {
    if (appliedSet.has(file)) continue;
    const sqlContent = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
    if (driver.kind === 'pg') {
      const client = await driver.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(sqlContent);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration failed: ${file}`, { cause: err });
      } finally {
        client.release();
      }
    } else {
      await driver.db.exec('BEGIN');
      try {
        await driver.db.exec(sqlContent);
        await driver.db.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await driver.db.exec('COMMIT');
      } catch (err) {
        await driver.db.exec('ROLLBACK');
        throw new Error(`Migration failed: ${file}`, { cause: err });
      }
    }
    appliedNow.push(file);
  }

  return appliedNow;
}

export async function ensureDbReady(): Promise<void> {
  if (!initPromise) {
    initPromise = runPendingMigrations().then(() => undefined);
  }
  try {
    await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

export async function dbQuery<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<QueryResult<T>> {
  await ensureDbReady();
  const driver = await getRawDriver();
  try {
    if (driver.kind === 'pg') {
      const res = await driver.pool.query(sql, params);
      return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
    }
    const res = await driver.db.query<T>(sql, params);
    return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
  } catch (err) {
    throw new Error('DATABASE_QUERY_ERROR', { cause: err });
  }
}

export async function withDbTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
  await ensureDbReady();
  const driver = await getRawDriver();

  if (driver.kind === 'pg') {
    const client: PoolClient = await driver.pool.connect();
    try {
      await client.query('BEGIN');
      const executor: DbExecutor = {
        async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
          const res = await client.query(sql, params);
          return { rows: res.rows as R[], rowCount: res.rowCount ?? res.rows.length };
        },
      };
      const out = await fn(executor);
      await client.query('COMMIT');
      return out;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  return driver.db.transaction(async (pgTx) => {
    const executor: DbExecutor = {
      async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
        const res = await pgTx.query<R>(sql, params);
        return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
      },
    };
    return fn(executor);
  });
}

export function getDatabaseEngineLabel(): 'postgres_external' | 'postgres_embedded_pglite' {
  return hasExternalPostgresConfig() && process.env.STREAMX_PG_MEMORY !== '1'
    ? 'postgres_external'
    : 'postgres_embedded_pglite';
}

export async function closeDatabase(): Promise<void> {
  const pool = pgPool;
  const embedded = pgliteClient;
  pgPool = null;
  pgliteClient = null;
  initPromise = null;
  if (pool) await pool.end();
  if (embedded) await embedded.close();
}

export async function resetTestDatabase(): Promise<void> {
  if (pgliteClient) {
    await pgliteClient.close();
    pgliteClient = null;
  }
  initPromise = null;
}
