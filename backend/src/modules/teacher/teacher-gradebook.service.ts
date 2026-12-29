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
import { AdminService } from '../admin/admin.service';
import { NotificationDispatcherService } from '../notifications/notification-dispatcher.service';
import { serializeGroup, serializeManualGradeColumn } from '../../lib/serializers';
import type {
  QuizCellStatus,
  TeacherAttendance,
  TeacherGradebook,
  TeacherGroupStats,
} from '../../../shared/api';
import {
  groupHomeworkAccess,
  groupLessonAccess,
  groupQuizAccess,
  groupStudents,
  homework,
  homeworkSubmissions,
  lessonAttendance,
  lessonCompletions,
  lessons,
  manualGradeColumns,
  manualGradeValues,
  modules,
  parentStudents,
  quizAttempts,
  quizQuestions,
  quizzes,
  users,
} from '../../db/schema';
import { assertLessonInCourse, assertOwnsGroup, type TeacherActor } from './teacher-access';

/** Manages teacher attendance marking, group stats analytics, and gradebook columns/cells. */
@Injectable()
export class TeacherGradebookService {
  constructor(
    @Inject(forwardRef(() => AdminService))
    private readonly admin: AdminService,
    @Optional() private readonly dispatcher?: NotificationDispatcherService,
  ) {}

  async getAttendance(
    user: TeacherActor,
    groupId: string,
    lessonId: string,
  ): Promise<TeacherAttendance> {
    const { course } = await assertOwnsGroup(user, groupId);
    const lesson = await assertLessonInCourse(course.id, lessonId, groupId);
    const roster = await db
      .select({ studentId: users.id, name: users.name })
      .from(groupStudents)
      .innerJoin(users, eq(groupStudents.studentId, users.id))
      .where(and(eq(groupStudents.groupId, groupId), isNull(users.deletedAt)))
      .orderBy(asc(users.name));
    const marks = roster.length
      ? await db
          .select()
          .from(lessonAttendance)
          .where(
            and(
              eq(lessonAttendance.lessonId, lessonId),
              inArray(
                lessonAttendance.studentId,
                roster.map((row) => row.studentId),
              ),
            ),
          )
      : [];
    return {
      lessonId,
      title: lesson.title,
      students: roster.map((student) => {
        const mark = marks.find((row) => row.studentId === student.studentId);
        return {
          ...student,
          isPresent: mark?.isPresent ?? null,
          markedAt: mark?.markedAt.toISOString() ?? null,
        };
      }),
    };
  }

  async setAttendance(
    user: TeacherActor,
    groupId: string,
    lessonId: string,
    records: Array<{ studentId: string; isPresent: boolean }>,
  ): Promise<TeacherAttendance> {
    const { course, group } = await assertOwnsGroup(user, groupId);
    const lesson = await assertLessonInCourse(course.id, lessonId, groupId);
    const roster = await db
      .select({ studentId: groupStudents.studentId, name: users.name })
      .from(groupStudents)
      .innerJoin(users, eq(groupStudents.studentId, users.id))
      .where(and(eq(groupStudents.groupId, groupId), isNull(users.deletedAt)));
    const enrolled = new Set(roster.map((row) => row.studentId));
    const nameById = new Map(roster.map((row) => [row.studentId, row.name]));
    if (records.some((record) => !enrolled.has(record.studentId))) {
      throw new BadRequestException('Student not in group');
    }
    await db
      .insert(lessonAttendance)
      .values(records.map((record) => ({ lessonId, ...record })))
      .onConflictDoUpdate({
        target: [lessonAttendance.lessonId, lessonAttendance.studentId],
        set: {
          isPresent: sql`excluded.is_present`,
          markedAt: new Date(),
        },
      });
    const absentIds = records.filter((r) => !r.isPresent).map((r) => r.studentId);
    if (absentIds.length > 0 && this.dispatcher) {
      const parentLinks = await db
        .select({ parentId: parentStudents.parentId, studentId: parentStudents.studentId })
        .from(parentStudents)
        .where(and(inArray(parentStudents.studentId, absentIds), isNull(parentStudents.deletedAt)));
      for (const sid of absentIds) {
        const studentName = nameById.get(sid) ?? '';
        const recipients = [
          sid,
          ...parentLinks.filter((p) => p.studentId === sid).map((p) => p.parentId),
        ];
        await this.dispatcher.dispatch({
          teacherId: course.teacherId,
          groupId,
          eventType: 'ABSENT_ALERT',
          message: `⚠️ تم تسجيل غياب ${studentName} في درس «${lesson.title}» (${group.name})`,
          recipientUserIds: recipients,
          inAppType: 'PARENT',
        });
      }
    }
    await this.admin.audit(user.id, 'attendance.mark', 'lesson_attendance', lessonId, {
      groupId,
      recordCount: records.length,
    });
    return this.getAttendance(user, groupId, lessonId);
  }

