import { Injectable } from '@nestjs/common';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { db } from '../../db';
import { teacherSubscriptions, users } from '../../db/schema';
import type { Country, Currency } from '../../../shared/api';

/** Computes teacher plan usage metrics and reads subscription/account state. */
@Injectable()
export class TeacherUsageService {
  /**
   * Returns distinct non-deleted student IDs enrolled in active groups or joined this calendar month.
   */
  async getActiveStudentIds(teacherId: string): Promise<Set<string>> {
    const result = await db.execute<{ student_id: string }>(sql`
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

  /**
   * Distinct non-deleted students enrolled in teacher's active groups unioned with
   * distinct students who joined any group of the teacher during the current calendar month.
   */
  async calculateActiveStudentCount(teacherId: string): Promise<number> {
    const activeIds = await this.getActiveStudentIds(teacherId);
    return activeIds.size;
  }

  /**
   * Sum of lesson attachment and homework file_size_bytes across all non-deleted courses owned by teacher.
   */
  async calculateUsedStorageBytes(teacherId: string): Promise<number> {
    const result = await db.execute<{ used_bytes: string | number }>(sql`
      SELECT (
        coalesce((
          SELECT sum(la.file_size_bytes)
          FROM lesson_attachments la
          JOIN lessons l ON l.id = la.lesson_id
          JOIN modules m ON m.id = l.module_id
          JOIN courses c ON c.id = m.course_id
          WHERE c.teacher_id = ${teacherId}
            AND c.deleted_at IS NULL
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

  /**
   * Count of active non-deleted groups owned by teacher.
   */
  async calculateActiveGroupCount(teacherId: string): Promise<number> {
    const result = await db.execute<{ count: number }>(sql`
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

  async hasPaidSubscription(teacherId: string, txOrDb: any = db): Promise<boolean> {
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

  async getActiveSubscription(teacherId: string, txOrDb: any = db) {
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

  async getTeacherCountryCurrency(
    teacherId: string,
    txOrDb: any = db,
  ): Promise<{ country: Country; currency: Currency; referralCode: string | null }> {
    const [teacherUser] = await txOrDb
      .select({ country: users.country, referralCode: users.referralCode })
      .from(users)
      .where(eq(users.id, teacherId));
    const country: Country = (teacherUser?.country as Country) ?? 'OM';
    const currency: Currency = country === 'EG' ? 'EGP' : 'OMR';
    return { country, currency, referralCode: teacherUser?.referralCode ?? null };
  }
}
