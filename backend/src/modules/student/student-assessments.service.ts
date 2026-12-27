import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { db } from '../../db';
import {
  courses,
  groupHomeworkAccess,
  groupLessonAccess,
  groupQuizAccess,
  groups,
  homework,
  homeworkSubmissions,
  lessons,
  manualGradeColumns,
  manualGradeValues,
  modules,
  quizAttemptSessions,
  quizAttempts,
  quizQuestions,
  quizzes,
} from '../../db/schema';
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  MAX_HOMEWORK_SUBMISSION_BYTES,
  StorageService,
} from '../storage/storage.service';
import { AdminService } from '../admin/admin.service';
import { UsageService } from '../analytics/usage.service';
import {
  serializeHomework,
  serializeHomeworkSubmission,
  serializeQuiz,
  serializeQuizAttemptSession,
  serializeQuizQuestion,
} from '../../lib/serializers';
import type {
  GradeQuiz,
  HomeworkSubmissionDto,
  QuizPayload,
  QuizSubmission,
  StudentGradebook,
  StudentHomeworkDto,
  SubmitHomeworkDto,
} from '../../../shared/api';
import {
  assertEnrolled,
  assertQuizAccess,
  assertQuizInGroupCourse,
  assertStudentCanAccessQuiz,
  lessonEnrollments,
  lessonUnlocked,
  quizHidden,
} from './student-access';

const norm = (s: string) => s.trim().toLowerCase();
const QUIZ_SUBMIT_GRACE_MS = 15_000;

function shuffleArray<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Handles student homework views/submissions, timed/shuffled quizzes, and grades. */
@Injectable()
export class StudentAssessmentsService {
  constructor(
    private readonly storage: StorageService,
    @Inject(forwardRef(() => AdminService))
    private readonly admin: AdminService,
    private readonly usage: UsageService,
  ) {}

  // ---------- Homework ----------

  async getLessonHomework(
    studentId: string,
    groupId: string,
    lessonId: string,
  ): Promise<StudentHomeworkDto[]> {
    const { group } = await assertEnrolled(studentId, groupId);
    if (!group.isActive) {
      throw new BadRequestException('Group is inactive');
    }

    const { enrollments } = await lessonEnrollments(studentId, lessonId);
    if (!(await lessonUnlocked(enrollments, lessonId, groupId))) {
      throw new ForbiddenException('Lesson is locked for your group');
    }

    const homeworkList = await db
      .select()
      .from(homework)
      .where(
        and(
          eq(homework.lessonId, lessonId),
          or(isNull(homework.groupId), eq(homework.groupId, groupId)),
        ),
      )
      .orderBy(asc(homework.displayOrder), asc(homework.createdAt));

    if (!homeworkList.length) {
      return [];
    }

    const hwIds = homeworkList.map((h) => h.id);
    const [accessRows, submissionRows] = await Promise.all([
      db
        .select()
        .from(groupHomeworkAccess)
        .where(
          and(
            eq(groupHomeworkAccess.groupId, groupId),
            inArray(groupHomeworkAccess.homeworkId, hwIds),
          ),
        ),
      db
        .select()
        .from(homeworkSubmissions)
        .where(
          and(
            eq(homeworkSubmissions.groupId, groupId),
            eq(homeworkSubmissions.studentId, studentId),
            inArray(homeworkSubmissions.homeworkId, hwIds),
          ),
        ),
    ]);

    const accessMap = new Map(accessRows.map((a) => [a.homeworkId, a]));
    const submissionMap = new Map(submissionRows.map((s) => [s.homeworkId, s]));

    const visibleHomework = homeworkList.filter((h) => !accessMap.get(h.id)?.isHidden);

    return visibleHomework.map((h) => {
      const access = accessMap.get(h.id);
      const sub = submissionMap.get(h.id);
      const serializedHw = serializeHomework(h, {
        dueDate: access?.dueDate ?? null,
        isHidden: access?.isHidden ?? false,
      });
      return {
        ...serializedHw,
        homework: serializedHw,
        submission: sub ? serializeHomeworkSubmission(sub, { maxScore: h.maxScore }) : null,
      };
    });
  }

