import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db';
import {
  courses,
  grades,
  lessons,
  modules,
  questionBankItems,
  quizAttemptSessions,
  quizQuestions,
  quizzes,
} from '../../db/schema';
import {
  CreateQuestionBankItemDto,
  ImportFromQuestionBankDto,
  QuestionDifficultyEnum,
  UpdateQuestionBankItemDto,
} from '../../lib/schemas';
import {
  serializeQuestionBankItem,
  serializeQuiz,
  serializeTeacherQuizQuestion,
} from '../../lib/serializers';
import type {
  ImportFromQuestionBankResponse,
  QuestionBankItemDto,
} from '../../../shared/api';
import { AdminService } from '../admin/admin.service';
import { StorageService } from '../storage/storage.service';

const uuidSchema = z.uuid();

function shuffleArray<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

@Injectable()
export class QuestionBankService {
  constructor(
    private readonly storage: StorageService,
    @Inject(forwardRef(() => AdminService))
    private readonly admin: AdminService,
  ) {}

  private async resolveGradeName(gradeId: string | null): Promise<string | null> {
    if (!gradeId) return null;
    const [grade] = await db
      .select({ id: grades.id, name: grades.name })
      .from(grades)
      .where(eq(grades.id, gradeId))
      .limit(1);
    if (!grade) {
      throw new BadRequestException('Invalid gradeId');
    }
    return grade.name;
  }

  private async assertOwnsImageKey(teacherId: string, imageKey: string | null) {
    if (!imageKey) return;
    if (imageKey.startsWith(`question-bank/${teacherId}/`)) {
      return;
    }
    const match = /^courses\/([0-9a-f-]{36})\/quiz\//i.exec(imageKey);
    if (match) {
      const courseId = match[1];
      const [course] = await db
        .select({ teacherId: courses.teacherId })
        .from(courses)
        .where(and(eq(courses.id, courseId), isNull(courses.deletedAt)))
        .limit(1);
      if (course && course.teacherId === teacherId) {
        return;
      }
    }
    throw new ForbiddenException('Question image does not belong to you');
  }

  private async resolveImageUrls(
    keys: Array<string | null | undefined>,
  ): Promise<Map<string, string | null>> {
    const imageUrls = new Map<string, string | null>();
    for (const key of new Set(keys.filter((k): k is string => !!k))) {
      try {
        imageUrls.set(key, await this.storage.presignedGet(key));
      } catch {
        imageUrls.set(key, null);
      }
    }
    return imageUrls;
  }

  private validateMergedQuestion(item: {
    questionType: 'MCQ' | 'TRUE_FALSE' | 'WRITTEN';
    prompt: string;
    imageKey?: string | null;
    options: string[] | null;
    correctAnswer: string;
  }) {
    if (!item.prompt.trim() && !item.imageKey) {
      throw new BadRequestException('A question needs text or an image');
    }
    if (item.questionType === 'MCQ') {
      if (!item.options || item.options.length < 2 || item.options.length > 4) {
        throw new BadRequestException('MCQ questions need 2–4 options');
      }
      if (!item.options.includes(item.correctAnswer)) {
        throw new BadRequestException('correctAnswer must be one of options');
      }
    } else if (item.questionType === 'TRUE_FALSE') {
      if (!['true', 'false'].includes(item.correctAnswer.toLowerCase())) {
        throw new BadRequestException('TRUE_FALSE correctAnswer must be true/false');
      }
    }
  }

