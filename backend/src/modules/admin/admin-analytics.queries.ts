import { and, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { db } from '../../db';
import { usageEvents, users } from '../../db/schema';

/** Distinct active user count in a time window, optionally scoped to a role. */
export async function countActiveUsersInRange(
  since: Date,
  until: Date,
  role?: string,
): Promise<number> {
  const conds = [gte(usageEvents.createdAt, since), lte(usageEvents.createdAt, until)];
  if (role) conds.push(eq(usageEvents.role, role));
  const [row] = await db
    .select({ cnt: sql<number>`count(distinct ${usageEvents.userId})::int` })
    .from(usageEvents)
    .where(and(...conds));
  return row?.cnt ?? 0;
}

/** All recorded landing page visits within a date range. */
export function findLandingVisitsInRange(since: Date, until: Date) {
  return db
    .select({ metadata: usageEvents.metadata })
    .from(usageEvents)
    .where(
      and(
        eq(usageEvents.event, 'landing.visit'),
        gte(usageEvents.createdAt, since),
        lte(usageEvents.createdAt, until),
      ),
    );
}

/** Non-deleted users created in a date range with their signup UTM/landing attribution fields. */
export function findSignupAttributionsInRange(since: Date, until: Date) {
  return db
    .select({
      role: users.role,
      signupSource: users.signupSource,
      signupMedium: users.signupMedium,
      signupCampaign: users.signupCampaign,
      signupLandingPage: users.signupLandingPage,
    })
    .from(users)
    .where(
      and(
        isNull(users.deletedAt),
        gte(users.createdAt, since),
        lte(users.createdAt, until),
      ),
    );
}
