import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { and, asc, count, eq, gte, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db';
import {
  courses,
  groupStudents,
  groups,
  lessonAttendance,
  lessons,
  liveSessionJoins,
  liveSessions,
  modules,
  users,
} from '../../db/schema';
import { CreateLiveSessionDto, UpdateLiveSessionDto } from '../../lib/schemas';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationDispatcherService } from '../notifications/notification-dispatcher.service';
import type {
  JoinLiveSessionResponse,
  LiveSessionDto,
  LiveSessionJoinDto,
  LiveSessionJoinsResponse,
  LiveSessionSource,
  StudentLiveSessionDto,
} from '../../../shared/api';

const ATTENDANCE_WINDOW_BEFORE_MS = 15 * 60 * 1000;
const ATTENDANCE_WINDOW_AFTER_MS = 30 * 60 * 1000;

/**
 * Pure UTC epoch comparison for auto-attendance window:
 * `[startsAt - 15 minutes, endsAt + 30 minutes]`.
 */
export function isWithinAttendanceWindow(
  now: Date,
  startsAt: Date,
  endsAt: Date,
): boolean {
  const nowMs = now.getTime();
  return (
    nowMs >= startsAt.getTime() - ATTENDANCE_WINDOW_BEFORE_MS &&
    nowMs <= endsAt.getTime() + ATTENDANCE_WINDOW_AFTER_MS
  );
}

@Injectable()
export class LiveSessionsService {
  constructor(
    private readonly notifications: NotificationsService,
    @Optional() private readonly dispatcher?: NotificationDispatcherService,
  ) {}

