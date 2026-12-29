import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { and, asc, count, eq, gt, gte, inArray, isNull, sql } from 'drizzle-orm';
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
  usageEvents,
  users,
} from '../../db/schema';
import { CreateLiveSessionDto, UpdateLiveSessionDto } from '../../lib/schemas';
import { isSyntheticEmail } from '../../lib/synthetic-email';
import {
  assertLessonInCourse,
  createGroupExtraLesson,
} from '../teacher/teacher-access';
import { TeacherEntitlementsService } from '../teacher/teacher-entitlements.service';
import { countTeacherMonthlyGoogleMeetSessions } from '../teacher/teacher-usage.queries';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationDispatcherService } from '../notifications/notification-dispatcher.service';
import { GoogleMeetApiClient } from './google-meet-api.client';
import { GoogleOAuthService } from './google-oauth.service';
import { RecordingSyncService } from './recording-sync.service';
import { suggestNextSlot } from './slot-suggestion';
import type {
  JoinLiveSessionResponse,
  LiveSessionCohostStatus,
  LiveSessionDto,
  LiveSessionJoinDto,
  LiveSessionJoinsResponse,
  LiveSessionSource,
  NextLiveSessionSlotResponse,
  RecordingSyncStatus,
  StudentLiveSessionDto,
} from '../../../shared/api';

const ATTENDANCE_WINDOW_BEFORE_MS = 15 * 60 * 1000;
const ATTENDANCE_WINDOW_AFTER_MS = 30 * 60 * 1000;
const INITIAL_RECORDING_SYNC_DELAY_MS = 30 * 60 * 1000;

function isInvalidCalendarEmail(email: string | null | undefined): boolean {
  if (!email) return true;
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes('@')) return true;
  return isSyntheticEmail(normalized) || normalized.endsWith('@phone.emtiaz.om');
}