  async submitHomework(
    studentId: string,
    groupId: string,
    homeworkId: string,
    dto: SubmitHomeworkDto,
  ): Promise<HomeworkSubmissionDto> {
    if (dto.fileSizeBytes !== undefined && dto.fileSizeBytes !== null) {
      if (dto.fileSizeBytes > MAX_HOMEWORK_SUBMISSION_BYTES) {
        throw new BadRequestException('File size exceeds maximum allowed limit of 10MB');
      }
    }

    const trimmedKey = dto.r2ObjectKey?.trim() || undefined;
    if (trimmedKey) {
      const validPrefix = `submissions/${homeworkId}/`;
      if (!trimmedKey.startsWith(validPrefix)) {
        throw new ForbiddenException('Invalid storage key prefix');
      }
      if (dto.mimeType) {
        StorageService.validateUploadSpec({
          mimeType: dto.mimeType,
          allowedMimeTypes: ALLOWED_ATTACHMENT_MIME_TYPES,
        });
      }
    }

    const { group } = await assertEnrolled(studentId, groupId);
    if (!group.isActive) {
      throw new BadRequestException('Group is inactive');
    }

    const [hw] = await db.select().from(homework).where(eq(homework.id, homeworkId));
    if (!hw) throw new NotFoundException('Homework not found');

    if (hw.groupId && hw.groupId !== groupId) {
      throw new ForbiddenException('Homework not available for this group');
    }

    const { enrollments } = await lessonEnrollments(studentId, hw.lessonId);
    if (!(await lessonUnlocked(enrollments, hw.lessonId, groupId))) {
      throw new ForbiddenException('Lesson is locked for your group');
    }

    const [access] = await db
      .select()
      .from(groupHomeworkAccess)
      .where(
        and(
          eq(groupHomeworkAccess.groupId, groupId),
          eq(groupHomeworkAccess.homeworkId, homeworkId),
        ),
      );

    if (access?.isHidden) {
      throw new ForbiddenException('Homework is hidden for your group');
    }

    const now = new Date();
    const isLate = access?.dueDate ? now.getTime() > new Date(access.dueDate).getTime() : false;

    const [existing] = await db
      .select()
      .from(homeworkSubmissions)
      .where(
        and(
          eq(homeworkSubmissions.homeworkId, homeworkId),
          eq(homeworkSubmissions.groupId, groupId),
          eq(homeworkSubmissions.studentId, studentId),
        ),
      );

    if (existing) {
      if (existing.status === 'GRADED') {
        throw new BadRequestException('Cannot resubmit a graded assignment');
      }

      const verified = trimmedKey
        ? await this.storage.verifyUploadedObject(trimmedKey, {
            maxSizeBytes: MAX_HOMEWORK_SUBMISSION_BYTES,
            allowedMimeTypes: ALLOWED_ATTACHMENT_MIME_TYPES,
          })
        : null;
      const resolvedFileSizeBytes =
        verified?.contentLength !== undefined
          ? verified.contentLength
          : dto.fileSizeBytes !== undefined
            ? dto.fileSizeBytes
            : existing.fileSizeBytes;
      const resolvedMimeType =
        dto.mimeType !== undefined
          ? dto.mimeType?.trim() || verified?.contentType || null
          : verified?.contentType ?? existing.mimeType;

      if (
        existing.r2ObjectKey &&
        trimmedKey &&
        existing.r2ObjectKey !== trimmedKey &&
        existing.r2ObjectKey.startsWith(`submissions/${homeworkId}/`)
      ) {
        try {
          await this.storage.deleteObject(existing.r2ObjectKey);
        } catch {
          // ignore cleanup errors
        }
      }

      const [updated] = await db
        .update(homeworkSubmissions)
        .set({
          content: dto.content !== undefined ? dto.content?.trim() || null : existing.content,
          attachmentType: dto.attachmentType ?? existing.attachmentType,
          r2ObjectKey: dto.r2ObjectKey !== undefined ? trimmedKey ?? null : existing.r2ObjectKey,
          url: dto.url !== undefined ? dto.url?.trim() || null : existing.url,
          fileSizeBytes: resolvedFileSizeBytes,
          mimeType: resolvedMimeType,
          status: 'SUBMITTED',
          isLate,
          revisionCount: existing.revisionCount + 1,
          submittedAt: now,
        })
        .where(eq(homeworkSubmissions.id, existing.id))
        .returning();

      await this.admin.audit(studentId, 'homework.submit', 'homework_submission', updated.id, {
        homeworkId,
        groupId,
        isLate,
      });

      return serializeHomeworkSubmission(updated, { maxScore: hw.maxScore });
    }

    const verified = trimmedKey
      ? await this.storage.verifyUploadedObject(trimmedKey, {
          maxSizeBytes: MAX_HOMEWORK_SUBMISSION_BYTES,
          allowedMimeTypes: ALLOWED_ATTACHMENT_MIME_TYPES,
        })
      : null;

    const [inserted] = await db
      .insert(homeworkSubmissions)
      .values({
        homeworkId,
        groupId,
        studentId,
        content: dto.content?.trim() || null,
        attachmentType: dto.attachmentType ?? 'NONE',
        r2ObjectKey: trimmedKey ?? null,
        url: dto.url?.trim() || null,
        fileSizeBytes: verified?.contentLength ?? dto.fileSizeBytes ?? null,
        mimeType: dto.mimeType?.trim() || verified?.contentType || null,
        status: 'SUBMITTED',
        isLate,
        revisionCount: 0,
        submittedAt: now,
      })
      .returning();

    await this.admin.audit(studentId, 'homework.submit', 'homework_submission', inserted.id, {
      homeworkId,
      groupId,
      isLate,
    });
    await this.usage.track({
      userId: studentId,
      role: 'STUDENT',
      event: 'homework.submitted',
      entityId: inserted.id,
      metadata: { homeworkId, groupId, isLate },
    });

    return serializeHomeworkSubmission(inserted, { maxScore: hw.maxScore });
  }

