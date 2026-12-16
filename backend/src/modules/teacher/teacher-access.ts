import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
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

export async function assertLessonInCourse(courseId: string, lessonId: string) {
  const [row] = await db
    .select({ id: lessons.id, title: lessons.title })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(and(eq(lessons.id, lessonId), eq(modules.courseId, courseId)));
  if (!row) throw new NotFoundException('Lesson not found');
  return row;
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