function sanitizeError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : String(err ?? 'Unknown error');
  return raw
    .replace(/ya29\.[A-Za-z0-9._-]+/g, '[redacted-token]')
    .replace(/1\/\/[A-Za-z0-9._-]+/g, '[redacted-token]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted-token]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

function isValidIanaTimezone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone });
    return true;
  } catch {
    return false;
  }
}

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
  private readonly logger = new Logger(LiveSessionsService.name);

  constructor(
    private readonly notifications: NotificationsService,
    private readonly googleOAuth: GoogleOAuthService,
    private readonly googleMeet: GoogleMeetApiClient,
    @Optional() private readonly dispatcher?: NotificationDispatcherService,
    @Optional() private readonly entitlements?: TeacherEntitlementsService,
    @Optional() private readonly recordingSync?: RecordingSyncService,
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
      googleEventId: row.googleEventId ?? null,
      googleSpaceName: row.googleSpaceName ?? null,
      googleMeetCode: row.googleMeetCode ?? null,
      cohostStatus: row.cohostStatus,
      recordingSyncStatus: row.recordingSyncStatus,
      recordingSyncAttempts: row.recordingSyncAttempts,
      recordingSyncNextAt: row.recordingSyncNextAt ? row.recordingSyncNextAt.toISOString() : null,
      recordingLastError: row.recordingLastError ?? null,
      recordingSyncedAt: row.recordingSyncedAt ? row.recordingSyncedAt.toISOString() : null,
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

  private async resolveTeacherCalendarEmail(teacherId: string): Promise<string | null> {
    const [teacher] = await db
      .select({
        email: users.email,
        googleCalendarEmail: users.googleCalendarEmail,
      })
      .from(users)
      .where(eq(users.id, teacherId))
      .limit(1);
    if (!teacher) return null;
    const preferred = teacher.googleCalendarEmail?.trim() || teacher.email?.trim() || '';
    return preferred ? preferred.toLowerCase() : null;
  }

  private async notifyManualRequired(teacherId: string, sessionTitle: string): Promise<void> {
    const teacherMsg =
      `تم إنشاء رابط Google Meet وإرسال دعوة التقويم لحصة «${sessionTitle}». ` +
      `الحساب المتصل حالياً لا يدعم تعيين المضيف المساعد أو التسجيل التلقائي — يرجى بدء التسجيل يدوياً داخل الحصة.`;
    const adminMsg =
      `تنبيه Google Meet: تم إنشاء حصة «${sessionTitle}» بحالة MANUAL_REQUIRED (الحساب المتصل لا يدعم Meet REST API للتسجيل التلقائي أو المضيف المساعد).`;

    await this.notifications.sendInApp(teacherId, teacherMsg, 'SYSTEM');

    try {
      const admins = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.role, 'ADMIN'),
            eq(users.isActive, true),
            isNull(users.deletedAt),
          ),
        );
      await Promise.all(
        admins.map((admin) => this.notifications.sendInApp(admin.id, adminMsg, 'ADMIN')),
      );
    } catch (err) {
      this.logger.warn(
        `Failed to notify admins about MANUAL_REQUIRED session: ${sanitizeError(err)}`,
      );
    }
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

  async getNextSlot(
    teacherId: string,
    groupId: string,
    rawTimezone?: string,
  ): Promise<NextLiveSessionSlotResponse> {
    const { group } = await this.assertTeacherOwnsGroup(teacherId, groupId);
    const teacherTimezone = rawTimezone?.trim() || 'Asia/Muscat';
    if (!isValidIanaTimezone(teacherTimezone)) {
      throw new BadRequestException('Must be a valid IANA timezone');
    }

    const now = new Date();
    const existingSessions = await db
      .select({
        startsAt: liveSessions.startsAt,
        endsAt: liveSessions.endsAt,
      })
      .from(liveSessions)
      .where(
        and(
          eq(liveSessions.groupId, groupId),
          gt(liveSessions.endsAt, now),
        ),
      )
      .orderBy(asc(liveSessions.startsAt));

    return suggestNextSlot({
      days: group.days,
      time: group.time,
      teacherTimezone,
      existingSessions,
      now,
    });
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

    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new BadRequestException('endsAt must be after startsAt');
    }

    const teacherTimezone = dto.teacherTimezone ?? 'Asia/Muscat';

    let lessonId: string | null = dto.lessonId ?? null;
    let lessonTitle: string | null = null;
    if (lessonId) {
      const lesson = await assertLessonInCourse(course.id, lessonId, groupId);
      lessonTitle = lesson.title;
    } else if (dto.moduleId) {
      // Validate module before creating any external Google Calendar event
      const [mod] = await db
        .select({ id: modules.id, courseId: modules.courseId })
        .from(modules)
        .where(eq(modules.id, dto.moduleId))
        .limit(1);
      if (!mod) throw new NotFoundException('Module not found');
      if (mod.courseId !== course.id) {
        throw new ForbiddenException('Module does not belong to this course');
      }
    }

    const useGoogleMeet = Boolean(dto.createGoogleMeet);
    let source: LiveSessionSource = 'manual';
    let meetingUrl = dto.meetingUrl ?? '';
    let googleEventId: string | null = null;
    let googleSpaceName: string | null = null;
    let googleMeetCode: string | null = null;
    let cohostStatus: LiveSessionCohostStatus = 'NOT_APPLICABLE';
    let recordingSyncStatus: RecordingSyncStatus = 'NOT_APPLICABLE';
    let recordingSyncNextAt: Date | null = null;

    if (useGoogleMeet) {
      if (this.entitlements) {
        await this.entitlements.assertCanCreateGoogleMeetSession(teacherId);
      }

      const teacherEmail = await this.resolveTeacherCalendarEmail(teacherId);
      if (isInvalidCalendarEmail(teacherEmail)) {
        throw new BadRequestException(
          'A valid email address is required for Google Calendar invites. Please add your Google Calendar email in your profile settings.',
        );
      }

      const googleStatus = await this.googleOAuth.getStatus();
      if (!googleStatus.connected) {
        throw new ConflictException(
          'Platform Google account is not connected. Please ask an administrator to connect Google Meet in Settings.',
        );
      }

      const createdEvent = await this.googleMeet.createCalendarMeetEvent({
        summary: dto.title,
        description: group.name,
        startsAt,
        endsAt,
        timeZone: teacherTimezone,
        teacherEmail: teacherEmail!,
      });

      source = 'google_calendar';
      meetingUrl = createdEvent.meetingUrl;
      googleEventId = createdEvent.eventId;
      googleMeetCode = createdEvent.meetCode || null;
      recordingSyncStatus = 'PENDING';
      recordingSyncNextAt = new Date(endsAt.getTime() + INITIAL_RECORDING_SYNC_DELAY_MS);

      const spaceResult = await this.googleMeet.getSpaceByMeetingCode(createdEvent.meetCode);
      if (spaceResult.status === 'OK') {
        googleSpaceName = spaceResult.spaceName;
        const [cohostResult, recordingResult] = await Promise.all([
          this.googleMeet.assignCohost(spaceResult.spaceName, teacherEmail!),
          this.googleMeet.enableAutoRecording(spaceResult.spaceName),
        ]);
        if (cohostResult.status === 'ASSIGNED' && recordingResult.status === 'ENABLED') {
          cohostStatus = 'ASSIGNED';
        } else if (
          cohostResult.status === 'MANUAL_REQUIRED' ||
          recordingResult.status === 'MANUAL_REQUIRED'
        ) {
          cohostStatus = 'MANUAL_REQUIRED';
        } else {
          cohostStatus = 'FAILED';
          this.logger.warn(
            `Google Meet space config failed for ${spaceResult.spaceName}: cohost=${cohostResult.status}, autoRec=${recordingResult.status}`,
          );
        }
      } else if (spaceResult.status === 'MANUAL_REQUIRED') {
        cohostStatus = 'MANUAL_REQUIRED';
      } else {
        cohostStatus = 'FAILED';
        this.logger.warn(
          `Google Meet getSpace failed for code ${createdEvent.meetCode}: ${spaceResult.error}`,
        );
      }
    }

    let created: typeof liveSessions.$inferSelect;
    try {
      created = await db.transaction(async (tx) => {
        if (useGoogleMeet) {
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtext(${`google-meet-quota:${teacherId}`}))`,
          );
          if (this.entitlements) {
            const freshCount = await countTeacherMonthlyGoogleMeetSessions(teacherId, tx);
            await this.entitlements.assertCanCreateGoogleMeetSessionWithCount(
              teacherId,
              freshCount,
            );
          }
        }

        if (!lessonId) {
          const extra = await createGroupExtraLesson(
            {
              courseId: course.id,
              groupId,
              title: dto.createLessonTitle?.trim() || dto.title,
              moduleId: dto.moduleId ?? null,
            },
            tx,
          );
          lessonId = extra.lesson.id;
          lessonTitle = extra.lesson.title;
        }

        const [inserted] = await tx
          .insert(liveSessions)
          .values({
            groupId,
            teacherId,
            lessonId,
            title: dto.title,
            meetingUrl,
            source,
            googleEventId,
            googleSpaceName,
            googleMeetCode,
            cohostStatus,
            recordingSyncStatus,
            recordingSyncNextAt,
            startsAt,
            endsAt,
            teacherTimezone,
            autoMarkAttendance: dto.autoMarkAttendance ?? true,
          })
          .returning();

        if (source === 'google_calendar') {
          await tx.insert(usageEvents).values({
            userId: teacherId,
            role: 'TEACHER',
            event: 'teacher.google_meet_session.created',
            entityId: inserted.id,
            metadata: { groupId },
          });
        }

        return inserted;
      });
    } catch (err) {
      if (googleEventId) {
        try {
          await this.googleMeet.deleteCalendarEvent(googleEventId);
        } catch (cleanupErr) {
          this.logger.warn(
            `Failed to roll back Google Calendar event ${googleEventId}: ${sanitizeError(cleanupErr)}`,
          );
        }
      }
      throw err;
    }

    if (useGoogleMeet) {
      if (this.entitlements) {
        try {
          await this.entitlements.invalidateCache(teacherId);
        } catch (err) {
          this.logger.warn(
            `Failed to invalidate entitlements cache for teacher ${teacherId}: ${sanitizeError(err)}`,
          );
        }
      }
      if (this.recordingSync) {
        try {
          await this.recordingSync.scheduleSync(created.id, created.endsAt);
        } catch (err) {
          this.logger.warn(
            `Failed to schedule recording sync for session ${created.id}: ${sanitizeError(err)}`,
          );
        }
      }
      if (cohostStatus === 'MANUAL_REQUIRED' || cohostStatus === 'FAILED') {
        try {
          await this.notifyManualRequired(teacherId, created.title);
        } catch (err) {
          this.logger.warn(
            `Failed to notify manual recording requirement for session ${created.id}: ${sanitizeError(err)}`,
          );
        }
      }
    }

    try {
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
    } catch (err) {
      this.logger.warn(
        `Failed to dispatch student notifications for session ${created.id}: ${sanitizeError(err)}`,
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

    if (
      session.source === 'google_calendar' &&
      dto.meetingUrl !== undefined &&
      dto.meetingUrl !== session.meetingUrl
    ) {
      throw new BadRequestException(
        'Cannot change meetingUrl for a Google Calendar session',
      );
    }

    const nextLessonId =
      dto.lessonId !== undefined ? dto.lessonId : session.lessonId;
    let lessonTitle: string | null = null;
    if (nextLessonId) {
      const lesson = await assertLessonInCourse(course.id, nextLessonId, session.groupId);
      lessonTitle = lesson.title;
    }

    const effectiveStartsAt = dto.startsAt
      ? new Date(dto.startsAt)
      : session.startsAt;
    const effectiveEndsAt = dto.endsAt ? new Date(dto.endsAt) : session.endsAt;
    if (effectiveEndsAt.getTime() <= effectiveStartsAt.getTime()) {
      throw new BadRequestException('endsAt must be after startsAt');
    }

    const effectiveTimezone = dto.teacherTimezone ?? session.teacherTimezone;
    const effectiveTitle = dto.title ?? session.title;
    const titleChanged = dto.title !== undefined && dto.title !== session.title;
    const startsAtChanged =
      dto.startsAt !== undefined &&
      effectiveStartsAt.getTime() !== session.startsAt.getTime();
    const endsAtChanged =
      dto.endsAt !== undefined &&
      effectiveEndsAt.getTime() !== session.endsAt.getTime();
    const tzChanged =
      dto.teacherTimezone !== undefined &&
      dto.teacherTimezone !== session.teacherTimezone;

    if (
      session.source === 'google_calendar' &&
      session.googleEventId &&
      (titleChanged || startsAtChanged || endsAtChanged || tzChanged)
    ) {
      try {
        const teacherEmail = await this.resolveTeacherCalendarEmail(teacherId);
        await this.googleMeet.updateCalendarEvent({
          eventId: session.googleEventId,
          summary: effectiveTitle,
          description: group.name,
          startsAt: effectiveStartsAt,
          endsAt: effectiveEndsAt,
          timeZone: effectiveTimezone,
          ...(!isInvalidCalendarEmail(teacherEmail) ? { teacherEmail: teacherEmail! } : {}),
        });
      } catch (err) {
        this.logger.warn(
          `Best-effort Google Calendar update failed for event ${session.googleEventId}: ${sanitizeError(err)}`,
        );
      }
    }

    const isReschedulableStatus =
      session.recordingSyncStatus === 'PENDING' ||
      session.recordingSyncStatus === 'NOT_FOUND' ||
      session.recordingSyncStatus === 'FAILED';
    const shouldRescheduleSync =
      session.source === 'google_calendar' &&
      endsAtChanged &&
      isReschedulableStatus &&
      (session.recordingSyncStatus === 'PENDING' || effectiveEndsAt.getTime() > Date.now());

    const [updated] = await db
      .update(liveSessions)
      .set({
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(session.source !== 'google_calendar' && dto.meetingUrl !== undefined
          ? { meetingUrl: dto.meetingUrl }
          : {}),
        ...(dto.lessonId !== undefined ? { lessonId: dto.lessonId } : {}),
        ...(dto.startsAt !== undefined ? { startsAt: effectiveStartsAt } : {}),
        ...(dto.endsAt !== undefined ? { endsAt: effectiveEndsAt } : {}),
        ...(dto.teacherTimezone !== undefined
          ? { teacherTimezone: dto.teacherTimezone }
          : {}),
        ...(dto.autoMarkAttendance !== undefined
          ? { autoMarkAttendance: dto.autoMarkAttendance }
          : {}),
        ...(shouldRescheduleSync
          ? {
              recordingSyncStatus: 'PENDING' as const,
              recordingSyncAttempts: 0,
              recordingLastError: null,
              recordingSyncNextAt: new Date(
                effectiveEndsAt.getTime() + INITIAL_RECORDING_SYNC_DELAY_MS,
              ),
            }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(liveSessions.id, sessionId))
      .returning();

    let freshUpdated = updated;
    if (shouldRescheduleSync && this.recordingSync) {
      try {
        await this.recordingSync.scheduleSync(updated.id, updated.endsAt);
        const [reloaded] = await db
          .select()
          .from(liveSessions)
          .where(eq(liveSessions.id, updated.id))
          .limit(1);
        if (reloaded) {
          freshUpdated = reloaded;
        }
      } catch (err) {
        this.logger.warn(
          `Failed to reschedule recording sync for session ${updated.id}: ${sanitizeError(err)}`,
        );
      }
    }

    const counts = await this.getJoinCounts([freshUpdated.id]);
    return this.serializeSession(freshUpdated, counts.get(freshUpdated.id) ?? 0, {
      lessonTitle,
      groupName: group.name,
      courseId: course.id,
      courseTitle: course.title,
    });
  }

  async deleteSession(teacherId: string, sessionId: string) {
    const { session } = await this.assertTeacherOwnsSession(teacherId, sessionId);

    if (session.source === 'google_calendar' && session.googleEventId) {
      try {
        await this.googleMeet.deleteCalendarEvent(session.googleEventId);
      } catch (err) {
        this.logger.warn(
          `Best-effort Google Calendar delete failed for event ${session.googleEventId}: ${sanitizeError(err)}`,
        );
      }
    }

    await this.recordingSync?.cancelSync(session.id);

    await db.delete(liveSessions).where(eq(liveSessions.id, sessionId));

    if (session.source === 'google_calendar') {
      await this.entitlements?.invalidateCache(teacherId);
    }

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
