import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { config } from '../config/env';
import { logger } from '../lib/logger';

export const pool = new Pool({
  connectionString: config.env.DATABASE_URL,
  max: config.env.DB_POOL_MAX,
  idleTimeoutMillis: config.env.DB_POOL_IDLE_TIMEOUT_MS,
  connectionTimeoutMillis: config.env.DB_POOL_CONNECTION_TIMEOUT_MS,
});

pool.on('error', (err) => {
  logger.error({ err }, 'unexpected idle Postgres pool client error');
});

export const db = drizzle({ client: pool });
export * as schema from './schema';

/** Closes the shared pg pool on app shutdown so tests and deploys exit cleanly. */
@Injectable()
export class DatabaseLifecycle implements OnApplicationShutdown {
  async onApplicationShutdown() {
    await pool.end();
  }
}