  async groupStats(user: TeacherActor, groupId: string): Promise<TeacherGroupStats> {
    const { course, group } = await assertOwnsGroup(user, groupId);
    const mods = await db
      .select()
      .from(modules)
      .where(eq(modules.courseId, course.id))
      .orderBy(asc(modules.displayOrder));
    const rawCourseLessons = mods.length
      ? await db
          .select()
          .from(lessons)
          .where(
            and(
              inArray(lessons.moduleId, mods.map((m) => m.id)),
              or(isNull(lessons.groupId), eq(lessons.groupId, groupId)),
            ),
          )
          .orderBy(asc(lessons.displayOrder))
      : [];
    const hiddenLessonRows = rawCourseLessons.length
      ? await db
          .select({ lessonId: groupLessonAccess.lessonId })
          .from(groupLessonAccess)
          .where(
            and(
              eq(groupLessonAccess.groupId, groupId),
              eq(groupLessonAccess.isHidden, true),
              inArray(
                groupLessonAccess.lessonId,
                rawCourseLessons.map((l) => l.id),
              ),
            ),
          )
      : [];
    const hiddenLessonIds = new Set(hiddenLessonRows.map((r) => r.lessonId));
    const courseLessons = rawCourseLessons.filter((l) => !hiddenLessonIds.has(l.id));
    const roster = await db
      .select({ id: users.id, name: users.name })
      .from(groupStudents)
      .innerJoin(users, eq(groupStudents.studentId, users.id))
      .where(and(eq(groupStudents.groupId, groupId), isNull(users.deletedAt)))
      .orderBy(asc(users.name));
    const lessonIds = courseLessons.map((lesson) => lesson.id);
    const completions =
      roster.length && lessonIds.length
        ? await db
            .select({
              studentId: lessonCompletions.studentId,
              lessonId: lessonCompletions.lessonId,
            })
            .from(lessonCompletions)
            .where(
              and(
                inArray(
                  lessonCompletions.studentId,
                  roster.map((student) => student.id),
                ),
                inArray(lessonCompletions.lessonId, lessonIds),
              ),
            )
        : [];
    const attendanceRecords =
      roster.length && lessonIds.length
        ? await db
            .select({
              studentId: lessonAttendance.studentId,
              lessonId: lessonAttendance.lessonId,
              isPresent: lessonAttendance.isPresent,
            })
            .from(lessonAttendance)
            .where(
              and(
                inArray(
                  lessonAttendance.studentId,
                  roster.map((student) => student.id),
                ),
                inArray(lessonAttendance.lessonId, lessonIds),
              ),
            )
        : [];
    const quizTargets = [
      eq(quizzes.courseId, course.id),
      ...(mods.length ? [inArray(quizzes.moduleId, mods.map((m) => m.id))] : []),
      ...(lessonIds.length ? [inArray(quizzes.lessonId, lessonIds)] : []),
    ];
    const quizRows = await db.select().from(quizzes).where(or(...quizTargets));
    const hiddenQuizRows = quizRows.length
      ? await db
          .select({ quizId: groupQuizAccess.quizId })
          .from(groupQuizAccess)
          .where(
            and(
              eq(groupQuizAccess.groupId, groupId),
              eq(groupQuizAccess.isHidden, true),
              inArray(
                groupQuizAccess.quizId,
                quizRows.map((q) => q.id),
              ),
            ),
          )
      : [];
    const hiddenQuizIds = new Set(hiddenQuizRows.map((r) => r.quizId));
    const visibleQuizRows = quizRows.filter(
      (q) => !hiddenQuizIds.has(q.id) && (!q.lessonId || !hiddenLessonIds.has(q.lessonId)),
    );

    const questions = visibleQuizRows.length
      ? await db
          .select()
          .from(quizQuestions)
          .where(
            inArray(
              quizQuestions.quizId,
              visibleQuizRows.map((quiz) => quiz.id),
            ),
          )
      : [];
    const questionTotals: Record<string, number> = {};
    for (const question of questions) {
      questionTotals[question.quizId] =
        (questionTotals[question.quizId] ?? 0) +
        (question.points ?? (question.questionType === 'WRITTEN' ? 10 : 1));
    }
    const attempts =
      roster.length && visibleQuizRows.length
        ? await db
            .select()
            .from(quizAttempts)
            .where(
              and(
                eq(quizAttempts.groupId, groupId),
                inArray(
                  quizAttempts.studentId,
                  roster.map((student) => student.id),
                ),
                inArray(
                  quizAttempts.quizId,
                  visibleQuizRows.map((quiz) => quiz.id),
                ),
              ),
            )
        : [];
    const bestGraded = new Map<string, number>();
    for (const attempt of attempts) {
      if (attempt.pending) continue;
      const key = `${attempt.studentId}:${attempt.quizId}`;
      if ((bestGraded.get(key) ?? -1) < attempt.score) bestGraded.set(key, attempt.score);
    }

    const completedLessons = new Set(completions.map((row) => row.lessonId));
    const lessonsTaken = courseLessons.filter((lesson) => completedLessons.has(lesson.id)).length;
    const unitsTaken = mods.filter((mod) =>
      courseLessons.some(
        (lesson) => lesson.moduleId === mod.id && completedLessons.has(lesson.id),
      ),
    ).length;
    const percent = (part: number, total: number) => (total ? Math.round((part / total) * 100) : 0);

    const attendance = courseLessons.map((lesson) => {
      const lessonRecords = attendanceRecords.filter((row) => row.lessonId === lesson.id);
      const present = lessonRecords.filter((row) => row.isPresent).length;
      return {
        lessonId: lesson.id,
        title: lesson.title,
        moduleTitle: mods.find((mod) => mod.id === lesson.moduleId)?.title ?? '',
        present,
        total: roster.length,
        percent: percent(present, roster.length),
      };
    });

    const quizAverages = visibleQuizRows.map((quiz) => {
      const max = questionTotals[quiz.id] ?? 0;
      const scores = roster
        .map((student) => bestGraded.get(`${student.id}:${quiz.id}`))
        .filter((score): score is number => score !== undefined);
      return {
        quizId: quiz.id,
        title: quiz.title,
        contextTitle:
          courseLessons.find((lesson) => lesson.id === quiz.lessonId)?.title ??
          mods.find((mod) => mod.id === quiz.moduleId)?.title ??
          course.title,
        average:
          max && scores.length
            ? Math.round(
                (scores.reduce((sum, score) => sum + Math.min(score, max) / max, 0) /
                  scores.length) *
                  100,
              )
            : null,
        attempts: scores.length,
      };
    });

    const manualCols = await db
      .select()
      .from(manualGradeColumns)
      .where(eq(manualGradeColumns.groupId, groupId))
      .orderBy(asc(manualGradeColumns.displayOrder));
    const manualVals =
      manualCols.length && roster.length
        ? await db
            .select()
            .from(manualGradeValues)
            .where(
              and(
                inArray(
                  manualGradeValues.columnId,
                  manualCols.map((c) => c.id),
                ),
                inArray(
                  manualGradeValues.studentId,
                  roster.map((s) => s.id),
                ),
              ),
            )
        : [];

    const homeworkRows = lessonIds.length
      ? await db
          .select()
          .from(homework)
          .where(
            and(
              inArray(homework.lessonId, lessonIds),
              or(isNull(homework.groupId), eq(homework.groupId, groupId)),
            ),
          )
          .orderBy(asc(homework.displayOrder), asc(homework.createdAt))
      : [];
    const groupHwAccessRows = homeworkRows.length
      ? await db
          .select()
          .from(groupHomeworkAccess)
          .where(
            and(
              eq(groupHomeworkAccess.groupId, groupId),
              inArray(
                groupHomeworkAccess.homeworkId,
                homeworkRows.map((h) => h.id),
              ),
            ),
          )
      : [];
    const homeworkAccessMap = new Map(groupHwAccessRows.map((a) => [a.homeworkId, a]));
    const visibleHomeworkRows = homeworkRows.filter(
      (h) => !homeworkAccessMap.get(h.id)?.isHidden,
    );
    const hwSubmissions =
      roster.length && visibleHomeworkRows.length
        ? await db
            .select()
            .from(homeworkSubmissions)
            .where(
              and(
                eq(homeworkSubmissions.groupId, groupId),
                inArray(
                  homeworkSubmissions.studentId,
                  roster.map((r) => r.id),
                ),
                inArray(
                  homeworkSubmissions.homeworkId,
                  visibleHomeworkRows.map((h) => h.id),
                ),
              ),
            )
        : [];
    const hwSubMap = new Map<string, (typeof hwSubmissions)[number]>();
    for (const sub of hwSubmissions) {
      hwSubMap.set(`${sub.studentId}:${sub.homeworkId}`, sub);
    }

    const students = roster.map((student) => {
      let earned = 0;
      let studentMax = 0;
      for (const quiz of visibleQuizRows) {
        const score = bestGraded.get(`${student.id}:${quiz.id}`);
        if (score !== undefined) {
          const max = questionTotals[quiz.id] ?? 0;
          earned += Math.min(score, max);
          studentMax += max;
        }
      }
      for (const col of manualCols) {
        const val = manualVals.find(
          (v) => v.studentId === student.id && v.columnId === col.id,
        );
        if (val && val.score !== null) {
          earned += val.score;
          studentMax += col.maxScore;
        }
      }
      for (const hw of visibleHomeworkRows) {
        const sub = hwSubMap.get(`${student.id}:${hw.id}`);
        if (sub && sub.status === 'GRADED' && sub.score !== null) {
          earned += sub.score;
          studentMax += hw.maxScore;
        }
      }
      const gradePercent = studentMax ? Math.round((earned / studentMax) * 100) : null;
      const studentAttendance = attendanceRecords.filter(
        (row) => row.studentId === student.id,
      );
      const marked = studentAttendance.length;
      const present = studentAttendance.filter((row) => row.isPresent).length;
      const attendancePercent = percent(present, marked);
      const parts = [gradePercent, attendancePercent].filter(
        (value): value is number => value !== null,
      );
      return {
        id: student.id,
        name: student.name,
        gradePercent,
        attendancePercent,
        combined: parts.length
          ? Math.round(parts.reduce((sum, value) => sum + value, 0) / parts.length)
          : 0,
      };
    });

    return {
      group: serializeGroup(group),
      startDate: group.createdAt.toISOString(),
      lessons: {
        taken: lessonsTaken,
        total: courseLessons.length,
        percent: percent(lessonsTaken, courseLessons.length),
      },
      units: {
        taken: unitsTaken,
        total: mods.length,
        percent: percent(unitsTaken, mods.length),
      },
      attendance,
      quizAverages,
      students,
    };
  }

