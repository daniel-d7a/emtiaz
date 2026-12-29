import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../../db';
import { courses, groups, homework, lessons, modules, quizzes } from '../../db/schema';

export type TeacherActor = { id: string; role: string };

export async function assertOwnsCourse(courseId: string) {
  const [course] = await db
    .select()
    .from(courses)
    .where(and(eq(courses.id, courseId), isNull(courses.deletedAt)));
  if (!course) throw new NotFoundException('Course not found');
  return course;
}

export async function assertCourseAccess(user: TeacherActor, courseId: string) {
  const course = await assertOwnsCourse(courseId);
  if (course.teacherId !== user.id && user.role !== 'ADMIN') {
    throw new ForbiddenException('Not your course');
  }
  return course;
}

export async function assertOwnsGroup(user: TeacherActor, groupId: string) {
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
    );
  if (!row) throw new NotFoundException('Group not found');
  if (row.course.teacherId !== user.id && user.role !== 'ADMIN') {
    throw new ForbiddenException('Not your group');
  }
  return row;
}

export async function assertOwnsLesson(user: TeacherActor, lessonId: string) {
  const [row] = await db
    .select({ lesson: lessons, module: modules, course: courses })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .innerJoin(courses, eq(modules.courseId, courses.id))
    .where(and(eq(lessons.id, lessonId), isNull(courses.deletedAt)));
  if (!row) throw new NotFoundException('Lesson not found');
  if (row.course.teacherId !== user.id && user.role !== 'ADMIN') {
    throw new ForbiddenException('Not your lesson');
  }
  return row;
}

export async function assertOwnsHomework(user: TeacherActor, homeworkId: string) {
  const [row] = await db
    .select({ homework, lesson: lessons, module: modules, course: courses })
    .from(homework)
    .innerJoin(lessons, eq(homework.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .innerJoin(courses, eq(modules.courseId, courses.id))
    .where(and(eq(homework.id, homeworkId), isNull(courses.deletedAt)));
  if (!row) throw new NotFoundException('Homework not found');
  if (row.course.teacherId !== user.id && user.role !== 'ADMIN') {
    throw new ForbiddenException('Not your homework');
  }
  return row;
}

export async function assertLessonInCourse(courseId: string, lessonId: string, groupId?: string) {
  const [row] = await db
    .select({ id: lessons.id, title: lessons.title, groupId: lessons.groupId })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(and(eq(lessons.id, lessonId), eq(modules.courseId, courseId)));
  if (!row) throw new NotFoundException('Lesson not found');
  if (groupId !== undefined && row.groupId !== null && row.groupId !== groupId) {
    throw new ForbiddenException('Lesson belongs to another group');
  }
  return row;
}

export async function assertLessonAccessibleForGroup(
  courseId: string,
  groupId: string,
  lessonId: string,
) {
  return assertLessonInCourse(courseId, lessonId, groupId);
}

type ExtraLessonDb = Pick<typeof db, 'select' | 'insert' | 'execute'>;

export async function createGroupExtraLesson(
  params: {
    courseId: string;
    groupId: string;
    title: string;
    content?: string | null;
    moduleId?: string | null;
  },
  txOrDb?: ExtraLessonDb,
): Promise<{
  lesson: typeof lessons.$inferSelect;
  module: typeof modules.$inferSelect;
  autoCreatedModule: boolean;
}> {
  const run = async (client: ExtraLessonDb) => {
    let targetModule: typeof modules.$inferSelect | undefined;
    let autoCreatedModule = false;

    if (params.moduleId) {
      const [mod] = await client
        .select()
        .from(modules)
        .where(eq(modules.id, params.moduleId))
        .limit(1);
      if (!mod) throw new NotFoundException('Module not found');
      if (mod.courseId !== params.courseId) {
        throw new ForbiddenException('Module does not belong to this course');
      }
      targetModule = mod;
    } else {
      await client.execute(sql`SELECT id FROM courses WHERE id = ${params.courseId} FOR UPDATE`);
      const [latest] = await client
        .select()
        .from(modules)
        .where(eq(modules.courseId, params.courseId))
        .orderBy(desc(modules.displayOrder), desc(modules.id))
        .limit(1);
      if (latest) {
        targetModule = latest;
      } else {
        const [createdMod] = await client
          .insert(modules)
          .values({
            courseId: params.courseId,
            title: 'الدروس الإضافية',
            displayOrder: 0,
          })
          .returning();
        targetModule = createdMod;
        autoCreatedModule = true;
      }
    }

    const [existingLessons, existingModuleQuizzes] = await Promise.all([
      client
        .select({ displayOrder: lessons.displayOrder })
        .from(lessons)
        .where(eq(lessons.moduleId, targetModule.id)),
      client
        .select({ displayOrder: quizzes.displayOrder })
        .from(quizzes)
        .where(eq(quizzes.moduleId, targetModule.id)),
    ]);

    const displayOrder =
      Math.max(
        -1,
        ...existingLessons.map((l) => l.displayOrder),
        ...existingModuleQuizzes.map((q) => q.displayOrder),
      ) + 1;

    const [lesson] = await client
      .insert(lessons)
      .values({
        moduleId: targetModule.id,
        groupId: params.groupId,
        title: params.title.trim(),
        content: params.content?.trim() || null,
        displayOrder,
      })
      .returning();

    return { lesson, module: targetModule, autoCreatedModule };
  };

  if (txOrDb) return run(txOrDb);
  return db.transaction((tx) => run(tx));
}

export async function resolveQuizCourseId(quiz: typeof quizzes.$inferSelect): Promise<string | null> {
  if (quiz.courseId) return quiz.courseId;
  if (quiz.moduleId) {
    const [mod] = await db
      .select({ courseId: modules.courseId })
      .from(modules)
      .where(eq(modules.id, quiz.moduleId));
    return mod?.courseId ?? null;
  }
  if (quiz.lessonId) {
    const [lesson] = await db
      .select({ moduleId: lessons.moduleId })
      .from(lessons)
      .where(eq(lessons.id, quiz.lessonId));
    const [mod] = lesson
      ? await db
          .select({ courseId: modules.courseId })
          .from(modules)
          .where(eq(modules.id, lesson.moduleId))
      : [];
    return mod?.courseId ?? null;
  }
  return null;
}
