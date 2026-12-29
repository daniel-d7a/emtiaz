import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { db } from '../../db';
import {
  courses,
  groupHomeworkAccess,
  groupLessonAccess,
  groupQuizAccess,
  groupStudents,
  groups,
  homework,
  homeworkSubmissions,
  lessonAttendance,
  lessons,
  modules,
  parentReports,
  parentStudents,
  quizAttempts,
  quizzes,
  users,
} from '../../db/schema';
import { StudentService } from '../student/student.service';
import { UsageService } from '../analytics/usage.service';
import { StorageService } from '../storage/storage.service';
import type {
  ParentChild,
  ParentChildHomeworkDto,
  ParentChildPeriodReport,
  ParentReportPeriod,
} from '../../../shared/api';

function resolveReportWindow(period: ParentReportPeriod, date?: string) {
  let year: number;
  let month: number;
  let day: number;

  if (date) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (!match) {
      throw new BadRequestException('date must be YYYY-MM-DD');
    }
    year = Number(match[1]);
    month = Number(match[2]) - 1;
    day = Number(match[3]);
    const check = new Date(Date.UTC(year, month, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month ||
      check.getUTCDate() !== day
    ) {
      throw new BadRequestException('date must be a valid calendar date');
    }
  } else {
    const now = new Date();
    year = now.getUTCFullYear();
    month = now.getUTCMonth();
    day = now.getUTCDate();
  }

  let start: Date;
  let end: Date;
  if (period === 'week') {
    const anchor = new Date(Date.UTC(year, month, day));
    const dow = anchor.getUTCDay(); // Sunday = 0 .. Saturday = 6
    start = new Date(Date.UTC(year, month, day - dow, 0, 0, 0, 0));
    end = new Date(Date.UTC(year, month, day - dow + 6, 23, 59, 59, 999));
  } else {
    start = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
    end = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59, 999));
  }

  return {
    start,
    end,
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

@Injectable()
export class ParentService {
  private readonly storage = new StorageService();

  constructor(
    private readonly students: StudentService,
    private readonly usage: UsageService,
  ) {}

  private async presignAvatarKey(image: string | null): Promise<string | null> {
    if (!image) return null;
    if (/^https?:\/\//i.test(image)) return image;
    try {
      return await this.storage.presignedGet(image);
    } catch {
      return null;
    }
  }

  /**
   * Resolves an active student by monitoring code.
   */
  async resolveStudentByCode(monitoringCode: string) {
    const code = monitoringCode.trim().toUpperCase();
    const [student] = await db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(
        and(
          eq(users.monitoringCode, code),
          eq(users.role, 'STUDENT'),
          eq(users.isActive, true),
          isNull(users.deletedAt),
        ),
      )
      .limit(1);
    if (!student) throw new NotFoundException('No active student with this code');
    return student;
  }

  /** Links a parent to a student using the student's monitoring code. */
  async linkByCode(parentId: string, monitoringCode: string) {
    const student = await this.resolveStudentByCode(monitoringCode);
    await db
      .insert(parentStudents)
      .values({ parentId, studentId: student.id })
      .onConflictDoUpdate({
        target: [parentStudents.parentId, parentStudents.studentId],
        set: { deletedAt: null },
      });
    await this.usage.track({
      userId: parentId,
      role: 'PARENT',
      event: 'parent.linked',
      entityId: student.id,
    });
    return student;
  }

  async myStudents(parentId: string): Promise<ParentChild[]> {
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phoneNumber: users.phoneNumber,
        gradeId: users.gradeId,
        image: users.image,
      })
      .from(parentStudents)
      .innerJoin(users, eq(parentStudents.studentId, users.id))
      .where(
        and(
          eq(parentStudents.parentId, parentId),
          isNull(parentStudents.deletedAt),
          isNull(users.deletedAt),
        ),
      );

    if (!rows.length) return [];

    const studentIds = rows.map((r) => r.id);
    const uniqueImages = [...new Set(rows.map((r) => r.image).filter((k): k is string => !!k))];
    const [groupsByStudent, reportRows, avatarEntries] = await Promise.all([
      this.students.myGroupsForStudents(studentIds),
      db
        .select({
          id: parentReports.id,
          studentId: parentReports.studentId,
          message: parentReports.message,
          createdAt: parentReports.createdAt,
        })
        .from(parentReports)
        .where(
          and(
            eq(parentReports.parentId, parentId),
            inArray(parentReports.studentId, studentIds),
          ),
        )
        .orderBy(desc(parentReports.createdAt)),
      Promise.all(
        uniqueImages.map(async (key) => [key, await this.presignAvatarKey(key)] as const),
      ),
    ]);
    const avatarUrlMap = new Map(avatarEntries);

    const reportsByStudent = new Map<
      string,
      Array<{ id: string; message: string; createdAt: string }>
    >();
    for (const r of reportRows) {
      const list = reportsByStudent.get(r.studentId) ?? [];
      if (list.length < 5) {
        list.push({ id: r.id, message: r.message, createdAt: r.createdAt.toISOString() });
        reportsByStudent.set(r.studentId, list);
      }
    }

    const allGroups = [...groupsByStudent.values()].flat();
    const groupIds = [...new Set(allGroups.map((g) => g.group.id))];
    const courseIds = [...new Set(allGroups.map((g) => g.course.id))];

    let gradeTotals = new Map<string, { earned: number; max: number }>();
    let courseLessons: Array<{ id: string; courseId: string; groupId: string | null }> = [];
    let hiddenLessonRows: Array<{ groupId: string; lessonId: string }> = [];

    if (groupIds.length) {
      [gradeTotals, courseLessons, hiddenLessonRows] = await Promise.all([
        this.students.batchGradeTotals(studentIds, groupIds),
        db
          .select({
            id: lessons.id,
            courseId: modules.courseId,
            groupId: lessons.groupId,
          })
          .from(lessons)
          .innerJoin(modules, eq(lessons.moduleId, modules.id))
          .where(
            and(
              inArray(modules.courseId, courseIds),
              or(isNull(lessons.groupId), inArray(lessons.groupId, groupIds)),
            ),
          ),
        db
          .select({
            groupId: groupLessonAccess.groupId,
            lessonId: groupLessonAccess.lessonId,
          })
          .from(groupLessonAccess)
          .where(
            and(
              inArray(groupLessonAccess.groupId, groupIds),
              eq(groupLessonAccess.isHidden, true),
            ),
          ),
      ]);
    }

    const lessonIds = [...new Set(courseLessons.map((l) => l.id))];
    const attendanceRows = lessonIds.length
      ? await db
          .select({
            studentId: lessonAttendance.studentId,
            lessonId: lessonAttendance.lessonId,
            isPresent: lessonAttendance.isPresent,
          })
          .from(lessonAttendance)
          .where(
            and(
              inArray(lessonAttendance.studentId, studentIds),
              inArray(lessonAttendance.lessonId, lessonIds),
            ),
          )
      : [];

    const lessonsByCourse = new Map<string, Array<{ id: string; groupId: string | null }>>();
    for (const l of courseLessons) {
      const list = lessonsByCourse.get(l.courseId) ?? [];
      list.push({ id: l.id, groupId: l.groupId });
      lessonsByCourse.set(l.courseId, list);
    }

    const hiddenByGroup = new Map<string, Set<string>>();
    for (const h of hiddenLessonRows) {
      let set = hiddenByGroup.get(h.groupId);
      if (!set) {
        set = new Set();
        hiddenByGroup.set(h.groupId, set);
      }
      set.add(h.lessonId);
    }

    const attendanceByStudentLesson = new Map<string, boolean>();
    for (const a of attendanceRows) {
      attendanceByStudentLesson.set(`${a.studentId}:${a.lessonId}`, a.isPresent);
    }

    return rows.map((student) => {
      const studentGroups = groupsByStudent.get(student.id) ?? [];
      const withAttendance = studentGroups.map((group) => {
        const cLessons = lessonsByCourse.get(group.course.id) ?? [];
        const hiddenSet = hiddenByGroup.get(group.group.id);
        let marked = 0;
        let present = 0;
        for (const lesson of cLessons) {
          if (lesson.groupId !== null && lesson.groupId !== group.group.id) continue;
          if (hiddenSet?.has(lesson.id)) continue;
          const isPresent = attendanceByStudentLesson.get(`${student.id}:${lesson.id}`);
          if (isPresent !== undefined) {
            marked++;
            if (isPresent) present++;
          }
        }
        const totals = gradeTotals.get(`${student.id}:${group.group.id}`);
        return {
          ...group,
          attendance: {
            present,
            total: marked,
            percent: marked === 0 ? 0 : Math.round((present / marked) * 100),
          },
          averageGrade:
            totals && totals.max ? Math.round((totals.earned / totals.max) * 100) : 0,
        };
      });
      withAttendance.sort(
        (a, b) =>
          new Date(b.joinedAt).getTime() - new Date(a.joinedAt).getTime() ||
          a.group.id.localeCompare(b.group.id),
      );
      return {
        ...student,
        image: student.image ?? null,
        avatarUrl: student.image ? avatarUrlMap.get(student.image) ?? null : null,
        groups: withAttendance,
        reports: reportsByStudent.get(student.id) ?? [],
      };
    });
  }

  async unlink(parentId: string, studentId: string) {
    await db
      .update(parentStudents)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(parentStudents.parentId, parentId),
          eq(parentStudents.studentId, studentId),
          isNull(parentStudents.deletedAt),
        ),
      );
    return { ok: true };
  }

  async grades(parentId: string, studentId: string, groupId: string) {
    await this.assertLinked(parentId, studentId);
    return this.students.myGrades(studentId, groupId);
  }

  async getChildHomework(parentId: string, studentId: string): Promise<ParentChildHomeworkDto[]> {
    await this.assertLinked(parentId, studentId);

    const studentGroups = await db
      .select({
        id: groups.id,
        name: groups.name,
        courseId: groups.courseId,
      })
      .from(groupStudents)
      .innerJoin(groups, eq(groupStudents.groupId, groups.id))
      .where(
        and(
          eq(groupStudents.studentId, studentId),
          eq(groups.isActive, true),
          isNull(groups.deletedAt),
        ),
      );

    if (!studentGroups.length) {
      return [];
    }

    const courseIds = [...new Set(studentGroups.map((g) => g.courseId))];
    const groupIds = studentGroups.map((g) => g.id);

    const [mods, hiddenLessonRows] = await Promise.all([
      db.select({ id: modules.id, courseId: modules.courseId }).from(modules).where(inArray(modules.courseId, courseIds)),
      db
        .select({ groupId: groupLessonAccess.groupId, lessonId: groupLessonAccess.lessonId })
        .from(groupLessonAccess)
        .where(
          and(
            inArray(groupLessonAccess.groupId, groupIds),
            eq(groupLessonAccess.isHidden, true),
          ),
        ),
    ]);
    if (!mods.length) return [];

    const modCourseMap = new Map(mods.map((m) => [m.id, m.courseId]));
    const rawLessons = await db
      .select({ id: lessons.id, moduleId: lessons.moduleId, groupId: lessons.groupId })
      .from(lessons)
      .where(
        and(
          inArray(lessons.moduleId, mods.map((m) => m.id)),
          or(isNull(lessons.groupId), inArray(lessons.groupId, groupIds)),
        ),
      );
    if (!rawLessons.length) return [];

    const lessonCourseMap = new Map<string, string>();
    const lessonGroupMap = new Map<string, string | null>();
    for (const l of rawLessons) {
      const courseId = modCourseMap.get(l.moduleId);
      if (courseId) lessonCourseMap.set(l.id, courseId);
      lessonGroupMap.set(l.id, l.groupId);
    }

    const homeworkRows = await db
      .select()
      .from(homework)
      .where(
        and(
          inArray(homework.lessonId, rawLessons.map((l) => l.id)),
          or(isNull(homework.groupId), inArray(homework.groupId, groupIds)),
        ),
      )
      .orderBy(asc(homework.displayOrder), asc(homework.createdAt));
    if (!homeworkRows.length) return [];

    const hwIds = homeworkRows.map((h) => h.id);
    const [accessRows, submissionRows] = await Promise.all([
      db
        .select()
        .from(groupHomeworkAccess)
        .where(
          and(
            inArray(groupHomeworkAccess.groupId, groupIds),
            inArray(groupHomeworkAccess.homeworkId, hwIds),
          ),
        ),
      db
        .select()
        .from(homeworkSubmissions)
        .where(
          and(
            inArray(homeworkSubmissions.groupId, groupIds),
            eq(homeworkSubmissions.studentId, studentId),
            inArray(homeworkSubmissions.homeworkId, hwIds),
          ),
        ),
    ]);

    const hiddenLessonsByGroup = new Map<string, Set<string>>();
    for (const row of hiddenLessonRows) {
      let set = hiddenLessonsByGroup.get(row.groupId);
      if (!set) {
        set = new Set();
        hiddenLessonsByGroup.set(row.groupId, set);
      }
      set.add(row.lessonId);
    }

    const accessMap = new Map(accessRows.map((a) => [`${a.groupId}:${a.homeworkId}`, a]));
    const submissionMap = new Map(submissionRows.map((s) => [`${s.groupId}:${s.homeworkId}`, s]));

    const results: ParentChildHomeworkDto[] = [];
    const now = new Date();

    for (const group of studentGroups) {
      const hiddenSet = hiddenLessonsByGroup.get(group.id);
      for (const hw of homeworkRows) {
        if (lessonCourseMap.get(hw.lessonId) !== group.courseId) continue;
        const lessonGroupId = lessonGroupMap.get(hw.lessonId);
        if (lessonGroupId && lessonGroupId !== group.id) continue;
        if (hiddenSet?.has(hw.lessonId)) continue;
        if (hw.groupId && hw.groupId !== group.id) continue;

        const access = accessMap.get(`${group.id}:${hw.id}`);
        if (access?.isHidden) continue;

        const sub = submissionMap.get(`${group.id}:${hw.id}`);
        const due = access?.dueDate ? new Date(access.dueDate) : null;
        let isUrgent = false;
        if ((!sub || sub.status !== 'GRADED') && due) {
          if (now.getTime() > due.getTime() || due.getTime() - now.getTime() <= 24 * 60 * 60 * 1000) {
            isUrgent = true;
          }
        }

        results.push({
          id: hw.id,
          title: hw.title,
          instructions: hw.instructions ?? null,
          maxScore: hw.maxScore,
          groupName: group.name,
          dueDate: due ? due.toISOString() : null,
          isUrgent,
          submission: sub
            ? {
                status: sub.status,
                score: sub.score ?? null,
                teacherFeedback: sub.teacherFeedback ?? null,
                submittedAt: sub.submittedAt.toISOString(),
                isLate: sub.isLate,
              }
            : null,
        });
      }
    }

    results.sort((a, b) => {
      if (a.isUrgent !== b.isUrgent) return a.isUrgent ? -1 : 1;
      if (a.dueDate && b.dueDate) return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
      if (a.dueDate && !b.dueDate) return -1;
      if (!a.dueDate && b.dueDate) return 1;
      return a.title.localeCompare(b.title);
    });

    return results;
  }

  async getChildPeriodReport(
    parentId: string,
    studentId: string,
    period: ParentReportPeriod = 'week',
    date?: string,
  ): Promise<ParentChildPeriodReport> {
    await this.assertLinked(parentId, studentId);
    const { start, end, startDate, endDate } = resolveReportWindow(period, date);

    const enrolledGroups = await db
      .select({
        groupId: groups.id,
        groupName: groups.name,
        courseId: courses.id,
        courseTitle: courses.title,
      })
      .from(groupStudents)
      .innerJoin(groups, eq(groupStudents.groupId, groups.id))
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .innerJoin(users, eq(courses.teacherId, users.id))
      .where(
        and(
          eq(groupStudents.studentId, studentId),
          isNull(groups.deletedAt),
          isNull(courses.deletedAt),
          eq(users.isActive, true),
          isNull(users.deletedAt),
        ),
      );

    if (!enrolledGroups.length) {
      return {
        studentId,
        period,
        startDate,
        endDate,
        attendance: { present: 0, absent: 0, total: 0, percent: 0, items: [] },
        grades: { averagePercent: null, quizCount: 0, items: [] },
        homework: { submitted: 0, graded: 0, late: 0, pending: 0, items: [] },
      };
    }

    const groupIds = [...new Set(enrolledGroups.map((g) => g.groupId))];
    const courseIds = [...new Set(enrolledGroups.map((g) => g.courseId))];
    const groupsByCourse = new Map<string, typeof enrolledGroups>();
    for (const g of enrolledGroups) {
      const list = groupsByCourse.get(g.courseId) ?? [];
      list.push(g);
      groupsByCourse.set(g.courseId, list);
    }

    const [
      hiddenLessonRows,
      hiddenQuizRows,
      hiddenHomeworkRows,
      attendanceRows,
      quizRows,
      hwSubmissionRows,
    ] = await Promise.all([
      db
        .select({ groupId: groupLessonAccess.groupId, lessonId: groupLessonAccess.lessonId })
        .from(groupLessonAccess)
        .where(
          and(
            inArray(groupLessonAccess.groupId, groupIds),
            eq(groupLessonAccess.isHidden, true),
          ),
        ),
      db
        .select({ groupId: groupQuizAccess.groupId, quizId: groupQuizAccess.quizId })
        .from(groupQuizAccess)
        .where(
          and(
            inArray(groupQuizAccess.groupId, groupIds),
            eq(groupQuizAccess.isHidden, true),
          ),
        ),
      db
        .select({ groupId: groupHomeworkAccess.groupId, homeworkId: groupHomeworkAccess.homeworkId })
        .from(groupHomeworkAccess)
        .where(
          and(
            inArray(groupHomeworkAccess.groupId, groupIds),
            eq(groupHomeworkAccess.isHidden, true),
          ),
        ),
      db
        .select({
          lessonId: lessonAttendance.lessonId,
          lessonTitle: lessons.title,
          lessonGroupId: lessons.groupId,
          courseId: modules.courseId,
          isPresent: lessonAttendance.isPresent,
          markedAt: lessonAttendance.markedAt,
        })
        .from(lessonAttendance)
        .innerJoin(lessons, eq(lessonAttendance.lessonId, lessons.id))
        .innerJoin(modules, eq(lessons.moduleId, modules.id))
        .where(
          and(
            eq(lessonAttendance.studentId, studentId),
            inArray(modules.courseId, courseIds),
            or(isNull(lessons.groupId), inArray(lessons.groupId, groupIds)),
            gte(lessonAttendance.markedAt, start),
            lte(lessonAttendance.markedAt, end),
          ),
        )
        .orderBy(desc(lessonAttendance.markedAt)),
      db
        .select({
          quizId: quizAttempts.quizId,
          title: quizzes.title,
          groupId: quizAttempts.groupId,
          groupName: groups.name,
          courseTitle: courses.title,
          score: quizAttempts.score,
          maxScore: quizAttempts.maxScore,
          pending: quizAttempts.pending,
          submittedAt: quizAttempts.submittedAt,
        })
        .from(quizAttempts)
        .innerJoin(quizzes, eq(quizAttempts.quizId, quizzes.id))
        .innerJoin(groups, eq(quizAttempts.groupId, groups.id))
        .innerJoin(courses, eq(groups.courseId, courses.id))
        .where(
          and(
            eq(quizAttempts.studentId, studentId),
            inArray(quizAttempts.groupId, groupIds),
            gte(quizAttempts.submittedAt, start),
            lte(quizAttempts.submittedAt, end),
          ),
        )
        .orderBy(desc(quizAttempts.submittedAt)),
      db
        .select({
          homeworkId: homeworkSubmissions.homeworkId,
          lessonId: homework.lessonId,
          title: homework.title,
          groupId: homeworkSubmissions.groupId,
          groupName: groups.name,
          courseTitle: courses.title,
          status: homeworkSubmissions.status,
          score: homeworkSubmissions.score,
          maxScore: homework.maxScore,
          isLate: homeworkSubmissions.isLate,
          teacherFeedback: homeworkSubmissions.teacherFeedback,
          submittedAt: homeworkSubmissions.submittedAt,
        })
        .from(homeworkSubmissions)
        .innerJoin(homework, eq(homeworkSubmissions.homeworkId, homework.id))
        .innerJoin(groups, eq(homeworkSubmissions.groupId, groups.id))
        .innerJoin(courses, eq(groups.courseId, courses.id))
        .where(
          and(
            eq(homeworkSubmissions.studentId, studentId),
            inArray(homeworkSubmissions.groupId, groupIds),
            gte(homeworkSubmissions.submittedAt, start),
            lte(homeworkSubmissions.submittedAt, end),
          ),
        )
        .orderBy(desc(homeworkSubmissions.submittedAt)),
    ]);

    const hiddenLessonsByGroup = new Map<string, Set<string>>();
    for (const row of hiddenLessonRows) {
      let set = hiddenLessonsByGroup.get(row.groupId);
      if (!set) {
        set = new Set();
        hiddenLessonsByGroup.set(row.groupId, set);
      }
      set.add(row.lessonId);
    }

    const hiddenQuizzesByGroup = new Map<string, Set<string>>();
    for (const row of hiddenQuizRows) {
      let set = hiddenQuizzesByGroup.get(row.groupId);
      if (!set) {
        set = new Set();
        hiddenQuizzesByGroup.set(row.groupId, set);
      }
      set.add(row.quizId);
    }

    const hiddenHomeworkByGroup = new Map<string, Set<string>>();
    for (const row of hiddenHomeworkRows) {
      let set = hiddenHomeworkByGroup.get(row.groupId);
      if (!set) {
        set = new Set();
        hiddenHomeworkByGroup.set(row.groupId, set);
      }
      set.add(row.homeworkId);
    }

    const attendanceItems: ParentChildPeriodReport['attendance']['items'] = [];
    let present = 0;
    let absent = 0;
    for (const row of attendanceRows) {
      const courseGroups = groupsByCourse.get(row.courseId) ?? [];
      const visibleGroup = courseGroups.find(
        (g) =>
          (!row.lessonGroupId || g.groupId === row.lessonGroupId) &&
          !hiddenLessonsByGroup.get(g.groupId)?.has(row.lessonId),
      );
      if (!visibleGroup) continue;
      if (row.isPresent) present++;
      else absent++;
      attendanceItems.push({
        lessonId: row.lessonId,
        lessonTitle: row.lessonTitle,
        courseTitle: visibleGroup.courseTitle,
        groupName: visibleGroup.groupName,
        isPresent: row.isPresent,
        markedAt: row.markedAt.toISOString(),
      });
    }
    const attendanceTotal = present + absent;

    const gradeItems: ParentChildPeriodReport['grades']['items'] = [];
    let percentSum = 0;
    let gradedCount = 0;
    for (const row of quizRows) {
      if (hiddenQuizzesByGroup.get(row.groupId)?.has(row.quizId)) continue;
      if (!row.pending && row.maxScore > 0) {
        percentSum += (row.score / row.maxScore) * 100;
        gradedCount++;
      }
      gradeItems.push({
        quizId: row.quizId,
        title: row.title,
        courseTitle: row.courseTitle,
        groupName: row.groupName,
        score: row.score,
        maxScore: row.maxScore,
        pending: row.pending,
        submittedAt: row.submittedAt.toISOString(),
      });
    }

    const homeworkItems: ParentChildPeriodReport['homework']['items'] = [];
    let hwGraded = 0;
    let hwLate = 0;
    let hwPending = 0;
    for (const row of hwSubmissionRows) {
      if (hiddenLessonsByGroup.get(row.groupId)?.has(row.lessonId)) continue;
      if (hiddenHomeworkByGroup.get(row.groupId)?.has(row.homeworkId)) continue;
      if (row.status === 'GRADED') hwGraded++;
      else hwPending++;
      if (row.isLate) hwLate++;
      homeworkItems.push({
        homeworkId: row.homeworkId,
        title: row.title,
        courseTitle: row.courseTitle,
        groupName: row.groupName,
        status: row.status,
        score: row.score ?? null,
        maxScore: row.maxScore,
        isLate: row.isLate,
        teacherFeedback: row.teacherFeedback ?? null,
        submittedAt: row.submittedAt.toISOString(),
      });
    }

    return {
      studentId,
      period,
      startDate,
      endDate,
      attendance: {
        present,
        absent,
        total: attendanceTotal,
        percent: attendanceTotal ? Math.round((present / attendanceTotal) * 100) : 0,
        items: attendanceItems,
      },
      grades: {
        averagePercent: gradedCount ? Math.round(percentSum / gradedCount) : null,
        quizCount: gradeItems.length,
        items: gradeItems,
      },
      homework: {
        submitted: homeworkItems.length,
        graded: hwGraded,
        late: hwLate,
        pending: hwPending,
        items: homeworkItems,
      },
    };
  }

  async assertParentChildLink(parentId: string, studentId: string) {
    return this.assertLinked(parentId, studentId);
  }

  private async assertLinked(parentId: string, studentId: string) {
    const [link] = await db
      .select({ studentId: parentStudents.studentId })
      .from(parentStudents)
      .innerJoin(users, eq(parentStudents.studentId, users.id))
      .where(
        and(
          eq(parentStudents.parentId, parentId),
          eq(parentStudents.studentId, studentId),
          isNull(parentStudents.deletedAt),
          isNull(users.deletedAt),
        ),
      )
      .limit(1);
    if (!link) throw new ForbiddenException('Not linked to this student');
  }
}
