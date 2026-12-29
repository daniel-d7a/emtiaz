import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { db } from '../../db';
import {
  categories,
  courses,
  groupLessonAccess,
  groups,
  groupStudents,
  lessonCompletions,
  lessons,
  modules,
  users,
} from '../../db/schema';

/** All active group enrollments for a batch of students, joined with course & teacher metadata. */
export function findEnrolledGroupsWithTeachers(studentIds: string[]) {
  return db
    .select({
      studentId: groupStudents.studentId,
      group: groups,
      course: courses,
      joinedAt: groupStudents.joinedAt,
      teacher: {
        name: users.name,
        subject: categories.name,
        theme: users.landingTheme,
        banner: users.landingBanner,
        isTopTeacher: users.isTopTeacher,
      },
    })
    .from(groupStudents)
    .innerJoin(groups, eq(groupStudents.groupId, groups.id))
    .innerJoin(courses, eq(groups.courseId, courses.id))
    .innerJoin(users, eq(courses.teacherId, users.id))
    .leftJoin(categories, eq(users.subjectCategoryId, categories.id))
    .where(
      and(
        inArray(groupStudents.studentId, studentIds),
        isNull(groups.deletedAt),
        isNull(courses.deletedAt),
        isNull(users.deletedAt),
        eq(users.isActive, true),
      ),
    );
}

/** Lesson IDs belonging to a set of courses (for progress denominator calculation). */
export function findCourseLessonIds(courseIds: string[], groupIds?: string[]) {
  if (!courseIds.length) return Promise.resolve([]);
  const groupFilter =
    groupIds === undefined
      ? undefined
      : groupIds.length
        ? or(isNull(lessons.groupId), inArray(lessons.groupId, groupIds))
        : isNull(lessons.groupId);
  return db
    .select({
      lessonId: lessons.id,
      courseId: modules.courseId,
      groupId: lessons.groupId,
    })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(
      groupFilter
        ? and(inArray(modules.courseId, courseIds), groupFilter)
        : inArray(modules.courseId, courseIds),
    );
}

/** Per-group lesson unlock & visibility overrides for a batch of groups. */
export function findGroupLessonAccessRows(groupIds: string[]) {
  return db
    .select()
    .from(groupLessonAccess)
    .where(inArray(groupLessonAccess.groupId, groupIds));
}

/** Completed lessons for a batch of students within a target lesson set. */
export function findStudentLessonCompletions(studentIds: string[], lessonIds: string[]) {
  if (!lessonIds.length) return Promise.resolve([]);
  return db
    .select({
      studentId: lessonCompletions.studentId,
      lessonId: lessonCompletions.lessonId,
    })
    .from(lessonCompletions)
    .where(
      and(
        inArray(lessonCompletions.studentId, studentIds),
        inArray(lessonCompletions.lessonId, lessonIds),
      ),
    );
}