  // ---------- Quizzes ----------

  async getQuizByLesson(studentId: string, lessonId: string, groupId?: string) {
    const { enrollments } = await lessonEnrollments(studentId, lessonId);
    if (!(await lessonUnlocked(enrollments, lessonId, groupId))) {
      throw new ForbiddenException('Lesson is locked for your group');
    }
    const [quiz] = await db.select().from(quizzes).where(eq(quizzes.lessonId, lessonId));
    if (!quiz) return { quiz: null };
    return this.getQuiz(studentId, quiz.id, groupId);
  }

  async getQuiz(studentId: string, quizId: string, groupId?: string) {
    const [quiz] = await db.select().from(quizzes).where(eq(quizzes.id, quizId));
    if (!quiz) throw new NotFoundException('Quiz not found');
    const enrollments = await assertQuizAccess(studentId, quiz, groupId);
    if (await quizHidden(quizId, enrollments, groupId)) {
      throw new ForbiddenException('Quiz is hidden for your group');
    }
    if (quiz.lessonId) {
      const { enrollments: lessonEnr } = await lessonEnrollments(studentId, quiz.lessonId);
      if (!(await lessonUnlocked(lessonEnr, quiz.lessonId, groupId))) {
        throw new ForbiddenException('Lesson is locked for your group');
      }
    }
    const questions = await db
      .select()
      .from(quizQuestions)
      .where(eq(quizQuestions.quizId, quizId))
      .orderBy(asc(quizQuestions.displayOrder), asc(quizQuestions.id));
    if (quiz.timeLimitMinutes !== null && !groupId) {
      return {
        quiz: serializeQuiz(quiz),
        questions: [],
      };
    }
    const imageUrls = await this.signQuizQuestionImages(questions);
    return {
      quiz: serializeQuiz(quiz),
      questions: questions.map((q) =>
        serializeQuizQuestion(q, q.imageKey ? imageUrls.get(q.imageKey) ?? null : null),
      ),
    };
  }

  private async signQuizQuestionImages(questions: Array<typeof quizQuestions.$inferSelect>) {
    const imageUrls = new Map<string, string | null>();
    for (const key of new Set(
      questions.map((q) => q.imageKey).filter((k): k is string => !!k),
    )) {
      try {
        imageUrls.set(key, await this.storage.presignedGet(key));
      } catch {
        imageUrls.set(key, null);
      }
    }
    return imageUrls;
  }

