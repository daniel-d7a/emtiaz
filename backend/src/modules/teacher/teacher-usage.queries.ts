import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { db } from '../../db';
import { teacherSubscriptions, users } from '../../db/schema';

type DbLike = Pick<typeof db, 'select' | 'execute'>;

/** Distinct non-deleted student IDs enrolled in a teacher's active groups or joined this month. */
export async function findActiveTeacherStudentIds(
  teacherId: string,
  txOrDb: DbLike = db,
): Promise<Set<string>> {
  const result = await txOrDb.execute<{ student_id: string }>(sql`
    SELECT DISTINCT s.student_id
    FROM (
      SELECT gs.student_id
      FROM group_students gs
      JOIN groups g ON g.id = gs.group_id
      JOIN courses c ON c.id = g.course_id
      JOIN "user" u ON u.id = gs.student_id
      WHERE c.teacher_id = ${teacherId}
        AND c.deleted_at IS NULL
        AND g.deleted_at IS NULL
        AND g.is_active = true
        AND u.deleted_at IS NULL

      UNION

      SELECT gs.student_id
      FROM group_students gs
      JOIN groups g ON g.id = gs.group_id
      JOIN courses c ON c.id = g.course_id
      JOIN "user" u ON u.id = gs.student_id
      WHERE c.teacher_id = ${teacherId}
        AND c.deleted_at IS NULL
        AND gs.joined_at >= date_trunc('month', now())
        AND u.deleted_at IS NULL
    ) s
  `);
  return new Set(result.rows.map((r) => r.student_id));
}

/** Total attachment + homework storage bytes across a teacher's non-deleted courses. */
export async function sumTeacherStorageBytes(
  teacherId: string,
  txOrDb: DbLike = db,
): Promise<number> {
  const result = await txOrDb.execute<{ used_bytes: string | number }>(sql`
    SELECT (
      coalesce((
        SELECT sum(la.file_size_bytes)
        FROM lesson_attachments la
        JOIN lessons l ON l.id = la.lesson_id
        JOIN modules m ON m.id = l.module_id
        JOIN courses c ON c.id = m.course_id
        WHERE c.teacher_id = ${teacherId}
          AND c.deleted_at IS NULL
          AND la.provider = 'R2'
      ), 0)
      +
      coalesce((
        SELECT sum(h.file_size_bytes)
        FROM homework h
        JOIN lessons l ON l.id = h.lesson_id
        JOIN modules m ON m.id = l.module_id
        JOIN courses c ON c.id = m.course_id
        WHERE c.teacher_id = ${teacherId}
          AND c.deleted_at IS NULL
      ), 0)
    )::bigint AS used_bytes
  `);
  return Number(result.rows[0]?.used_bytes ?? 0);
}

/** Count of active, non-deleted groups across a teacher's courses. */
export async function countTeacherActiveGroups(
  teacherId: string,
  txOrDb: DbLike = db,
): Promise<number> {
  const result = await txOrDb.execute<{ count: number }>(sql`
    SELECT count(g.id)::int AS count
    FROM groups g
    JOIN courses c ON c.id = g.course_id
    WHERE c.teacher_id = ${teacherId}
      AND c.deleted_at IS NULL
      AND g.deleted_at IS NULL
      AND g.is_active = true
  `);
  return Number(result.rows[0]?.count ?? 0);
}

/** Count of automated Google Meet sessions created by a teacher in the current UTC calendar month (deletion-proof via usage_events). */
export async function countTeacherMonthlyGoogleMeetSessions(
  teacherId: string,
  txOrDb: DbLike = db,
): Promise<number> {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const nextMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const result = await txOrDb.execute<{ count: number }>(sql`
    SELECT COUNT(DISTINCT session_id)::int AS count
    FROM (
      SELECT id::text AS session_id
      FROM live_sessions
      WHERE teacher_id = ${teacherId}
        AND source = 'google_calendar'
        AND created_at >= ${monthStart}
        AND created_at < ${nextMonthStart}

      UNION

      SELECT entity_id AS session_id
      FROM usage_events
      WHERE user_id = ${teacherId}
        AND event = 'teacher.google_meet_session.created'
        AND entity_id IS NOT NULL
        AND created_at >= ${monthStart}
        AND created_at < ${nextMonthStart}
    ) s
  `);
  return Number(result.rows[0]?.count ?? 0);
}

/** Returns true if the teacher has ever held an ADMIN_PAID subscription. */
export async function hasTeacherPaidSubscription(
  teacherId: string,
  txOrDb: Pick<typeof db, 'select'> = db,
): Promise<boolean> {
  const [paidSub] = await txOrDb
    .select({ id: teacherSubscriptions.id })
    .from(teacherSubscriptions)
    .where(
      and(
        eq(teacherSubscriptions.teacherId, teacherId),
        eq(teacherSubscriptions.source, 'ADMIN_PAID'),
      ),
    )
    .limit(1);
  return Boolean(paidSub);
}

/** Latest unexpired subscription for a teacher, preferring longest expiry then highest tier. */
export async function findActiveTeacherSubscription(
  teacherId: string,
  txOrDb: Pick<typeof db, 'select'> = db,
) {
  const [activeSub] = await txOrDb
    .select()
    .from(teacherSubscriptions)
    .where(
      and(
        eq(teacherSubscriptions.teacherId, teacherId),
        gt(teacherSubscriptions.endsAt, sql`now()`),
      ),
    )
    .orderBy(desc(teacherSubscriptions.endsAt), desc(teacherSubscriptions.tierRank))
    .limit(1);
  return activeSub ?? null;
}

/** Reads a teacher's country and referral code for currency & entitlement resolution. */
export async function findTeacherCountryAndReferral(
  teacherId: string,
  txOrDb: Pick<typeof db, 'select'> = db,
) {
  const [row] = await txOrDb
    .select({ country: users.country, referralCode: users.referralCode })
    .from(users)
    .where(eq(users.id, teacherId))
    .limit(1);
  return row ?? null;
}
