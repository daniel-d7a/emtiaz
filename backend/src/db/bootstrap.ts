import { eq } from 'drizzle-orm';
import { auth } from '../auth/auth';
import { db, pool } from './index';
import { config } from '../config/env';
import { notificationSettings, plans, semesters, sessions, users } from './schema';
import { seedPlans } from './seed-plans';
import { seedTaxonomy } from './seed-taxonomy';

const BOOTSTRAP_LOCK_ID = 83920142;

/**
 * Idempotent production bootstrap:
 * - Serialized across concurrent replicas via Postgres advisory lock.
 * - Seeds default plans only when the plans table is empty (preserves admin edits).
 * - Ensures base taxonomy (grades/categories), semesters, and global settings exist.
 * - Creates the initial ADMIN account from ADMIN_EMAIL / ADMIN_PASSWORD if provided and missing.
 * - Never seeds demo users or demo courses.
 */
export async function bootstrapProduction() {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [BOOTSTRAP_LOCK_ID]);
    try {
      const existingPlans = await db.select({ id: plans.id }).from(plans).limit(1);
      if (existingPlans.length === 0) {
        await seedPlans(db);
        console.log('Bootstrap: seeded default plans.');
      }

      await seedTaxonomy(db);

      const existingSemesters = await db.select({ id: semesters.id }).from(semesters).limit(1);
      if (existingSemesters.length === 0) {
        await db.insert(semesters).values([
          { name: 'Semester 1', displayOrder: 1 },
          { name: 'Semester 2', displayOrder: 2 },
        ]);
        console.log('Bootstrap: seeded default semesters.');
      }

      await db
        .insert(notificationSettings)
        .values({
          id: 'global',
          supportEmail: 'support@emtyazapp.com',
          supportPhone: '+201551937083',
          supportWhatsapp: '+201551937083',
        })
        .onConflictDoNothing();

      const adminEmail = config.env.ADMIN_EMAIL;
      const adminPassword = config.env.ADMIN_PASSWORD;
      const adminName = config.env.ADMIN_NAME;

      if (adminEmail && adminPassword) {
        const [existingAdmin] = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.email, adminEmail))
          .limit(1);

        if (!existingAdmin) {
          const result = (await auth.api.signUpEmail({
            body: {
              name: adminName,
              email: adminEmail,
              password: adminPassword,
              role: 'ADMIN',
            },
            returnHeaders: true,
            asResponse: false,
            headers: new Headers(),
          } as any)) as unknown as { response?: { user?: { id: string } }; error?: { message?: string } };

          if (result?.error) {
            throw new Error(`Failed to create admin user: ${result.error.message ?? 'unknown error'}`);
          }
          if (result?.response?.user?.id) {
            await db.delete(sessions).where(eq(sessions.userId, result.response.user.id));
          }
          console.log(`Bootstrap: created admin account (${adminEmail}).`);
        }
      }
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [BOOTSTRAP_LOCK_ID]);
    }
  } finally {
    client.release();
  }
}

if (require.main === module) {
  bootstrapProduction()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Bootstrap failed:', err);
      process.exit(1);
    });
}
