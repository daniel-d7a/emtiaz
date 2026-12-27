import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Response } from 'express';
import { and, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { db } from '../../db';
import { parsePagination, setPaginationHeaders } from '../../lib/pagination';
import {
  courses,
  groupStudents,
  groups,
  parentStudents,
  teacherFollowups,
  teacherReferrals,
  usageEvents,
  users,
} from '../../db/schema';
import type {
  AdminAnalyticsActivityPointDto,
  AdminAnalyticsFunnelDto,
  AdminAnalyticsOverviewDto,
  AdminAnalyticsQueryParams,
  AdminLandingAnalyticsDto,
  AdminTeacherUsageRowDto,
  TeacherFollowupStatus,
  TeacherRiskFlag,
  UpdateTeacherFollowupDto,
} from '../../../shared/api';

import {
  countActiveUsersInRange,
  findLandingVisitsInRange,
  findSignupAttributionsInRange,
} from './admin-analytics.queries';
function clampDays(raw?: number): number {
  if (!raw || Number.isNaN(raw)) return 30;
  return Math.max(1, Math.min(365, Math.floor(raw)));
}

function parseIsoDate(value: string, endOfDayIfDateOnly: boolean): Date {
  const trimmed = value.trim();
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}${endOfDayIfDateOnly ? 'T23:59:59.999Z' : 'T00:00:00.000Z'}`
    : trimmed;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) {
    throw new BadRequestException(`Invalid date parameter: ${value}`);
  }
  return d;
}

function resolveRange(raw?: number | AdminAnalyticsQueryParams): {
  days: number;
  since: Date;
  until: Date;
} {
  const params: AdminAnalyticsQueryParams =
    typeof raw === 'number' || raw === undefined ? { days: raw } : raw;
  const fallbackDays = clampDays(params.days);

  let until: Date;
  let since: Date;

  if (params.from && params.to) {
    since = parseIsoDate(params.from, false);
    until = parseIsoDate(params.to, true);
  } else if (params.from) {
    since = parseIsoDate(params.from, false);
    until = new Date();
  } else if (params.to) {
    until = parseIsoDate(params.to, true);
    since = new Date(until.getTime() - fallbackDays * 86_400_000);
  } else {
    until = new Date();
    since = new Date(until.getTime() - fallbackDays * 86_400_000);
  }

  if (since.getTime() > until.getTime()) {
    throw new BadRequestException('Invalid date range: from must be before or equal to to');
  }

  const days = Math.max(
    1,
    Math.min(365, Math.ceil((until.getTime() - since.getTime()) / 86_400_000)),
  );
  return { days, since, until };
}

function sanitizeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

@Injectable()
export class AdminAnalyticsService {
  private activeUserCountBetween(since: Date, until: Date, role?: string): Promise<number> {
    return countActiveUsersInRange(since, until, role);
  }

  async overview(raw?: number | AdminAnalyticsQueryParams): Promise<AdminAnalyticsOverviewDto> {
    const { days, since, until } = resolveRange(raw);
    const d1 = new Date(until.getTime() - 1 * 86_400_000);
    const d7 = new Date(until.getTime() - 7 * 86_400_000);
    const d14 = new Date(until.getTime() - 14 * 86_400_000);
    const d30 = new Date(until.getTime() - 30 * 86_400_000);

    const [dau, wau, mau, activeTeachers, activeStudents, activeParents] = await Promise.all([
      this.activeUserCountBetween(d1, until),
      this.activeUserCountBetween(d7, until),
      this.activeUserCountBetween(d30, until),
      this.activeUserCountBetween(since, until, 'TEACHER'),
      this.activeUserCountBetween(since, until, 'STUDENT'),
      this.activeUserCountBetween(since, until, 'PARENT'),
    ]);

    const [signupRow] = await db
      .select({
        total: sql<number>`count(*)::int`,
        teachers: sql<number>`count(*) filter (where ${users.role} = 'TEACHER')::int`,
      })
      .from(users)
      .where(and(isNull(users.deletedAt), gte(users.createdAt, since), lte(users.createdAt, until)));

    const newSignups = signupRow?.total ?? 0;
    const newTeachers = signupRow?.teachers ?? 0;

    // Activation: teachers signed up in window who created a course + group + got >=1 student within 7d of signup
    const activationRes = await db.execute<{ cnt: number }>(sql`
      SELECT count(distinct u.id)::int AS cnt
      FROM "user" u
      WHERE u.role = 'TEACHER'
        AND u.deleted_at IS NULL
        AND u.created_at >= ${since}
        AND u.created_at <= ${until}
        AND EXISTS (
          SELECT 1 FROM courses c
          WHERE c.teacher_id = u.id AND c.deleted_at IS NULL
            AND c.created_at <= u.created_at + interval '7 days'
        )
        AND EXISTS (
          SELECT 1 FROM groups g
          JOIN courses c ON c.id = g.course_id
          WHERE c.teacher_id = u.id AND c.deleted_at IS NULL AND g.deleted_at IS NULL
            AND g.created_at <= u.created_at + interval '7 days'
        )
        AND EXISTS (
          SELECT 1 FROM group_students gs
          JOIN groups g ON g.id = gs.group_id
          JOIN courses c ON c.id = g.course_id
          JOIN "user" stu ON stu.id = gs.student_id
          WHERE c.teacher_id = u.id AND c.deleted_at IS NULL AND g.deleted_at IS NULL AND stu.deleted_at IS NULL
            AND gs.joined_at <= u.created_at + interval '7 days'
        )
    `);
    const activatedTeachers = Number((activationRes.rows?.[0] as { cnt?: number } | undefined)?.cnt ?? 0);
    const activationRate = newTeachers > 0 ? Math.round((activatedTeachers / newTeachers) * 100) : 0;

    // Average students per active teacher & parent adoption (filtering soft-deleted users)
    const [teacherCountRow] = await db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(users)
      .where(and(eq(users.role, 'TEACHER'), isNull(users.deletedAt)));
    const totalTeachers = teacherCountRow?.cnt ?? 0;

    const [enrolledPairs] = await db
      .select({ cnt: sql<number>`count(distinct (${courses.teacherId}, ${groupStudents.studentId}))::int` })
      .from(groupStudents)
      .innerJoin(groups, eq(groupStudents.groupId, groups.id))
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .innerJoin(users, eq(groupStudents.studentId, users.id))
      .where(and(isNull(courses.deletedAt), isNull(groups.deletedAt), isNull(users.deletedAt)));
    const avgStudentsPerTeacher =
      totalTeachers > 0 ? Math.round(((enrolledPairs?.cnt ?? 0) / totalTeachers) * 10) / 10 : 0;

    const [studentCountRow] = await db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(users)
      .where(and(eq(users.role, 'STUDENT'), isNull(users.deletedAt)));
    const totalStudents = studentCountRow?.cnt ?? 0;

    const [linkedStudentsRow] = await db
      .select({ cnt: sql<number>`count(distinct ${parentStudents.studentId})::int` })
      .from(parentStudents)
      .innerJoin(users, eq(parentStudents.studentId, users.id))
      .where(
        and(
          isNull(parentStudents.deletedAt),
          isNull(users.deletedAt),
          sql`EXISTS (SELECT 1 FROM "user" p WHERE p.id = ${parentStudents.parentId} AND p.deleted_at IS NULL)`,
        ),
      );
    const parentAdoptionRate =
      totalStudents > 0 ? Math.round(((linkedStudentsRow?.cnt ?? 0) / totalStudents) * 100) : 0;

    const [refRow] = await db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(teacherReferrals)
      .where(and(gte(teacherReferrals.createdAt, since), lte(teacherReferrals.createdAt, until)));
    const referralCount = refRow?.cnt ?? 0;
    const referralRate =
      totalTeachers > 0 ? Math.round((referralCount / totalTeachers) * 1000) / 10 : 0;

    const timeToFirstRes = await db.execute<{ avg_days: number | null }>(sql`
      SELECT ROUND(AVG(GREATEST(0, EXTRACT(EPOCH FROM (first_gs - created_at)) / 86400.0))::numeric, 1)::float AS avg_days
      FROM (
        SELECT u.id, u.created_at, MIN(gs.joined_at) AS first_gs
        FROM "user" u
        JOIN courses c ON c.teacher_id = u.id AND c.deleted_at IS NULL
        JOIN groups g ON g.course_id = c.id AND g.deleted_at IS NULL
        JOIN group_students gs ON gs.group_id = g.id
        JOIN "user" stu ON stu.id = gs.student_id AND stu.deleted_at IS NULL
        WHERE u.role = 'TEACHER'
          AND u.deleted_at IS NULL
          AND u.created_at >= ${since}
          AND u.created_at <= ${until}
        GROUP BY u.id, u.created_at
      ) sub
    `);
    const rawTimeToFirst = (timeToFirstRes.rows?.[0] as { avg_days?: number | null } | undefined)?.avg_days;
    const timeToFirstStudentDays =
      rawTimeToFirst === null || rawTimeToFirst === undefined ? null : Number(rawTimeToFirst);

    const atRiskGroupsRes = await db.execute<{ cnt: number }>(sql`
      SELECT count(distinct g.id)::int AS cnt
      FROM groups g
      JOIN courses c ON c.id = g.course_id
      JOIN "user" u ON u.id = c.teacher_id
      WHERE g.deleted_at IS NULL
        AND g.is_active = true
        AND c.deleted_at IS NULL
        AND u.deleted_at IS NULL
        AND u.role = 'TEACHER'
        AND (
          NOT EXISTS (
            SELECT 1 FROM group_students gs
            JOIN "user" stu ON stu.id = gs.student_id
            WHERE gs.group_id = g.id AND stu.deleted_at IS NULL
          )
          OR (
            NOT EXISTS (SELECT 1 FROM usage_events ue WHERE ue.user_id = u.id AND ue.created_at >= ${d14})
            AND NOT EXISTS (SELECT 1 FROM "session" s WHERE s.user_id = u.id AND s.created_at >= ${d14})
          )
        )
    `);
    const atRiskGroups = Number((atRiskGroupsRes.rows?.[0] as { cnt?: number } | undefined)?.cnt ?? 0);

    const churnRes = await db.execute<{ cnt: number }>(sql`
      SELECT count(*)::int AS cnt
      FROM "user" u
      WHERE u.role = 'TEACHER'
        AND u.deleted_at IS NULL
        AND u.created_at < ${d30}
        AND NOT EXISTS (
          SELECT 1 FROM usage_events ue
          WHERE ue.user_id = u.id AND ue.created_at >= ${d30}
        )
        AND NOT EXISTS (
          SELECT 1 FROM "session" s
          WHERE s.user_id = u.id AND s.created_at >= ${d30}
        )
    `);
    const churnedTeachers = Number((churnRes.rows?.[0] as { cnt?: number } | undefined)?.cnt ?? 0);

    return {
      days,
      from: since.toISOString(),
      to: until.toISOString(),
      dau,
      wau,
      mau,
      activeTeachers,
      activeStudents,
      activeParents,
      newSignups,
      newTeachers,
      activatedTeachers,
      activationRate,
      avgStudentsPerTeacher,
      parentAdoptionRate,
      referralCount,
      referralRate,
      churnedTeachers,
      timeToFirstStudentDays,
      atRiskGroups,
    };
  }

  async funnels(raw?: number | AdminAnalyticsQueryParams): Promise<AdminAnalyticsFunnelDto> {
    const { days, since, until } = resolveRange(raw);
    const res = await db.execute<Record<string, unknown>>(sql`
      SELECT
        count(*)::int AS signed_up,
        count(*) filter (where u.onboarding_completed_at is not null)::int AS onboarded,
        count(*) filter (where EXISTS (
          SELECT 1 FROM courses c WHERE c.teacher_id = u.id AND c.deleted_at IS NULL
        ))::int AS created_course,
        count(*) filter (where EXISTS (
          SELECT 1 FROM groups g JOIN courses c ON c.id = g.course_id
          WHERE c.teacher_id = u.id AND c.deleted_at IS NULL AND g.deleted_at IS NULL
        ))::int AS created_group,
        count(*) filter (where EXISTS (
          SELECT 1 FROM group_students gs
          JOIN groups g ON g.id = gs.group_id
          JOIN courses c ON c.id = g.course_id
          JOIN "user" stu ON stu.id = gs.student_id
          WHERE c.teacher_id = u.id AND c.deleted_at IS NULL AND g.deleted_at IS NULL AND stu.deleted_at IS NULL
        ))::int AS got_first_student
      FROM "user" u
      WHERE u.role = 'TEACHER'
        AND u.deleted_at IS NULL
        AND u.created_at >= ${since}
        AND u.created_at <= ${until}
    `);
    const r = (res.rows?.[0] ?? {}) as Record<string, unknown>;
    return {
      days,
      from: since.toISOString(),
      to: until.toISOString(),
      signedUp: Number(r.signed_up ?? 0),
      onboarded: Number(r.onboarded ?? 0),
      createdCourse: Number(r.created_course ?? 0),
      createdGroup: Number(r.created_group ?? 0),
      gotFirstStudent: Number(r.got_first_student ?? 0),
    };
  }

  async activity(raw?: number | AdminAnalyticsQueryParams): Promise<AdminAnalyticsActivityPointDto[]> {
    const { since, until } = resolveRange(raw);

    const [eventRes, signupRes] = await Promise.all([
      db.execute<Record<string, unknown>>(sql`
        SELECT
          to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day,
          count(distinct user_id) filter (where role = 'TEACHER')::int AS active_teachers,
          count(distinct user_id) filter (where role = 'STUDENT')::int AS active_students,
          count(distinct user_id) filter (where role = 'PARENT')::int AS active_parents,
          count(*)::int AS events_count
        FROM usage_events
        WHERE created_at >= ${since} AND created_at <= ${until}
        GROUP BY 1
        ORDER BY 1 ASC
      `),
      db.execute<Record<string, unknown>>(sql`
        SELECT
          to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day,
          count(*)::int AS new_signups
        FROM "user"
        WHERE deleted_at IS NULL AND created_at >= ${since} AND created_at <= ${until}
        GROUP BY 1
        ORDER BY 1 ASC
      `),
    ]);

    const map = new Map<string, AdminAnalyticsActivityPointDto>();
    const startDayMs = Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), since.getUTCDate());
    const endDayMs = Date.UTC(until.getUTCFullYear(), until.getUTCMonth(), until.getUTCDate());
    const maxEndMs = Math.min(endDayMs, startDayMs + 365 * 86_400_000);
    for (let t = startDayMs; t <= maxEndMs; t += 86_400_000) {
      const d = new Date(t).toISOString().slice(0, 10);
      map.set(d, {
        date: d,
        activeTeachers: 0,
        activeStudents: 0,
        activeParents: 0,
        newSignups: 0,
        eventsCount: 0,
      });
    }

    for (const row of eventRes.rows as Array<Record<string, unknown>>) {
      const d = String(row.day);
      const entry = map.get(d);
      if (entry) {
        entry.activeTeachers = Number(row.active_teachers ?? 0);
        entry.activeStudents = Number(row.active_students ?? 0);
        entry.activeParents = Number(row.active_parents ?? 0);
        entry.eventsCount = Number(row.events_count ?? 0);
      }
    }

    for (const row of signupRes.rows as Array<Record<string, unknown>>) {
      const d = String(row.day);
      const entry = map.get(d);
      if (entry) {
        entry.newSignups = Number(row.new_signups ?? 0);
      }
    }

    return Array.from(map.values());
  }

  async teachers(
    params?: {
      filter?: string;
      search?: string;
      days?: number;
      from?: string;
      to?: string;
      page?: string | number;
      limit?: string | number;
    },
    httpRes?: Response,
    opts: { unbounded?: boolean } = {},
  ): Promise<AdminTeacherUsageRowDto[]> {
    const search = params?.search?.trim().toLowerCase() ?? '';
    const filter = params?.filter ?? 'all';
    const hasDateFilter = Boolean(
      params?.from || params?.to || (params?.days !== undefined && !Number.isNaN(params.days)),
    );
    const range = hasDateFilter ? resolveRange(params) : null;
    const dateCond = range
      ? sql`AND u.created_at >= ${range.since} AND u.created_at <= ${range.until}`
      : sql``;

    const res = await db.execute<Record<string, unknown>>(sql`
      SELECT
        u.id,
        u.name,
        u.phone_number,
        u.email,
        u.created_at,
        u.onboarding_completed_at,
        GREATEST(
          (SELECT max(ue.created_at) FROM usage_events ue WHERE ue.user_id = u.id),
          (SELECT max(s.created_at) FROM "session" s WHERE s.user_id = u.id)
        ) AS last_active_at,
        (SELECT count(*)::int FROM courses c WHERE c.teacher_id = u.id AND c.deleted_at IS NULL) AS courses_count,
        (
          SELECT count(*)::int FROM groups g
          JOIN courses c ON c.id = g.course_id
          WHERE c.teacher_id = u.id AND c.deleted_at IS NULL AND g.deleted_at IS NULL
        ) AS groups_count,
        (
          SELECT count(distinct gs.student_id)::int FROM group_students gs
          JOIN groups g ON g.id = gs.group_id
          JOIN courses c ON c.id = g.course_id
          JOIN "user" stu ON stu.id = gs.student_id
          WHERE c.teacher_id = u.id AND c.deleted_at IS NULL AND g.deleted_at IS NULL AND stu.deleted_at IS NULL
        ) AS students_count,
        (
          SELECT count(distinct ps.parent_id)::int FROM parent_students ps
          JOIN group_students gs ON gs.student_id = ps.student_id
          JOIN groups g ON g.id = gs.group_id
          JOIN courses c ON c.id = g.course_id
          JOIN "user" stu ON stu.id = ps.student_id
          JOIN "user" par ON par.id = ps.parent_id
          WHERE c.teacher_id = u.id AND c.deleted_at IS NULL AND g.deleted_at IS NULL AND ps.deleted_at IS NULL
            AND stu.deleted_at IS NULL AND par.deleted_at IS NULL
        ) AS parents_count,
        tf.status AS followup_status,
        tf.note AS followup_note,
        tf.updated_at AS followup_updated_at
      FROM "user" u
      LEFT JOIN teacher_followups tf ON tf.teacher_id = u.id
      WHERE u.role = 'TEACHER' AND u.deleted_at IS NULL ${dateCond}
      ORDER BY u.created_at DESC
    `);

    const now = Date.now();
    const d7 = 7 * 86_400_000;
    const d14 = 14 * 86_400_000;
    const d30 = 30 * 86_400_000;

    const rows: AdminTeacherUsageRowDto[] = [];
    for (const r of res.rows as Array<Record<string, unknown>>) {
      const name = String(r.name ?? '');
      const phoneNumber = r.phone_number ? String(r.phone_number) : null;
      const email = String(r.email ?? '');
      if (
        search &&
        !name.toLowerCase().includes(search) &&
        !(phoneNumber ?? '').toLowerCase().includes(search) &&
        !email.toLowerCase().includes(search)
      ) {
        continue;
      }

      const createdAt = new Date(String(r.created_at)).toISOString();
      const lastActiveAt = r.last_active_at ? new Date(String(r.last_active_at)).toISOString() : null;
      const lastRefMs = lastActiveAt ? new Date(lastActiveAt).getTime() : new Date(createdAt).getTime();
      const idleMs = now - lastRefMs;

      const studentsCount = Number(r.students_count ?? 0);
      const onboardingCompleted = Boolean(r.onboarding_completed_at);

      const riskFlags: TeacherRiskFlag[] = [];
      if (idleMs >= d30) riskFlags.push('INACTIVE_30D');
      else if (idleMs >= d14) riskFlags.push('INACTIVE_14D');
      else if (idleMs >= d7) riskFlags.push('INACTIVE_7D');
      if (studentsCount === 0) riskFlags.push('NO_STUDENTS');
      if (!onboardingCompleted) riskFlags.push('ONBOARDING_INCOMPLETE');

      if (filter === 'inactive7' && idleMs < d7) continue;
      if (filter === 'inactive14' && idleMs < d14) continue;
      if (filter === 'inactive30' && idleMs < d30) continue;
      if (filter === 'no_students' && studentsCount > 0) continue;
      if (filter === 'onboarding_incomplete' && onboardingCompleted) continue;

      rows.push({
        id: String(r.id),
        name,
        phoneNumber,
        email,
        createdAt,
        lastActiveAt,
        coursesCount: Number(r.courses_count ?? 0),
        groupsCount: Number(r.groups_count ?? 0),
        studentsCount,
        parentsCount: Number(r.parents_count ?? 0),
        onboardingCompleted,
        riskFlags,
        followupStatus: (r.followup_status as TeacherFollowupStatus) ?? 'NONE',
        followupNote: r.followup_note ? String(r.followup_note) : null,
        followupUpdatedAt: r.followup_updated_at ? new Date(String(r.followup_updated_at)).toISOString() : null,
      });
    }

    if (opts.unbounded) {
      return rows;
    }

    const { page, limit, offset } = parsePagination({
      page: params?.page,
      limit: params?.limit,
    });
    setPaginationHeaders(httpRes, { total: rows.length, page, limit });
    return rows.slice(offset, offset + limit);
  }

  async teachersCsv(params?: {
    filter?: string;
    search?: string;
    days?: number;
    from?: string;
    to?: string;
  }): Promise<string> {
    const rows = await this.teachers(params, undefined, { unbounded: true });
    const header = [
      'id',
      'name',
      'phoneNumber',
      'email',
      'createdAt',
      'lastActiveAt',
      'coursesCount',
      'groupsCount',
      'studentsCount',
      'parentsCount',
      'onboardingCompleted',
      'riskFlags',
      'followupStatus',
      'followupNote',
    ].join(',');
    const lines = rows.map((r) =>
      [
        r.id,
        r.name,
        r.phoneNumber ?? '',
        r.email,
        r.createdAt,
        r.lastActiveAt ?? '',
        r.coursesCount,
        r.groupsCount,
        r.studentsCount,
        r.parentsCount,
        r.onboardingCompleted ? 'true' : 'false',
        r.riskFlags.join('|'),
        r.followupStatus,
        r.followupNote ?? '',
      ]
        .map(sanitizeCsvCell)
        .join(','),
    );
    return '\uFEFF' + [header, ...lines].join('\n');
  }

  async updateFollowup(teacherId: string, adminId: string, dto: UpdateTeacherFollowupDto) {
    const [teacher] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, teacherId), eq(users.role, 'TEACHER'), isNull(users.deletedAt)))
      .limit(1);
    if (!teacher) throw new NotFoundException('Teacher not found');

    const now = new Date();
    const [saved] = await db
      .insert(teacherFollowups)
      .values({
        teacherId,
        status: dto.status,
        note: dto.note?.trim() || null,
        updatedBy: adminId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: teacherFollowups.teacherId,
        set: {
          status: dto.status,
          note: dto.note?.trim() || null,
          updatedBy: adminId,
          updatedAt: now,
        },
      })
      .returning();

    return {
      teacherId: saved.teacherId,
      status: saved.status as TeacherFollowupStatus,
      note: saved.note,
      updatedAt: saved.updatedAt.toISOString(),
    };
  }

  async landingAttribution(
    raw?: number | AdminAnalyticsQueryParams,
  ): Promise<AdminLandingAnalyticsDto> {
    const { days, since, until } = resolveRange(raw);

    const [visitRows, signupRows] = await Promise.all([
      findLandingVisitsInRange(since, until),
      findSignupAttributionsInRange(since, until),
    ]);

    const sourceMap = new Map<
      string,
      {
        source: string;
        medium: string | null;
        campaign: string | null;
        visits: number;
        signups: number;
        teacherSignups: number;
      }
    >();
    const pageMap = new Map<string, { path: string; visits: number; signups: number }>();

    const keyFor = (source: string, medium: string | null, campaign: string | null) =>
      `${source}::${medium ?? ''}::${campaign ?? ''}`;

    for (const v of visitRows) {
      const meta = (v.metadata ?? {}) as Record<string, unknown>;
      const source = typeof meta.utmSource === 'string' && meta.utmSource ? meta.utmSource : 'direct';
      const medium = typeof meta.utmMedium === 'string' && meta.utmMedium ? meta.utmMedium : null;
      const campaign = typeof meta.utmCampaign === 'string' && meta.utmCampaign ? meta.utmCampaign : null;
      const path = typeof meta.path === 'string' && meta.path ? meta.path : '/';

      const sk = keyFor(source, medium, campaign);
      const sEntry = sourceMap.get(sk) ?? { source, medium, campaign, visits: 0, signups: 0, teacherSignups: 0 };
      sEntry.visits += 1;
      sourceMap.set(sk, sEntry);

      const pEntry = pageMap.get(path) ?? { path, visits: 0, signups: 0 };
      pEntry.visits += 1;
      pageMap.set(path, pEntry);
    }

    let attributedSignups = 0;
    let attributedTeacherSignups = 0;

    for (const u of signupRows) {
      const hasAttr = Boolean(u.signupSource || u.signupMedium || u.signupCampaign || u.signupLandingPage);
      if (!hasAttr) continue;
      attributedSignups += 1;
      if (u.role === 'TEACHER') attributedTeacherSignups += 1;

      const source = u.signupSource || 'direct';
      const medium = u.signupMedium || null;
      const campaign = u.signupCampaign || null;
      const sk = keyFor(source, medium, campaign);
      const sEntry = sourceMap.get(sk) ?? { source, medium, campaign, visits: 0, signups: 0, teacherSignups: 0 };
      sEntry.signups += 1;
      if (u.role === 'TEACHER') sEntry.teacherSignups += 1;
      sourceMap.set(sk, sEntry);

      if (u.signupLandingPage) {
        const pEntry = pageMap.get(u.signupLandingPage) ?? {
          path: u.signupLandingPage,
          visits: 0,
          signups: 0,
        };
        pEntry.signups += 1;
        pageMap.set(u.signupLandingPage, pEntry);
      }
    }

    const totalVisits = visitRows.length;
    const bySource = [...sourceMap.values()]
      .sort((a, b) => b.signups - a.signups || b.visits - a.visits)
      .slice(0, 30)
      .map((row) => ({
        ...row,
        conversionRate:
          row.visits > 0 ? Math.round((row.signups / row.visits) * 1000) / 10 : 0,
      }));

    const byPage = [...pageMap.values()]
      .sort((a, b) => b.visits - a.visits || b.signups - a.signups)
      .slice(0, 30);

    return {
      days,
      totalVisits,
      attributedSignups,
      attributedTeacherSignups,
      conversionRate:
        totalVisits > 0 ? Math.round((attributedSignups / totalVisits) * 1000) / 10 : 0,
      bySource,
      byPage,
    };
  }
}