  private presentSessionQuestions(
    questions: Array<typeof quizQuestions.$inferSelect>,
    imageUrls: Map<string, string | null>,
    session: typeof quizAttemptSessions.$inferSelect,
  ) {
    const byId = new Map(questions.map((q) => [q.id, q]));
    const ordered: Array<typeof quizQuestions.$inferSelect> = [];
    const seen = new Set<string>();
    for (const id of session.questionOrder) {
      const q = byId.get(id);
      if (q && !seen.has(id)) {
        seen.add(id);
        ordered.push(q);
      }
    }
    for (const q of questions) {
      if (!seen.has(q.id)) {
        ordered.push(q);
      }
    }
    return ordered.map((q) => {
      let options = q.options;
      const order = session.optionOrders?.[q.id];
      if (order && Array.isArray(q.options) && order.length === q.options.length) {
        const reordered = order
          .map((idx) => q.options![idx])
          .filter((val): val is string => val !== undefined);
        if (reordered.length === q.options.length) {
          options = reordered;
        }
      }
      return serializeQuizQuestion(
        { ...q, options },
        q.imageKey ? imageUrls.get(q.imageKey) ?? null : null,
      );
    });
  }

  private async getAttemptUsage(
    studentId: string,
    groupId: string,
    quizId: string,
    now: Date,
  ) {
    const [submittedRows, unsubmittedSessions] = await Promise.all([
      db
        .select({ id: quizAttempts.id })
        .from(quizAttempts)
        .where(
          and(
            eq(quizAttempts.studentId, studentId),
            eq(quizAttempts.groupId, groupId),
            eq(quizAttempts.quizId, quizId),
          ),
        ),
      db
        .select()
        .from(quizAttemptSessions)
        .where(
          and(
            eq(quizAttemptSessions.studentId, studentId),
            eq(quizAttemptSessions.groupId, groupId),
            eq(quizAttemptSessions.quizId, quizId),
            isNull(quizAttemptSessions.submittedAt),
          ),
        )
        .orderBy(desc(quizAttemptSessions.startedAt)),
    ]);

    const activeSessions = unsubmittedSessions.filter(
      (s) => s.expiresAt === null || s.expiresAt.getTime() > now.getTime(),
    );
    const expiredSessions = unsubmittedSessions.filter(
      (s) => s.expiresAt !== null && s.expiresAt.getTime() <= now.getTime(),
    );

    return {
      submittedCount: submittedRows.length,
      unsubmittedSessions,
      activeSession: activeSessions[0] ?? null,
      expiredSessions,
    };
  }

  async startQuiz(studentId: string, quizId: string, groupId: string) {
    const { quiz, questions } = await assertStudentCanAccessQuiz(
      studentId,
      groupId,
      quizId,
      true,
    );
    const now = new Date();
    const { submittedCount, activeSession, expiredSessions } = await this.getAttemptUsage(
      studentId,
      groupId,
      quizId,
      now,
    );
    const attemptsUsed = submittedCount + expiredSessions.length;

    let session = activeSession;
    if (!session) {
      if (quiz.maxAttempts !== null && attemptsUsed >= quiz.maxAttempts) {
        throw new BadRequestException('Maximum number of attempts reached');
      }
      const questionOrder = quiz.shuffleQuestions
        ? shuffleArray(questions.map((q) => q.id))
        : questions.map((q) => q.id);
      let optionOrders: Record<string, number[]> | null = null;
      if (quiz.shuffleOptions) {
        optionOrders = {};
        for (const q of questions) {
          if (q.questionType === 'MCQ' && Array.isArray(q.options) && q.options.length > 1) {
            optionOrders[q.id] = shuffleArray(q.options.map((_, idx) => idx));
          }
        }
      }
      const expiresAt = quiz.timeLimitMinutes
        ? new Date(now.getTime() + quiz.timeLimitMinutes * 60_000)
        : null;
      const [created] = await db
        .insert(quizAttemptSessions)
        .values({
          quizId,
          studentId,
          groupId,
          startedAt: now,
          expiresAt,
          questionOrder,
          optionOrders,
        })
        .returning();
      session = created;
    }

    const imageUrls = await this.signQuizQuestionImages(questions);
    return {
      quiz: serializeQuiz(quiz),
      session: serializeQuizAttemptSession(session),
      questions: this.presentSessionQuestions(questions, imageUrls, session),
      attemptsUsed,
      maxAttempts: quiz.maxAttempts ?? null,
    };
  }

