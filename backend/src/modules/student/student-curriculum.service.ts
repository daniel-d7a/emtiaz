import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { db } from '../../db';
import {
  groupLessonAccess,
  groupQuizAccess,
  lessonAttachments,
  lessonCompletions,
  lessons,
  modules,
  quizAttempts,
  quizzes,
  users,
} from '../../db/schema';
import { StorageService } from '../storage/storage.service';
import { UsageService } from '../analytics/usage.service';
import {
  serializeCourse,
  serializeLesson,
  serializeModule,
  serializeQuiz,
  serializeQuizAttempt,
  serializeStudentAttachment,
} from '../../lib/serializers';
import type { StudentCurriculum, StudentLessonView } from '../../../shared/api';
import { assertEnrolled, lessonEnrollments, lessonUnlocked } from './student-access';

/** Handles student curriculum browsing, lesson views, and lesson completion state. */
@Injectable()
export class StudentCurriculumService {
  constructor(
    private readonly storage: StorageService,
    private readonly usage: UsageService,
  ) {}

  private async signedUrl(key: string | null): Promise<string | null> {
    if (!key) return null;
    try {
      return await this.storage.presignedGet(key);
    } catch {
      return null;
    }
  }

  async curriculum(studentId: string, groupId: string): Promise<StudentCurriculum> {
    const { group, course } = await assertEnrolled(studentId, groupId);

    const [mods, accessRows, hiddenQuizRows, attemptRows, teacherRows] = await Promise.all([
      db
        .select()
        .from(modules)
        .where(eq(modules.courseId, group.courseId))
        .orderBy(asc(modules.displayOrder)),
      db.select().from(groupLessonAccess).where(eq(groupLessonAccess.groupId, groupId)),
      db
        .select({ quizId: groupQuizAccess.quizId })
        .from(groupQuizAccess)
        .where(
          and(eq(groupQuizAccess.groupId, groupId), eq(groupQuizAccess.isHidden, true)),
        ),
      db
        .select()
        .from(quizAttempts)
        .where(
          and(eq(quizAttempts.studentId, studentId), eq(quizAttempts.groupId, groupId)),
        ),
      db
        .select({
          id: users.id,
          name: users.name,
          theme: users.landingTheme,
          banner: users.landingBanner,
          avatar: users.image,
          slug: users.landingSlug,
          published: users.landingPublished,
          isTopTeacher: users.isTopTeacher,
        })
        .from(users)
        .where(eq(users.id, course.teacherId)),
    ]);

    const teacher = teacherRows[0];

    const allLessons = mods.length
      ? await db
          .select()
          .from(lessons)
          .where(
            and(
              inArray(lessons.moduleId, mods.map((m) => m.id)),
              or(isNull(lessons.groupId), eq(lessons.groupId, groupId)),
            ),
          )
          .orderBy(asc(lessons.displayOrder), asc(lessons.createdAt), asc(lessons.id))
      : [];

    const hiddenQuizIds = new Set(hiddenQuizRows.map((row) => row.quizId));
    const visibleLessons = allLessons.filter(
      (lesson) =>
        !accessRows.some(
          (access) => access.lessonId === lesson.id && access.isHidden,
        ),
    );

    const lessonIds = visibleLessons.map((l) => l.id);
    const quizTargets = [
      eq(quizzes.courseId, group.courseId),
      ...(mods.length ? [inArray(quizzes.moduleId, mods.map((m) => m.id))] : []),
      ...(lessonIds.length ? [inArray(quizzes.lessonId, lessonIds)] : []),
    ];

    const [attachments, completions, quizRows, otherGroupExtraModRows, bannerUrl, avatarUrl] = await Promise.all([
      lessonIds.length
        ? db
            .select()
            .from(lessonAttachments)
            .where(inArray(lessonAttachments.lessonId, lessonIds))
        : Promise.resolve([]),
      lessonIds.length
        ? db
            .select()
            .from(lessonCompletions)
            .where(
              and(
                eq(lessonCompletions.studentId, studentId),
                inArray(lessonCompletions.lessonId, lessonIds),
              ),
            )
        : Promise.resolve([]),
      db.select().from(quizzes).where(or(...quizTargets)),
      mods.length
        ? db
            .selectDistinct({ moduleId: lessons.moduleId })
            .from(lessons)
            .where(
              and(
                inArray(lessons.moduleId, mods.map((m) => m.id)),
                isNotNull(lessons.groupId),
                ne(lessons.groupId, groupId),
              ),
            )
        : Promise.resolve([]),
      this.signedUrl(teacher?.banner ?? null),
      this.signedUrl(teacher?.avatar ?? null),
    ]);
    const otherGroupExtraModIds = new Set(otherGroupExtraModRows.map((r) => r.moduleId));

    const isUnlocked = (lessonId: string) => {
      const row = accessRows.find((a) => a.lessonId === lessonId);
      return row ? row.isUnlocked : group.unlockAllByDefault;
    };

    const bestFor = (quizId?: string) => {
      const matches = attemptRows.filter((a) => quizId && a.quizId === quizId);
      if (!matches.length) return null;
      const graded = matches.filter((a) => !a.pending).sort((a, b) => b.score - a.score);
      const attempt = graded.length
        ? graded[0]
        : matches
            .filter((a) => a.pending)
            .sort(
              (a, b) =>
                new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime(),
            )[0];
      return attempt ? serializeQuizAttempt(attempt) : null;
    };
    const visibleQuizzes = quizRows
      .filter((q) => !hiddenQuizIds.has(q.id))
      .sort((a, b) => a.displayOrder - b.displayOrder || a.id.localeCompare(b.id));
    const withAttempt = (quiz: (typeof quizRows)[number]) => ({
      ...serializeQuiz(quiz),
      bestAttempt: bestFor(quiz.id),
    });

    return {
      course: serializeCourse(course),
      teacher: {
        id: teacher?.id ?? course.teacherId,
        name: teacher?.name ?? '',
        theme: teacher?.theme ?? null,
        bannerUrl,
        avatarUrl,
        slug: teacher?.published ? teacher.slug : null,
        isTopTeacher: teacher?.isTopTeacher ?? false,
      },
      group: { id: group.id, name: group.name, joinCode: group.joinCode },
      quizzes: visibleQuizzes
        .filter((q) => q.courseId === group.courseId)
        .map(withAttempt),
      modules: mods
        .map((m) => ({
          ...serializeModule(m),
          quizzes: visibleQuizzes
            .filter((q) => q.moduleId === m.id)
            .map(withAttempt),
          lessons: visibleLessons
            .filter((l) => l.moduleId === m.id)
            .map((l) => {
              const lessonQuizzes = visibleQuizzes.filter((q) => q.lessonId === l.id);
              return {
                ...serializeLesson(l),
                unlocked: isUnlocked(l.id),
                completed: completions.some((c) => c.lessonId === l.id),
                hasQuiz: lessonQuizzes.length > 0,
                bestAttempt: lessonQuizzes.length ? bestFor(lessonQuizzes[0].id) : null,
                quizzes: lessonQuizzes.map(withAttempt),
                attachments: attachments
                  .filter(
                    (a) => a.lessonId === l.id && (!a.groupId || a.groupId === groupId),
                  )
                  .map(serializeStudentAttachment),
              };
            }),
        }))
        .filter(
          (m) =>
            m.lessons.length > 0 ||
            m.quizzes.length > 0 ||
            !otherGroupExtraModIds.has(m.id),
        ),
    };
  }