  async gradebook(user: TeacherActor, groupId: string): Promise<TeacherGradebook> {
    const { group, course } = await assertOwnsGroup(user, groupId);

    const roster = await db
      .select({ id: users.id, name: users.name, phoneNumber: users.phoneNumber })
      .from(groupStudents)
      .innerJoin(users, eq(groupStudents.studentId, users.id))
      .where(and(eq(groupStudents.groupId, groupId), isNull(users.deletedAt)));

    const mods = await db.select().from(modules).where(eq(modules.courseId, course.id));
    const rawLessons = mods.length
      ? await db
          .select()
          .from(lessons)
          .where(
            and(
              inArray(lessons.moduleId, mods.map((m) => m.id)),
              or(isNull(lessons.groupId), eq(lessons.groupId, groupId)),
            ),
          )
      : [];
    const hiddenLessonRows = rawLessons.length
      ? await db
          .select({ lessonId: groupLessonAccess.lessonId })
          .from(groupLessonAccess)
          .where(
            and(
              eq(groupLessonAccess.groupId, groupId),
              eq(groupLessonAccess.isHidden, true),
              inArray(
                groupLessonAccess.lessonId,
                rawLessons.map((l) => l.id),
              ),
            ),
          )
      : [];
    const hiddenLessonIds = new Set(hiddenLessonRows.map((r) => r.lessonId));
    const lessonsInCourse = rawLessons.filter((l) => !hiddenLessonIds.has(l.id));

    const quizTargets = [
      eq(quizzes.courseId, course.id),
      ...(mods.length ? [inArray(quizzes.moduleId, mods.map((m) => m.id))] : []),
      ...(lessonsInCourse.length
        ? [inArray(quizzes.lessonId, lessonsInCourse.map((l) => l.id))]
        : []),
    ];
    const quizRows = await db.select().from(quizzes).where(or(...quizTargets));
    const hiddenQuizRows = quizRows.length
      ? await db
          .select({ quizId: groupQuizAccess.quizId })
          .from(groupQuizAccess)
          .where(
            and(
              eq(groupQuizAccess.groupId, groupId),
              eq(groupQuizAccess.isHidden, true),
              inArray(
                groupQuizAccess.quizId,
                quizRows.map((q) => q.id),
              ),
            ),
          )
      : [];
    const hiddenQuizIds = new Set(hiddenQuizRows.map((r) => r.quizId));
    const visibleQuizRows = quizRows.filter(
      (q) => !hiddenQuizIds.has(q.id) && (!q.lessonId || !hiddenLessonIds.has(q.lessonId)),
    );

    const questionTotals: Record<string, number> = {};
    if (visibleQuizRows.length) {
      const qq = await db
        .select()
        .from(quizQuestions)
        .where(
          inArray(
            quizQuestions.quizId,
            visibleQuizRows.map((q) => q.id),
          ),
        );
      for (const q of qq) {
        questionTotals[q.quizId] =
          (questionTotals[q.quizId] ?? 0) +
          (q.points ?? (q.questionType === 'WRITTEN' ? 10 : 1));
      }
    }
    const quizLabels = Object.fromEntries(
      visibleQuizRows.map((q) => [
        q.id,
        lessonsInCourse.find((l) => l.id === q.lessonId)?.title ??
          mods.find((m) => m.id === q.moduleId)?.title ??
          (q.courseId ? course.title : q.title),
      ]),
    );

    const attempts =
      roster.length && visibleQuizRows.length
        ? await db
            .select()
            .from(quizAttempts)
            .where(
              and(
                eq(quizAttempts.groupId, groupId),
                inArray(
                  quizAttempts.studentId,
                  roster.map((r) => r.id),
                ),
                inArray(
                  quizAttempts.quizId,
                  visibleQuizRows.map((q) => q.id),
                ),
              ),
            )
        : [];

    const quizColumns = visibleQuizRows.map((q) => ({
      quizId: q.id,
      lessonTitle: quizLabels[q.id],
      maxScore: questionTotals[q.id] ?? 0,
    }));

    const studentQuizAttempts = new Map<string, (typeof attempts)[number][]>();
    for (const a of attempts) {
      const key = `${a.studentId}:${a.quizId}`;
      const list = studentQuizAttempts.get(key) ?? [];
      list.push(a);
      studentQuizAttempts.set(key, list);
    }
    const cells: Record<string, number> = {};
    const quizCellStatuses: Record<string, QuizCellStatus> = {};
    for (const [key, atts] of studentQuizAttempts.entries()) {
      const graded = atts.filter((a) => !a.pending).sort((a, b) => b.score - a.score);
      const best = graded.length
        ? graded[0]
        : atts
            .filter((a) => a.pending)
            .sort(
              (a, b) =>
                new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime(),
            )[0];
      if (best) {
        cells[key] = best.score;
      }
      const pendingCount = atts.filter((a) => a.pending).length;
      quizCellStatuses[key] = {
        status: pendingCount > 0 ? 'pending' : 'graded',
        pendingCount,
        attemptCount: atts.length,
      };
    }

    const attendanceRows =
      roster.length && lessonsInCourse.length
        ? await db
            .select({
              studentId: lessonAttendance.studentId,
              lessonId: lessonAttendance.lessonId,
              isPresent: lessonAttendance.isPresent,
            })
            .from(lessonAttendance)
            .where(
              and(
                inArray(
                  lessonAttendance.studentId,
                  roster.map((r) => r.id),
                ),
                inArray(
                  lessonAttendance.lessonId,
                  lessonsInCourse.map((l) => l.id),
                ),
              ),
            )
        : [];
    const attendance = Object.fromEntries(
      roster.map((student) => {
        const studentRows = attendanceRows.filter((row) => row.studentId === student.id);
        const marked = studentRows.length;
        const present = studentRows.filter((row) => row.isPresent).length;
        return [student.id, marked ? Math.round((present / marked) * 100) : 0];
      }),
    );

    const manualCols = await db
      .select()
      .from(manualGradeColumns)
      .where(eq(manualGradeColumns.groupId, groupId))
      .orderBy(asc(manualGradeColumns.displayOrder));
    const manualVals =
      manualCols.length && roster.length
        ? await db
            .select()
            .from(manualGradeValues)
            .where(
              inArray(
                manualGradeValues.columnId,
                manualCols.map((c) => c.id),
              ),
            )
        : [];

    const lessonIds = lessonsInCourse.map((l) => l.id);
    const homeworkRows = lessonIds.length
      ? await db
          .select()
          .from(homework)
          .where(
            and(
              inArray(homework.lessonId, lessonIds),
              or(isNull(homework.groupId), eq(homework.groupId, groupId)),
            ),
          )
          .orderBy(asc(homework.displayOrder), asc(homework.createdAt))
      : [];

    const groupHwAccessRows = homeworkRows.length
      ? await db
          .select()
          .from(groupHomeworkAccess)
          .where(
            and(
              eq(groupHomeworkAccess.groupId, groupId),
              inArray(
                groupHomeworkAccess.homeworkId,
                homeworkRows.map((h) => h.id),
              ),
            ),
          )
      : [];
    const homeworkAccessMap = new Map(groupHwAccessRows.map((a) => [a.homeworkId, a]));
    const visibleHomeworkRows = homeworkRows.filter(
      (h) => !homeworkAccessMap.get(h.id)?.isHidden,
    );

    const homeworkColumns = visibleHomeworkRows.map((h) => ({
      id: h.id,
      title: h.title,
      maxScore: h.maxScore,
      dueDate: homeworkAccessMap.get(h.id)?.dueDate?.toISOString() ?? null,
    }));

    const hwSubmissions =
      roster.length && visibleHomeworkRows.length
        ? await db
            .select()
            .from(homeworkSubmissions)
            .where(
              and(
                eq(homeworkSubmissions.groupId, groupId),
                inArray(
                  homeworkSubmissions.studentId,
                  roster.map((r) => r.id),
                ),
                inArray(
                  homeworkSubmissions.homeworkId,
                  visibleHomeworkRows.map((h) => h.id),
                ),
              ),
            )
        : [];
    const hwSubMap = new Map<string, (typeof hwSubmissions)[number]>();
    for (const sub of hwSubmissions) {
      hwSubMap.set(`${sub.studentId}:${sub.homeworkId}`, sub);
    }

    const homeworkCells: Record<
      string,
      { score: number | null; status: string; isLate: boolean }
    > = {};
    for (const s of roster) {
      for (const hw of visibleHomeworkRows) {
        const sub = hwSubMap.get(`${s.id}:${hw.id}`);
        homeworkCells[`${s.id}:${hw.id}`] = {
          score: sub?.score ?? null,
          status: sub?.status ?? 'NOT_SUBMITTED',
          isLate: sub?.isLate ?? false,
        };
      }
    }

    const students = roster.map((student) => {
      let earned = 0;
      let studentMax = 0;

      for (const quiz of visibleQuizRows) {
        const studentAttempts = (
          studentQuizAttempts.get(`${student.id}:${quiz.id}`) ?? []
        ).filter((a) => !a.pending);
        if (studentAttempts.length) {
          studentAttempts.sort((a, b) => b.score - a.score);
          const max = questionTotals[quiz.id] ?? 0;
          earned += Math.min(studentAttempts[0].score, max);
          studentMax += max;
        }
      }

      for (const col of manualCols) {
        const val = manualVals.find(
          (v) => v.studentId === student.id && v.columnId === col.id,
        );
        if (val && val.score !== null) {
          earned += val.score;
          studentMax += col.maxScore;
        }
      }

      for (const hw of visibleHomeworkRows) {
        const sub = hwSubMap.get(`${student.id}:${hw.id}`);
        if (sub && sub.status === 'GRADED' && sub.score !== null) {
          earned += sub.score;
          studentMax += hw.maxScore;
        }
      }

      const gradePercent = studentMax ? Math.round((earned / studentMax) * 100) : null;

      const studentHomework: Record<
        string,
        { score: number | null; status: string; isLate: boolean }
      > = {};
      for (const hw of visibleHomeworkRows) {
        studentHomework[hw.id] = homeworkCells[`${student.id}:${hw.id}`];
      }

      return {
        id: student.id,
        name: student.name,
        phoneNumber: student.phoneNumber,
        gradePercent,
        homework: studentHomework,
      };
    });

    return {
      group: serializeGroup(group),
      students,
      attendance,
      quizColumns,
      quizCells: cells,
      quizCellStatuses,
      manualColumns: manualCols.map(serializeManualGradeColumn),
      manualCells: manualVals.map((v) => ({
        columnId: v.columnId,
        studentId: v.studentId,
        score: v.score,
        note: v.teacherNote,
      })),
      homeworkColumns,
      homeworkCells,
    };
  }

