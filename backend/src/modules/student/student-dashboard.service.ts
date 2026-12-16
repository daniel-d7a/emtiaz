import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../../db';
import {
  categories,
  courses,
  groupLessonAccess,
  groupQuizAccess,
  groupStudents,
  groups,
  lessonCompletions,
  lessons,
  manualGradeColumns,
  manualGradeValues,
  modules,
  parentStudents,
  quizAttempts,
  quizQuestions,
  users,
} from '../../db/schema';
import { joinGroupByCode } from '../../lib/group-join';
import { StorageService } from '../storage/storage.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AdminService } from '../admin/admin.service';
import { UsageService } from '../analytics/usage.service';
import { serializeCourse, serializeGroup } from '../../lib/serializers';
import type { StudentGroup, StudentHome } from '../../../shared/api';

/** Handles student home dashboard, enrolled groups, batch grade totals, and join-by-code. */
@Injectable()
export class StudentDashboardService {
  constructor(
    private readonly storage: StorageService,
    @Inject(forwardRef(() => NotificationsService))
    private readonly notifications: NotificationsService,
    @Inject(forwardRef(() => AdminService))
    private readonly admin: AdminService,
    private readonly usage: UsageService,
  ) {}

  private async signedBanner(key: string | null): Promise<string | null> {
    if (!key) return null;
    try {
      return await this.storage.presignedGet(key);
    } catch {
      return null;
    }
  }

  async myGroups(studentId: string): Promise<StudentGroup[]> {
    return (await this.myGroupsForStudents([studentId])).get(studentId) ?? [];
  }

  async myGroupsForStudents(studentIds: string[]) {
    const byStudent = new Map<
      string,
      Array<{
        group: ReturnType<typeof serializeGroup>;
        course: ReturnType<typeof serializeCourse>;
        teacher: {
          name: string;
          subject: string | null;
          theme: typeof users.$inferSelect.landingTheme;
          bannerUrl: string | null;
          isTopTeacher: boolean;
        };
        joinedAt: string;
        progress: number;
        completedLessons: number;
        totalLessons: number;
      }>
    >();
    if (!studentIds.length) return byStudent;

    const enrolled = await db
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

    if (!enrolled.length) return byStudent;

    const groupIds = [...new Set(enrolled.map((r) => r.group.id))];
    const coursesIds = [...new Set(enrolled.map((r) => r.course.id))];
    const bannerKeys = [
      ...new Set(enrolled.map((r) => r.teacher.banner).filter((k): k is string => !!k)),
    ];

    const [bannerEntries, lessonRows, accessRows] = await Promise.all([
      Promise.all(
        bannerKeys.map(async (key) => [key, await this.signedBanner(key)] as const),
      ),
      db
        .select({ lessonId: lessons.id, courseId: modules.courseId })
        .from(lessons)
        .innerJoin(modules, eq(lessons.moduleId, modules.id))
        .where(inArray(modules.courseId, coursesIds)),
      db.select().from(groupLessonAccess).where(inArray(groupLessonAccess.groupId, groupIds)),
    ]);

    const bannerUrls = new Map(bannerEntries);
    const lessonIds = [...new Set(lessonRows.map((r) => r.lessonId))];
    const completions = lessonIds.length
      ? await db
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
          )
      : [];

    const completedByStudent = new Map<string, Set<string>>();
    for (const c of completions) {
      let set = completedByStudent.get(c.studentId);
      if (!set) {
        set = new Set();
        completedByStudent.set(c.studentId, set);
      }
      set.add(c.lessonId);
    }

    const accessByGroup = new Map<string, Map<string, (typeof accessRows)[number]>>();
    for (const a of accessRows) {
      let map = accessByGroup.get(a.groupId);
      if (!map) {
        map = new Map();
        accessByGroup.set(a.groupId, map);
      }
      map.set(a.lessonId, a);
    }

