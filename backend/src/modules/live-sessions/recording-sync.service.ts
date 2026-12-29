import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { and, eq, isNotNull, isNull, lte, ne, sql } from 'drizzle-orm';
import { db } from '../../db';
import {
  courses,
  groupLessonAccess,
  groupStudents,
  groups,
  lessonAttachments,
  liveSessions,
  users,
} from '../../db/schema';
import { JobsService, type JobContext } from '../jobs/jobs.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationDispatcherService } from '../notifications/notification-dispatcher.service';
import {
  GoogleRecordingDiscoveryService,
  formatRecordingAttachmentTitle,
} from './google-recording-discovery.service';
import {
  VIDEO_PROVIDER,
  sanitizeGoogleApiError,
  type VideoProvider,
} from './video-provider';

export const JOB_SYNC_RECORDING = 'live-session.sync-recording';

/**
 * Progressive recording-sync schedule relative to `session.endsAt`:
 *   Attempt 0 (1st check): +30 min
 *   Attempt 1 (2nd check): +1 hour
 *   Attempt 2 (3rd check): +2 hours
 *   Attempt 3 (4th check): +4 hours
 *   Attempt 4 (5th check): +6 hours
 *   Attempt 5 (6th check): +12 hours
 */
export const RECORDING_SYNC_RETRY_OFFSETS_MS = [
  30 * 60 * 1000,
  60 * 60 * 1000,
  2 * 60 * 60 * 1000,
  4 * 60 * 60 * 1000,
  6 * 60 * 60 * 1000,
  12 * 60 * 60 * 1000,
] as const;

const STALE_FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
const SWEEP_INTERVAL_MS = 10 * 60 * 1000;

export interface RecordingSyncJobPayload {
  sessionId: string;
  attemptIndex: number;
  expectedEndsAtMs?: number;
}

export interface ScheduleRecordingSyncResult {
  scheduled: boolean;
  jobId: string;
  nextRunAt: Date | null;
}

export function getRecordingSyncJobId(
  sessionId: string,
  suffix?: string | number,
): string {
  const base = `recording-sync-${sessionId}`;
  if (suffix === undefined || suffix === null) {
    return base;
  }
  const cleanSuffix = String(suffix).replace(/:/g, '-');
  return cleanSuffix ? `${base}-${cleanSuffix}` : base;
}

function isReconnectError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  return /needs reconnection|not connected|invalid_grant/i.test(message);
}

/**
 * Automated progressive recording sync backed by BullMQ delayed jobs.
 *
 * Reliability note: Delayed retry jobs live in Redis under `emtiaz-jobs`.
 * Ensure Redis runs with persistence enabled (AOF or RDB) in production so
 * scheduled recording-sync jobs survive Redis restarts.
 */
