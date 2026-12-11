import dotenv from 'dotenv';
import { getDatabaseEngineLabel, runPendingMigrations } from './database.ts';

dotenv.config();

async function main() {
  const engine = getDatabaseEngineLabel();
  const applied = await runPendingMigrations();
  console.log(
    JSON.stringify({
      ok: true,
      engine,
      appliedMigrations: applied,
      message:
        applied.length > 0
          ? `Applied ${applied.length} PostgreSQL migration(s).`
          : 'All PostgreSQL migrations already applied.',
    }),
  );
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration runner failed:', err);
  process.exit(1);
});