  private serializeSession(
    row: typeof liveSessions.$inferSelect,
    joinCount: number,
    extra?: {
      lessonTitle?: string | null;
      groupName?: string;
      courseId?: string;
      courseTitle?: string;
      teacherName?: string;
    },
  ): LiveSessionDto {
    return {
      id: row.id,
      groupId: row.groupId,
      teacherId: row.teacherId,
      lessonId: row.lessonId,
      ...(extra?.lessonTitle !== undefined ? { lessonTitle: extra.lessonTitle } : {}),
      ...(extra?.groupName !== undefined ? { groupName: extra.groupName } : {}),
      ...(extra?.courseId !== undefined ? { courseId: extra.courseId } : {}),
      ...(extra?.courseTitle !== undefined ? { courseTitle: extra.courseTitle } : {}),
      ...(extra?.teacherName !== undefined ? { teacherName: extra.teacherName } : {}),
      title: row.title,
      meetingUrl: row.meetingUrl,
      source: row.source as LiveSessionSource,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      teacherTimezone: row.teacherTimezone,
      autoMarkAttendance: row.autoMarkAttendance,
      joinCount,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private formatSessionStartForNotification(startsAt: Date, timeZone: string): string {
    try {
      return new Intl.DateTimeFormat('ar-OM', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone,
      }).format(startsAt);
    } catch {
      return startsAt.toISOString();
    }
  }

  private async assertTeacherOwnsGroup(teacherId: string, groupId: string) {
    const [row] = await db
      .select({ group: groups, course: courses })
      .from(groups)
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .where(
        and(
          eq(groups.id, groupId),
          isNull(groups.deletedAt),
          isNull(courses.deletedAt),
        ),
      )
      .limit(1);
    if (!row) {
      throw new NotFoundException('Group not found');
    }
    if (row.course.teacherId !== teacherId) {
      throw new ForbiddenException('Not your group');
    }
    return row;
  }

  private async assertTeacherOwnsSession(teacherId: string, sessionId: string) {
    const [row] = await db
      .select({ session: liveSessions, group: groups, course: courses })
      .from(liveSessions)
      .innerJoin(groups, eq(liveSessions.groupId, groups.id))
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .where(
        and(
          eq(liveSessions.id, sessionId),
          isNull(groups.deletedAt),
          isNull(courses.deletedAt),
        ),
      )
      .limit(1);
    if (!row) {
      throw new NotFoundException('Live session not found');
    }
    if (row.course.teacherId !== teacherId || row.session.teacherId !== teacherId) {
      throw new ForbiddenException('Not your live session');
    }
    return row;
  }

  private async assertLessonInCourse(courseId: string, lessonId: string) {
    const [lesson] = await db
      .select({ id: lessons.id, title: lessons.title })
      .from(lessons)
      .innerJoin(modules, eq(lessons.moduleId, modules.id))
      .where(and(eq(lessons.id, lessonId), eq(modules.courseId, courseId)))
      .limit(1);
    if (!lesson) {
      throw new NotFoundException('Lesson not found in course');
    }
    return lesson;
  }

  private async getJoinCounts(sessionIds: string[]): Promise<Map<string, number>> {
    if (!sessionIds.length) return new Map();
    const rows = await db
      .select({
        sessionId: liveSessionJoins.sessionId,
        value: count(),
      })
      .from(liveSessionJoins)
      .innerJoin(users, eq(liveSessionJoins.studentId, users.id))
      .where(
        and(
          inArray(liveSessionJoins.sessionId, sessionIds),
          isNull(users.deletedAt),
        ),
      )
      .groupBy(liveSessionJoins.sessionId);
    return new Map(rows.map((r) => [r.sessionId, Number(r.value)]));
  }

  async listGroupSessions(
    teacherId: string,
    groupId: string,
  ): Promise<LiveSessionDto[]> {
    const { group, course } = await this.assertTeacherOwnsGroup(teacherId, groupId);
    const rows = await db
      .select({
        session: liveSessions,
        lessonTitle: lessons.title,
      })
      .from(liveSessions)
      .leftJoin(lessons, eq(liveSessions.lessonId, lessons.id))
      .where(eq(liveSessions.groupId, groupId))
      .orderBy(asc(liveSessions.startsAt));

    const counts = await this.getJoinCounts(rows.map((r) => r.session.id));
    return rows.map((r) =>
      this.serializeSession(r.session, counts.get(r.session.id) ?? 0, {
        lessonTitle: r.lessonTitle ?? null,
        groupName: group.name,
        courseId: course.id,
        courseTitle: course.title,
      }),
    );
  }

  async createSession(
    teacherId: string,
    groupId: string,
    dto: z.infer<typeof CreateLiveSessionDto>,
  ): Promise<LiveSessionDto> {
    const { group, course } = await this.assertTeacherOwnsGroup(teacherId, groupId);

    let lessonTitle: string | null = null;
    if (dto.lessonId) {
      const lesson = await this.assertLessonInCourse(course.id, dto.lessonId);
      lessonTitle = lesson.title;
    }

    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new BadRequestException('endsAt must be after startsAt');
    }

    const [created] = await db
      .insert(liveSessions)
      .values({
        groupId,
        teacherId,
        lessonId: dto.lessonId ?? null,
        title: dto.title,
        meetingUrl: dto.meetingUrl,
        source: 'manual',
        startsAt,
        endsAt,
        teacherTimezone: dto.teacherTimezone ?? 'Asia/Muscat',
        autoMarkAttendance: dto.autoMarkAttendance ?? true,
      })
      .returning();

    const enrolledStudents = await db
      .select({ id: groupStudents.studentId })
      .from(groupStudents)
      .innerJoin(users, eq(groupStudents.studentId, users.id))
      .where(
        and(
          eq(groupStudents.groupId, groupId),
          isNull(users.deletedAt),
          eq(users.isActive, true),
        ),
      );

    const when = this.formatSessionStartForNotification(
      created.startsAt,
      created.teacherTimezone,
    );
    const message = `تم جدولة حصة مباشرة جديدة «${created.title}» لمجموعة ${group.name} (${when})`;
    if (this.dispatcher) {
      await this.dispatcher.dispatch({
        teacherId,
        groupId,
        eventType: 'LIVE_SESSION_SCHEDULED',
        message,
        recipientUserIds: enrolledStudents.map((s) => s.id),
      });
    } else if (enrolledStudents.length > 0) {
      await Promise.all(
        enrolledStudents.map((s) =>
          this.notifications.sendInApp(s.id, message, 'TEACHER'),
        ),
      );
    }

    return this.serializeSession(created, 0, {
      lessonTitle,
      groupName: group.name,
      courseId: course.id,
      courseTitle: course.title,
    });
  }