@Injectable()
export class RecordingSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RecordingSyncService.name);
  private readonly trackedJobIds = new Map<string, Set<string>>();
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private sweepInProgress = false;

  constructor(
    private readonly jobs: JobsService,
    private readonly discovery: GoogleRecordingDiscoveryService,
    @Inject(VIDEO_PROVIDER) private readonly videoProvider: VideoProvider,
    private readonly notifications: NotificationsService,
    @Optional() private readonly dispatcher?: NotificationDispatcherService,
  ) {}

  onModuleInit(): void {
    this.jobs.registerHandler<RecordingSyncJobPayload, void>(
      JOB_SYNC_RECORDING,
      (payload, ctx) => this.processSyncJob(payload, ctx),
    );
    if (process.env.NODE_ENV !== 'test' && !this.sweepTimer) {
      this.sweepTimer = setInterval(() => {
        void this.sweepDuePendingSessions().catch((err) => {
          this.logger.warn(
            `Periodic recording sync sweep failed: ${sanitizeGoogleApiError(err)}`,
          );
        });
      }, SWEEP_INTERVAL_MS);
      this.sweepTimer.unref?.();
    }
  }

  onModuleDestroy(): void {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }

  private trackJobId(sessionId: string, jobId: string): void {
    let set = this.trackedJobIds.get(sessionId);
    if (!set) {
      set = new Set();
      this.trackedJobIds.set(sessionId, set);
    }
    set.add(jobId);
  }

  async scheduleSync(
    sessionId: string,
    endsAt: Date,
    attemptIndex = 0,
  ): Promise<ScheduleRecordingSyncResult> {
    const suffix =
      attemptIndex === 0 ? endsAt.getTime() : `${endsAt.getTime()}-${attemptIndex}`;
    const jobId = getRecordingSyncJobId(sessionId, suffix);
    if (
      !Number.isInteger(attemptIndex) ||
      attemptIndex < 0 ||
      attemptIndex >= RECORDING_SYNC_RETRY_OFFSETS_MS.length
    ) {
      return { scheduled: false, jobId, nextRunAt: null };
    }

    const nextRunAt = new Date(endsAt.getTime() + RECORDING_SYNC_RETRY_OFFSETS_MS[attemptIndex]);
    const delay = Math.max(0, nextRunAt.getTime() - Date.now());

    await db
      .update(liveSessions)
      .set({
        recordingSyncStatus: 'PENDING',
        recordingSyncNextAt: nextRunAt,
        ...(attemptIndex === 0 ? { recordingSyncAttempts: 0, recordingLastError: null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(liveSessions.id, sessionId));

    if (!this.jobs.isQueueEnabled) {
      this.logger.warn(
        `BullMQ queue disabled (REDIS_URL unset); recording sync for session ${sessionId} recorded with nextRunAt=${nextRunAt.toISOString()}`,
      );
      return { scheduled: false, jobId, nextRunAt };
    }

    const staleIds = new Set<string>([
      getRecordingSyncJobId(sessionId),
      jobId,
      ...(this.trackedJobIds.get(sessionId) ?? []),
    ]);
    for (const staleId of staleIds) {
      try {
        await this.jobs.removeJob(staleId);
      } catch (err) {
        this.logger.warn(
          `Could not remove existing recording sync job ${staleId} before reschedule: ${sanitizeGoogleApiError(err)}`,
        );
      }
    }

    this.trackJobId(sessionId, jobId);

    await this.jobs.enqueue(
      JOB_SYNC_RECORDING,
      { sessionId, attemptIndex, expectedEndsAtMs: endsAt.getTime() },
      {
        jobId,
        delay,
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: 200,
      },
    );

    return { scheduled: true, jobId, nextRunAt };
  }

  async cancelSync(sessionId: string): Promise<boolean> {
    const tracked = this.trackedJobIds.get(sessionId);
    const candidateIds = new Set<string>([
      getRecordingSyncJobId(sessionId),
      ...(tracked ?? []),
    ]);
    this.trackedJobIds.delete(sessionId);

    if (!this.jobs.isQueueEnabled) return false;

    try {
      const [sessionRow] = await db
        .select({ endsAt: liveSessions.endsAt })
        .from(liveSessions)
        .where(eq(liveSessions.id, sessionId))
        .limit(1);
      if (sessionRow?.endsAt) {
        const endsMs = sessionRow.endsAt.getTime();
        candidateIds.add(getRecordingSyncJobId(sessionId, endsMs));
        for (let i = 0; i < RECORDING_SYNC_RETRY_OFFSETS_MS.length; i += 1) {
          if (i > 0) {
            candidateIds.add(getRecordingSyncJobId(sessionId, `${endsMs}-${i}`));
          }
          candidateIds.add(getRecordingSyncJobId(sessionId, `${endsMs}-sweep-${i}`));
        }
      }
    } catch {
      // Best-effort lookup; tracked/base jobIds still get removed
    }

    let removedAny = false;
    for (const jobId of candidateIds) {
      try {
        if (await this.jobs.removeJob(jobId)) {
          removedAny = true;
        }
      } catch (err) {
        this.logger.warn(
          `Could not cancel recording sync job ${jobId}: ${sanitizeGoogleApiError(err)}`,
        );
      }
    }
    return removedAny;
  }

  /**
   * Recovers PENDING recording-sync sessions whose `recordingSyncNextAt` is due
   * (covers missed Redis jobs or Redis-less deployments).
   */
  async sweepDuePendingSessions(limit = 50): Promise<number> {
    if (this.sweepInProgress) return 0;
    this.sweepInProgress = true;
    try {
      const now = new Date(Date.now());
      const dueSessions = await db
        .select({
          id: liveSessions.id,
          endsAt: liveSessions.endsAt,
          recordingSyncAttempts: liveSessions.recordingSyncAttempts,
        })
        .from(liveSessions)
        .where(
          and(
            eq(liveSessions.recordingSyncStatus, 'PENDING'),
            lte(liveSessions.recordingSyncNextAt, now),
          ),
        )
        .limit(limit);

      let processed = 0;
      for (const s of dueSessions) {
        const attemptIndex = Math.max(
          0,
          Math.min(s.recordingSyncAttempts, RECORDING_SYNC_RETRY_OFFSETS_MS.length - 1),
        );
        const payload: RecordingSyncJobPayload = {
          sessionId: s.id,
          attemptIndex,
          expectedEndsAtMs: s.endsAt.getTime(),
        };
        try {
          if (this.jobs.isQueueEnabled) {
            const jobId = getRecordingSyncJobId(
              s.id,
              `${s.endsAt.getTime()}-sweep-${attemptIndex}`,
            );
            this.trackJobId(s.id, jobId);
            await this.jobs.enqueue(JOB_SYNC_RECORDING, payload, {
              jobId,
              delay: 0,
              attempts: 1,
              removeOnComplete: true,
              removeOnFail: 200,
            });
          } else {
            await this.processSyncJob(payload);
          }
          processed += 1;
        } catch (err) {
          this.logger.warn(
            `Sweeper failed for session ${s.id}: ${sanitizeGoogleApiError(err)}`,
          );
        }
      }
      return processed;
    } finally {
      this.sweepInProgress = false;
    }
  }

  async processSyncJob(
    payload: RecordingSyncJobPayload,
    ctx?: JobContext<RecordingSyncJobPayload>,
  ): Promise<void> {
    const { sessionId } = payload;
    const attemptIndex = Number.isInteger(payload.attemptIndex) ? Math.max(0, payload.attemptIndex) : 0;

    const [row] = await db
      .select({
        session: liveSessions,
        group: groups,
        course: courses,
      })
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

    if (!row || row.session.source !== 'google_calendar') {
      return;
    }

    const { session, group } = row;
    const now = new Date(Date.now());
    const attemptsCount = attemptIndex + 1;

    // Guard against stale jobs after a newer reschedule shifted endsAt or recordingSyncNextAt.
    if (
      payload.expectedEndsAtMs !== undefined &&
      payload.expectedEndsAtMs !== session.endsAt.getTime()
    ) {
      this.logger.debug(
        `Skipping stale recording sync job for session ${session.id}: expected endsAt ${payload.expectedEndsAtMs} != ${session.endsAt.getTime()}`,
      );
      return;
    }
    if (
      session.recordingSyncStatus === 'PENDING' &&
      session.recordingSyncNextAt &&
      session.recordingSyncNextAt.getTime() - now.getTime() > STALE_FUTURE_TOLERANCE_MS
    ) {
      this.logger.debug(
        `Skipping stale recording sync job for session ${session.id}: nextRunAt ${session.recordingSyncNextAt.toISOString()} moved into future`,
      );
      return;
    }

    if (!session.lessonId) {
      await db
        .update(liveSessions)
        .set({
          recordingSyncStatus: 'FAILED',
          recordingSyncAttempts: attemptsCount,
          recordingSyncNextAt: null,
          recordingLastError: 'Session is not linked to a lesson',
          updatedAt: now,
        })
        .where(eq(liveSessions.id, session.id));

      if (session.recordingSyncStatus !== 'FAILED') {
        await this.notifications.sendInApp(
          session.teacherId,
          `تعذرت مزامنة تسجيل الحصة المباشرة «${session.title}» لمجموعة ${group.name} لعدم ربط الحصة بدرس.`,
          'TEACHER',
        );
      }
      return;
    }

    let nextAttemptToSchedule: number | null = null;

    try {
      const discovered = await this.discovery.discoverRecordings({
        id: session.id,
        title: session.title,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        googleEventId: session.googleEventId,
        googleSpaceName: session.googleSpaceName,
        googleMeetCode: session.googleMeetCode,
      });

      let newlyInsertedCount = 0;
      let totalAttachedCount = 0;

      if (discovered.length > 0) {
        for (let i = 0; i < discovered.length; i += 1) {
          const rec = discovered[i];

          const [crossAttached] = await db
            .select({
              id: lessonAttachments.id,
              liveSessionId: lessonAttachments.liveSessionId,
            })
            .from(lessonAttachments)
            .where(
              and(
                eq(lessonAttachments.externalId, rec.fileId),
                isNotNull(lessonAttachments.liveSessionId),
                ne(lessonAttachments.liveSessionId, session.id),
              ),
            )
            .limit(1);

          if (crossAttached) {
            this.logger.warn(
              `Skipping Drive recording ${rec.fileId} for session ${session.id}: already attached to live session ${crossAttached.liveSessionId}`,
            );
            continue;
          }

          const access = await this.videoProvider.preparePlaybackAccess(rec.fileId);
          const title = formatRecordingAttachmentTitle(session.title, i, discovered.length);

          const inserted = await db
            .insert(lessonAttachments)
            .values({
              lessonId: session.lessonId,
              groupId: session.groupId,
              title,
              r2ObjectKey: null,
              url: access.url,
              fileType: 'VIDEO',
              provider: this.videoProvider.provider,
              externalId: rec.fileId,
              liveSessionId: session.id,
              mimeType: access.mimeType ?? rec.mimeType ?? 'video/mp4',
              fileSizeBytes: access.fileSizeBytes ?? null,
            })
            .onConflictDoNothing({
              target: [lessonAttachments.liveSessionId, lessonAttachments.externalId],
              where: sql`${lessonAttachments.liveSessionId} IS NOT NULL AND ${lessonAttachments.externalId} IS NOT NULL`,
            })
            .returning({ id: lessonAttachments.id });

          newlyInsertedCount += inserted.length;
        }

        const attachedRows = await db
          .select({ id: lessonAttachments.id })
          .from(lessonAttachments)
          .where(eq(lessonAttachments.liveSessionId, session.id));
        totalAttachedCount = attachedRows.length;
      }

      if (discovered.length === 0 || totalAttachedCount === 0) {
        if (session.recordingSyncStatus === 'SYNCED') {
          return;
        }

        if (attemptsCount < RECORDING_SYNC_RETRY_OFFSETS_MS.length) {
          const nextRunAt = new Date(
            session.endsAt.getTime() + RECORDING_SYNC_RETRY_OFFSETS_MS[attemptsCount],
          );
          await db
            .update(liveSessions)
            .set({
              recordingSyncStatus: 'PENDING',
              recordingSyncAttempts: attemptsCount,
              recordingSyncNextAt: nextRunAt,
              recordingLastError: null,
              updatedAt: now,
            })
            .where(eq(liveSessions.id, session.id));
          nextAttemptToSchedule = attemptsCount;
        } else {
          await db
            .update(liveSessions)
            .set({
              recordingSyncStatus: 'NOT_FOUND',
              recordingSyncAttempts: attemptsCount,
              recordingSyncNextAt: null,
              recordingLastError: null,
              updatedAt: now,
            })
            .where(eq(liveSessions.id, session.id));

          if (session.recordingSyncStatus !== 'NOT_FOUND') {
            await this.notifications.sendInApp(
              session.teacherId,
              `لم يتم العثور على تسجيل في Google Drive للحصة المباشرة «${session.title}» لمجموعة ${group.name} بعد انتهاء جميع محاولات المزامنة.`,
              'TEACHER',
            );
          }
          return;
        }
      } else {
        await db
          .update(liveSessions)
          .set({
            recordingSyncStatus: 'SYNCED',
            recordingSyncAttempts: attemptsCount,
            recordingSyncNextAt: null,
            recordingLastError: null,
            recordingSyncedAt: session.recordingSyncedAt ?? now,
            updatedAt: now,
          })
          .where(eq(liveSessions.id, session.id));

        if (newlyInsertedCount > 0) {
          await this.notifyRecordingReady(session, group, totalAttachedCount);
        }
        return;
      }
    } catch (err) {
      const sanitized = sanitizeGoogleApiError(err);
      this.logger.warn(
        `Recording sync attempt ${attemptsCount}/${RECORDING_SYNC_RETRY_OFFSETS_MS.length} failed for session ${session.id}: ${sanitized}`,
      );

      if (isReconnectError(err) || attemptsCount >= RECORDING_SYNC_RETRY_OFFSETS_MS.length) {
        await db
          .update(liveSessions)
          .set({
            recordingSyncStatus: 'FAILED',
            recordingSyncAttempts: attemptsCount,
            recordingSyncNextAt: null,
            recordingLastError: sanitized,
            updatedAt: now,
          })
          .where(eq(liveSessions.id, session.id));

        if (session.recordingSyncStatus !== 'FAILED') {
          const message = isReconnectError(err)
            ? `تعذرت مزامنة تسجيل الحصة المباشرة «${session.title}» لأن حساب Google يحتاج إلى إعادة ربط من لوحة الإدارة.`
            : `تعذرت مزامنة تسجيل الحصة المباشرة «${session.title}» لمجموعة ${group.name} بعد انتهاء جميع المحاولات.`;
          await this.notifications.sendInApp(session.teacherId, message, 'TEACHER');
        }
        return;
      }

      const nextRunAt = new Date(
        session.endsAt.getTime() + RECORDING_SYNC_RETRY_OFFSETS_MS[attemptsCount],
      );
      await db
        .update(liveSessions)
        .set({
          recordingSyncStatus: 'PENDING',
          recordingSyncAttempts: attemptsCount,
          recordingSyncNextAt: nextRunAt,
          recordingLastError: sanitized,
          updatedAt: now,
        })
        .where(eq(liveSessions.id, session.id));

      nextAttemptToSchedule = attemptsCount;
    }

    if (nextAttemptToSchedule !== null) {
      await this.enqueueNextAttempt(session.id, session.endsAt, nextAttemptToSchedule, ctx);
    }
  }

  private async enqueueNextAttempt(
    sessionId: string,
    endsAt: Date,
    nextAttemptIndex: number,
    ctx?: JobContext<RecordingSyncJobPayload>,
  ): Promise<void> {
    const nextRunAt = new Date(endsAt.getTime() + RECORDING_SYNC_RETRY_OFFSETS_MS[nextAttemptIndex]);
    const delayMs = Math.max(0, nextRunAt.getTime() - Date.now());

    if (ctx?.reschedule) {
      await ctx.reschedule(
        { sessionId, attemptIndex: nextAttemptIndex, expectedEndsAtMs: endsAt.getTime() },
        delayMs,
      );
      return;
    }

    await this.scheduleSync(sessionId, endsAt, nextAttemptIndex);
  }

  private async notifyRecordingReady(
    session: typeof liveSessions.$inferSelect,
    group: { name: string; unlockAllByDefault?: boolean },
    totalAttachedCount: number,
  ): Promise<void> {
    const [lessonAccess] = session.lessonId
      ? await db
          .select({
            isHidden: groupLessonAccess.isHidden,
            isUnlocked: groupLessonAccess.isUnlocked,
          })
          .from(groupLessonAccess)
          .where(
            and(
              eq(groupLessonAccess.groupId, session.groupId),
              eq(groupLessonAccess.lessonId, session.lessonId),
            ),
          )
          .limit(1)
      : [undefined];

    const isLessonHidden = Boolean(lessonAccess?.isHidden);
    const effectiveUnlocked = lessonAccess?.isUnlocked ?? group.unlockAllByDefault ?? true;
    const isLessonVisibleToStudents = !isLessonHidden && effectiveUnlocked;

    if (isLessonVisibleToStudents) {
      const enrolledStudents = await db
        .select({ id: groupStudents.studentId })
        .from(groupStudents)
        .innerJoin(users, eq(groupStudents.studentId, users.id))
        .where(
          and(
            eq(groupStudents.groupId, session.groupId),
            isNull(users.deletedAt),
            eq(users.isActive, true),
          ),
        );

      const recipientUserIds = enrolledStudents.map((s) => s.id);
      const studentMessage = `تسجيل الحصة المباشرة «${session.title}» لمجموعة ${group.name} متاح الآن للمشاهدة.`;

      if (this.dispatcher) {
        await this.dispatcher.dispatch({
          teacherId: session.teacherId,
          groupId: session.groupId,
          eventType: 'LIVE_RECORDING_READY',
          message: studentMessage,
          recipientUserIds,
          inAppType: 'TEACHER',
        });
      } else if (recipientUserIds.length > 0) {
        await Promise.all(
          recipientUserIds.map((uid) =>
            this.notifications.sendInApp(uid, studentMessage, 'TEACHER'),
          ),
        );
      }
    }

    const partsLabel = totalAttachedCount > 1 ? `${totalAttachedCount} أجزاء` : 'تسجيل واحد';
    const teacherMessage = isLessonHidden
      ? `تم مزامنة تسجيل الحصة المباشرة «${session.title}» لمجموعة ${group.name} (${partsLabel}). الدرس مخفي حالياً عن الطلاب؛ أظهره لإتاحة المشاهدة.`
      : !effectiveUnlocked
        ? `تم مزامنة تسجيل الحصة المباشرة «${session.title}» لمجموعة ${group.name} (${partsLabel}). الدرس مقفول حالياً عن الطلاب؛ افتحه لإتاحة المشاهدة.`
        : `تم مزامنة تسجيل الحصة المباشرة «${session.title}» لمجموعة ${group.name} (${partsLabel}) وأصبح متاحاً للطلاب.`;

    await this.notifications.sendInApp(session.teacherId, teacherMessage, 'TEACHER');
  }
}