  async markComplete(studentId: string, lessonId: string, groupId?: string) {
    const { enrollments } = await lessonEnrollments(studentId, lessonId, groupId);
    const relevant = groupId ? enrollments.filter((e) => e.group.id === groupId) : enrollments;
    if (groupId && !relevant.length) {
      throw new ForbiddenException('Not enrolled in this group');
    }
    if (!relevant.some((e) => e.group.isActive)) {
      throw new BadRequestException('Group is inactive');
    }
    if (!(await lessonUnlocked(enrollments, lessonId, groupId))) {
      throw new ForbiddenException('Lesson is locked for your group');
    }
    await db
      .insert(lessonCompletions)
      .values({ lessonId, studentId })
      .onConflictDoNothing();
    await this.usage.track({
      userId: studentId,
      role: 'STUDENT',
      event: 'lesson.completed',
      entityId: lessonId,
      metadata: groupId ? { groupId } : undefined,
    });
    return { ok: true };
  }

  async unmarkComplete(studentId: string, lessonId: string, groupId?: string) {
    const { enrollments } = await lessonEnrollments(studentId, lessonId, groupId);
    const relevant = groupId ? enrollments.filter((e) => e.group.id === groupId) : enrollments;
    if (groupId && !relevant.length) {
      throw new ForbiddenException('Not enrolled in this group');
    }
    if (!relevant.some((e) => e.group.isActive)) {
      throw new BadRequestException('Group is inactive');
    }
    await db
      .delete(lessonCompletions)
      .where(
        and(
          eq(lessonCompletions.lessonId, lessonId),
          eq(lessonCompletions.studentId, studentId),
        ),
      );
    return { ok: true };
  }

  async getLesson(
    studentId: string,
    lessonId: string,
    groupId?: string,
  ): Promise<StudentLessonView> {
    const { lesson, enrollments } = await lessonEnrollments(studentId, lessonId, groupId);
    if (!(await lessonUnlocked(enrollments, lessonId, groupId))) {
      throw new ForbiddenException('Lesson is locked for your group');
    }

    const attachments = await db
      .select()
      .from(lessonAttachments)
      .where(eq(lessonAttachments.lessonId, lessonId));

    let accessibleGroupIds: Set<string>;
    if (groupId) {
      accessibleGroupIds = new Set([groupId]);
    } else {
      const overrides = enrollments.length
        ? await db
            .select()
            .from(groupLessonAccess)
            .where(
              and(
                eq(groupLessonAccess.lessonId, lessonId),
                inArray(
                  groupLessonAccess.groupId,
                  enrollments.map((e) => e.group.id),
                ),
              ),
            )
        : [];
      accessibleGroupIds = new Set(
        enrollments
          .filter((e) => {
            const override = overrides.find((o) => o.groupId === e.group.id);
            if (override?.isHidden) return false;
            return override ? override.isUnlocked : e.group.unlockAllByDefault;
          })
          .map((e) => e.group.id),
      );
    }

    const [completionRows, quizRows] = await Promise.all([
      db
        .select()
        .from(lessonCompletions)
        .where(
          and(
            eq(lessonCompletions.lessonId, lessonId),
            inArray(lessonCompletions.studentId, [studentId]),
          ),
        )
        .limit(1),
      db.select().from(quizzes).where(eq(quizzes.lessonId, lessonId)).limit(1),
    ]);

    return {
      title: lesson.title,
      content: lesson.content,
      completed: !!completionRows.length,
      attachments: attachments
        .filter((a) => !a.groupId || accessibleGroupIds.has(a.groupId))
        .map((a) => ({
          id: a.id,
          title: a.title,
          fileType: a.fileType,
          mimeType: a.mimeType,
          url: a.url,
          provider: a.provider,
          externalId: a.externalId ?? null,
          liveSessionId: a.liveSessionId ?? null,
        })),
      hasQuiz: !!quizRows.length,
    };
  }
}