  async getGradebookOverview(user: TeacherActor, groupId: string): Promise<TeacherGradebook> {
    return this.gradebook(user, groupId);
  }

  async addGradeColumn(
    user: TeacherActor,
    groupId: string,
    dto: { title: string; maxScore?: number },
  ) {
    await assertOwnsGroup(user, groupId);
    const existing = await db
      .select()
      .from(manualGradeColumns)
      .where(eq(manualGradeColumns.groupId, groupId));
    const [col] = await db
      .insert(manualGradeColumns)
      .values({
        groupId,
        title: dto.title,
        maxScore: dto.maxScore ?? 10,
        displayOrder: existing.length,
      })
      .returning();
    return serializeManualGradeColumn(col);
  }

  async deleteGradeColumn(user: TeacherActor, groupId: string, columnId: string) {
    await assertOwnsGroup(user, groupId);
    await db
      .delete(manualGradeColumns)
      .where(
        and(eq(manualGradeColumns.id, columnId), eq(manualGradeColumns.groupId, groupId)),
      );
    return { ok: true };
  }

  async setGradeCell(
    user: TeacherActor,
    groupId: string,
    columnId: string,
    studentId: string,
    score: number | null,
    teacherNote?: string,
  ) {
    const { group } = await assertOwnsGroup(user, groupId);
    const [col] = await db
      .select()
      .from(manualGradeColumns)
      .where(
        and(eq(manualGradeColumns.id, columnId), eq(manualGradeColumns.groupId, groupId)),
      );
    if (!col) throw new NotFoundException('Column not found');
    const [student] = await db.select().from(users).where(eq(users.id, studentId));
    if (!student || student.deletedAt) throw new NotFoundException('Student not found');
    const enrolled = await db
      .select()
      .from(groupStudents)
      .where(and(eq(groupStudents.groupId, group.id), eq(groupStudents.studentId, studentId)));
    if (!enrolled.length) {
      throw new ForbiddenException('Student not in this group');
    }
    if (score === null) {
      await db
        .delete(manualGradeValues)
        .where(
          and(
            eq(manualGradeValues.columnId, columnId),
            eq(manualGradeValues.studentId, studentId),
          ),
        );
      return { ok: true };
    }
    if (score > col.maxScore) {
      throw new BadRequestException(`score must be at most ${col.maxScore}`);
    }
    await db
      .insert(manualGradeValues)
      .values({ columnId, studentId, score, teacherNote })
      .onConflictDoUpdate({
        target: [manualGradeValues.columnId, manualGradeValues.studentId],
        set: { score, teacherNote, updatedAt: new Date() },
      });
    return { ok: true };
  }
}