    for (const r of enrolled) {
      const groupAccess = accessByGroup.get(r.group.id);
      const studentCompleted = completedByStudent.get(r.studentId);
      let total = 0;
      let done = 0;
      for (const lesson of lessonRows) {
        if (lesson.courseId !== r.course.id) continue;
        const access = groupAccess?.get(lesson.lessonId);
        if (access?.isHidden) continue;
        const unlocked = access ? access.isUnlocked : r.group.unlockAllByDefault;
        if (!unlocked) continue;
        total++;
        if (studentCompleted?.has(lesson.lessonId)) done++;
      }
      const { teacher } = r;
      const item = {
        group: serializeGroup(r.group),
        course: serializeCourse(r.course),
        teacher: {
          name: teacher.name,
          subject: teacher.subject,
          theme: teacher.theme,
          bannerUrl: teacher.banner ? bannerUrls.get(teacher.banner) ?? null : null,
          isTopTeacher: teacher.isTopTeacher,
        },
        joinedAt: r.joinedAt.toISOString(),
        progress: total === 0 ? 0 : Math.round((done / total) * 100),
        completedLessons: done,
        totalLessons: total,
      };
      const list = byStudent.get(r.studentId) ?? [];
      list.push(item);
      byStudent.set(r.studentId, list);
    }