  async submitQuiz(
    studentId: string,
    quizId: string,
    groupId: string,
    answers: Record<string, string>,
    sessionId?: string,
  ): Promise<QuizSubmission> {
    const { quiz, questions } = await assertStudentCanAccessQuiz(
      studentId,
      groupId,
      quizId,
      true,
    );
    const now = new Date();

    let session: typeof quizAttemptSessions.$inferSelect | null = null;
    if (sessionId) {
      const [found] = await db
        .select()
        .from(quizAttemptSessions)
        .where(eq(quizAttemptSessions.id, sessionId));
      if (!found) {
        throw new NotFoundException('Quiz attempt session not found');
      }
      if (
        found.studentId !== studentId ||
        found.groupId !== groupId ||
        found.quizId !== quizId
      ) {
        throw new ForbiddenException('Invalid quiz attempt session');
      }
      if (found.submittedAt !== null) {
        throw new BadRequestException('This quiz attempt has already been submitted');
      }
      session = found;
    } else {
      const [latestUnsubmitted] = await db
        .select()
        .from(quizAttemptSessions)
        .where(
          and(
            eq(quizAttemptSessions.studentId, studentId),
            eq(quizAttemptSessions.groupId, groupId),
            eq(quizAttemptSessions.quizId, quizId),
            isNull(quizAttemptSessions.submittedAt),
          ),
        )
        .orderBy(desc(quizAttemptSessions.startedAt))
        .limit(1);
      if (quiz.timeLimitMinutes !== null) {
        if (!latestUnsubmitted) {
          throw new BadRequestException('You must start this timed quiz before submitting');
        }
        session = latestUnsubmitted;
      } else if (latestUnsubmitted) {
        session = latestUnsubmitted;
      }
    }

    if (
      session &&
      session.expiresAt !== null &&
      now.getTime() > session.expiresAt.getTime() + QUIZ_SUBMIT_GRACE_MS
    ) {
      throw new BadRequestException('Quiz time limit has expired');
    }

    const { submittedCount, expiredSessions } = await this.getAttemptUsage(
      studentId,
      groupId,
      quizId,
      now,
    );
    const expiredOtherCount = expiredSessions.filter((s) => s.id !== session?.id).length;
    const attemptsUsed = submittedCount + expiredOtherCount;
    if (quiz.maxAttempts !== null && attemptsUsed >= quiz.maxAttempts) {
      throw new BadRequestException('Maximum number of attempts reached');
    }

    if (!session && !Object.keys(answers).length) {
      throw new BadRequestException('Answers required');
    }

    let score = 0;
    let maxScore = 0;
    let pending = false;
    const result = questions.map((q) => {
      if (q.questionType === 'WRITTEN') {
        pending = true;
        maxScore += q.points ?? 10;
        return {
          questionId: q.id,
          correct: false,
          expected: '',
          explanation: q.explanation,
        };
      }
      maxScore += q.points;
      const answer = answers[q.id];
      const correct = answer !== undefined && norm(answer) === norm(q.correctAnswer);
      if (correct) score += q.points;
      return {
        questionId: q.id,
        correct,
        expected: q.correctAnswer,
        explanation: q.explanation,
      };
    });

    const attempt = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(quizAttempts)
        .values({
          quizId,
          studentId,
          groupId,
          sessionId: session?.id ?? null,
          score,
          maxScore,
          answersJson: answers,
          pending,
          startedAt: session?.startedAt ?? null,
          submittedAt: now,
        })
        .returning({ id: quizAttempts.id });
      if (session) {
        await tx
          .update(quizAttemptSessions)
          .set({ submittedAt: now })
          .where(eq(quizAttemptSessions.id, session.id));
      }
      return inserted;
    });

    await this.admin.audit(studentId, 'quiz.submit', 'quiz_submission', attempt.id, {
      quizId,
      groupId,
      score,
      maxScore,
      pending,
    });
    await this.usage.track({
      userId: studentId,
      role: 'STUDENT',
      event: 'quiz.submitted',
      entityId: attempt.id,
      metadata: { quizId, groupId, pending },
    });

    return { score, maxScore, pending, result };
  }

  async getGroupQuiz(
    studentId: string,
    groupId: string,
    quizId: string,
  ): Promise<QuizPayload> {
    await assertEnrolled(studentId, groupId);
    const [quiz] = await db.select().from(quizzes).where(eq(quizzes.id, quizId));
    if (!quiz) throw new NotFoundException('Quiz not found');
    await assertQuizInGroupCourse(quiz, groupId);
    const enrollments = await assertQuizAccess(studentId, quiz, groupId);
    if (await quizHidden(quizId, enrollments, groupId)) {
      throw new ForbiddenException('Quiz is hidden for your group');
    }
    if (quiz.lessonId) {
      const { enrollments: lessonEnr } = await lessonEnrollments(studentId, quiz.lessonId);
      if (!(await lessonUnlocked(lessonEnr, quiz.lessonId, groupId))) {
        throw new ForbiddenException('Lesson is locked for your group');
      }
    }

    const now = new Date();
    const [attempt, usage, rawQuestions] = await Promise.all([
      this.attemptResult(studentId, groupId, quizId),
      this.getAttemptUsage(studentId, groupId, quizId, now),
      db
        .select()
        .from(quizQuestions)
        .where(eq(quizQuestions.quizId, quizId))
        .orderBy(asc(quizQuestions.displayOrder), asc(quizQuestions.id)),
    ]);

    const attemptsUsed = usage.submittedCount + usage.expiredSessions.length;
    let presentedQuestions: ReturnType<typeof serializeQuizQuestion>[] = [];
    if (usage.activeSession) {
      const imageUrls = await this.signQuizQuestionImages(rawQuestions);
      presentedQuestions = this.presentSessionQuestions(
        rawQuestions,
        imageUrls,
        usage.activeSession,
      );
    } else if (quiz.timeLimitMinutes === null || attempt !== null) {
      const imageUrls = await this.signQuizQuestionImages(rawQuestions);
      presentedQuestions = rawQuestions.map((q) =>
        serializeQuizQuestion(q, q.imageKey ? imageUrls.get(q.imageKey) ?? null : null),
      );
    }

    return {
      quiz: serializeQuiz(quiz),
      questions: presentedQuestions,
      attempt,
      activeSession: usage.activeSession
        ? serializeQuizAttemptSession(usage.activeSession)
        : null,
      attemptsUsed,
      maxAttempts: quiz.maxAttempts ?? null,
    };
  }

  private async attemptResult(studentId: string, groupId: string, quizId: string) {
    const [questions, attempts] = await Promise.all([
      db
        .select()
        .from(quizQuestions)
        .where(eq(quizQuestions.quizId, quizId))
        .orderBy(asc(quizQuestions.displayOrder)),
      db
        .select()
        .from(quizAttempts)
        .where(
          and(
            eq(quizAttempts.studentId, studentId),
            eq(quizAttempts.groupId, groupId),
            eq(quizAttempts.quizId, quizId),
          ),
        ),
    ]);
    if (!attempts.length) return null;
    const graded = attempts.filter((a) => !a.pending).sort((a, b) => b.score - a.score);
    const attempt = graded.length
      ? graded[0]
      : attempts
          .filter((a) => a.pending)
          .sort(
            (a, b) =>
              new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime(),
          )[0];
    if (!attempt) return null;
    const answers = attempt.answersJson as Record<string, string>;
    return {
      answers,
      score: attempt.score,
      maxScore: attempt.maxScore,
      pending: attempt.pending,
      writtenGrades: attempt.writtenGrades ?? null,
      submittedAt: attempt.submittedAt.toISOString(),
      result: questions.map((q) =>
        q.questionType === 'WRITTEN'
          ? {
              questionId: q.id,
              correct: false,
              expected: attempt.pending ? '' : q.correctAnswer,
              explanation: q.explanation,
            }
          : {
              questionId: q.id,
              correct: norm(answers[q.id] ?? '') === norm(q.correctAnswer),
              expected: q.correctAnswer,
              explanation: q.explanation,
            },
      ),
    };
  }

  // ---------- Grades ----------

  async myGrades(studentId: string, groupId: string): Promise<StudentGradebook> {
    await assertEnrolled(studentId, groupId);
    const [group] = await db.select().from(groups).where(eq(groups.id, groupId));
    if (!group) throw new NotFoundException('Group not found');

    const [attempts, hiddenQuizRows, cols, vals, mods] = await Promise.all([
      db
        .select({
          quizId: quizAttempts.quizId,
          quizTitle: quizzes.title,
          quizLessonId: quizzes.lessonId,
          quizModuleId: quizzes.moduleId,
          quizCourseId: quizzes.courseId,
          lessonTitle: lessons.title,
          moduleTitle: modules.title,
          courseTitle: courses.title,
          score: quizAttempts.score,
          maxScore: quizAttempts.maxScore,
          pending: quizAttempts.pending,
          submittedAt: quizAttempts.submittedAt,
        })
        .from(quizAttempts)
        .innerJoin(quizzes, eq(quizAttempts.quizId, quizzes.id))
        .leftJoin(lessons, eq(quizzes.lessonId, lessons.id))
        .leftJoin(modules, eq(quizzes.moduleId, modules.id))
        .leftJoin(courses, eq(quizzes.courseId, courses.id))
        .where(
          and(eq(quizAttempts.studentId, studentId), eq(quizAttempts.groupId, groupId)),
        ),
      db
        .select({ quizId: groupQuizAccess.quizId })
        .from(groupQuizAccess)
        .where(
          and(eq(groupQuizAccess.groupId, groupId), eq(groupQuizAccess.isHidden, true)),
        ),
      db
        .select()
        .from(manualGradeColumns)
        .where(eq(manualGradeColumns.groupId, groupId))
        .orderBy(asc(manualGradeColumns.displayOrder)),
      db
        .select()
        .from(manualGradeValues)
        .where(and(eq(manualGradeValues.studentId, studentId))),
      db.select().from(modules).where(eq(modules.courseId, group.courseId)),
    ]);

    const hiddenQuizIds = new Set(hiddenQuizRows.map((row) => row.quizId));

    const questions = attempts.length
      ? await db
          .select()
          .from(quizQuestions)
          .where(inArray(quizQuestions.quizId, attempts.map((a) => a.quizId)))
      : [];
    const questionTotals: Record<string, number> = {};
    for (const q of questions) {
      questionTotals[q.quizId] =
        (questionTotals[q.quizId] ?? 0) +
        (q.points ?? (q.questionType === 'WRITTEN' ? 10 : 1));
    }

    const studentQuizAttempts = new Map<string, (typeof attempts)[number][]>();
    for (const a of attempts.filter((row) => !hiddenQuizIds.has(row.quizId))) {
      const list = studentQuizAttempts.get(a.quizId) ?? [];
      list.push(a);
      studentQuizAttempts.set(a.quizId, list);
    }
    const quizGrades: GradeQuiz[] = [];
    for (const atts of studentQuizAttempts.values()) {
      const graded = atts.filter((a) => !a.pending).sort((a, b) => b.score - a.score);
      const best = graded.length
        ? graded[0]
        : atts
            .filter((a) => a.pending)
            .sort(
              (a, b) =>
                new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime(),
            )[0];
      if (best) {
        const quizMax = questionTotals[best.quizId] ?? best.maxScore;
        const scope: GradeQuiz['scope'] = best.quizLessonId
          ? 'lesson'
          : best.quizModuleId
            ? 'module'
            : 'course';
        quizGrades.push({
          quizId: best.quizId,
          title: best.quizTitle,
          unitTitle: best.moduleTitle ?? best.courseTitle ?? '—',
          lessonTitle: best.lessonTitle ?? '',
          score: Math.min(best.score, quizMax),
          maxScore: quizMax,
          pending: best.pending,
          submittedAt: best.submittedAt ? new Date(best.submittedAt).toISOString() : null,
          attemptsCount: atts.length,
          scope,
        });
      }
    }

    const manualGrades = cols.map((c) => {
      const v = vals.find((val) => val.columnId === c.id);
      return {
        columnId: c.id,
        title: c.title,
        maxScore: c.maxScore,
        score: v?.score ?? null,
        note: v?.teacherNote ?? null,
        createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
      };
    });

    const rawLessons = mods.length
      ? await db
          .select()
          .from(lessons)
          .where(inArray(lessons.moduleId, mods.map((m) => m.id)))
      : [];
    const hiddenLessonRows = rawLessons.length
      ? await db
          .select({ lessonId: groupLessonAccess.lessonId })
          .from(groupLessonAccess)
          .where(
            and(
              eq(groupLessonAccess.groupId, groupId),
              eq(groupLessonAccess.isHidden, true),
              inArray(groupLessonAccess.lessonId, rawLessons.map((l) => l.id)),
            ),
          )
      : [];
    const hiddenLessonIds = new Set(hiddenLessonRows.map((r) => r.lessonId));
    const lessonsInCourse = rawLessons.filter((l) => !hiddenLessonIds.has(l.id));
    const lessonIds = lessonsInCourse.map((l) => l.id);

    const homeworkRows = lessonIds.length
      ? await db
          .select()
          .from(homework)
          .where(
            and(
              inArray(homework.lessonId, lessonIds),
              or(isNull(homework.groupId), eq(homework.groupId, groupId)),
            ),
          )
          .orderBy(asc(homework.displayOrder), asc(homework.createdAt))
      : [];

    const hiddenHomeworkRows = homeworkRows.length
      ? await db
          .select()
          .from(groupHomeworkAccess)
          .where(
            and(
              eq(groupHomeworkAccess.groupId, groupId),
              inArray(groupHomeworkAccess.homeworkId, homeworkRows.map((h) => h.id)),
            ),
          )
      : [];
    const homeworkAccessMap = new Map(hiddenHomeworkRows.map((a) => [a.homeworkId, a]));
    const visibleHomeworkRows = homeworkRows.filter(
      (h) => !homeworkAccessMap.get(h.id)?.isHidden,
    );

    const homeworkColumns = visibleHomeworkRows.map((h) => ({
      id: h.id,
      title: h.title,
      maxScore: h.maxScore,
      dueDate: homeworkAccessMap.get(h.id)?.dueDate?.toISOString() ?? null,
    }));

    const hwSubmissions = visibleHomeworkRows.length
      ? await db
          .select()
          .from(homeworkSubmissions)
          .where(
            and(
              eq(homeworkSubmissions.groupId, groupId),
              eq(homeworkSubmissions.studentId, studentId),
              inArray(
                homeworkSubmissions.homeworkId,
                visibleHomeworkRows.map((h) => h.id),
              ),
            ),
          )
      : [];
    const hwSubMap = new Map(hwSubmissions.map((s) => [s.homeworkId, s]));

    const lessonTitleMap = new Map(lessonsInCourse.map((l) => [l.id, l.title]));

    const homeworkGrades = visibleHomeworkRows.map((h) => {
      const sub = hwSubMap.get(h.id);
      const access = homeworkAccessMap.get(h.id);
      return {
        homeworkId: h.id,
        title: h.title,
        maxScore: h.maxScore,
        dueDate: access?.dueDate?.toISOString() ?? null,
        score: sub?.score ?? null,
        status: sub?.status ?? 'NOT_SUBMITTED',
        isLate: sub?.isLate ?? false,
        teacherFeedback: sub?.teacherFeedback ?? null,
        submittedAt: sub?.submittedAt ? new Date(sub.submittedAt).toISOString() : null,
        gradedAt: sub?.gradedAt ? new Date(sub.gradedAt).toISOString() : null,
        lessonTitle: lessonTitleMap.get(h.lessonId) ?? null,
      };
    });

    let earned = 0;
    let studentMax = 0;

    for (const q of quizGrades) {
      if (!q.pending) {
        earned += Math.min(q.score, q.maxScore);
        studentMax += q.maxScore;
      }
    }

    for (const m of manualGrades) {
      if (m.score !== null) {
        earned += m.score;
        studentMax += m.maxScore;
      }
    }

    for (const h of visibleHomeworkRows) {
      const sub = hwSubMap.get(h.id);
      if (sub && sub.status === 'GRADED' && sub.score !== null) {
        earned += sub.score;
        studentMax += h.maxScore;
      }
    }

    const gradePercent = studentMax ? Math.round((earned / studentMax) * 100) : null;

    return {
      gradePercent,
      quizzes: quizGrades,
      manual: manualGrades,
      homework: homeworkGrades,
      homeworkColumns,
    };
  }

  async getGradebook(studentId: string, groupId: string): Promise<StudentGradebook> {
    return this.myGrades(studentId, groupId);
  }
}