  async list(
    teacherId: string,
    filters: {
      search?: string;
      subject?: string;
      gradeId?: string;
      difficulty?: string;
      tag?: string;
    },
  ): Promise<QuestionBankItemDto[]> {
    const conditions: SQL[] = [eq(questionBankItems.teacherId, teacherId)];

    if (filters.gradeId?.trim()) {
      const parsedGrade = uuidSchema.safeParse(filters.gradeId.trim());
      if (!parsedGrade.success) {
        throw new BadRequestException('Invalid gradeId');
      }
      conditions.push(eq(questionBankItems.gradeId, parsedGrade.data));
    }

    if (filters.difficulty?.trim()) {
      const parsedDiff = QuestionDifficultyEnum.safeParse(filters.difficulty.trim());
      if (!parsedDiff.success) {
        throw new BadRequestException('Invalid difficulty');
      }
      conditions.push(eq(questionBankItems.difficulty, parsedDiff.data));
    }

    if (filters.subject?.trim()) {
      conditions.push(
        eq(sql`lower(${questionBankItems.subject})`, filters.subject.trim().toLowerCase()),
      );
    }

    if (filters.tag?.trim()) {
      conditions.push(
        sql`${questionBankItems.tags} @> ${JSON.stringify([filters.tag.trim()])}::jsonb`,
      );
    }

    if (filters.search?.trim()) {
      const pattern = `%${escapeLike(filters.search.trim())}%`;
      conditions.push(
        or(
          ilike(questionBankItems.prompt, pattern),
          ilike(questionBankItems.subject, pattern),
          ilike(questionBankItems.explanation, pattern),
        )!,
      );
    }

    const rows = await db
      .select({
        item: questionBankItems,
        gradeName: grades.name,
      })
      .from(questionBankItems)
      .leftJoin(grades, eq(questionBankItems.gradeId, grades.id))
      .where(and(...conditions))
      .orderBy(desc(questionBankItems.updatedAt), desc(questionBankItems.createdAt));

    const imageUrls = await this.resolveImageUrls(rows.map((r) => r.item.imageKey));

    return rows.map((r) =>
      serializeQuestionBankItem(
        r.item,
        r.gradeName ?? null,
        r.item.imageKey ? imageUrls.get(r.item.imageKey) ?? null : null,
      ),
    );
  }

  async create(
    teacherId: string,
    dto: z.infer<typeof CreateQuestionBankItemDto>,
  ): Promise<QuestionBankItemDto> {
    const gradeId = dto.gradeId ?? null;
    const gradeName = await this.resolveGradeName(gradeId);
    const imageKey = dto.imageKey?.trim() ? dto.imageKey.trim() : null;
    await this.assertOwnsImageKey(teacherId, imageKey);

    const [created] = await db
      .insert(questionBankItems)
      .values({
        teacherId,
        subject: dto.subject ?? null,
        gradeId,
        difficulty: dto.difficulty,
        tags: dto.tags,
        questionType: dto.questionType,
        prompt: dto.prompt,
        imageKey,
        options: dto.options ?? null,
        correctAnswer: dto.correctAnswer,
        explanation: dto.explanation ?? null,
        points: dto.points,
      })
      .returning();

    await this.admin.audit(
      teacherId,
      'question_bank.create',
      'question_bank_item',
      created.id,
      { questionType: created.questionType, difficulty: created.difficulty },
    );

    const imageUrls = await this.resolveImageUrls([created.imageKey]);
    return serializeQuestionBankItem(
      created,
      gradeName,
      created.imageKey ? imageUrls.get(created.imageKey) ?? null : null,
    );
  }

