import { join } from 'path';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { config } from '../config/env';

const MIGRATION_LOCK_ID = 83920141;

/**
 * Applies migrations through drizzle-kit's own journal (`drizzle/meta/_journal.json`),
 * so runtime, `db:migrate`, and `db:generate` all share one source of truth.
 * Serialized with a Postgres session advisory lock across concurrent startup replicas.
 */
export async function applyMigrations(url: string, dir?: string) {
  const realDir = dir ?? join(__dirname, '..', '..', 'drizzle');
  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    try {
      await migrate(drizzle({ client }), { migrationsFolder: realDir });
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]);
    }
  } finally {
    client.release();
  }
  return pool;
}

export async function resetTestDb() {
  const pool = new Pool({ connectionString: config.env.TEST_DATABASE_URL });
  await pool.query(
    'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;',
  );
  await pool.end();
  return applyMigrations(config.env.TEST_DATABASE_URL!);
}
