import { join } from 'path';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { readMigrationFiles } from 'drizzle-orm/migrator';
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

export async function resetTestDb(opts?: { rebuild?: boolean }) {
  const url = config.env.TEST_DATABASE_URL!;
  const realDir = join(__dirname, '..', '..', 'drizzle');
  const pool = new Pool({ connectionString: url });

  if (!opts?.rebuild) {
    try {
      const expected = readMigrationFiles({ migrationsFolder: realDir });
      const { rows: applied } = await pool.query<{ hash: string }>(
        'SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id',
      );
      const schemaCurrent =
        applied.length === expected.length &&
        applied.every((row, i) => row.hash === expected[i].hash);

      if (schemaCurrent) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query("SET LOCAL session_replication_role = 'replica'");
          const { rows: tables } = await client.query<{ tablename: string }>(
            `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
          );
          for (const { tablename } of tables) {
            await client.query(`DELETE FROM "public"."${tablename.replace(/"/g, '""')}"`);
          }
          const { rows: seqs } = await client.query<{ sequencename: string }>(
            `SELECT sequencename FROM pg_sequences WHERE schemaname = 'public'`,
          );
          for (const { sequencename } of seqs) {
            await client.query(
              `ALTER SEQUENCE "public"."${sequencename.replace(/"/g, '""')}" RESTART WITH 1`,
            );
          }
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
        return pool;
      }
    } catch {
      // Schema or migrations table missing/out of date; fall through to full rebuild.
    }
  }

  await pool.query(
    'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;',
  );
  await pool.end();
  return applyMigrations(url, realDir);
}