  async update(
    teacherId: string,
    id: string,
    dto: z.infer<typeof UpdateQuestionBankItemDto>,
  ): Promise<QuestionBankItemDto> {
    const [existing] = await db
      .select()
      .from(questionBankItems)
      .where(eq(questionBankItems.id, id))
      .limit(1);
    if (!existing) {
      throw new NotFoundException('Question bank item not found');
    }
    if (existing.teacherId !== teacherId) {
      throw new ForbiddenException('Not your question bank item');
    }

    const nextType = dto.questionType ?? existing.questionType;
    const nextPrompt = dto.prompt !== undefined ? dto.prompt : existing.prompt;
    const nextImageKey =
      dto.imageKey !== undefined
        ? dto.imageKey?.trim()
          ? dto.imageKey.trim()
          : null
        : existing.imageKey;
    if (dto.imageKey !== undefined) {
      await this.assertOwnsImageKey(teacherId, nextImageKey);
    }
    const nextOptions =
      nextType === 'MCQ'
        ? dto.options !== undefined
          ? dto.options
          : existing.options
        : null;
    const rawCorrect =
      dto.correctAnswer !== undefined ? dto.correctAnswer : existing.correctAnswer;
    const nextCorrect =
      nextType === 'TRUE_FALSE' ? rawCorrect.toLowerCase() : rawCorrect;
    const nextSubject =
      dto.subject !== undefined
        ? dto.subject?.trim()
          ? dto.subject.trim()
          : null
        : existing.subject;
    const nextGradeId =
      dto.gradeId !== undefined ? dto.gradeId : existing.gradeId;

    this.validateMergedQuestion({
      questionType: nextType,
      prompt: nextPrompt,
      imageKey: nextImageKey,
      options: nextOptions,
      correctAnswer: nextCorrect,
    });

    const gradeName = await this.resolveGradeName(nextGradeId);

    const [updated] = await db
      .update(questionBankItems)
      .set({
        subject: nextSubject,
        gradeId: nextGradeId,
        difficulty: dto.difficulty ?? existing.difficulty,
        tags: dto.tags ?? existing.tags,
        questionType: nextType,
        prompt: nextPrompt,
        imageKey: nextImageKey,
        options: nextOptions,
        correctAnswer: nextCorrect,
        explanation:
          dto.explanation !== undefined ? dto.explanation : existing.explanation,
        points: dto.points ?? existing.points,
        updatedAt: new Date(),
      })
      .where(eq(questionBankItems.id, id))
      .returning();

    await this.admin.audit(
      teacherId,
      'question_bank.update',
      'question_bank_item',
      id,
      { questionType: updated.questionType, difficulty: updated.difficulty },
    );

    const imageUrls = await this.resolveImageUrls([updated.imageKey]);
    return serializeQuestionBankItem(
      updated,
      gradeName,
      updated.imageKey ? imageUrls.get(updated.imageKey) ?? null : null,
    );
  }

  async remove(teacherId: string, id: string): Promise<{ ok: true }> {
    const [existing] = await db
      .select()
      .from(questionBankItems)
      .where(eq(questionBankItems.id, id))
      .limit(1);
    if (!existing) {
      throw new NotFoundException('Question bank item not found');
    }
    if (existing.teacherId !== teacherId) {
      throw new ForbiddenException('Not your question bank item');
    }

    await db.delete(questionBankItems).where(eq(questionBankItems.id, id));
    await this.admin.audit(
      teacherId,
      'question_bank.delete',
      'question_bank_item',
      id,
      {},
    );

    return { ok: true };
  }

  private async resolveQuizCourseId(quiz: typeof quizzes.$inferSelect): Promise<string | null> {
    if (quiz.courseId) return quiz.courseId;
    if (quiz.moduleId) {
      const [mod] = await db
        .select({ courseId: modules.courseId })
        .from(modules)
        .where(eq(modules.id, quiz.moduleId))
        .limit(1);
      return mod?.courseId ?? null;
    }
    if (quiz.lessonId) {
      const [lesson] = await db
        .select({ moduleId: lessons.moduleId })
        .from(lessons)
        .where(eq(lessons.id, quiz.lessonId))
        .limit(1);
      if (!lesson) return null;
      const [mod] = await db
        .select({ courseId: modules.courseId })
        .from(modules)
        .where(eq(modules.id, lesson.moduleId))
        .limit(1);
      return mod?.courseId ?? null;
    }
    return null;
  }