  async updateSession(
    teacherId: string,
    sessionId: string,
    dto: z.infer<typeof UpdateLiveSessionDto>,
  ): Promise<LiveSessionDto> {
    const { session, group, course } = await this.assertTeacherOwnsSession(
      teacherId,
      sessionId,
    );

    const nextLessonId =
      dto.lessonId !== undefined ? dto.lessonId : session.lessonId;
    let lessonTitle: string | null = null;
    if (nextLessonId) {
      const lesson = await this.assertLessonInCourse(course.id, nextLessonId);
      lessonTitle = lesson.title;
    }

    const effectiveStartsAt = dto.startsAt
      ? new Date(dto.startsAt)
      : session.startsAt;
    const effectiveEndsAt = dto.endsAt ? new Date(dto.endsAt) : session.endsAt;
    if (effectiveEndsAt.getTime() <= effectiveStartsAt.getTime()) {
      throw new BadRequestException('endsAt must be after startsAt');
    }

    const [updated] = await db
      .update(liveSessions)
      .set({
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.meetingUrl !== undefined ? { meetingUrl: dto.meetingUrl } : {}),
        ...(dto.lessonId !== undefined ? { lessonId: dto.lessonId } : {}),
        ...(dto.startsAt !== undefined ? { startsAt: effectiveStartsAt } : {}),
        ...(dto.endsAt !== undefined ? { endsAt: effectiveEndsAt } : {}),
        ...(dto.teacherTimezone !== undefined
          ? { teacherTimezone: dto.teacherTimezone }
          : {}),
        ...(dto.autoMarkAttendance !== undefined
          ? { autoMarkAttendance: dto.autoMarkAttendance }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(liveSessions.id, sessionId))
      .returning();

    const counts = await this.getJoinCounts([updated.id]);
    return this.serializeSession(updated, counts.get(updated.id) ?? 0, {
      lessonTitle,
      groupName: group.name,
      courseId: course.id,
      courseTitle: course.title,
    });
  }

  async deleteSession(teacherId: string, sessionId: string) {
    await this.assertTeacherOwnsSession(teacherId, sessionId);
    await db.delete(liveSessions).where(eq(liveSessions.id, sessionId));
    return { ok: true };
  }

  async getSessionJoins(
    teacherId: string,
    sessionId: string,
  ): Promise<LiveSessionJoinsResponse> {
    const { session } = await this.assertTeacherOwnsSession(teacherId, sessionId);
    const rows = await db
      .select({
        id: liveSessionJoins.id,
        sessionId: liveSessionJoins.sessionId,
        studentId: liveSessionJoins.studentId,
        studentName: users.name,
        studentPhone: users.phoneNumber,
        joinedAt: liveSessionJoins.joinedAt,
      })
      .from(liveSessionJoins)
      .innerJoin(users, eq(liveSessionJoins.studentId, users.id))
      .where(
        and(
          eq(liveSessionJoins.sessionId, sessionId),
          isNull(users.deletedAt),
        ),
      )
      .orderBy(asc(liveSessionJoins.joinedAt));

    const joins: LiveSessionJoinDto[] = rows.map((r) => ({
      id: r.id,
      sessionId: r.sessionId,
      studentId: r.studentId,
      studentName: r.studentName,
      studentPhone: r.studentPhone,
      joinedAt: r.joinedAt.toISOString(),
    }));

    return {
      sessionId: session.id,
      title: session.title,
      joins,
    };
  }

  async listStudentSessions(
    studentId: string,
    groupId?: string,
  ): Promise<StudentLiveSessionDto[]> {
    const enrolledGroups = await db
      .select({
        groupId: groups.id,
        groupName: groups.name,
        courseId: courses.id,
        courseTitle: courses.title,
        teacherId: users.id,
        teacherName: users.name,
      })
      .from(groupStudents)
      .innerJoin(groups, eq(groupStudents.groupId, groups.id))
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .innerJoin(users, eq(courses.teacherId, users.id))
      .where(
        and(
          eq(groupStudents.studentId, studentId),
          ...(groupId ? [eq(groupStudents.groupId, groupId)] : []),
          isNull(groups.deletedAt),
          isNull(courses.deletedAt),
          isNull(users.deletedAt),
          eq(users.isActive, true),
        ),
      );

    if (groupId && enrolledGroups.length === 0) {
      throw new ForbiddenException('Not enrolled in this group');
    }
    if (enrolledGroups.length === 0) {
      return [];
    }

    const groupIds = enrolledGroups.map((g) => g.groupId);
    const groupInfoMap = new Map(enrolledGroups.map((g) => [g.groupId, g]));
    const now = new Date();

    const rows = await db
      .select({
        session: liveSessions,
        lessonTitle: lessons.title,
      })
      .from(liveSessions)
      .leftJoin(lessons, eq(liveSessions.lessonId, lessons.id))
      .where(
        and(
          inArray(liveSessions.groupId, groupIds),
          gte(liveSessions.endsAt, now),
        ),
      )
      .orderBy(asc(liveSessions.startsAt));

    if (!rows.length) {
      return [];
    }

    const sessionIds = rows.map((r) => r.session.id);
    const joins = await db
      .select({
        sessionId: liveSessionJoins.sessionId,
        joinedAt: liveSessionJoins.joinedAt,
      })
      .from(liveSessionJoins)
      .where(
        and(
          eq(liveSessionJoins.studentId, studentId),
          inArray(liveSessionJoins.sessionId, sessionIds),
        ),
      );
    const joinMap = new Map(joins.map((j) => [j.sessionId, j.joinedAt]));

    return rows.map((r) => {
      const info = groupInfoMap.get(r.session.groupId)!;
      const joinedAt = joinMap.get(r.session.id) ?? null;
      return {
        id: r.session.id,
        groupId: r.session.groupId,
        groupName: info.groupName,
        courseId: info.courseId,
        courseTitle: info.courseTitle,
        teacherId: info.teacherId,
        teacherName: info.teacherName,
        lessonId: r.session.lessonId,
        lessonTitle: r.lessonTitle ?? null,
        title: r.session.title,
        meetingUrl: r.session.meetingUrl,
        source: r.session.source as LiveSessionSource,
        startsAt: r.session.startsAt.toISOString(),
        endsAt: r.session.endsAt.toISOString(),
        teacherTimezone: r.session.teacherTimezone,
        autoMarkAttendance: r.session.autoMarkAttendance,
        joinedAt: joinedAt ? joinedAt.toISOString() : null,
        createdAt: r.session.createdAt.toISOString(),
      };
    });
  }

  async joinSession(
    studentId: string,
    sessionId: string,
  ): Promise<JoinLiveSessionResponse> {
    const [row] = await db
      .select({
        session: liveSessions,
        group: groups,
        course: courses,
        teacher: users,
      })
      .from(liveSessions)
      .innerJoin(groups, eq(liveSessions.groupId, groups.id))
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .innerJoin(users, eq(courses.teacherId, users.id))
      .where(
        and(
          eq(liveSessions.id, sessionId),
          isNull(groups.deletedAt),
          isNull(courses.deletedAt),
          isNull(users.deletedAt),
        ),
      )
      .limit(1);

    if (!row) {
      throw new NotFoundException('Live session not found');
    }
    if (!row.teacher.isActive) {
      throw new ForbiddenException('Live session is unavailable');
    }

    const [membership] = await db
      .select({ id: groupStudents.id })
      .from(groupStudents)
      .where(
        and(
          eq(groupStudents.groupId, row.group.id),
          eq(groupStudents.studentId, studentId),
        ),
      )
      .limit(1);

    if (!membership) {
      throw new ForbiddenException('Not enrolled in this group');
    }
    if (!row.group.isActive) {
      throw new BadRequestException('Group is inactive');
    }

    const now = new Date();
    await db
      .insert(liveSessionJoins)
      .values({
        sessionId: row.session.id,
        studentId,
        joinedAt: now,
      })
      .onConflictDoNothing({
        target: [liveSessionJoins.sessionId, liveSessionJoins.studentId],
      });

    let attendanceMarked = false;
    if (
      row.session.autoMarkAttendance &&
      row.session.lessonId &&
      isWithinAttendanceWindow(now, row.session.startsAt, row.session.endsAt)
    ) {
      const inserted = await db
        .insert(lessonAttendance)
        .values({
          lessonId: row.session.lessonId,
          studentId,
          isPresent: true,
          markedAt: now,
        })
        .onConflictDoNothing({
          target: [lessonAttendance.lessonId, lessonAttendance.studentId],
        })
        .returning({ id: lessonAttendance.id });
      attendanceMarked = inserted.length > 0;
    }

    return {
      meetingUrl: row.session.meetingUrl,
      attendanceMarked,
    };
  }
}
