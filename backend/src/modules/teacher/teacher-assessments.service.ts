import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from '../../db';
import { logger } from '../../lib/logger';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationDispatcherService } from '../notifications/notification-dispatcher.service';
import { StorageService } from '../storage/storage.service';
import { TeacherEntitlementsService } from './teacher-entitlements.service';
import { AdminService } from '../admin/admin.service';
import { UsageService } from '../analytics/usage.service';
import {
  serializeGroupHomeworkAccess,
  serializeHomework,
  serializeHomeworkSubmission,
  serializeQuiz,
  serializeQuizAttempt,
  serializeTeacherQuizQuestion,
} from '../../lib/serializers';
import {
  categories,
  courses,
  groupHomeworkAccess,
  groupStudents,
  homework,
  homeworkSubmissions,
  lessons,
  modules,
  parentStudents,
  questionBankItems,
  quizAttemptSessions,
  quizAttempts,
  quizQuestions,
  quizzes,
  users,
} from '../../db/schema';
import type {
  CreateHomeworkDto,
  GradeHomeworkSubmissionDto,
  HomeworkRosterSummaryDto,
  HomeworkSubmissionDto,
  SetGroupHomeworkAccessDto,
  TeacherQuizSubmissions,
  UpdateHomeworkDto,
} from '../../../shared/api';
import {
  assertCourseAccess,
  assertOwnsGroup,
  assertOwnsHomework,
  assertOwnsLesson,
  resolveQuizCourseId,
  type TeacherActor,
} from './teacher-access';

export type QuizPayload = {
  title: string;
  questions: Array<{
    questionType: 'MCQ' | 'TRUE_FALSE' | 'WRITTEN';
    prompt: string;
    imageKey?: string | null;
    options?: string[] | null;
    correctAnswer: string;
    explanation?: string | null;
    points: number;
    bankItemId?: string | null;
  }>;
  timeLimitMinutes?: number | null;
  shuffleQuestions?: boolean;
  shuffleOptions?: boolean;
  maxAttempts?: number | null;
  saveToBank?: boolean;
};