  async importFromBank(
    teacherId: string,
    quizId: string,
    dto: z.infer<typeof ImportFromQuestionBankDto>,
  ): Promise<ImportFromQuestionBankResponse> {
    const [quiz] = await db
      .select()
      .from(quizzes)
      .where(eq(quizzes.id, quizId))
      .limit(1);
    if (!quiz) {
      throw new NotFoundException('Quiz not found');
    }

    const courseId = await this.resolveQuizCourseId(quiz);
    if (!courseId) {
      throw new NotFoundException('Course not found');
    }

    const [course] = await db
      .select()
      .from(courses)
      .where(and(eq(courses.id, courseId), isNull(courses.deletedAt)))
      .limit(1);
    if (!course) {
      throw new NotFoundException('Course not found');
    }
    if (course.teacherId !== teacherId) {
      throw new ForbiddenException('Not your course');
    }

    const { importedCount, allQuestions } = await db.transaction(async (tx) => {
      let selectedItems: Array<typeof questionBankItems.$inferSelect> = [];

      if (dto.itemIds?.length) {
        const uniqueIds = [...new Set(dto.itemIds)];
        const found = await tx
          .select()
          .from(questionBankItems)
          .where(inArray(questionBankItems.id, uniqueIds));

        for (const row of found) {
          if (row.teacherId !== teacherId) {
            throw new ForbiddenException('Not your question bank item');
          }
        }
        if (found.length !== uniqueIds.length) {
          throw new NotFoundException('Question bank item not found');
        }
        const byId = new Map(found.map((r) => [r.id, r]));
        selectedItems = uniqueIds.map((id) => byId.get(id)!);
      } else if (dto.randomCount) {
        const conditions: SQL[] = [eq(questionBankItems.teacherId, teacherId)];
        if (dto.subject?.trim()) {
          conditions.push(
            eq(sql`lower(${questionBankItems.subject})`, dto.subject.trim().toLowerCase()),
          );
        }
        if (dto.gradeId) {
          conditions.push(eq(questionBankItems.gradeId, dto.gradeId));
        }
        if (dto.difficulty) {
          conditions.push(eq(questionBankItems.difficulty, dto.difficulty));
        }
        if (dto.tag?.trim()) {
          conditions.push(
            sql`${questionBankItems.tags} @> ${JSON.stringify([dto.tag.trim()])}::jsonb`,
          );
        }

        const matching = await tx
          .select()
          .from(questionBankItems)
          .where(and(...conditions));
        if (!matching.length) {
          throw new BadRequestException('No matching questions found in your question bank');
        }
        selectedItems = shuffleArray(matching).slice(0, dto.randomCount);
      }

      const existing = await tx
        .select()
        .from(quizQuestions)
        .where(eq(quizQuestions.quizId, quizId))
        .orderBy(asc(quizQuestions.displayOrder), asc(quizQuestions.id));

      const nextOrder = existing.length
        ? Math.max(...existing.map((q) => q.displayOrder)) + 1
        : 0;

      const inserted = selectedItems.length
        ? await tx
            .insert(quizQuestions)
            .values(
              selectedItems.map((item, idx) => ({
                quizId,
                bankItemId: item.id,
                questionType: item.questionType,
                prompt: item.prompt,
                imageKey: item.imageKey ?? null,
                options: item.options,
                correctAnswer: item.correctAnswer,
                explanation: item.explanation,
                points: item.points,
                displayOrder: nextOrder + idx,
              })),
            )
            .returning()
        : [];

      // Clear unsubmitted attempt sessions so stale questionOrder does not omit newly imported questions
      await tx
        .delete(quizAttemptSessions)
        .where(
          and(
            eq(quizAttemptSessions.quizId, quizId),
            isNull(quizAttemptSessions.submittedAt),
          ),
        );

      const updatedQuestions = [...existing, ...inserted].sort(
        (a, b) => a.displayOrder - b.displayOrder || a.id.localeCompare(b.id),
      );

      return { importedCount: inserted.length, allQuestions: updatedQuestions };
    });

    const imageUrls = await this.resolveImageUrls(allQuestions.map((q) => q.imageKey));

    await this.admin.audit(teacherId, 'quiz.import_from_bank', 'quiz', quizId, {
      courseId,
      importedCount,
    });

    return {
      importedCount,
      quiz: {
        ...serializeQuiz(quiz),
        questions: allQuestions.map((q) =>
          serializeTeacherQuizQuestion(
            q,
            q.imageKey ? imageUrls.get(q.imageKey) ?? null : null,
          ),
        ),
      },
    };
  }
}
