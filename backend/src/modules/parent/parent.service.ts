import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { db } from '../../db';
import {
  groupHomeworkAccess,
  groupLessonAccess,
  groupStudents,
  groups,
  homework,
  homeworkSubmissions,
  lessonAttendance,
  lessons,
  modules,
  parentReports,
  parentStudents,
  users,
} from '../../db/schema';
import { StudentService } from '../student/student.service';
import { UsageService } from '../analytics/usage.service';
import type { ParentChild, ParentChildHomeworkDto } from '../../../shared/api';

@Injectable()
export class ParentService {
  constructor(
    private readonly students: StudentService,
    private readonly usage: UsageService,
  ) {}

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
    const [groupsByStudent, reportRows] = await Promise.all([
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
    ]);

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
    let courseLessons: Array<{ id: string; courseId: string }> = [];
    let hiddenLessonRows: Array<{ groupId: string; lessonId: string }> = [];

    if (groupIds.length) {
      [gradeTotals, courseLessons, hiddenLessonRows] = await Promise.all([
        this.students.batchGradeTotals(studentIds, groupIds),
        db
          .select({ id: lessons.id, courseId: modules.courseId })
          .from(lessons)
          .innerJoin(modules, eq(lessons.moduleId, modules.id))
          .where(inArray(modules.courseId, courseIds)),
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

    const lessonsByCourse = new Map<string, string[]>();
    for (const l of courseLessons) {
      const list = lessonsByCourse.get(l.courseId) ?? [];
      list.push(l.id);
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
        for (const lessonId of cLessons) {
          if (hiddenSet?.has(lessonId)) continue;
          const isPresent = attendanceByStudentLesson.get(`${student.id}:${lessonId}`);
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
      return {
        ...student,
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
      .select({ id: lessons.id, moduleId: lessons.moduleId })
      .from(lessons)
      .where(inArray(lessons.moduleId, mods.map((m) => m.id)));
    if (!rawLessons.length) return [];

    const lessonCourseMap = new Map<string, string>();
    for (const l of rawLessons) {
      const courseId = modCourseMap.get(l.moduleId);
      if (courseId) lessonCourseMap.set(l.id, courseId);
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

  async assertParentChildLink(parentId: string, studentId: string) {
    return this.assertLinked(parentId, studentId);
  }

  private async assertLinked(parentId: string, studentId: string) {
    const [link] = await db
      .select()
      .from(parentStudents)
      .where(
        and(
          eq(parentStudents.parentId, parentId),
          eq(parentStudents.studentId, studentId),
          isNull(parentStudents.deletedAt),
        ),
      )
      .limit(1);
    if (!link) throw new ForbiddenException('Not linked to this student');
  }
}
