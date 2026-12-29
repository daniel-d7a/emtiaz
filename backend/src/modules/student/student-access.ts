import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../../db';
import {
  courses,
  groupLessonAccess,
  groupQuizAccess,
  groupStudents,
  groups,
  lessons,
  modules,
  quizQuestions,
  quizzes,
} from '../../db/schema';

export async function assertEnrolled(studentId: string, groupId: string) {
  const rows = await db
    .select({ membership: groupStudents, group: groups, course: courses })
    .from(groupStudents)
    .innerJoin(groups, eq(groupStudents.groupId, groups.id))
    .innerJoin(courses, eq(groups.courseId, courses.id))
    .where(
      and(
        eq(groupStudents.groupId, groupId),
        eq(groupStudents.studentId, studentId),
        isNull(groups.deletedAt),
        isNull(courses.deletedAt),
      ),
    )
    .limit(1);
  if (!rows.length) throw new ForbiddenException('Not enrolled in this group');
  return rows[0];
}

export async function lessonEnrollments(
  studentId: string,
  lessonId: string,
  groupId?: string,
) {
  const [lesson] = await db.select().from(lessons).where(eq(lessons.id, lessonId));
  if (!lesson) throw new NotFoundException('Lesson not found');
  if (lesson.groupId !== null && groupId && lesson.groupId !== groupId) {
    throw new ForbiddenException('Lesson is not available for this group');
  }
  const [mod] = await db.select().from(modules).where(eq(modules.id, lesson.moduleId));
  const rawEnrollments = await db
    .select({ group: groups })
    .from(groupStudents)
    .innerJoin(groups, eq(groupStudents.groupId, groups.id))
    .innerJoin(courses, eq(groups.courseId, courses.id))
    .where(
      and(
        eq(groupStudents.studentId, studentId),
        eq(groups.courseId, mod.courseId),
        isNull(groups.deletedAt),
        isNull(courses.deletedAt),
      ),
    );
  if (!rawEnrollments.length) throw new ForbiddenException('Not enrolled in this course');
  const enrollments =
    lesson.groupId !== null
      ? rawEnrollments.filter((e) => e.group.id === lesson.groupId)
      : rawEnrollments;
  if (!enrollments.length) {
    throw new ForbiddenException('Lesson is not available for your group');
  }
  return { lesson, enrollments };
}

export async function lessonUnlocked(
  enrollments: Array<{ group: typeof groups.$inferSelect }>,
  lessonId: string,
  groupId?: string,
) {
  const relevant = groupId
    ? enrollments.filter((e) => e.group.id === groupId)
    : enrollments;
  if (!relevant.length) throw new ForbiddenException('Not enrolled in this group');
  const overrides = await db
    .select()
    .from(groupLessonAccess)
    .where(
      and(
        eq(groupLessonAccess.lessonId, lessonId),
        inArray(
          groupLessonAccess.groupId,
          relevant.map((e) => e.group.id),
        ),
      ),
    );
  const visible = relevant.filter(
    (enrollment) =>
      !overrides.find(
        (override) => override.groupId === enrollment.group.id && override.isHidden,
      ),
  );
  if (!visible.length) throw new ForbiddenException('Lesson is hidden for your group');
  return visible.some(
    (e) =>
      overrides.find((o) => o.groupId === e.group.id)?.isUnlocked ??
      e.group.unlockAllByDefault,
  );
}

export async function resolveQuizCourseId(
  quiz: typeof quizzes.$inferSelect,
): Promise<string | null> {
  if (quiz.courseId) return quiz.courseId;
  if (quiz.moduleId) {
    const [mod] = await db.select().from(modules).where(eq(modules.id, quiz.moduleId));
    return mod?.courseId ?? null;
  }
  if (quiz.lessonId) {
    const [lesson] = await db.select().from(lessons).where(eq(lessons.id, quiz.lessonId));
    const [mod] = lesson
      ? await db.select().from(modules).where(eq(modules.id, lesson.moduleId))
      : [];
    return mod?.courseId ?? null;
  }
  return null;
}