/** Handles teacher-authored quizzes, homework assignments, submissions, and grading. */
@Injectable()
export class TeacherAssessmentsService {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
    private readonly entitlementsService: TeacherEntitlementsService,
    @Inject(forwardRef(() => AdminService))
    private readonly admin: AdminService,
    private readonly usage: UsageService,
    @Optional() private readonly dispatcher?: NotificationDispatcherService,
  ) {}

  // ---------- Quizzes ----------

  async upsertQuiz(user: TeacherActor, lessonId: string, payload: QuizPayload) {
    const [lesson] = await db.select().from(lessons).where(eq(lessons.id, lessonId));
    if (!lesson) throw new NotFoundException('Lesson not found');
    const [mod] = await db.select().from(modules).where(eq(modules.id, lesson.moduleId));
    await assertCourseAccess(user, mod.courseId);
    return this.upsertQuizFor({ lessonId }, mod.courseId, payload);
  }

  async upsertModuleQuiz(user: TeacherActor, moduleId: string, payload: QuizPayload) {
    const [mod] = await db.select().from(modules).where(eq(modules.id, moduleId));
    if (!mod) throw new NotFoundException('Module not found');
    await assertCourseAccess(user, mod.courseId);
    return this.upsertQuizFor({ moduleId }, mod.courseId, payload);
  }

  async upsertCourseQuiz(user: TeacherActor, courseId: string, payload: QuizPayload) {
    await assertCourseAccess(user, courseId);
    return this.upsertQuizFor({ courseId }, courseId, payload);
  }

  private validateQuizQuestions(
    courseId: string,
    teacherId: string,
    questions: QuizPayload['questions'],
  ) {
    for (const q of questions) {
      if (
        q.imageKey &&
        !q.imageKey.startsWith(`courses/${courseId}/quiz/`) &&
        !q.imageKey.startsWith(`question-bank/${teacherId}/`)
      ) {
        throw new ForbiddenException('Question image does not belong to this course');
      }
      if (q.questionType === 'MCQ' && q.options && !q.options.includes(q.correctAnswer)) {
        throw new ForbiddenException('correctAnswer must be one of options');
      }
      if (
        q.questionType === 'TRUE_FALSE' &&
        !['true', 'false'].includes(q.correctAnswer.toLowerCase())
      ) {
        throw new ForbiddenException('TRUE_FALSE correctAnswer must be true/false');
      }
    }
  }

  private async resolveQuestionImageUrls(
    questions: Array<{ imageKey: string | null }>,
  ): Promise<Map<string, string | null>> {
    const urls = new Map<string, string | null>();
    for (const key of new Set(
      questions.map((q) => q.imageKey).filter((k): k is string => !!k),
    )) {
      try {
        urls.set(key, await this.storage.presignedGet(key));
      } catch {
        urls.set(key, null);
      }
    }
    return urls;
  }

  private bankDedupKey(
    questionType: string,
    prompt: string,
    correctAnswer: string,
  ): string {
    return `${questionType}\0${prompt.trim().toLowerCase()}\0${correctAnswer.trim().toLowerCase()}`;
  }

  private async prepareQuestionsWithBankSync(
    txOrDb: Pick<typeof db, 'select' | 'insert'>,
    teacherId: string,
    course: { gradeId: string | null; categoryId: string | null },
    questions: QuizPayload['questions'],
    saveToBank: boolean,
  ): Promise<QuizPayload['questions']> {
    const referencedIds = [
      ...new Set(questions.map((q) => q.bankItemId).filter((id): id is string => !!id)),
    ];
    const ownedBankIds = new Set<string>();
    if (referencedIds.length) {
      const found = await txOrDb
        .select({ id: questionBankItems.id, teacherId: questionBankItems.teacherId })
        .from(questionBankItems)
        .where(inArray(questionBankItems.id, referencedIds));
      for (const row of found) {
        if (row.teacherId !== teacherId) {
          throw new ForbiddenException('Not your question bank item');
        }
        ownedBankIds.add(row.id);
      }
    }

    if (!saveToBank) {
      return questions.map((q) => ({
        ...q,
        bankItemId: q.bankItemId && ownedBankIds.has(q.bankItemId) ? q.bankItemId : null,
      }));
    }

    let subjectName: string | null = null;
    if (course.categoryId) {
      const [category] = await txOrDb
        .select({
          name: categories.name,
          nameAr: categories.nameAr,
          nameEn: categories.nameEn,
        })
        .from(categories)
        .where(eq(categories.id, course.categoryId))
        .limit(1);
      subjectName = category?.name || category?.nameAr || category?.nameEn || null;
    }

    const existingBankItems = await txOrDb
      .select({
        id: questionBankItems.id,
        questionType: questionBankItems.questionType,
        prompt: questionBankItems.prompt,
        correctAnswer: questionBankItems.correctAnswer,
      })
      .from(questionBankItems)
      .where(eq(questionBankItems.teacherId, teacherId));

    const existingByKey = new Map<string, string>();
    for (const item of existingBankItems) {
      const key = this.bankDedupKey(item.questionType, item.prompt, item.correctAnswer);
      if (!existingByKey.has(key)) {
        existingByKey.set(key, item.id);
      }
    }

    const result: QuizPayload['questions'] = [];
    for (const q of questions) {
      if (q.bankItemId && ownedBankIds.has(q.bankItemId)) {
        result.push({ ...q, bankItemId: q.bankItemId });
        continue;
      }

      const normalizedAnswer =
        q.questionType === 'TRUE_FALSE' ? q.correctAnswer.toLowerCase() : q.correctAnswer;
      const key = this.bankDedupKey(q.questionType, q.prompt, normalizedAnswer);
      const matchedId = existingByKey.get(key);
      if (matchedId) {
        result.push({ ...q, bankItemId: matchedId });
        continue;
      }

      const [created] = await txOrDb
        .insert(questionBankItems)
        .values({
          teacherId,
          subject: subjectName,
          gradeId: course.gradeId ?? null,
          difficulty: 'medium',
          tags: [],
          questionType: q.questionType,
          prompt: q.prompt,
          imageKey: q.imageKey ?? null,
          options: q.questionType === 'MCQ' ? (q.options ?? null) : null,
          correctAnswer: normalizedAnswer,
          explanation: q.explanation ?? null,
          points: q.points ?? (q.questionType === 'WRITTEN' ? 10 : 1),
        })
        .returning({ id: questionBankItems.id });

      existingByKey.set(key, created.id);
      ownedBankIds.add(created.id);
      result.push({ ...q, bankItemId: created.id });
    }

    return result;
  }

  private async insertQuizQuestions(
    quizId: string,
    questions: QuizPayload['questions'],
    txOrDb: Pick<typeof db, 'insert'> = db,
  ) {
    return questions.length
      ? txOrDb
          .insert(quizQuestions)
          .values(
            questions.map((q, i) => ({
              quizId,
              bankItemId: q.bankItemId ?? null,
              questionType: q.questionType,
              prompt: q.prompt,
              imageKey: q.imageKey ?? null,
              options: q.options,
              correctAnswer: q.correctAnswer,
              explanation: q.explanation,
              points: q.points ?? 1,
              displayOrder: i,
            })),
          )
          .returning()
      : [];
  }

  async createQuiz(
    user: TeacherActor,
    courseId: string,
    dto: QuizPayload & {
      targetType: 'course' | 'module' | 'lesson';
      targetId: string;
    },
  ) {
    const course = await assertCourseAccess(user, courseId);
    let target: { courseId?: string; moduleId?: string; lessonId?: string };
    let displayOrder = 0;
    if (dto.targetType === 'lesson') {
      const [lesson] = await db.select().from(lessons).where(eq(lessons.id, dto.targetId));
      if (!lesson) throw new NotFoundException('Lesson not found');
      const [mod] = await db.select().from(modules).where(eq(modules.id, lesson.moduleId));
      if (mod?.courseId !== courseId) {
        throw new ForbiddenException('Lesson not in this course');
      }
      target = { lessonId: dto.targetId };
      const rows = await db
        .select({ displayOrder: quizzes.displayOrder })
        .from(quizzes)
        .where(eq(quizzes.lessonId, dto.targetId));
      displayOrder = Math.max(-1, ...rows.map((row) => row.displayOrder)) + 1;
    } else if (dto.targetType === 'module') {
      const [mod] = await db.select().from(modules).where(eq(modules.id, dto.targetId));
      if (!mod) throw new NotFoundException('Module not found');
      if (mod.courseId !== courseId) {
        throw new ForbiddenException('Module not in this course');
      }
      target = { moduleId: dto.targetId };
      const [quizRows, lessonRows] = await Promise.all([
        db
          .select({ displayOrder: quizzes.displayOrder })
          .from(quizzes)
          .where(eq(quizzes.moduleId, dto.targetId)),
        db
          .select({ displayOrder: lessons.displayOrder })
          .from(lessons)
          .where(and(eq(lessons.moduleId, dto.targetId), isNull(lessons.groupId))),
      ]);
      displayOrder =
        Math.max(
          -1,
          ...quizRows.map((row) => row.displayOrder),
          ...lessonRows.map((row) => row.displayOrder),
        ) + 1;
    } else {
      target = { courseId };
      const rows = await db
        .select({ displayOrder: quizzes.displayOrder })
        .from(quizzes)
        .where(eq(quizzes.courseId, courseId));
      displayOrder = Math.max(-1, ...rows.map((row) => row.displayOrder)) + 1;
    }
    this.validateQuizQuestions(courseId, course.teacherId, dto.questions);
    const { quiz, inserted } = await db.transaction(async (tx) => {
      const [createdQuiz] = await tx
        .insert(quizzes)
        .values({
          ...target,
          title: dto.title,
          displayOrder,
          timeLimitMinutes: dto.timeLimitMinutes ?? null,
          shuffleQuestions: dto.shuffleQuestions ?? false,
          shuffleOptions: dto.shuffleOptions ?? false,
          maxAttempts: dto.maxAttempts ?? null,
        })
        .returning();
      const syncedQuestions = await this.prepareQuestionsWithBankSync(
        tx,
        course.teacherId,
        course,
        dto.questions,
        dto.saveToBank === true,
      );
      const insertedQuestions = await this.insertQuizQuestions(
        createdQuiz.id,
        syncedQuestions,
        tx,
      );
      return { quiz: createdQuiz, inserted: insertedQuestions };
    });
    const imageUrls = await this.resolveQuestionImageUrls(inserted);
    await this.admin.audit(user.id, 'quiz.create', 'quiz', quiz.id, {
      courseId,
      title: quiz.title,
    });
    await this.usage.track({
      userId: user.id,
      role: user.role,
      event: 'teacher.quiz_created',
      entityId: quiz.id,
      metadata: { courseId },
    });
    return {
      ...serializeQuiz(quiz),
      questions: inserted.map((q) =>
        serializeTeacherQuizQuestion(q, q.imageKey ? imageUrls.get(q.imageKey) ?? null : null),
      ),
    };
  }

  async updateQuiz(user: TeacherActor, quizId: string, payload: QuizPayload) {
    const [quiz] = await db.select().from(quizzes).where(eq(quizzes.id, quizId));
    if (!quiz) throw new NotFoundException('Quiz not found');
    const courseId = await resolveQuizCourseId(quiz);
    if (!courseId) throw new NotFoundException('Course not found');
    const course = await assertCourseAccess(user, courseId);
    this.validateQuizQuestions(courseId, course.teacherId, payload.questions);
    const { updated, inserted } = await db.transaction(async (tx) => {
      const [updatedQuiz] = await tx
        .update(quizzes)
        .set({
          title: payload.title,
          ...(payload.timeLimitMinutes !== undefined
            ? { timeLimitMinutes: payload.timeLimitMinutes }
            : {}),
          ...(payload.shuffleQuestions !== undefined
            ? { shuffleQuestions: payload.shuffleQuestions }
            : {}),
          ...(payload.shuffleOptions !== undefined
            ? { shuffleOptions: payload.shuffleOptions }
            : {}),
          ...(payload.maxAttempts !== undefined ? { maxAttempts: payload.maxAttempts } : {}),
        })
        .where(eq(quizzes.id, quizId))
        .returning();
      await tx.delete(quizQuestions).where(eq(quizQuestions.quizId, quizId));
      await tx.delete(quizAttempts).where(eq(quizAttempts.quizId, quizId));
      await tx.delete(quizAttemptSessions).where(eq(quizAttemptSessions.quizId, quizId));
      const syncedQuestions = await this.prepareQuestionsWithBankSync(
        tx,
        course.teacherId,
        course,
        payload.questions,
        payload.saveToBank === true,
      );
      const insertedQuestions = await this.insertQuizQuestions(quizId, syncedQuestions, tx);
      return { updated: updatedQuiz, inserted: insertedQuestions };
    });
    const imageUrls = await this.resolveQuestionImageUrls(inserted);
    await this.admin.audit(user.id, 'quiz.update', 'quiz', quizId, {
      courseId,
      title: updated.title,
    });
    return {
      ...serializeQuiz(updated),
      questions: inserted.map((q) =>
        serializeTeacherQuizQuestion(q, q.imageKey ? imageUrls.get(q.imageKey) ?? null : null),
      ),
    };
  }

  async deleteQuiz(user: TeacherActor, quizId: string) {
    const [quiz] = await db.select().from(quizzes).where(eq(quizzes.id, quizId));
    if (!quiz) throw new NotFoundException('Quiz not found');
    const courseId = await resolveQuizCourseId(quiz);
    if (!courseId) throw new NotFoundException('Course not found');
    await assertCourseAccess(user, courseId);
    await db.delete(quizzes).where(eq(quizzes.id, quizId));
    await this.admin.audit(user.id, 'quiz.delete', 'quiz', quizId, {
      courseId,
      title: quiz.title,
    });
    return { ok: true };
  }

  async moveQuiz(user: TeacherActor, quizId: string, direction: 'up' | 'down') {
    const [quiz] = await db.select().from(quizzes).where(eq(quizzes.id, quizId));
    if (!quiz) throw new NotFoundException('Quiz not found');
    const courseId = await resolveQuizCourseId(quiz);
    if (!courseId) throw new NotFoundException('Course not found');
    await assertCourseAccess(user, courseId);
    if (!quiz.lessonId && !quiz.courseId) {
      throw new BadRequestException('Unit quizzes are ordered with module items');
    }
    const rows = await db
      .select({ id: quizzes.id })
      .from(quizzes)
      .where(
        quiz.lessonId
          ? eq(quizzes.lessonId, quiz.lessonId)
          : eq(quizzes.courseId, quiz.courseId!),
      )
      .orderBy(asc(quizzes.displayOrder), asc(quizzes.id));
    const ids = rows.map((row) => row.id);
    const index = ids.indexOf(quizId);
    const swapIndex = index + (direction === 'up' ? -1 : 1);
    if (index === -1 || swapIndex < 0 || swapIndex >= ids.length) {
      return { ok: true };
    }
    [ids[index], ids[swapIndex]] = [ids[swapIndex], ids[index]];
    await Promise.all(
      ids.map((id, order) =>
        db.update(quizzes).set({ displayOrder: order }).where(eq(quizzes.id, id)),
      ),
    );
    return { ok: true };
  }

  async quizSubmissions(
    user: TeacherActor,
    groupId: string,
    quizId: string,
    studentId?: string,
  ): Promise<TeacherQuizSubmissions> {
    const { group } = await assertOwnsGroup(user, groupId);
    const [quiz] = await db.select().from(quizzes).where(eq(quizzes.id, quizId));
    if (!quiz) throw new NotFoundException('Quiz not found');
    if ((await resolveQuizCourseId(quiz)) !== group.courseId) {
      throw new ForbiddenException('Quiz not in this group course');
    }
    if (quiz.lessonId) {
      const [lesson] = await db
        .select({ groupId: lessons.groupId })
        .from(lessons)
        .where(eq(lessons.id, quiz.lessonId));
      if (lesson && lesson.groupId !== null && lesson.groupId !== groupId) {
        throw new ForbiddenException('Quiz belongs to another group');
      }
    }
    const questions = await db
      .select()
      .from(quizQuestions)
      .where(eq(quizQuestions.quizId, quizId))
      .orderBy(asc(quizQuestions.displayOrder));
    const rows = await db
      .select({
        attempt: quizAttempts,
        student: {
          id: users.id,
          name: users.name,
          phoneNumber: users.phoneNumber,
        },
      })
      .from(quizAttempts)
      .innerJoin(users, eq(quizAttempts.studentId, users.id))
      .where(
        and(
          eq(quizAttempts.groupId, groupId),
          eq(quizAttempts.quizId, quizId),
          isNull(users.deletedAt),
          ...(studentId ? [eq(quizAttempts.studentId, studentId)] : []),
        ),
      )
      .orderBy(asc(quizAttempts.submittedAt));
    const imageUrls = await this.resolveQuestionImageUrls(questions);
    return {
      quiz: { id: quiz.id, title: quiz.title },
      questions: questions.map((q) =>
        serializeTeacherQuizQuestion(q, q.imageKey ? imageUrls.get(q.imageKey) ?? null : null),
      ),
      submissions: rows.map(({ attempt, student }) => ({
        id: attempt.id,
        student,
        score: attempt.score,
        maxScore: attempt.maxScore,
        pending: attempt.pending,
        answers: attempt.answersJson as Record<string, string>,
        writtenGrades: attempt.writtenGrades ?? null,
        submittedAt: attempt.submittedAt.toISOString(),
      })),
    };
  }

  async gradeQuizAttempt(
    user: TeacherActor,
    attemptId: string,
    grades: Record<string, number>,
  ) {
    const [attempt] = await db
      .select()
      .from(quizAttempts)
      .where(eq(quizAttempts.id, attemptId));
    if (!attempt) throw new NotFoundException('Attempt not found');
    const [quiz] = await db.select().from(quizzes).where(eq(quizzes.id, attempt.quizId));
    if (!quiz) throw new NotFoundException('Quiz not found');
    const courseId = await resolveQuizCourseId(quiz);
    if (!courseId) throw new NotFoundException('Course not found');
    await assertCourseAccess(user, courseId);

    const questions = await db
      .select()
      .from(quizQuestions)
      .where(eq(quizQuestions.quizId, attempt.quizId));
    const answers = attempt.answersJson as Record<string, string>;
    let score = 0;
    let maxScore = 0;
    for (const question of questions) {
      if (question.questionType === 'WRITTEN') {
        const value = grades[question.id];
        if (typeof value !== 'number') {
          throw new BadRequestException('Every written answer needs a grade');
        }
        const maxPoints = question.points ?? 10;
        if (value < 0 || value > maxPoints) {
          throw new BadRequestException(
            `Grade for question ${question.id} must be between 0 and ${maxPoints}`,
          );
        }
        score += value;
        maxScore += maxPoints;
      } else {
        maxScore += question.points;
        if (
          answers[question.id] !== undefined &&
          answers[question.id].trim().toLowerCase() ===
            question.correctAnswer.trim().toLowerCase()
        ) {
          score += question.points;
        }
      }
    }
    const [updated] = await db
      .update(quizAttempts)
      .set({ score, maxScore, pending: false, writtenGrades: grades })
      .where(eq(quizAttempts.id, attemptId))
      .returning();
    return serializeQuizAttempt(updated);
  }

  private async upsertQuizFor(
    target: { lessonId?: string; moduleId?: string; courseId?: string },
    courseId: string,
    payload: QuizPayload,
  ) {
    const [course] = await db
      .select({
        teacherId: courses.teacherId,
        gradeId: courses.gradeId,
        categoryId: courses.categoryId,
      })
      .from(courses)
      .where(and(eq(courses.id, courseId), isNull(courses.deletedAt)))
      .limit(1);
    if (!course) throw new NotFoundException('Course not found');

    this.validateQuizQuestions(courseId, course.teacherId, payload.questions);

    const { quiz, inserted } = await db.transaction(async (tx) => {
      const targetCondition = target.lessonId
        ? eq(quizzes.lessonId, target.lessonId)
        : target.moduleId
          ? eq(quizzes.moduleId, target.moduleId)
          : eq(quizzes.courseId, target.courseId!);
      let quizRow = (await tx.select().from(quizzes).where(targetCondition))[0];
      if (!quizRow) {
        const displayOrder = target.moduleId
          ? (
              await tx
                .select({ id: lessons.id })
                .from(lessons)
                .where(and(eq(lessons.moduleId, target.moduleId), isNull(lessons.groupId)))
            ).length
          : 0;
        quizRow = (
          await tx
            .insert(quizzes)
            .values({
              ...target,
              title: payload.title,
              displayOrder,
              timeLimitMinutes: payload.timeLimitMinutes ?? null,
              shuffleQuestions: payload.shuffleQuestions ?? false,
              shuffleOptions: payload.shuffleOptions ?? false,
              maxAttempts: payload.maxAttempts ?? null,
            })
            .returning()
        )[0];
      } else {
        quizRow = (
          await tx
            .update(quizzes)
            .set({
              title: payload.title,
              ...(payload.timeLimitMinutes !== undefined
                ? { timeLimitMinutes: payload.timeLimitMinutes }
                : {}),
              ...(payload.shuffleQuestions !== undefined
                ? { shuffleQuestions: payload.shuffleQuestions }
                : {}),
              ...(payload.shuffleOptions !== undefined
                ? { shuffleOptions: payload.shuffleOptions }
                : {}),
              ...(payload.maxAttempts !== undefined
                ? { maxAttempts: payload.maxAttempts }
                : {}),
            })
            .where(eq(quizzes.id, quizRow.id))
            .returning()
        )[0];
        await tx.delete(quizQuestions).where(eq(quizQuestions.quizId, quizRow.id));
        await tx.delete(quizAttempts).where(eq(quizAttempts.quizId, quizRow.id));
        await tx.delete(quizAttemptSessions).where(eq(quizAttemptSessions.quizId, quizRow.id));
      }

      const syncedQuestions = await this.prepareQuestionsWithBankSync(
        tx,
        course.teacherId,
        course,
        payload.questions,
        payload.saveToBank === true,
      );
      const insertedQuestions = await this.insertQuizQuestions(
        quizRow.id,
        syncedQuestions,
        tx,
      );
      return { quiz: quizRow, inserted: insertedQuestions };
    });

    const imageUrls = await this.resolveQuestionImageUrls(inserted);

    return {
      ...serializeQuiz(quiz),
      questions: inserted.map((q) =>
        serializeTeacherQuizQuestion(q, q.imageKey ? imageUrls.get(q.imageKey) ?? null : null),
      ),
    };
  }

  // ---------- Homework ----------

  async createHomework(user: TeacherActor, lessonId: string, dto: CreateHomeworkDto) {
    const { course, lesson } = await assertOwnsLesson(user, lessonId);

    if (dto.r2ObjectKey) {
      const trimmedKey = dto.r2ObjectKey.trim();
      const validPrefix1 = `courses/${course.id}/lessons/${lessonId}/`;
      const validPrefix2 = `courses/${course.id}/`;
      if (!trimmedKey.startsWith(validPrefix1) && !trimmedKey.startsWith(validPrefix2)) {
        throw new ForbiddenException('Invalid storage key prefix');
      }
    }

    if (dto.groupId) {
      const { group } = await assertOwnsGroup(user, dto.groupId);
      if (group.courseId !== course.id) {
        throw new ForbiddenException('Group does not belong to this course');
      }
    }

    if (lesson.groupId !== null && dto.groupId && dto.groupId !== lesson.groupId) {
      throw new BadRequestException('Homework group does not match lesson group');
    }

    const targetGroupId = dto.groupId ?? lesson.groupId ?? null;

    if (dto.fileSizeBytes && dto.fileSizeBytes > 0) {
      await this.entitlementsService.assertCanUploadStorage(user.id, dto.fileSizeBytes);
    }

    let displayOrder = dto.displayOrder;
    if (displayOrder === undefined) {
      const existing = await db
        .select({ displayOrder: homework.displayOrder })
        .from(homework)
        .where(eq(homework.lessonId, lessonId));
      displayOrder = Math.max(-1, ...existing.map((h) => h.displayOrder)) + 1;
    }

    const [created] = await db
      .insert(homework)
      .values({
        lessonId,
        groupId: targetGroupId,
        title: dto.title.trim(),
        instructions: dto.instructions?.trim() || null,
        attachmentType: dto.attachmentType ?? 'NONE',
        r2ObjectKey: dto.r2ObjectKey?.trim() || null,
        url: dto.url?.trim() || null,
        fileSizeBytes: dto.fileSizeBytes ?? null,
        mimeType: dto.mimeType?.trim() || null,
        maxScore: dto.maxScore ?? 10,
        displayOrder,
      })
      .returning();

    if (targetGroupId && (dto as any).dueDate) {
      const dueDateVal = new Date((dto as any).dueDate);
      await db.insert(groupHomeworkAccess).values({
        groupId: targetGroupId,
        homeworkId: created.id,
        dueDate: dueDateVal,
        isHidden: false,
      });
      const enrolled = await db
        .select({ id: groupStudents.studentId })
        .from(groupStudents)
        .innerJoin(users, eq(groupStudents.studentId, users.id))
        .where(and(eq(groupStudents.groupId, targetGroupId), isNull(users.deletedAt)));
      const formattedDate = dueDateVal.toISOString().slice(0, 10);
      const message = `تم نشر واجب جديد «${created.title}» - موعد التسليم: ${formattedDate}`;
      if (this.dispatcher) {
        await this.dispatcher.dispatch({
          teacherId: course.teacherId,
          groupId: targetGroupId,
          eventType: 'NEW_HOMEWORK',
          message,
          recipientUserIds: enrolled.map((s) => s.id),
        });
      } else {
        await Promise.all(
          enrolled.map((s) => this.notifications.sendInApp(s.id, message, 'TEACHER')),
        );
      }
    }

    await this.entitlementsService.invalidateCache(course.teacherId);
    await this.admin.audit(user.id, 'homework.create', 'homework', created.id, {
      lessonId,
      title: created.title,
      maxScore: created.maxScore,
    });
    await this.usage.track({
      userId: user.id,
      role: user.role,
      event: 'teacher.homework_created',
      entityId: created.id,
      metadata: { lessonId },
    });
    return serializeHomework(created);
  }

  async getLessonHomework(user: TeacherActor, lessonId: string, groupId?: string) {
    const { lesson } = await assertOwnsLesson(user, lessonId);
    if (groupId && lesson.groupId !== null && lesson.groupId !== groupId) {
      throw new ForbiddenException('Lesson belongs to another group');
    }

    const rows = await db
      .select()
      .from(homework)
      .where(
        and(
          eq(homework.lessonId, lessonId),
          groupId ? or(isNull(homework.groupId), eq(homework.groupId, groupId)) : sql`true`,
        ),
      )
      .orderBy(asc(homework.displayOrder), asc(homework.createdAt));

    if (!groupId) {
      return rows.map((r) => serializeHomework(r));
    }

    const accessRows = rows.length
      ? await db
          .select()
          .from(groupHomeworkAccess)
          .where(
            and(
              eq(groupHomeworkAccess.groupId, groupId),
              inArray(groupHomeworkAccess.homeworkId, rows.map((h) => h.id)),
            ),
          )
      : [];
    const accessMap = new Map(accessRows.map((a) => [a.homeworkId, a]));
    return rows.map((r) => {
      const access = accessMap.get(r.id);
      return serializeHomework(r, {
        dueDate: access?.dueDate ?? null,
        isHidden: access?.isHidden ?? false,
      });
    });
  }

  async updateHomework(user: TeacherActor, homeworkId: string, dto: UpdateHomeworkDto) {
    const { homework: existing, course, lesson } = await assertOwnsHomework(user, homeworkId);

    if (dto.r2ObjectKey) {
      const trimmedKey = dto.r2ObjectKey.trim();
      const validPrefix1 = `courses/${course.id}/lessons/${lesson.id}/`;
      const validPrefix2 = `courses/${course.id}/`;
      if (!trimmedKey.startsWith(validPrefix1) && !trimmedKey.startsWith(validPrefix2)) {
        throw new ForbiddenException('Invalid storage key prefix');
      }
    }

    if (dto.fileSizeBytes !== undefined && dto.fileSizeBytes !== null) {
      const existingBytes = existing.fileSizeBytes ?? 0;
      const diff = dto.fileSizeBytes - existingBytes;
      if (diff > 0) {
        await this.entitlementsService.assertCanUploadStorage(user.id, diff);
      }
    }

    const patch: Partial<typeof homework.$inferInsert> = {};
    if (dto.title !== undefined) patch.title = dto.title.trim();
    if (dto.instructions !== undefined) patch.instructions = dto.instructions?.trim() || null;
    if (dto.attachmentType !== undefined) patch.attachmentType = dto.attachmentType;
    if (dto.r2ObjectKey !== undefined) patch.r2ObjectKey = dto.r2ObjectKey?.trim() || null;
    if (dto.url !== undefined) patch.url = dto.url?.trim() || null;
    if (dto.fileSizeBytes !== undefined) patch.fileSizeBytes = dto.fileSizeBytes;
    if (dto.mimeType !== undefined) patch.mimeType = dto.mimeType?.trim() || null;
    if (dto.maxScore !== undefined) patch.maxScore = dto.maxScore;
    if (dto.displayOrder !== undefined) patch.displayOrder = dto.displayOrder;

    const [updated] = await db
      .update(homework)
      .set(patch)
      .where(eq(homework.id, homeworkId))
      .returning();

    if (
      existing.r2ObjectKey &&
      patch.r2ObjectKey !== undefined &&
      existing.r2ObjectKey !== patch.r2ObjectKey
    ) {
      if (existing.r2ObjectKey.startsWith(`courses/${course.id}/`)) {
        try {
          await this.storage.deleteObject(existing.r2ObjectKey);
        } catch (err) {
          logger.warn(
            { err, key: existing.r2ObjectKey },
            'failed to delete old homework attachment',
          );
        }
      }
    }

    await this.entitlementsService.invalidateCache(course.teacherId);
    await this.admin.audit(user.id, 'homework.update', 'homework', homeworkId, {
      title: updated.title,
    });
    return serializeHomework(updated);
  }

  async deleteHomework(user: TeacherActor, homeworkId: string) {
    const { homework: existing, course } = await assertOwnsHomework(user, homeworkId);

    await db.delete(homework).where(eq(homework.id, homeworkId));

    if (existing.r2ObjectKey && existing.r2ObjectKey.startsWith(`courses/${course.id}/`)) {
      try {
        await this.storage.deleteObject(existing.r2ObjectKey);
      } catch (err) {
        logger.warn({ err, key: existing.r2ObjectKey }, 'failed to delete homework attachment');
      }
    }

    await this.entitlementsService.invalidateCache(course.teacherId);
    await this.admin.audit(user.id, 'homework.delete', 'homework', homeworkId, {
      title: existing.title,
    });
    return { success: true };
  }

  async setGroupHomeworkAccess(
    user: TeacherActor,
    groupId: string,
    homeworkId: string,
    dto: SetGroupHomeworkAccessDto,
  ) {
    const { group } = await assertOwnsGroup(user, groupId);

    const [hw] = await db.select().from(homework).where(eq(homework.id, homeworkId));
    if (!hw) throw new NotFoundException('Homework not found');

    const [row] = await db
      .select({ lesson: lessons, module: modules })
      .from(lessons)
      .innerJoin(modules, eq(lessons.moduleId, modules.id))
      .where(eq(lessons.id, hw.lessonId));
    if (!row || row.module.courseId !== group.courseId) {
      throw new ForbiddenException('Homework not in this group course');
    }
    if (row.lesson.groupId !== null && row.lesson.groupId !== groupId) {
      throw new ForbiddenException('Lesson belongs to another group');
    }

    if (hw.groupId && hw.groupId !== groupId) {
      throw new ForbiddenException('Homework is scoped to another group');
    }

    const dueDateVal =
      dto.dueDate !== undefined ? (dto.dueDate ? new Date(dto.dueDate) : null) : null;
    const isHiddenVal = dto.isHidden ?? false;

    const [access] = await db
      .insert(groupHomeworkAccess)
      .values({
        groupId,
        homeworkId,
        dueDate: dueDateVal,
        isHidden: isHiddenVal,
      })
      .onConflictDoUpdate({
        target: [groupHomeworkAccess.groupId, groupHomeworkAccess.homeworkId],
        set: {
          ...(dto.dueDate !== undefined ? { dueDate: dueDateVal } : {}),
          ...(dto.isHidden !== undefined ? { isHidden: dto.isHidden } : {}),
        },
      })
      .returning();

    if (dueDateVal && !access.isHidden) {
      const enrolled = await db
        .select({ id: groupStudents.studentId })
        .from(groupStudents)
        .innerJoin(users, eq(groupStudents.studentId, users.id))
        .where(and(eq(groupStudents.groupId, groupId), isNull(users.deletedAt)));
      const formattedDate = dueDateVal.toISOString().slice(0, 10);
      const message = `تم نشر واجب جديد «${hw.title}» - موعد التسليم: ${formattedDate}`;
      await Promise.all(
        enrolled.map((s) => this.notifications.sendInApp(s.id, message, 'TEACHER')),
      );
    }

    return serializeGroupHomeworkAccess(access);
  }

  async getHomeworkSubmissions(
    user: TeacherActor,
    groupId: string,
    homeworkId: string,
  ): Promise<HomeworkRosterSummaryDto> {
    const { group } = await assertOwnsGroup(user, groupId);

    const [hw] = await db.select().from(homework).where(eq(homework.id, homeworkId));
    if (!hw) throw new NotFoundException('Homework not found');

    const [row] = await db
      .select({ lesson: lessons, module: modules })
      .from(lessons)
      .innerJoin(modules, eq(lessons.moduleId, modules.id))
      .where(eq(lessons.id, hw.lessonId));
    if (!row || row.module.courseId !== group.courseId) {
      throw new ForbiddenException('Homework does not belong to group course');
    }
    if (row.lesson.groupId !== null && row.lesson.groupId !== groupId) {
      throw new ForbiddenException('Lesson belongs to another group');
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

    const enrolledStudents = await db
      .select({ id: users.id, name: users.name })
      .from(groupStudents)
      .innerJoin(users, eq(groupStudents.studentId, users.id))
      .where(and(eq(groupStudents.groupId, groupId), isNull(users.deletedAt)))
      .orderBy(asc(users.name));

    const subs = await db
      .select()
      .from(homeworkSubmissions)
      .where(
        and(
          eq(homeworkSubmissions.homeworkId, homeworkId),
          eq(homeworkSubmissions.groupId, groupId),
        ),
      );

    const subMap = new Map(subs.map((s) => [s.studentId, s]));

    const rosterSubmissions = enrolledStudents.map((st) => {
      const sub = subMap.get(st.id);
      return {
        studentId: st.id,
        studentName: st.name,
        submission: sub
          ? serializeHomeworkSubmission(sub, { studentName: st.name, maxScore: hw.maxScore })
          : null,
      };
    });

    const totalEnrolled = enrolledStudents.length;
    let graded = 0;
    let pendingReview = 0;
    let revisionRequested = 0;
    let late = 0;
    let submissionCount = 0;

    for (const item of rosterSubmissions) {
      if (item.submission) {
        submissionCount++;
        if (item.submission.status === 'GRADED') graded++;
        if (item.submission.status === 'SUBMITTED') pendingReview++;
        if (item.submission.status === 'REVISION_REQUESTED') revisionRequested++;
        if (item.submission.isLate) late++;
      }
    }

    const submitted = graded + pendingReview;
    const notSubmitted = Math.max(0, totalEnrolled - submissionCount);

    return {
      homework: serializeHomework(hw, {
        dueDate: access?.dueDate ?? null,
        isHidden: access?.isHidden ?? false,
      }),
      stats: {
        totalEnrolled,
        submitted,
        graded,
        pendingReview,
        revisionRequested,
        notSubmitted,
        late,
      },
      submissions: rosterSubmissions,
    };
  }

  async gradeHomeworkSubmission(
    user: TeacherActor,
    groupId: string,
    homeworkId: string,
    studentId: string,
    dto: GradeHomeworkSubmissionDto,
  ): Promise<HomeworkSubmissionDto> {
    await assertOwnsGroup(user, groupId);

    const [hw] = await db.select().from(homework).where(eq(homework.id, homeworkId));
    if (!hw) throw new NotFoundException('Homework not found');

    const [sub] = await db
      .select()
      .from(homeworkSubmissions)
      .where(
        and(
          eq(homeworkSubmissions.homeworkId, homeworkId),
          eq(homeworkSubmissions.groupId, groupId),
          eq(homeworkSubmissions.studentId, studentId),
        ),
      );
    if (!sub) throw new NotFoundException('Submission not found');

    let patch: Partial<typeof homeworkSubmissions.$inferInsert>;
    let studentMessage: string;

    if (dto.action === 'SAVE_GRADE') {
      if (
        dto.score === undefined ||
        dto.score === null ||
        typeof dto.score !== 'number' ||
        !Number.isInteger(dto.score) ||
        dto.score < 0 ||
        dto.score > hw.maxScore
      ) {
        throw new BadRequestException(
          `Score is required and must be an integer between 0 and ${hw.maxScore}`,
        );
      }
      patch = {
        status: 'GRADED',
        score: dto.score,
        teacherFeedback: dto.teacherFeedback?.trim() || null,
        gradedAt: new Date(),
      };
      studentMessage = `تم تصحيح واجب «${hw.title}» - الدرجة: ${dto.score}/${hw.maxScore}`;
    } else if (dto.action === 'REQUEST_REVISION') {
      const feedback = dto.teacherFeedback?.trim();
      if (!feedback) {
        throw new BadRequestException('Teacher feedback is required to request revision');
      }
      patch = {
        status: 'REVISION_REQUESTED',
        score: null,
        teacherFeedback: feedback,
        gradedAt: null,
      };
      studentMessage = `طلب المعلم تعديل واجب «${hw.title}»: ${feedback}`;
    } else {
      throw new BadRequestException('Invalid action');
    }

    const [updated] = await db
      .update(homeworkSubmissions)
      .set(patch)
      .where(eq(homeworkSubmissions.id, sub.id))
      .returning();

    const { course: hwCourse } = await assertOwnsGroup(user, groupId);
    const linkedParents = await db
      .select({ parentId: parentStudents.parentId })
      .from(parentStudents)
      .where(and(eq(parentStudents.studentId, studentId), isNull(parentStudents.deletedAt)));

    if (this.dispatcher) {
      await this.dispatcher.dispatch({
        teacherId: hwCourse.teacherId,
        groupId,
        eventType: 'HOMEWORK_GRADED',
        message: studentMessage,
        recipientUserIds: [studentId, ...linkedParents.map((p) => p.parentId)],
      });
    } else {
      await this.notifications.sendInApp(studentId, studentMessage, 'TEACHER');
      await Promise.all(
        linkedParents.map((p) =>
          this.notifications.sendInApp(p.parentId, studentMessage, 'PARENT'),
        ),
      );
    }

    const [studentUser] = await db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, studentId));

    if (dto.action === 'SAVE_GRADE') {
      await this.admin.audit(user.id, 'homework.grade', 'homework_submission', sub.id, {
        homeworkId,
        studentId,
        groupId,
        score: dto.score,
        maxScore: hw.maxScore,
      });
    } else {
      await this.admin.audit(user.id, 'homework.revision_request', 'homework_submission', sub.id, {
        homeworkId,
        studentId,
        groupId,
      });
    }

    return serializeHomeworkSubmission(updated, {
      studentName: studentUser?.name,
      maxScore: hw.maxScore,
    });
  }
}