    return byStudent;
  }

  /**
   * Computes earned and max points (quizzes + manual grades) across many
   * (studentId, groupId) pairs in a single batched round-trip.
   */
  async batchGradeTotals(
    studentIds: string[],
    groupIds: string[],
  ): Promise<Map<string, { earned: number; max: number }>> {
    const totals = new Map<string, { earned: number; max: number }>();
    if (!studentIds.length || !groupIds.length) return totals;

    const [attempts, hiddenQuizRows, cols, vals] = await Promise.all([
      db
        .select({
          studentId: quizAttempts.studentId,
          groupId: quizAttempts.groupId,
          quizId: quizAttempts.quizId,
          score: quizAttempts.score,
          maxScore: quizAttempts.maxScore,
          pending: quizAttempts.pending,
          submittedAt: quizAttempts.submittedAt,
        })
        .from(quizAttempts)
        .where(
          and(
            inArray(quizAttempts.studentId, studentIds),
            inArray(quizAttempts.groupId, groupIds),
          ),
        ),
      db
        .select({ groupId: groupQuizAccess.groupId, quizId: groupQuizAccess.quizId })
        .from(groupQuizAccess)
        .where(
          and(inArray(groupQuizAccess.groupId, groupIds), eq(groupQuizAccess.isHidden, true)),
        ),
      db
        .select({
          id: manualGradeColumns.id,
          groupId: manualGradeColumns.groupId,
          maxScore: manualGradeColumns.maxScore,
        })
        .from(manualGradeColumns)
        .where(inArray(manualGradeColumns.groupId, groupIds)),
      db
        .select({
          studentId: manualGradeValues.studentId,
          columnId: manualGradeValues.columnId,
          score: manualGradeValues.score,
        })
        .from(manualGradeValues)
        .where(inArray(manualGradeValues.studentId, studentIds)),
    ]);

    const uniqueQuizIds = [...new Set(attempts.map((a) => a.quizId))];
    const questions = uniqueQuizIds.length
      ? await db
          .select({
            quizId: quizQuestions.quizId,
            points: quizQuestions.points,
            questionType: quizQuestions.questionType,
          })
          .from(quizQuestions)
          .where(inArray(quizQuestions.quizId, uniqueQuizIds))
      : [];

    const questionTotals: Record<string, number> = {};
    for (const q of questions) {
      questionTotals[q.quizId] =
        (questionTotals[q.quizId] ?? 0) +
        (q.points ?? (q.questionType === 'WRITTEN' ? 10 : 1));
    }

    const hiddenByGroup = new Map<string, Set<string>>();
    for (const row of hiddenQuizRows) {
      let set = hiddenByGroup.get(row.groupId);
      if (!set) {
        set = new Set();
        hiddenByGroup.set(row.groupId, set);
      }
      set.add(row.quizId);
    }

    const attemptsByPairQuiz = new Map<string, Map<string, typeof attempts>>();
    for (const a of attempts) {
      if (hiddenByGroup.get(a.groupId)?.has(a.quizId)) continue;
      const pairKey = `${a.studentId}:${a.groupId}`;
      let byQuiz = attemptsByPairQuiz.get(pairKey);
      if (!byQuiz) {
        byQuiz = new Map();
        attemptsByPairQuiz.set(pairKey, byQuiz);
      }
      const list = byQuiz.get(a.quizId) ?? [];
      list.push(a);
      byQuiz.set(a.quizId, list);
    }

    const addPoints = (pairKey: string, earned: number, max: number) => {
      const entry = totals.get(pairKey) ?? { earned: 0, max: 0 };
      entry.earned += earned;
      entry.max += max;
      totals.set(pairKey, entry);
    };

    for (const [pairKey, byQuiz] of attemptsByPairQuiz.entries()) {
      for (const atts of byQuiz.values()) {
        const graded = atts.filter((a) => !a.pending).sort((a, b) => b.score - a.score);
        const best = graded[0];
        if (best) {
          const quizMax = questionTotals[best.quizId] ?? best.maxScore;
          addPoints(pairKey, Math.min(best.score, quizMax), quizMax);
        }
      }
    }

    const colMap = new Map(cols.map((c) => [c.id, c]));
    for (const v of vals) {
      if (v.score === null) continue;
      const col = colMap.get(v.columnId);
      if (!col) continue;
      addPoints(`${v.studentId}:${col.groupId}`, v.score, col.maxScore);
    }

    return totals;
  }

  async home(studentId: string): Promise<StudentHome> {
    const groups = await this.myGroups(studentId);
    const gradeTotals = groups.length
      ? await this.batchGradeTotals(
          [studentId],
          groups.map((g) => g.group.id),
        )
      : new Map<string, { earned: number; max: number }>();

    let totalEarned = 0;
    let totalMax = 0;
    for (const t of gradeTotals.values()) {
      totalEarned += t.earned;
      totalMax += t.max;
    }
    const latestCourses = [...groups]
      .sort((a, b) => new Date(b.joinedAt).getTime() - new Date(a.joinedAt).getTime())
      .slice(0, 3);
    return {
      stats: {
        activeGroups: groups.length,
        lessonsDone: groups.reduce((sum, g) => sum + g.completedLessons, 0),
        averageGrade: totalMax ? Math.round((totalEarned / totalMax) * 100) : 0,
      },
      latestCourses,
    };
  }

  async joinByCode(studentId: string, joinCode: string, entryCode?: string) {
    const { group, course, enrolled } = await joinGroupByCode(studentId, joinCode, entryCode);
    if (enrolled) {
      await this.notifyEnrolled(studentId, group);
      await this.admin.audit(studentId, 'student.enroll', 'group', group.id, {
        courseId: course.id,
        joinCode,
      });
      await this.usage.track({
        userId: studentId,
        role: 'STUDENT',
        event: 'student.enrolled',
        entityId: group.id,
        metadata: { courseId: course.id },
      });
    }
    return { group: serializeGroup(group), course: serializeCourse(course) };
  }

  /** One welcome note per new enrollment; failure never blocks the join. */
  private async notifyEnrolled(studentId: string, groupRow: typeof groups.$inferSelect) {
    const [student] = await db.select().from(users).where(eq(users.id, studentId));
    const message = `تم تسجيلك في «${groupRow.name}» بنجاح 🎉`;
    await this.notifications.sendWhatsApp(student?.phoneNumber ?? '', message, 'TEACHER');
    await this.notifications.sendInApp(studentId, message, 'TEACHER');
    if (student) {
      const parents = await db
        .select({ id: parentStudents.parentId })
        .from(parentStudents)
        .where(
          and(eq(parentStudents.studentId, studentId), isNull(parentStudents.deletedAt)),
        );
      await Promise.all(
        parents.map((p) =>
          this.notifications.sendInApp(
            p.id,
            `تم تسجيل ${student.name} في «${groupRow.name}»`,
            'PARENT',
          ),
        ),
      );
    }
  }
}