/** A quiz is only reachable through a group whose course contains it. */
export async function assertQuizAccess(
  studentId: string,
  quiz: typeof quizzes.$inferSelect,
  groupId?: string,
) {
  const courseId = await resolveQuizCourseId(quiz);
  if (!courseId) throw new ForbiddenException('Quiz not in a course');
  const enrollments = await db
    .select({ group: groups })
    .from(groupStudents)
    .innerJoin(groups, eq(groupStudents.groupId, groups.id))
    .innerJoin(courses, eq(groups.courseId, courses.id))
    .where(
      and(
        eq(groupStudents.studentId, studentId),
        eq(groups.courseId, courseId),
        isNull(groups.deletedAt),
        isNull(courses.deletedAt),
      ),
    );
  if (!enrollments.length) throw new ForbiddenException('Not enrolled in this course');
  if (groupId && !enrollments.some((row) => row.group.id === groupId)) {
    throw new ForbiddenException('Not enrolled in this group');
  }
  if (quiz.lessonId) {
    const { enrollments: lessonEnr } = await lessonEnrollments(studentId, quiz.lessonId, groupId);
    if (!(await lessonUnlocked(lessonEnr, quiz.lessonId, groupId))) {
      throw new ForbiddenException('Lesson is locked for your group');
    }
    return lessonEnr;
  }
  return enrollments;
}

export async function quizHidden(
  quizId: string,
  enrollments: Array<{ group: typeof groups.$inferSelect }>,
  groupId?: string,
) {
  const relevant = groupId
    ? enrollments.filter((row) => row.group.id === groupId)
    : enrollments;
  if (!relevant.length) return true;
  const rows = await db
    .select()
    .from(groupQuizAccess)
    .where(
      and(
        eq(groupQuizAccess.quizId, quizId),
        inArray(
          groupQuizAccess.groupId,
          relevant.map((row) => row.group.id),
        ),
      ),
    );
  if (groupId) {
    return rows.some((row) => row.groupId === groupId && row.isHidden);
  }
  return relevant.every((row) =>
    rows.some((access) => access.groupId === row.group.id && access.isHidden),
  );
}

export async function assertQuizInGroupCourse(
  quiz: typeof quizzes.$inferSelect,
  groupId: string,
) {
  const [group] = await db
    .select({ group: groups, course: courses })
    .from(groups)
    .innerJoin(courses, eq(groups.courseId, courses.id))
    .where(
      and(
        eq(groups.id, groupId),
        isNull(groups.deletedAt),
        isNull(courses.deletedAt),
      ),
    );
  if (!group) throw new NotFoundException('Group not found');
  const courseId = await resolveQuizCourseId(quiz);
  if (!courseId || courseId !== group.group.courseId) {
    throw new ForbiddenException('Quiz not in this course');
  }
}

export async function assertStudentCanAccessQuiz(
  studentId: string,
  groupId: string,
  quizId: string,
  requireActiveGroup = true,
) {
  const { group } = await assertEnrolled(studentId, groupId);
  if (requireActiveGroup && !group.isActive) {
    throw new BadRequestException('Group is inactive');
  }
  const [quiz] = await db.select().from(quizzes).where(eq(quizzes.id, quizId));
  if (!quiz) throw new NotFoundException('Quiz not found');
  await assertQuizInGroupCourse(quiz, groupId);
  const [hidden] = await db
    .select({ id: groupQuizAccess.id })
    .from(groupQuizAccess)
    .where(
      and(
        eq(groupQuizAccess.groupId, groupId),
        eq(groupQuizAccess.quizId, quizId),
        eq(groupQuizAccess.isHidden, true),
      ),
    )
    .limit(1);
  if (hidden) throw new ForbiddenException('Quiz is hidden for your group');
  if (quiz.lessonId) {
    const { enrollments } = await lessonEnrollments(studentId, quiz.lessonId, groupId);
    if (!(await lessonUnlocked(enrollments, quiz.lessonId, groupId))) {
      throw new ForbiddenException('Lesson is locked for your group');
    }
  }
  const questions = await db
    .select()
    .from(quizQuestions)
    .where(eq(quizQuestions.quizId, quizId))
    .orderBy(asc(quizQuestions.displayOrder), asc(quizQuestions.id));
  if (!questions.length) throw new NotFoundException('Quiz has no questions');
  return { group, quiz, questions };
}
