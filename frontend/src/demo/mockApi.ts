import { toast } from 'sonner';
import { countryCurrency, isCountryCode } from '../../../shared/countries';
import type {
  AdminLandingAnalyticsDto,
  Attachment,
  CertificateDto,
  Course,
  CourseCatalogue,
  CreateGroupLessonDto,
  CreateHomeworkDto,
  CreateLiveSessionDto,
  CreateQuestionBankItemDto,
  GradeHomeworkSubmissionDto,
  Group,
  GroupEntryCode,
  HomeworkCell,
  HomeworkColumn,
  HomeworkDto,
  HomeworkRosterSummaryDto,
  HomeworkSubmissionDto,
  ImportFromQuestionBankDto,
  ImportFromQuestionBankResponse,
  IssueCertificatesDto,
  Lesson,
  LiveSessionDto,
  LiveSessionJoinDto,
  ManualGrade,
  MeResponse,
  Module,
  NextLiveSessionSlotResponse,
  NotificationChannel,
  NotificationEventType,
  PacingLesson,
  PaginatedEntryCodeUsages,
  PaginatedTeacherReviews,
  ParentChild,
  ParentChildGroup,
  ParentChildHomeworkDto,
  ParentChildPeriodReport,
  ParentReportPeriod,
  PresignedUpload,
  PublicCertificateDto,
  PublicCoursePage,
  PublicPlansResponse,
  PublicSupport,
  PublicTeacher,
  PublicTeacherPage,
  PublicTeacherReview,
  QuestionBankItemDto,
  QuizAttempt,
  QuizAttemptResult,
  QuizCellStatus,
  QuizPayload,
  QuizResult,
  QuizSubmission,
  QuizWithAttempt,
  RevokeCertificateDto,
  SetGroupHomeworkAccessDto,
  StudentCurriculum,
  StudentGradebook,
  StudentGrades,
  StudentGroup,
  StudentHome,
  StudentHomeworkDto,
  StudentHomeworkGrade,
  StudentLessonView,
  StudentLiveSessionDto,
  SubmitHomeworkDto,
  TeacherAttendance,
  TeacherCourse,
  TeacherCurriculum,
  TeacherEntitlementsResponse,
  TeacherEntryCodes,
  TeacherGradebook,
  TeacherGroupStats,
  TeacherNotificationRuleDto,
  TeacherNotificationRulesResponse,
  TeacherPacing,
  TeacherQuiz,
  TeacherQuizSubmissions,
  TeacherReviewItem,
  TeacherReviewStatus,
  TeacherRoster,
  TeacherStats,
  TelegramChannelLinkResponse,
  TelegramConnectionStatus,
  TelegramConnectLinkResponse,
  TelegramTargetDto,
  UpdateGroupLessonDto,
  UpdateHomeworkDto,
  UpdateLiveSessionDto,
  UpdateQuestionBankItemDto,
  User,
} from '../../../shared/api';
import { ApiError } from '../lib/apiError';
import {
  createDemoSeed,
  DEMO_CATEGORIES,
  DEMO_GRADES,
  DEMO_PARENT_ID,
  DEMO_SEMESTERS,
  DEMO_TEACHER_ID,
  DEMO_TEACHER_SLUG,
  type DemoQuiz,
  type DemoState,
  type DemoStudent,
} from './seed';
import { exitDemo, getDemoSession, loadDemoState, saveDemoState } from './store';

function currentLang(): 'ar' | 'en' {
  try {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('lang') : null;
    if (stored === 'en' || stored === 'ar') return stored;
    if (typeof document !== 'undefined' && document.documentElement.lang === 'en') return 'en';
  } catch {
    // ignore
  }
  return 'ar';
}

export function demoBlockedMessage(lang: 'ar' | 'en' = currentLang()): string {
  return lang === 'en' ? 'Not available in demo' : 'غير متاح في الوضع التجريبي';
}

export class DemoBlockedError extends ApiError {
  constructor(lang: 'ar' | 'en' = currentLang()) {
    const msg = demoBlockedMessage(lang);
    super(msg, 403, { error: 'DEMO_BLOCKED', message: msg });
    this.name = 'DemoBlockedError';
  }
}

export function throwDemoBlocked(): never {
  const lang = currentLang();
  const msg = demoBlockedMessage(lang);
  try {
    toast.info(msg, { id: 'demo-blocked' });
  } catch {
    // ignore toast failures in headless test environments
  }
  throw new DemoBlockedError(lang);
}

function demoId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function notFound(message = 'Not found'): never {
  throw new ApiError(message, 404, { message });
}

function badRequest(message: string): never {
  throw new ApiError(message, 400, { message });
}

function forbidden(message = 'Forbidden'): never {
  throw new ApiError(message, 403, { message });
}

function parseRequest(path: string, opts: { method?: string; body?: any } = {}) {
  const url = new URL(path, 'http://demo.local');
  const pathname = url.pathname;
  const search = url.searchParams;
  const method = (opts.method ?? (opts.body !== undefined ? 'POST' : 'GET')).toUpperCase();
  return { pathname, search, method, body: opts.body };
}

function getCourseLessonsOrdered(state: DemoState, courseId: string, groupId?: string) {
  const mods = state.modules
    .filter((m) => m.courseId === courseId)
    .sort((a, b) => a.displayOrder - b.displayOrder);
  return mods.flatMap((m) =>
    state.lessons
      .filter(
        (l) =>
          l.moduleId === m.id &&
          ((l.groupId ?? null) === null || (groupId !== undefined && l.groupId === groupId)),
      )
      .sort((a, b) => a.displayOrder - b.displayOrder),
  );
}

function createDemoGroupExtraLesson(
  state: DemoState,
  group: Group,
  opts: { title: string; content?: string | null; moduleId?: string | null },
): PacingLesson {
  let targetMod: Module | undefined;
  if (opts.moduleId) {
    targetMod = state.modules.find((m) => m.id === opts.moduleId);
    if (!targetMod) notFound('Module not found');
    if (targetMod.courseId !== group.courseId) {
      forbidden('Module does not belong to this course');
    }
  } else {
    const courseMods = state.modules
      .filter((m) => m.courseId === group.courseId)
      .sort((a, b) => b.displayOrder - a.displayOrder || b.id.localeCompare(a.id));
    if (courseMods.length > 0) {
      targetMod = courseMods[0];
    } else {
      targetMod = {
        id: demoId('mod'),
        courseId: group.courseId,
        title: 'الدروس الإضافية',
        displayOrder: 0,
      };
      state.modules.push(targetMod);
    }
  }

  const existingLessons = state.lessons.filter((l) => l.moduleId === targetMod!.id);
  const existingQuizzes = state.quizzes.filter((q) => q.moduleId === targetMod!.id);
  const displayOrder =
    Math.max(
      -1,
      ...existingLessons.map((l) => l.displayOrder),
      ...existingQuizzes.map((q) => q.displayOrder),
    ) + 1;

  const lesson: Lesson = {
    id: demoId('lesson'),
    moduleId: targetMod.id,
    groupId: group.id,
    title: opts.title.trim() || 'درس إضافي',
    content: opts.content?.trim() || null,
    displayOrder,
    createdAt: new Date().toISOString(),
  };
  state.lessons.push(lesson);

  return {
    ...lesson,
    groupId: group.id,
    moduleId: targetMod.id,
    moduleTitle: targetMod.title,
    unlocked: group.unlockAllByDefault,
    overridden: false,
    hidden: false,
  };
}

function getCourseQuizzes(state: DemoState, courseId: string): DemoQuiz[] {
  const modIds = new Set(state.modules.filter((m) => m.courseId === courseId).map((m) => m.id));
  const lessonIds = new Set(state.lessons.filter((l) => modIds.has(l.moduleId)).map((l) => l.id));
  return state.quizzes.filter(
    (q) =>
      q.courseId === courseId ||
      (q.moduleId && modIds.has(q.moduleId)) ||
      (q.lessonId && lessonIds.has(q.lessonId)),
  );
}

function isLessonUnlocked(state: DemoState, group: Group, lessonId: string): boolean {
  const acc = state.lessonAccess.find((a) => a.groupId === group.id && a.lessonId === lessonId);
  if (acc) return acc.unlocked;
  return group.unlockAllByDefault;
}

function isLessonHidden(state: DemoState, groupId: string, lessonId: string): boolean {
  return state.lessonAccess.some((a) => a.groupId === groupId && a.lessonId === lessonId && a.hidden);
}

function isQuizHidden(state: DemoState, groupId: string, quizId: string): boolean {
  return state.quizVisibility.some((v) => v.groupId === groupId && v.quizId === quizId && v.hidden);
}

function evaluateQuizAnswers(
  quiz: DemoQuiz,
  answers: Record<string, string>,
  writtenGrades: Record<string, number> | null,
): { score: number; maxScore: number; pending: boolean; result: QuizResult[] } {
  let score = 0;
  let maxScore = 0;
  let pending = false;
  const result: QuizResult[] = [];

  for (const q of quiz.questions) {
    maxScore += q.points;
    const given = (answers[q.id] ?? '').trim();
    if (q.questionType === 'WRITTEN') {
      const gradedScore = writtenGrades?.[q.id];
      if (typeof gradedScore === 'number') {
        score += gradedScore;
        result.push({
          questionId: q.id,
          correct: gradedScore >= q.points / 2,
          expected: q.correctAnswer,
          explanation: q.explanation ?? null,
        });
      } else {
        pending = true;
        result.push({
          questionId: q.id,
          correct: false,
          expected: q.correctAnswer,
          explanation: q.explanation ?? null,
        });
      }
    } else {
      const expected = q.correctAnswer.trim();
      const correct = given.toLowerCase() === expected.toLowerCase();
      if (correct) score += q.points;
      result.push({
        questionId: q.id,
        correct,
        expected: q.correctAnswer,
        explanation: q.explanation ?? null,
      });
    }
  }

  return { score, maxScore, pending, result };
}

function toAttemptResult(quiz: DemoQuiz, attempt: QuizAttempt): QuizAttemptResult {
  const evaluated = evaluateQuizAnswers(quiz, attempt.answersJson, attempt.writtenGrades);
  return {
    answers: attempt.answersJson,
    score: attempt.score,
    maxScore: attempt.maxScore,
    pending: attempt.pending,
    writtenGrades: attempt.writtenGrades,
    submittedAt: attempt.submittedAt,
    result: evaluated.result,
  };
}

function getBestAttempt(
  state: DemoState,
  studentId: string,
  groupId: string,
  quizId: string,
): QuizAttempt | null {
  const matching = state.quizAttempts.filter(
    (a) => a.studentId === studentId && a.groupId === groupId && a.quizId === quizId,
  );
  if (matching.length === 0) return null;
  return matching.reduce((best, cur) => (cur.score > best.score ? cur : best), matching[0]);
}

function getQuizWithAttempt(
  state: DemoState,
  quiz: DemoQuiz,
  studentId: string,
  groupId: string,
): QuizWithAttempt {
  return {
    id: quiz.id,
    lessonId: quiz.lessonId,
    moduleId: quiz.moduleId,
    courseId: quiz.courseId,
    title: quiz.title,
    displayOrder: quiz.displayOrder,
    bestAttempt: getBestAttempt(state, studentId, groupId, quiz.id),
  };
}

function getStudentAttendancePercent(state: DemoState, groupId: string, studentId: string): number {
  const records = state.attendance.filter((a) => a.groupId === groupId && a.studentId === studentId);
  if (records.length === 0) return 0;
  const present = records.filter((r) => r.isPresent).length;
  return Math.round((present / records.length) * 100);
}

function buildStudentGrades(state: DemoState, studentId: string, groupId: string): StudentGradebook {
  const group = state.groups.find((g) => g.id === groupId);
  if (!group) notFound('Group not found');
  const courseQuizzes = getCourseQuizzes(state, group.courseId).filter(
    (q) => !isQuizHidden(state, groupId, q.id),
  );

  const quizzes = courseQuizzes
    .map((q) => {
      const attempt = getBestAttempt(state, studentId, groupId, q.id);
      if (!attempt) return null;
      const lesson = q.lessonId ? state.lessons.find((l) => l.id === q.lessonId) : null;
      const mod = lesson
        ? state.modules.find((m) => m.id === lesson.moduleId)
        : q.moduleId
          ? state.modules.find((m) => m.id === q.moduleId)
          : null;
      return {
        quizId: q.id,
        title: q.title,
        unitTitle: mod?.title ?? '',
        lessonTitle: lesson?.title ?? '',
        score: attempt.score,
        maxScore: attempt.maxScore,
        pending: attempt.pending,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const manual: ManualGrade[] = state.manualColumns
    .filter((c) => c.groupId === groupId)
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((col) => {
      const cell = state.manualCells.find(
        (c) => c.columnId === col.id && c.studentId === studentId,
      );
      return {
        columnId: col.id,
        title: col.title,
        maxScore: col.maxScore,
        score: cell?.score ?? null,
        note: cell?.note ?? null,
      };
    });

  const courseLessonIds = new Set(
    getCourseLessonsOrdered(state, group.courseId, groupId).map((l) => l.id),
  );
  const homeworkCols: HomeworkColumn[] = [];
  const homework: StudentHomeworkGrade[] = [];

  for (const hw of state.homeworks) {
    if (!courseLessonIds.has(hw.lessonId)) continue;
    if (hw.groupId && hw.groupId !== groupId) continue;
    const access = state.homeworkGroupAccess.find(
      (a) => a.groupId === groupId && a.homeworkId === hw.id,
    );
    if (access?.isHidden) continue;
    homeworkCols.push({
      id: hw.id,
      title: hw.title,
      maxScore: hw.maxScore,
      dueDate: access?.dueDate ?? null,
    });
    const sub = state.homeworkSubmissions.find(
      (s) => s.homeworkId === hw.id && s.groupId === groupId && s.studentId === studentId,
    );
    if (sub) {
      homework.push({
        homeworkId: hw.id,
        title: hw.title,
        maxScore: hw.maxScore,
        dueDate: access?.dueDate ?? null,
        score: sub.score,
        status: sub.status,
        isLate: sub.isLate,
        teacherFeedback: sub.teacherFeedback,
      });
    }
  }

  let earned = 0;
  let max = 0;
  for (const q of quizzes) {
    if (!q.pending && q.maxScore > 0) {
      earned += q.score;
      max += q.maxScore;
    }
  }
  for (const m of manual) {
    if (m.score !== null && m.maxScore > 0) {
      earned += m.score;
      max += m.maxScore;
    }
  }
  for (const h of homework) {
    if (h.status === 'GRADED' && h.score !== null && h.maxScore > 0) {
      earned += h.score;
      max += h.maxScore;
    }
  }
  const gradePercent = max > 0 ? Math.round((earned / max) * 100) : null;

  return {
    gradePercent,
    quizzes,
    manual,
    homework,
    homeworkColumns: homeworkCols,
  };
}

function buildStudentGroupDto(state: DemoState, group: Group, studentId: string): StudentGroup {
  const course = state.courses.find((c) => c.id === group.courseId);
  if (!course) notFound('Course not found');
  const enrollment = state.enrollments.find(
    (e) => e.groupId === group.id && e.studentId === studentId,
  );
  const lessons = getCourseLessonsOrdered(state, course.id, group.id).filter(
    (l) => !isLessonHidden(state, group.id, l.id),
  );
  const completedSet = new Set(
    state.lessonCompletions.filter((c) => c.studentId === studentId).map((c) => c.lessonId),
  );
  const completedLessons = lessons.filter((l) => completedSet.has(l.id)).length;
  const totalLessons = lessons.length;
  const progress = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;
  const cat = state.teacher.subjectCategoryId
    ? DEMO_CATEGORIES.find((c) => c.id === state.teacher.subjectCategoryId)
    : null;

  return {
    group,
    course,
    joinedAt: enrollment?.joinedAt ?? group.createdAt,
    teacher: {
      name: state.teacher.name,
      subject: cat?.name ?? 'Physics',
      theme: state.teacher.landingTheme,
      bannerUrl: null,
      isTopTeacher: state.teacher.isTopTeacher,
    },
    progress,
    completedLessons,
    totalLessons,
  };
}

function buildTeacherCourses(state: DemoState): TeacherCourse[] {
  return state.courses.map((course) => {
    const courseLessons = getCourseLessonsOrdered(state, course.id);
    const courseGroups = state.groups.filter((g) => g.courseId === course.id);
    const uniqueCourseStudents = new Set<string>();
    const teacherGroups = courseGroups.map((group) => {
      const enrolledIds = state.enrollments
        .filter((e) => e.groupId === group.id)
        .map((e) => e.studentId);
      enrolledIds.forEach((id) => uniqueCourseStudents.add(id));
      let groupProgress = 0;
      if (enrolledIds.length > 0 && courseLessons.length > 0) {
        const sum = enrolledIds.reduce((acc, sid) => {
          const done = courseLessons.filter((l) =>
            state.lessonCompletions.some((c) => c.studentId === sid && c.lessonId === l.id),
          ).length;
          return acc + Math.round((done / courseLessons.length) * 100);
        }, 0);
        groupProgress = Math.round(sum / enrolledIds.length);
      }
      return {
        ...group,
        studentCount: enrolledIds.length,
        progress: groupProgress,
      };
    });

    const avgProgress =
      teacherGroups.length > 0
        ? Math.round(teacherGroups.reduce((sum, g) => sum + g.progress, 0) / teacherGroups.length)
        : 0;
    const latestLesson =
      courseLessons.length > 0
        ? { id: courseLessons[courseLessons.length - 1].id, title: courseLessons[courseLessons.length - 1].title }
        : null;

    return {
      ...course,
      imageUrl: null,
      analytics: {
        students: uniqueCourseStudents.size,
        groups: teacherGroups.length,
        lessons: courseLessons.length,
        avgProgress,
      },
      latestLesson,
      groups: teacherGroups,
    };
  });
}

function buildTeacherGradebook(state: DemoState, groupId: string): TeacherGradebook {
  const group = state.groups.find((g) => g.id === groupId);
  if (!group) notFound('Group not found');
  const enrolledStudents = state.enrollments
    .filter((e) => e.groupId === groupId)
    .map((e) => state.students.find((s) => s.id === e.studentId))
    .filter((s): s is DemoStudent => Boolean(s));

  const attendance: Record<string, number> = {};
  for (const s of enrolledStudents) {
    attendance[s.id] = getStudentAttendancePercent(state, groupId, s.id);
  }

  const courseQuizzes = getCourseQuizzes(state, group.courseId);
  const quizColumns = courseQuizzes.map((q) => {
    const lesson = q.lessonId ? state.lessons.find((l) => l.id === q.lessonId) : null;
    const maxScore = q.questions.reduce((sum, question) => sum + question.points, 0);
    return {
      quizId: q.id,
      lessonTitle: lesson?.title ?? q.title,
      maxScore,
    };
  });

  const quizCells: Record<string, number> = {};
  const quizCellStatuses: Record<string, QuizCellStatus> = {};
  for (const s of enrolledStudents) {
    for (const q of courseQuizzes) {
      const matching = state.quizAttempts.filter(
        (a) => a.studentId === s.id && a.groupId === groupId && a.quizId === q.id,
      );
      if (matching.length === 0) continue;
      const graded = matching.filter((a) => !a.pending).sort((a, b) => b.score - a.score);
      const best = graded.length
        ? graded[0]
        : matching
            .filter((a) => a.pending)
            .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime())[0];
      const key = `${s.id}:${q.id}`;
      if (best) {
        quizCells[key] = best.score;
      }
      const pendingCount = matching.filter((a) => a.pending).length;
      quizCellStatuses[key] = {
        status: pendingCount > 0 ? 'pending' : 'graded',
        pendingCount,
        attemptCount: matching.length,
      };
    }
  }

  const manualColumns = state.manualColumns
    .filter((c) => c.groupId === groupId)
    .sort((a, b) => a.displayOrder - b.displayOrder);
  const manualColIds = new Set(manualColumns.map((c) => c.id));
  const manualCells = state.manualCells.filter((c) => manualColIds.has(c.columnId));

  const courseLessonIds = new Set(
    getCourseLessonsOrdered(state, group.courseId, groupId).map((l) => l.id),
  );
  const groupHws = state.homeworks.filter(
    (h) => courseLessonIds.has(h.lessonId) && (!h.groupId || h.groupId === groupId),
  );
  const homeworkColumns: HomeworkColumn[] = groupHws.map((hw) => {
    const acc = state.homeworkGroupAccess.find(
      (a) => a.groupId === groupId && a.homeworkId === hw.id,
    );
    return {
      id: hw.id,
      title: hw.title,
      maxScore: hw.maxScore,
      dueDate: acc?.dueDate ?? null,
    };
  });
  const homeworkCells: Record<string, HomeworkCell> = {};
  for (const s of enrolledStudents) {
    for (const hw of groupHws) {
      const sub = state.homeworkSubmissions.find(
        (item) => item.homeworkId === hw.id && item.groupId === groupId && item.studentId === s.id,
      );
      if (sub) {
        homeworkCells[`${s.id}:${hw.id}`] = {
          score: sub.score,
          status: sub.status,
          isLate: sub.isLate,
        };
      }
    }
  }

  return {
    group,
    students: enrolledStudents.map((s) => ({
      id: s.id,
      name: s.name,
      phoneNumber: s.phoneNumber,
      gradePercent: buildStudentGrades(state, s.id, groupId).gradePercent,
    })),
    attendance,
    quizColumns,
    quizCells,
    quizCellStatuses,
    manualColumns,
    manualCells,
    homeworkColumns,
    homeworkCells,
  };
}

function buildPublicSupport(): PublicSupport {
  return {
    email: 'support@emtyazapp.com',
    phone: '+201551937083',
    whatsapp: '+201551937083',
    supportWhatsapp: '+201551937083',
  };
}

function buildPublicPlans(): PublicPlansResponse {
  return {
    plans: [
      {
        id: 'plan-free',
        slug: 'free',
        tierRank: 0,
        nameAr: 'المجانية',
        nameEn: 'Free',
        descriptionAr: 'للبدء وتجربة المنصة مع مجموعات صغيرة',
        descriptionEn: 'Get started and try the platform with small groups',
        monthlyPriceOmr: 0,
        yearlyMonthlyPriceOmr: 0,
        monthlyPriceEgp: 0,
        yearlyMonthlyPriceEgp: 0,
        monthlyPriceUsd: 0,
        yearlyMonthlyPriceUsd: 0,
        maxStudents: 10,
        maxStorageBytes: 1073741824,
        maxGroups: 2,
        googleMeetEnabled: false,
        maxMonthlyLiveSessions: null,
        trialDays: 0,
        displayOrder: 0,
      },
      {
        id: 'plan-early-bird',
        slug: 'early-bird',
        tierRank: 30,
        nameAr: 'الانطلاقة المبكرة',
        nameEn: 'Early Bird',
        descriptionAr: 'عرض إطلاق حصري مع تجربة مجانية كاملة لمدة 30 يومًا',
        descriptionEn: 'Exclusive launch offer with a 30-day full free trial',
        monthlyPriceOmr: 5,
        yearlyMonthlyPriceOmr: 5,
        monthlyPriceEgp: 300,
        yearlyMonthlyPriceEgp: 300,
        monthlyPriceUsd: 12,
        yearlyMonthlyPriceUsd: 10,
        maxStudents: 500,
        maxStorageBytes: 107374182400,
        maxGroups: null,
        googleMeetEnabled: true,
        maxMonthlyLiveSessions: null,
        trialDays: 30,
        displayOrder: 1,
      },
    ],
    yearlyPlanDiscountEnabled: false,
    supportWhatsapp: '+201551937083',
    defaultCurrency: 'USD',
  };
}

const DEMO_NOTIFICATION_EVENTS: readonly NotificationEventType[] = [
  'NEW_LECTURE',
  'NEW_HOMEWORK',
  'LIVE_SESSION_SCHEDULED',
  'LIVE_RECORDING_READY',
  'ABSENT_ALERT',
  'HOMEWORK_GRADED',
  'CERTIFICATE_ISSUED',
  'PARENT_WEEKLY_REPORT',
];

const DEMO_NOTIFICATION_CHANNELS: readonly NotificationChannel[] = [
  'IN_APP',
  'TELEGRAM_DM',
  'TELEGRAM_CHANNEL',
  'WHATSAPP',
];

const DEMO_BROADCAST_EVENTS = new Set<NotificationEventType>([
  'NEW_LECTURE',
  'NEW_HOMEWORK',
  'LIVE_SESSION_SCHEDULED',
  'LIVE_RECORDING_READY',
]);

function buildDemoNotificationRules(state: DemoState): TeacherNotificationRulesResponse {
  const saved = new Map<string, boolean>(
    (state.notificationRules ?? []).map((r) => [`${r.eventType}::${r.channel}`, r.enabled]),
  );
  const rules: TeacherNotificationRuleDto[] = [];
  for (const eventType of DEMO_NOTIFICATION_EVENTS) {
    for (const channel of DEMO_NOTIFICATION_CHANNELS) {
      const key = `${eventType}::${channel}`;
      const fallback =
        channel === 'IN_APP' || channel === 'TELEGRAM_DM'
          ? true
          : channel === 'TELEGRAM_CHANNEL'
            ? DEMO_BROADCAST_EVENTS.has(eventType)
            : false;
      rules.push({
        eventType,
        channel,
        enabled: saved.has(key) ? saved.get(key)! : fallback,
      });
    }
  }
  return {
    rules,
    telegramBotConfigured: false,
    telegramBotUsername: null,
    whatsappConfigured: false,
  };
}

function getDemoApprovedReviews(state: DemoState): {
  reviews: PublicTeacherReview[];
  ratingAverage: number | null;
  ratingCount: number;
} {
  const approved = (state.reviews ?? []).filter((r) => r.status === 'APPROVED');
  const ratingCount = approved.length;
  const ratingAverage =
    ratingCount > 0
      ? Math.round((approved.reduce((sum, r) => sum + r.rating, 0) / ratingCount) * 10) / 10
      : null;
  return {
    reviews: approved.map(({ id, authorName, authorRole, rating, comment, verified, createdAt }) => ({
      id,
      authorName,
      authorRole,
      rating,
      comment,
      verified,
      createdAt,
    })),
    ratingAverage,
    ratingCount,
  };
}

function buildPublicTeacherDto(state: DemoState): PublicTeacher {
  const cat = state.teacher.subjectCategoryId
    ? DEMO_CATEGORIES.find((c) => c.id === state.teacher.subjectCategoryId)
    : null;
  const { ratingAverage, ratingCount } = getDemoApprovedReviews(state);
  return {
    id: state.teacher.id,
    name: state.teacher.name,
    email: state.teacher.email,
    phoneNumber: state.teacher.phoneNumber,
    bio: state.teacher.landingBio,
    introVideoUrl: state.teacher.landingVideoUrl ?? null,
    subject: cat?.name ?? 'Physics',
    avatarUrl: null,
    theme: state.teacher.landingTheme,
    bannerUrl: null,
    isTopTeacher: state.teacher.isTopTeacher,
    ratingAverage,
    ratingCount,
  };
}

function toTeacherQuiz(q: DemoQuiz): TeacherQuiz {
  return {
    id: q.id,
    lessonId: q.lessonId,
    moduleId: q.moduleId,
    courseId: q.courseId,
    title: q.title,
    displayOrder: q.displayOrder,
    questions: q.questions.map((qn) => ({
      id: qn.id,
      questionType: qn.questionType,
      prompt: qn.prompt,
      imageUrl: qn.imageUrl,
      imageKey: qn.imageKey,
      options: qn.options,
      points: qn.points,
      correctAnswer: qn.correctAnswer,
      explanation: qn.explanation ?? null,
    })),
  };
}

function toPublicCertificateDto(cert: CertificateDto): PublicCertificateDto {
  return {
    verificationCode: cert.verificationCode,
    status: cert.status,
    studentName: cert.studentName,
    teacherName: cert.teacherName,
    courseTitle: cert.courseTitle,
    groupName: cert.groupName,
    scoreSummary: cert.scoreSummary,
    issuedAt: cert.issuedAt,
    revokedAt: cert.revokedAt,
    revokedReason: cert.revokedReason,
  };
}

function resolveDemoReportWindow(period: ParentReportPeriod, date?: string) {
  let year: number;
  let month: number;
  let day: number;

  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const [y, m, d] = date.split('-').map(Number);
    year = y;
    month = m - 1;
    day = d;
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
    const dow = anchor.getUTCDay();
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

export function demoPublicRead(path: string): unknown | null {
  const state = loadDemoState() ?? createDemoSeed('TEACHER');
  const { pathname } = parseRequest(path);

  const certMatch = pathname.match(/^\/api\/public\/certificates\/([^/]+)$/);
  if (certMatch) {
    const code = decodeURIComponent(certMatch[1]).trim().toUpperCase();
    const cert = (state.certificates ?? []).find(
      (c) => c.verificationCode.toUpperCase() === code,
    );
    return cert ? toPublicCertificateDto(cert) : null;
  }

  const teacherMatch = pathname.match(/^\/api\/public\/teachers\/([^/]+)$/);
  if (teacherMatch) {
    const slug = decodeURIComponent(teacherMatch[1]);
    if (slug !== DEMO_TEACHER_SLUG && slug !== state.teacher.landingSlug) return null;
    if (!state.teacher.landingPublished) notFound('Landing page is unpublished');
    const { reviews } = getDemoApprovedReviews(state);
    const page: PublicTeacherPage = {
      teacher: buildPublicTeacherDto(state),
      courses: state.courses
        .filter((c) => c.isPublished)
        .map((c) => ({
          id: c.id,
          title: c.title,
          description: c.description,
          courseType: c.courseType,
          imageUrl: null,
        })),
      reviews,
      support: buildPublicSupport(),
    };
    return page;
  }

  const courseMatch = pathname.match(/^\/api\/public\/teachers\/([^/]+)\/courses\/([^/]+)$/);
  if (courseMatch) {
    const slug = decodeURIComponent(courseMatch[1]);
    const courseId = decodeURIComponent(courseMatch[2]);
    if (slug !== DEMO_TEACHER_SLUG && slug !== state.teacher.landingSlug) return null;
    const course = state.courses.find((c) => c.id === courseId && c.isPublished);
    if (!course) notFound('Course not found');
    const grade = course.gradeId ? DEMO_GRADES.find((g) => g.id === course.gradeId) : null;
    const category = course.categoryId ? DEMO_CATEGORIES.find((c) => c.id === course.categoryId) : null;
    const modules = state.modules
      .filter((m) => m.courseId === course.id)
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((m) => ({
        id: m.id,
        title: m.title,
        lessons: state.lessons
          .filter((l) => l.moduleId === m.id && (l.groupId ?? null) === null)
          .sort((a, b) => a.displayOrder - b.displayOrder)
          .map((l) => l.title),
      }));
    const page: PublicCoursePage = {
      teacher: buildPublicTeacherDto(state),
      course: {
        id: course.id,
        title: course.title,
        description: course.description,
        courseType: course.courseType,
        teacherId: course.teacherId,
        gradeId: course.gradeId,
        semester: course.semester,
        categoryId: course.categoryId,
        previewUrl: course.previewUrl,
        isPublished: course.isPublished,
        createdAt: course.createdAt,
        imageUrl: null,
        gradeName: grade?.name ?? null,
        categoryName: category?.name ?? null,
      },
      modules,
      support: buildPublicSupport(),
    };
    return page;
  }

  return null;
}

function getActiveUser(state: DemoState): User {
  if (state.activeRole === 'TEACHER') return state.teacher;
  if (state.activeRole === 'PARENT') return state.parent;
  const student = state.students.find((s) => s.id === state.activeStudentId) ?? state.students[0];
  return {
    id: student.id,
    name: student.name,
    email: student.email,
    emailVerified: true,
    phoneNumber: student.phoneNumber,
    phoneNumberVerified: true,
    role: 'STUDENT',
    country: 'OTHER',
    onboardingCompletedAt: state.teacher.onboardingCompletedAt,
    monitoringCode: student.monitoringCode,
    landingSlug: null,
    landingBio: null,
    landingTheme: null,
    landingPublished: false,
    isTopTeacher: false,
    isActive: true,
    mustChangePassword: false,
    dateOfBirth: null,
    subjectCategoryId: null,
    gradeId: student.gradeId,
    createdAt: student.createdAt,
    updatedAt: student.createdAt,
  };
}

function addNotification(state: DemoState, userId: string, type: string, message: string) {
  state.notifications.unshift({
    id: demoId('notif'),
    userId,
    type,
    message,
    readAt: null,
    createdAt: new Date().toISOString(),
  });
}

function buildTeacherEntitlements(state: DemoState): TeacherEntitlementsResponse {
  const uniqueStudents = new Set(state.enrollments.map((e) => e.studentId)).size;
  const now = new Date();
  const monthStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const monthlyGoogleMeetSessionsCount = state.liveSessions.filter(
    (s) => s.source === 'google_calendar' && new Date(s.createdAt).getTime() >= monthStartMs,
  ).length;
  return {
    activePlan: {
      slug: 'early-bird',
      nameAr: 'الانطلاقة المبكرة (تجريبي)',
      nameEn: 'Early Bird (Demo)',
      tierRank: 30,
      maxStudents: 500,
      maxStorageBytes: 107374182400,
      maxGroups: null,
      googleMeetEnabled: true,
      maxMonthlyLiveSessions: null,
      startsAt: state.teacher.createdAt,
      endsAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      source: 'DEMO',
      status: 'TRIAL',
      billingCycle: 'MONTHLY',
    },
    usage: {
      activeStudentCount: uniqueStudents,
      usedStorageBytes: 12 * 1024 * 1024,
      activeGroupCount: state.groups.length,
      monthlyGoogleMeetSessionsCount,
    },
    country: state.teacher.country,
    currency: countryCurrency(state.teacher.country),
    isLockedOut: false,
    supportWhatsapp: '+201551937083',
    upgradeOptions: [],
    customPlanPrompt: null,
    savedGifts: [],
    referral: {
      referralCode: 'DEMO-AHMED',
      usedCount: 0,
      maxReferrals: 10,
      referrals: [],
    },
  };
}

export async function demoApi<T = any>(
  path: string,
  opts: { method?: string; body?: any } = {},
): Promise<T> {
  const state = loadDemoState() ?? createDemoSeed('TEACHER');
  const { pathname, search, method, body } = parseRequest(path, opts);

  // ==========================================
  // 1. BLOCKED / UNSUPPORTED DEMO ACTIONS
  // ==========================================
  if (
    pathname === '/api/me/change-password' ||
    pathname === '/api/auth/send-verification-email' ||
    pathname === '/api/auth/request-password-reset' ||
    pathname === '/api/auth/reset-password' ||
    pathname === '/api/auth/sign-in/social' ||
    pathname === '/api/auth/sign-in/email' ||
    pathname === '/api/auth/sign-in/phone-number' ||
    pathname === '/api/me/complete-profile' ||
    pathname === '/api/teacher/entitlements/redeem-code' ||
    /^\/api\/teacher\/entitlements\/gifts\/[^/]+(\/activate)?$/.test(pathname) ||
    pathname === '/api/storage/presigned-upload' ||
    pathname === '/api/storage/course-image' ||
    pathname === '/api/storage/quiz-image' ||
    pathname === '/api/storage/avatar' ||
    pathname === '/api/storage/banner' ||
    pathname === '/api/onboarding/teacher' ||
    pathname === '/api/onboarding/student' ||
    pathname === '/api/onboarding/parent' ||
    pathname.startsWith('/api/admin/users') ||
    pathname.startsWith('/api/admin/plans') ||
    pathname.startsWith('/api/admin/promo-codes') ||
    pathname.startsWith('/api/admin/roles')
  ) {
    throwDemoBlocked();
  }

  // Mock presigned upload for Question Bank images in demo mode
  if (pathname === '/api/storage/question-bank-image' && method === 'POST') {
    const safeName = String(body?.fileName ?? 'image.png').replace(/[^a-zA-Z0-9._-]/g, '_');
    const upload: PresignedUpload = {
      objectKey: `demo/question-bank/${demoId('img')}-${safeName}`,
      uploadUrl: `https://demo.emtyaz.local/upload/${demoId('up')}`,
    };
    return upload as T;
  }

  // Silent cleanup helper if a failed upload calls deleteUploadedObject
  if (method === 'DELETE' && pathname === '/api/storage/uploaded') {
    return { ok: true } as T;
  }

  // ==========================================
  // 2. AUTH & PROFILE
  // ==========================================
  if (pathname === '/api/auth/get-session') {
    return getDemoSession(state) as T;
  }

  if (pathname === '/api/auth/sign-out' && method === 'POST') {
    exitDemo();
    return { ok: true } as T;
  }

  if (pathname === '/api/me' && method === 'GET') {
    const user = getActiveUser(state);
    const res: MeResponse = {
      user,
      avatarUrl: null,
      bannerUrl: null,
      courseFocus: user.courseFocus,
      onboardingCompletedAt: user.onboardingCompletedAt,
      taughtGrades: user.role === 'TEACHER' ? state.teacher.taughtGrades : undefined,
    };
    return res as T;
  }

  if (pathname === '/api/me' && method === 'PATCH') {
    if (state.activeRole === 'TEACHER') {
      if (typeof body?.name === 'string' && body.name.trim()) state.teacher.name = body.name.trim();
      if (isCountryCode(body?.country)) state.teacher.country = body.country;
      if (typeof body?.phoneNumber === 'string') state.teacher.phoneNumber = body.phoneNumber;
      if (body?.googleCalendarEmail !== undefined) {
        state.teacher.googleCalendarEmail =
          typeof body.googleCalendarEmail === 'string' && body.googleCalendarEmail.trim()
            ? body.googleCalendarEmail.trim().toLowerCase()
            : null;
      }
      if (body?.courseFocus === 'ACADEMIC' || body?.courseFocus === 'GENERAL') {
        state.teacher.courseFocus = body.courseFocus;
      }
      if (typeof body?.landingSlug === 'string' && body.landingSlug.trim()) {
        state.teacher.landingSlug = body.landingSlug.trim().toLowerCase();
      }
      if (typeof body?.landingBio === 'string') state.teacher.landingBio = body.landingBio;
      if (body?.landingVideoUrl !== undefined) {
        state.teacher.landingVideoUrl =
          typeof body.landingVideoUrl === 'string' && body.landingVideoUrl.trim()
            ? body.landingVideoUrl.trim()
            : null;
      }
      if (typeof body?.landingPublished === 'boolean') {
        state.teacher.landingPublished = body.landingPublished;
      }
      if (body?.landingTheme) state.teacher.landingTheme = body.landingTheme;
      if (Array.isArray(body?.gradeIds)) {
        state.teacher.taughtGrades = DEMO_GRADES.filter((g) => body.gradeIds.includes(g.id));
      }
      if (body?.onboardingCompleted) {
        state.teacher.onboardingCompletedAt = new Date().toISOString();
      }
      state.teacher.updatedAt = new Date().toISOString();
    } else if (state.activeRole === 'STUDENT') {
      const student = state.students.find((s) => s.id === state.activeStudentId);
      if (student) {
        if (typeof body?.name === 'string' && body.name.trim()) student.name = body.name.trim();
        if (typeof body?.phoneNumber === 'string') student.phoneNumber = body.phoneNumber;
        if (typeof body?.gradeId === 'string') student.gradeId = body.gradeId;
      }
    } else if (state.activeRole === 'PARENT') {
      if (typeof body?.name === 'string' && body.name.trim()) state.parent.name = body.name.trim();
      if (typeof body?.phoneNumber === 'string') state.parent.phoneNumber = body.phoneNumber;
    }
    saveDemoState(state);
    return { ok: true } as T;
  }

  if (pathname === '/api/me/changelog-seen' && method === 'PATCH') {
    const id = String(body?.lastSeenChangelogId ?? '').trim();
    const activeUser = getActiveUser(state);
    activeUser.lastSeenChangelogId = id || null;
    saveDemoState(state);
    return { ok: true, lastSeenChangelogId: id } as T;
  }

  if (pathname === '/api/public/analytics/visit' && method === 'POST') {
    return { ok: true } as T;
  }

  // ==========================================
  // 3. PUBLIC & ONBOARDING READS
  // ==========================================
  if (pathname === '/api/public/site') {
    return {
      branding: { primaryColor: '#0F766E', secondaryColor: '#EA580C', logoUrl: null },
      support: buildPublicSupport(),
    } as T;
  }
  if (pathname === '/api/public/support') return buildPublicSupport() as T;
  if (pathname === '/api/public/plans') return buildPublicPlans() as T;
  if (pathname === '/api/public/top-teachers') {
    const cat = state.teacher.subjectCategoryId
      ? DEMO_CATEGORIES.find((c) => c.id === state.teacher.subjectCategoryId)
      : null;
    return [
      {
        id: state.teacher.id,
        name: state.teacher.name,
        landingSlug: state.teacher.landingSlug,
        image: null,
        subject: cat?.name ?? 'Physics',
        landingBio: state.teacher.landingBio,
        isTopTeacher: state.teacher.isTopTeacher,
      },
    ] as T;
  }

  if (pathname === '/api/public/courses') {
    const q = (search.get('search') ?? '').trim().toLowerCase();
    const courseType = search.get('courseType');
    const gradeId = search.get('gradeId');
    const subjectId = search.get('subjectId');
    const semester = search.get('semester');
    const publishedCourses = state.courses.filter((c) => c.isPublished);
    const filtered = publishedCourses.filter((c) => {
      if (q && !c.title.toLowerCase().includes(q) && !(c.description ?? '').toLowerCase().includes(q)) {
        return false;
      }
      if (courseType && c.courseType !== courseType) return false;
      if (gradeId && c.gradeId !== gradeId) return false;
      if (subjectId && c.categoryId !== subjectId) return false;
      if (semester && c.semester !== semester) return false;
      return true;
    });
    const catalogue: CourseCatalogue = {
      courses: filtered.map((c) => ({
        id: c.id,
        title: c.title,
        description: c.description,
        courseType: c.courseType,
        semester: c.semester,
        imageUrl: null,
        teacher: {
          id: state.teacher.id,
          name: state.teacher.name,
          slug: state.teacher.landingSlug ?? DEMO_TEACHER_SLUG,
          theme: state.teacher.landingTheme,
          isTopTeacher: state.teacher.isTopTeacher,
        },
        subject: DEMO_CATEGORIES.find((cat) => cat.id === c.categoryId)?.name ?? null,
        grade: DEMO_GRADES.find((g) => g.id === c.gradeId)?.name ?? null,
      })),
      filters: {
        teachers: [
          {
            id: state.teacher.id,
            name: state.teacher.name,
            slug: state.teacher.landingSlug ?? DEMO_TEACHER_SLUG,
          },
        ],
        subjects: DEMO_CATEGORIES,
        grades: DEMO_GRADES,
        semesters: DEMO_SEMESTERS.map((s) => s.name),
      },
    };
    return catalogue as T;
  }

  const publicHandled = demoPublicRead(pathname);
  if (publicHandled !== null) return publicHandled as T;

  if (pathname === '/api/onboarding/grades' || pathname === '/api/public/grades') {
    return DEMO_GRADES as T;
  }
  if (pathname === '/api/onboarding/categories' || pathname === '/api/admin/taxonomy/categories') {
    return DEMO_CATEGORIES as T;
  }
  if (pathname === '/api/admin/taxonomy/semesters') {
    return DEMO_SEMESTERS as T;
  }
  if (pathname === '/api/onboarding/check-availability') {
    return { available: true } as T;
  }

  // ==========================================
  // 4. NOTIFICATIONS
  // ==========================================
  if (pathname === '/api/notifications' && method === 'GET') {
    const activeUser = getActiveUser(state);
    const limit = Number(search.get('limit') ?? 30);
    return state.notifications
      .filter((n) => n.userId === activeUser.id)
      .slice(0, limit)
      .map(({ userId: _uid, ...item }) => item) as T;
  }
  if (pathname === '/api/notifications/unread-count' && method === 'GET') {
    const activeUser = getActiveUser(state);
    const unread = state.notifications.filter(
      (n) => n.userId === activeUser.id && !n.readAt,
    ).length;
    return { unread } as T;
  }
  if (pathname === '/api/notifications/read-all' && method === 'POST') {
    const activeUser = getActiveUser(state);
    const now = new Date().toISOString();
    for (const n of state.notifications) {
      if (n.userId === activeUser.id && !n.readAt) n.readAt = now;
    }
    saveDemoState(state);
    return { ok: true } as T;
  }
  const readNotifMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
  if (readNotifMatch && method === 'POST') {
    const notif = state.notifications.find((n) => n.id === readNotifMatch[1]);
    if (notif && !notif.readAt) {
      notif.readAt = new Date().toISOString();
      saveDemoState(state);
    }
    return { ok: true } as T;
  }

  // Telegram & notification dispatcher routes (disabled safely in demo mode)
  if (pathname === '/api/notifications/telegram/status' && method === 'GET') {
    const res: TelegramConnectionStatus = {
      botConfigured: false,
      botUsername: null,
      linked: false,
      username: null,
      linkedAt: null,
    };
    return res as T;
  }
  if (pathname === '/api/notifications/telegram/connect-link' && method === 'POST') {
    const code = `DM-${Math.random().toString(16).slice(2, 12).toUpperCase()}`;
    const res: TelegramConnectLinkResponse = {
      botConfigured: false,
      botUsername: null,
      deepLink: null,
      code,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    };
    return res as T;
  }
  if (pathname === '/api/notifications/telegram/test' && method === 'POST') {
    return { ok: true, status: 'SENT_MOCK' } as T;
  }
  if (pathname === '/api/notifications/telegram/disconnect' && method === 'DELETE') {
    const activeUser = getActiveUser(state);
    activeUser.telegramLinked = false;
    activeUser.telegramUsername = null;
    saveDemoState(state);
    return { ok: true } as T;
  }
  if (pathname === '/api/teacher/notifications/rules' && method === 'GET') {
    return buildDemoNotificationRules(state) as T;
  }
  if (pathname === '/api/teacher/notifications/rules' && method === 'PUT') {
    const incoming: TeacherNotificationRuleDto[] = Array.isArray(body?.rules) ? body.rules : [];
    const current = buildDemoNotificationRules(state).rules;
    const map = new Map(current.map((r) => [`${r.eventType}::${r.channel}`, r]));
    for (const r of incoming) {
      map.set(`${r.eventType}::${r.channel}`, {
        eventType: r.eventType,
        channel: r.channel,
        enabled: Boolean(r.enabled),
      });
    }
    state.notificationRules = [...map.values()];
    saveDemoState(state);
    return buildDemoNotificationRules(state) as T;
  }
  if (pathname === '/api/teacher/notifications/telegram/targets' && method === 'GET') {
    return (state.telegramTargets ?? []) as T;
  }
  if (pathname === '/api/teacher/notifications/telegram/channel-link' && method === 'POST') {
    const code = `CH-${Math.random().toString(16).slice(2, 12).toUpperCase()}`;
    const res: TelegramChannelLinkResponse = {
      botConfigured: false,
      botUsername: null,
      groupDeepLink: null,
      linkCommand: `/link ${code}`,
      code,
      groupId: body?.groupId ?? null,
      expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    };
    return res as T;
  }
  const testTgTargetMatch = pathname.match(
    /^\/api\/teacher\/notifications\/telegram\/targets\/([^/]+)\/test$/,
  );
  if (testTgTargetMatch && method === 'POST') {
    return { ok: true, status: 'SENT_MOCK' } as T;
  }
  const delTgTargetMatch = pathname.match(
    /^\/api\/teacher\/notifications\/telegram\/targets\/([^/]+)$/,
  );
  if (delTgTargetMatch && method === 'DELETE') {
    state.telegramTargets = (state.telegramTargets ?? []).filter(
      (t) => t.id !== delTgTargetMatch[1],
    );
    saveDemoState(state);
    return { ok: true } as T;
  }

  // Reviews routes
  if (pathname === '/api/teacher/reviews' && method === 'GET') {
    const all = state.reviews ?? [];
    const page = Math.max(1, Number(search.get('page') ?? 1) || 1);
    const limit = Math.max(1, Math.min(100, Number(search.get('limit') ?? 10) || 10));
    const total = all.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;
    const res: PaginatedTeacherReviews = {
      items: all.slice(start, start + limit),
      pagination: { page: safePage, limit, total, totalPages },
    };
    return res as T;
  }
  if (pathname === '/api/teacher/reviews' && method === 'POST') {
    const now = new Date().toISOString();
    const item: TeacherReviewItem = {
      id: demoId('review'),
      teacherId: state.teacher.id,
      studentId: null,
      authorName: String(body?.authorName ?? '').trim() || 'طالب',
      authorRole: 'TEACHER_ADDED',
      rating: Math.max(1, Math.min(5, Number(body?.rating ?? 5))),
      comment: String(body?.comment ?? '').trim(),
      verified: false,
      status: 'APPROVED',
      createdAt: now,
      updatedAt: now,
    };
    state.reviews = [item, ...(state.reviews ?? [])];
    saveDemoState(state);
    return item as T;
  }
  const teacherReviewMatch = pathname.match(/^\/api\/teacher\/reviews\/([^/]+)$/);
  if (teacherReviewMatch && method === 'PATCH') {
    const review = (state.reviews ?? []).find((r) => r.id === teacherReviewMatch[1]);
    if (!review) notFound('Review not found');
    const nextStatus = body?.status as TeacherReviewStatus;
    if (nextStatus === 'PENDING' || nextStatus === 'APPROVED' || nextStatus === 'HIDDEN') {
      review.status = nextStatus;
      review.updatedAt = new Date().toISOString();
      saveDemoState(state);
    }
    return review as T;
  }
  if (teacherReviewMatch && method === 'DELETE') {
    state.reviews = (state.reviews ?? []).filter((r) => r.id !== teacherReviewMatch[1]);
    saveDemoState(state);
    return { ok: true } as T;
  }
  if (pathname === '/api/student/reviewable-teachers' && method === 'GET') {
    const activeUser = getActiveUser(state);
    const myReview =
      (state.reviews ?? []).find(
        (r) => r.teacherId === state.teacher.id && r.studentId === activeUser.id,
      ) ?? null;
    return [
      {
        teacherId: state.teacher.id,
        teacherName: state.teacher.name,
        landingSlug: state.teacher.landingSlug,
        myReview,
      },
    ] as T;
  }
  const submitReviewMatch = pathname.match(/^\/api\/(student|parent)\/teachers\/([^/]+)\/reviews$/);
  if (submitReviewMatch && method === 'POST') {
    const role = submitReviewMatch[1] === 'parent' ? 'PARENT' : 'STUDENT';
    const teacherId = submitReviewMatch[2];
    const activeUser = getActiveUser(state);
    const now = new Date().toISOString();
    const list = state.reviews ?? [];
    const existing = list.find((r) => r.teacherId === teacherId && r.studentId === activeUser.id);
    if (existing) {
      existing.rating = Math.max(1, Math.min(5, Number(body?.rating ?? 5)));
      existing.comment = String(body?.comment ?? '').trim();
      existing.status = 'PENDING';
      existing.updatedAt = now;
      state.reviews = list;
      saveDemoState(state);
      return existing as T;
    }
    const item: TeacherReviewItem = {
      id: demoId('review'),
      teacherId,
      studentId: activeUser.id,
      authorName: activeUser.name,
      authorRole: role,
      rating: Math.max(1, Math.min(5, Number(body?.rating ?? 5))),
      comment: String(body?.comment ?? '').trim(),
      verified: true,
      status: 'PENDING',
      createdAt: now,
      updatedAt: now,
    };
    state.reviews = [item, ...list];
    saveDemoState(state);
    return item as T;
  }
  if (pathname === '/api/admin/analytics/landing' && method === 'GET') {
    const days = Number(search.get('days') ?? 30) || 30;
    const res: AdminLandingAnalyticsDto = {
      days,
      totalVisits: 0,
      attributedSignups: 0,
      attributedTeacherSignups: 0,
      conversionRate: 0,
      bySource: [],
      byPage: [],
    };
    return res as T;
  }

  // ==========================================
  // 5. TEACHER APIs
  // ==========================================
  if (pathname === '/api/teacher/entitlements' && method === 'GET') {
    return buildTeacherEntitlements(state) as T;
  }

  if (pathname === '/api/teacher/courses' && method === 'GET') {
    return buildTeacherCourses(state) as T;
  }

  if (pathname === '/api/teacher/courses' && method === 'POST') {
    const course: Course = {
      id: demoId('course'),
      title: String(body?.title ?? '').trim() || 'مقرر جديد',
      description: body?.description ?? null,
      courseType: body?.courseType === 'GENERAL' ? 'GENERAL' : 'ACADEMIC',
      teacherId: state.teacher.id,
      gradeId: body?.gradeId ?? 'grade-11',
      semester: body?.semester ?? null,
      categoryId: body?.categoryId ?? 'cat-physics',
      image: null,
      previewUrl: body?.previewUrl ?? null,
      isPublished: true,
      createdAt: new Date().toISOString(),
    };
    state.courses.push(course);
    saveDemoState(state);
    return course as T;
  }

  const teacherCourseMatch = pathname.match(/^\/api\/teacher\/courses\/([^/]+)$/);
  if (teacherCourseMatch && method === 'PATCH') {
    const course = state.courses.find((c) => c.id === teacherCourseMatch[1]);
    if (!course) notFound('Course not found');
    if (typeof body?.title === 'string' && body.title.trim()) course.title = body.title.trim();
    if (body?.description !== undefined) course.description = body.description || null;
    if (body?.previewUrl !== undefined) course.previewUrl = body.previewUrl || null;
    if (typeof body?.isPublished === 'boolean') course.isPublished = body.isPublished;
    saveDemoState(state);
    return course as T;
  }

  if (pathname === '/api/teacher/stats' && method === 'GET') {
    const uniqueStudents = new Set(state.enrollments.map((e) => e.studentId)).size;
    const stats: TeacherStats = {
      curricula: state.courses.length,
      groups: state.groups.length,
      uniqueStudents,
    };
    return stats as T;
  }

  const teacherCurriculumMatch = pathname.match(/^\/api\/teacher\/courses\/([^/]+)\/curriculum$/);
  if (teacherCurriculumMatch && method === 'GET') {
    const courseId = teacherCurriculumMatch[1];
    if (!state.courses.some((c) => c.id === courseId)) notFound('Course not found');
    const mods = state.modules
      .filter((m) => m.courseId === courseId)
      .sort((a, b) => a.displayOrder - b.displayOrder);
    const curriculum: TeacherCurriculum = {
      quizzes: state.quizzes
        .filter((q) => q.courseId === courseId && !q.moduleId && !q.lessonId)
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map(toTeacherQuiz),
      modules: mods.map((m) => ({
        ...m,
        quizzes: state.quizzes
          .filter((q) => q.moduleId === m.id && !q.lessonId)
          .sort((a, b) => a.displayOrder - b.displayOrder)
          .map(toTeacherQuiz),
        lessons: state.lessons
          .filter((l) => l.moduleId === m.id && (l.groupId ?? null) === null)
          .sort((a, b) => a.displayOrder - b.displayOrder)
          .map((l) => ({
            ...l,
            quizzes: state.quizzes
              .filter((q) => q.lessonId === l.id)
              .sort((a, b) => a.displayOrder - b.displayOrder)
              .map(toTeacherQuiz),
            attachments: state.attachments.filter((a) => a.lessonId === l.id),
          })),
      })),
    };
    return curriculum as T;
  }

  const addModuleMatch = pathname.match(/^\/api\/teacher\/courses\/([^/]+)\/modules$/);
  if (addModuleMatch && method === 'POST') {
    const courseId = addModuleMatch[1];
    const existing = state.modules.filter((m) => m.courseId === courseId);
    const mod = {
      id: demoId('mod'),
      courseId,
      title: String(body?.title ?? '').trim() || 'وحدة جديدة',
      displayOrder: existing.length,
    };
    state.modules.push(mod);
    saveDemoState(state);
    return mod as T;
  }

  const reorderModulesMatch = pathname.match(/^\/api\/teacher\/courses\/([^/]+)\/modules\/reorder$/);
  if (reorderModulesMatch && method === 'PUT') {
    const ids: string[] = Array.isArray(body?.moduleIds) ? body.moduleIds : [];
    ids.forEach((id, idx) => {
      const m = state.modules.find((mod) => mod.id === id);
      if (m) m.displayOrder = idx;
    });
    saveDemoState(state);
    return { ok: true } as T;
  }

  const moduleMatch = pathname.match(/^\/api\/teacher\/modules\/([^/]+)$/);
  if (moduleMatch && method === 'PATCH') {
    const mod = state.modules.find((m) => m.id === moduleMatch[1]);
    if (!mod) notFound('Module not found');
    if (typeof body?.title === 'string' && body.title.trim()) mod.title = body.title.trim();
    saveDemoState(state);
    return mod as T;
  }
  if (moduleMatch && method === 'DELETE') {
    const modId = moduleMatch[1];
    if (state.lessons.some((l) => l.moduleId === modId && (l.groupId ?? null) !== null)) {
      badRequest('Cannot delete module containing group extra lessons. Move or delete them first.');
    }
    const removedLessonIds = new Set(state.lessons.filter((l) => l.moduleId === modId).map((l) => l.id));
    state.modules = state.modules.filter((m) => m.id !== modId);
    state.lessons = state.lessons.filter((l) => l.moduleId !== modId);
    state.quizzes = state.quizzes.filter(
      (q) => q.moduleId !== modId && (!q.lessonId || !removedLessonIds.has(q.lessonId)),
    );
    saveDemoState(state);
    return { ok: true } as T;
  }

  const reorderModuleItemsMatch = pathname.match(/^\/api\/teacher\/modules\/([^/]+)\/items\/reorder$/);
  if (reorderModuleItemsMatch && method === 'PUT') {
    const items: Array<{ id: string; type: 'lesson' | 'quiz' }> = Array.isArray(body?.items)
      ? body.items
      : [];
    items.forEach((item, idx) => {
      if (item.type === 'lesson') {
        const l = state.lessons.find((lesson) => lesson.id === item.id);
        if (l) l.displayOrder = idx;
      } else {
        const q = state.quizzes.find((quiz) => quiz.id === item.id);
        if (q) q.displayOrder = idx;
      }
    });
    saveDemoState(state);
    return { ok: true } as T;
  }

  const addLessonMatch = pathname.match(/^\/api\/teacher\/modules\/([^/]+)\/lessons$/);
  if (addLessonMatch && method === 'POST') {
    const moduleId = addLessonMatch[1];
    const mod = state.modules.find((m) => m.id === moduleId);
    if (!mod) notFound('Module not found');
    const existing = state.lessons.filter((l) => l.moduleId === moduleId);
    const lesson = {
      id: demoId('lesson'),
      moduleId,
      title: String(body?.title ?? '').trim() || 'درس جديد',
      content: null,
      displayOrder: existing.length,
      createdAt: new Date().toISOString(),
    };
    state.lessons.push(lesson);
    for (const g of state.groups.filter((grp) => grp.courseId === mod.courseId)) {
      state.lessonAccess.push({
        groupId: g.id,
        lessonId: lesson.id,
        unlocked: g.unlockAllByDefault,
        overridden: false,
        hidden: false,
      });
    }
    saveDemoState(state);
    return lesson as T;
  }

  const lessonMatch = pathname.match(/^\/api\/teacher\/lessons\/([^/]+)$/);
  if (lessonMatch && method === 'PATCH') {
    const lesson = state.lessons.find((l) => l.id === lessonMatch[1]);
    if (!lesson) notFound('Lesson not found');
    if (typeof body?.title === 'string' && body.title.trim()) lesson.title = body.title.trim();
    if (body?.content !== undefined) lesson.content = body.content;
    saveDemoState(state);
    return lesson as T;
  }
  if (lessonMatch && method === 'DELETE') {
    const lessonId = lessonMatch[1];
    state.lessons = state.lessons.filter((l) => l.id !== lessonId);
    state.lessonAccess = state.lessonAccess.filter((a) => a.lessonId !== lessonId);
    state.quizzes = state.quizzes.filter((q) => q.lessonId !== lessonId);
    state.attachments = state.attachments.filter((a) => a.lessonId !== lessonId);
    saveDemoState(state);
    return { ok: true } as T;
  }

  if (pathname === '/api/storage/attachments' && method === 'POST') {
    if (!body?.url) {
      throwDemoBlocked();
    }
    const att: Attachment = {
      id: demoId('att'),
      lessonId: String(body.lessonId),
      groupId: null,
      title: String(body.title ?? body.url).trim(),
      r2ObjectKey: null,
      url: String(body.url).trim(),
      fileType: 'LINK',
      provider: 'R2',
      externalId: null,
      liveSessionId: null,
      fileSizeBytes: null,
      mimeType: null,
      createdAt: new Date().toISOString(),
    };
    state.attachments.push(att);
    saveDemoState(state);
    return att as T;
  }
  const delAttachmentMatch = pathname.match(/^\/api\/storage\/attachments\/([^/]+)$/);
  if (delAttachmentMatch && method === 'DELETE') {
    state.attachments = state.attachments.filter((a) => a.id !== delAttachmentMatch[1]);
    saveDemoState(state);
    return { ok: true } as T;
  }

  // Teacher Quizzes
  const createQuizMatch = pathname.match(/^\/api\/teacher\/courses\/([^/]+)\/quizzes$/);
  if (createQuizMatch && method === 'POST') {
    const courseId = createQuizMatch[1];
    const targetType = body?.targetType as 'course' | 'module' | 'lesson';
    const targetId = String(body?.targetId ?? '');
    const quiz: DemoQuiz = {
      id: demoId('quiz'),
      courseId: targetType === 'course' ? courseId : null,
      moduleId: targetType === 'module' ? targetId : null,
      lessonId: targetType === 'lesson' ? targetId : null,
      title: String(body?.title ?? '').trim() || 'اختبار قصير',
      displayOrder: state.quizzes.length,
      questions: (Array.isArray(body?.questions) ? body.questions : []).map((q: any) => ({
        id: demoId('qq'),
        questionType: q.questionType ?? 'MCQ',
        prompt: String(q.prompt ?? ''),
        imageKey: null,
        imageUrl: null,
        options: Array.isArray(q.options) ? q.options : null,
        correctAnswer: String(q.correctAnswer ?? ''),
        points: Number(q.points ?? 1),
        explanation: null,
      })),
    };
    state.quizzes.push(quiz);
    saveDemoState(state);
    return quiz as T;
  }

  const updateQuizMatch = pathname.match(/^\/api\/teacher\/quizzes\/([^/]+)$/);
  if (updateQuizMatch && method === 'PUT') {
    const quiz = state.quizzes.find((q) => q.id === updateQuizMatch[1]);
    if (!quiz) notFound('Quiz not found');
    if (typeof body?.title === 'string' && body.title.trim()) quiz.title = body.title.trim();
    if (Array.isArray(body?.questions)) {
      quiz.questions = body.questions.map((q: any) => ({
        id: demoId('qq'),
        questionType: q.questionType ?? 'MCQ',
        prompt: String(q.prompt ?? ''),
        imageKey: null,
        imageUrl: null,
        options: Array.isArray(q.options) ? q.options : null,
        correctAnswer: String(q.correctAnswer ?? ''),
        points: Number(q.points ?? 1),
        explanation: null,
      }));
      state.quizAttempts = state.quizAttempts.filter((a) => a.quizId !== quiz.id);
    }
    saveDemoState(state);
    return quiz as T;
  }
  if (updateQuizMatch && method === 'DELETE') {
    const quizId = updateQuizMatch[1];
    state.quizzes = state.quizzes.filter((q) => q.id !== quizId);
    state.quizAttempts = state.quizAttempts.filter((a) => a.quizId !== quizId);
    saveDemoState(state);
    return { ok: true } as T;
  }

  const moveQuizMatch = pathname.match(/^\/api\/teacher\/quizzes\/([^/]+)\/move$/);
  if (moveQuizMatch && method === 'PUT') {
    const quiz = state.quizzes.find((q) => q.id === moveQuizMatch[1]);
    if (quiz) {
      const siblings = state.quizzes
        .filter(
          (q) =>
            q.courseId === quiz.courseId &&
            q.moduleId === quiz.moduleId &&
            q.lessonId === quiz.lessonId,
        )
        .sort((a, b) => a.displayOrder - b.displayOrder);
      const idx = siblings.findIndex((q) => q.id === quiz.id);
      const targetIdx = body?.direction === 'up' ? idx - 1 : idx + 1;
      if (idx >= 0 && targetIdx >= 0 && targetIdx < siblings.length) {
        const tmp = siblings[idx].displayOrder;
        siblings[idx].displayOrder = siblings[targetIdx].displayOrder;
        siblings[targetIdx].displayOrder = tmp;
        saveDemoState(state);
      }
    }
    return { ok: true } as T;
  }

  // Teacher Groups
  const createGroupMatch = pathname.match(/^\/api\/teacher\/courses\/([^/]+)\/groups$/);
  if (createGroupMatch && method === 'POST') {
    const courseId = createGroupMatch[1];
    const course = state.courses.find((c) => c.id === courseId);
    if (!course) notFound('Course not found');
    const count = state.groups.filter((g) => g.courseId === courseId).length + 1;
    const joinCode = `PHY${100 + Math.floor(Math.random() * 899)}`;
    const group: Group = {
      id: demoId('group'),
      courseId,
      name: String(body?.name ?? '').trim() || `${course.title} — ${count}`,
      joinCode,
      days: body?.days ?? null,
      time: body?.time ?? null,
      whatsappMessage: null,
      requiresEntryCode: Boolean(body?.requiresEntryCode),
      unlockAllByDefault: false,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    state.groups.push(group);
    for (const lesson of getCourseLessonsOrdered(state, courseId)) {
      state.lessonAccess.push({
        groupId: group.id,
        lessonId: lesson.id,
        unlocked: false,
        overridden: false,
        hidden: false,
      });
    }
    if (Array.isArray(body?.students)) {
      for (const row of body.students) {
        if (!row?.name || !row?.phoneNumber) continue;
        let existing = state.students.find((s) => s.phoneNumber === row.phoneNumber);
        if (!existing) {
          existing = {
            id: demoId('student'),
            name: String(row.name).trim(),
            email: `${demoId('st')}@demo.emtyazapp.com`,
            phoneNumber: String(row.phoneNumber),
            gradeId: course.gradeId ?? 'grade-11',
            monitoringCode: Math.random().toString(36).slice(2, 10).toUpperCase(),
            createdAt: new Date().toISOString(),
          };
          state.students.push(existing);
        }
        state.enrollments.push({
          groupId: group.id,
          studentId: existing.id,
          joinedAt: new Date().toISOString(),
        });
      }
    }
    saveDemoState(state);
    return group as T;
  }

  const patchGroupMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)$/);
  if (patchGroupMatch && method === 'PATCH') {
    const group = state.groups.find((g) => g.id === patchGroupMatch[1]);
    if (!group) notFound('Group not found');
    if (typeof body?.name === 'string' && body.name.trim()) group.name = body.name.trim();
    if (body?.days !== undefined) group.days = body.days;
    if (body?.time !== undefined) group.time = body.time;
    if (typeof body?.joinCode === 'string' && body.joinCode.trim()) {
      group.joinCode = body.joinCode.trim().toUpperCase();
    }
    if (body?.whatsappMessage !== undefined) group.whatsappMessage = body.whatsappMessage;
    if (typeof body?.isActive === 'boolean') group.isActive = body.isActive;
    if (typeof body?.requiresEntryCode === 'boolean') group.requiresEntryCode = body.requiresEntryCode;
    saveDemoState(state);
    return group as T;
  }

  // Pacing
  const pacingMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/pacing$/);
  if (pacingMatch && method === 'GET') {
    const groupId = pacingMatch[1];
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) notFound('Group not found');
    const courseModules = state.modules
      .filter((m) => m.courseId === group.courseId)
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((m) => ({ id: m.id, title: m.title, displayOrder: m.displayOrder }));
    const modTitleMap = new Map(courseModules.map((m) => [m.id, m.title]));
    const lessons = getCourseLessonsOrdered(state, group.courseId, groupId)
      .filter((l) => (l.groupId ?? null) === null || l.groupId === groupId)
      .map((l) => {
        const acc = state.lessonAccess.find((a) => a.groupId === groupId && a.lessonId === l.id);
        return {
          ...l,
          groupId: l.groupId ?? null,
          moduleId: l.moduleId,
          moduleTitle: modTitleMap.get(l.moduleId) ?? '',
          unlocked: acc ? acc.unlocked : group.unlockAllByDefault,
          overridden: acc ? acc.overridden : false,
          hidden: acc ? acc.hidden : false,
        };
      });
    const quizzes = getCourseQuizzes(state, group.courseId).map((q) => {
      const scope: 'course' | 'module' | 'lesson' = q.lessonId
        ? 'lesson'
        : q.moduleId
          ? 'module'
          : 'course';
      const contextTitle = q.lessonId
        ? state.lessons.find((l) => l.id === q.lessonId)?.title ?? ''
        : q.moduleId
          ? state.modules.find((m) => m.id === q.moduleId)?.title ?? ''
          : state.courses.find((c) => c.id === group.courseId)?.title ?? '';
      return {
        id: q.id,
        lessonId: q.lessonId,
        moduleId: q.moduleId,
        courseId: q.courseId,
        title: q.title,
        displayOrder: q.displayOrder,
        hidden: isQuizHidden(state, groupId, q.id),
        scope,
        contextTitle,
      };
    });
    const res: TeacherPacing = { group, modules: courseModules, lessons, quizzes };
    return res as T;
  }

  const groupLessonsCreateMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/lessons$/);
  if (groupLessonsCreateMatch && method === 'POST') {
    const groupId = groupLessonsCreateMatch[1];
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) notFound('Group not found');
    const dto = (body ?? {}) as CreateGroupLessonDto;
    const created = createDemoGroupExtraLesson(state, group, {
      title: String(dto.title ?? ''),
      content: dto.content,
      moduleId: dto.moduleId ?? null,
    });
    saveDemoState(state);
    return created as T;
  }

  const groupLessonItemMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/lessons\/([^/]+)$/);
  if (groupLessonItemMatch && method === 'PATCH') {
    const [, groupId, lessonId] = groupLessonItemMatch;
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) notFound('Group not found');
    const lesson = state.lessons.find((l) => l.id === lessonId);
    if (!lesson) notFound('Lesson not found');
    const currentMod = state.modules.find((m) => m.id === lesson.moduleId);
    if (!currentMod || currentMod.courseId !== group.courseId) {
      forbidden('Lesson not in this course');
    }
    if ((lesson.groupId ?? null) === null) {
      forbidden('Cannot modify master course lesson from a group endpoint');
    }
    if (lesson.groupId !== groupId) {
      forbidden('Lesson belongs to another group');
    }
    const dto = (body ?? {}) as UpdateGroupLessonDto;
    if (dto.title !== undefined && dto.title.trim()) {
      lesson.title = dto.title.trim();
    }
    if (dto.content !== undefined) {
      lesson.content = dto.content?.trim() || null;
    }
    let targetMod = currentMod;
    if (dto.moduleId !== undefined && dto.moduleId !== lesson.moduleId) {
      const foundMod = state.modules.find((m) => m.id === dto.moduleId);
      if (!foundMod) notFound('Module not found');
      if (foundMod.courseId !== group.courseId) {
        forbidden('Module does not belong to this course');
      }
      targetMod = foundMod;
      const existingLessons = state.lessons.filter((l) => l.moduleId === targetMod.id);
      const existingQuizzes = state.quizzes.filter((q) => q.moduleId === targetMod.id);
      lesson.moduleId = targetMod.id;
      lesson.displayOrder =
        Math.max(
          -1,
          ...existingLessons.map((l) => l.displayOrder),
          ...existingQuizzes.map((q) => q.displayOrder),
        ) + 1;
    }
    const acc = state.lessonAccess.find((a) => a.groupId === groupId && a.lessonId === lessonId);
    saveDemoState(state);
    const res: PacingLesson = {
      ...lesson,
      groupId: lesson.groupId ?? null,
      moduleId: lesson.moduleId,
      moduleTitle: targetMod.title,
      unlocked: acc ? acc.unlocked : group.unlockAllByDefault,
      overridden: acc ? acc.overridden : false,
      hidden: acc ? acc.hidden : false,
    };
    return res as T;
  }
  if (groupLessonItemMatch && method === 'DELETE') {
    const [, groupId, lessonId] = groupLessonItemMatch;
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) notFound('Group not found');
    const lesson = state.lessons.find((l) => l.id === lessonId);
    if (!lesson) notFound('Lesson not found');
    const currentMod = state.modules.find((m) => m.id === lesson.moduleId);
    if (!currentMod || currentMod.courseId !== group.courseId) {
      forbidden('Lesson not in this course');
    }
    if ((lesson.groupId ?? null) === null) {
      forbidden('Cannot delete master course lesson from a group endpoint');
    }
    if (lesson.groupId !== groupId) {
      forbidden('Lesson belongs to another group');
    }
    state.lessons = state.lessons.filter((l) => l.id !== lessonId);
    state.lessonAccess = state.lessonAccess.filter((a) => a.lessonId !== lessonId);
    state.quizzes = state.quizzes.filter((q) => q.lessonId !== lessonId);
    state.attachments = state.attachments.filter((a) => a.lessonId !== lessonId);
    for (const s of state.liveSessions) {
      if (s.lessonId === lessonId) {
        s.lessonId = null;
        s.lessonTitle = null;
      }
    }
    saveDemoState(state);
    return { ok: true } as T;
  }

  const lessonAccessMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/lessons\/([^/]+)\/access$/);
  if (lessonAccessMatch && method === 'POST') {
    const [, groupId, lessonId] = lessonAccessMatch;
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) notFound('Group not found');
    let acc = state.lessonAccess.find((a) => a.groupId === groupId && a.lessonId === lessonId);
    if (!acc) {
      acc = {
        groupId,
        lessonId,
        unlocked: group.unlockAllByDefault,
        overridden: false,
        hidden: false,
      };
      state.lessonAccess.push(acc);
    }
    if (typeof body?.isUnlocked === 'boolean') {
      acc.unlocked = body.isUnlocked;
      acc.overridden = true;
    }
    if (typeof body?.isHidden === 'boolean') {
      acc.hidden = body.isHidden;
    }
    saveDemoState(state);
    return acc as T;
  }

  const quizVisMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/quizzes\/([^/]+)\/visibility$/);
  if (quizVisMatch && method === 'POST') {
    const [, groupId, quizId] = quizVisMatch;
    let vis = state.quizVisibility.find((v) => v.groupId === groupId && v.quizId === quizId);
    if (!vis) {
      vis = { groupId, quizId, hidden: Boolean(body?.isHidden) };
      state.quizVisibility.push(vis);
    } else {
      vis.hidden = Boolean(body?.isHidden);
    }
    saveDemoState(state);
    return vis as T;
  }

  // Attendance
  const teacherAttMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/lessons\/([^/]+)\/attendance$/);
  if (teacherAttMatch && method === 'GET') {
    const [, groupId, lessonId] = teacherAttMatch;
    const lesson = state.lessons.find((l) => l.id === lessonId);
    if (!lesson) notFound('Lesson not found');
    const enrolled = state.enrollments
      .filter((e) => e.groupId === groupId)
      .map((e) => state.students.find((s) => s.id === e.studentId))
      .filter((s): s is DemoStudent => Boolean(s));
    const res: TeacherAttendance = {
      lessonId,
      title: lesson.title,
      students: enrolled.map((s) => {
        const rec = state.attendance.find(
          (a) => a.groupId === groupId && a.lessonId === lessonId && a.studentId === s.id,
        );
        return {
          studentId: s.id,
          name: s.name,
          isPresent: rec ? rec.isPresent : null,
          markedAt: rec ? rec.markedAt : null,
        };
      }),
    };
    return res as T;
  }

  if (teacherAttMatch && method === 'PUT') {
    const [, groupId, lessonId] = teacherAttMatch;
    const records: Array<{ studentId: string; isPresent: boolean }> = Array.isArray(body?.records)
      ? body.records
      : [];
    const nowIso = new Date().toISOString();
    for (const r of records) {
      const existing = state.attendance.find(
        (a) => a.groupId === groupId && a.lessonId === lessonId && a.studentId === r.studentId,
      );
      if (existing) {
        existing.isPresent = r.isPresent;
        existing.markedAt = nowIso;
      } else {
        state.attendance.push({
          groupId,
          lessonId,
          studentId: r.studentId,
          isPresent: r.isPresent,
          markedAt: nowIso,
        });
      }
    }
    saveDemoState(state);
    return { ok: true } as T;
  }

  // Gradebook
  const gradebookMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/gradebook$/);
  if (gradebookMatch && method === 'GET') {
    return buildTeacherGradebook(state, gradebookMatch[1]) as T;
  }

  const gradebookCellMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/gradebook\/cell$/);
  if (gradebookCellMatch && method === 'PUT') {
    const { studentId, columnId, score } = body ?? {};
    const existing = state.manualCells.find(
      (c) => c.columnId === columnId && c.studentId === studentId,
    );
    if (existing) {
      existing.score = score === null || score === '' || Number.isNaN(Number(score)) ? null : Number(score);
    } else {
      state.manualCells.push({
        columnId,
        studentId,
        score: score === null || score === '' || Number.isNaN(Number(score)) ? null : Number(score),
        note: null,
      });
    }
    saveDemoState(state);
    return { ok: true } as T;
  }

  const gradebookColsMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/gradebook\/columns$/);
  if (gradebookColsMatch && method === 'POST') {
    const groupId = gradebookColsMatch[1];
    const col = {
      id: demoId('col'),
      groupId,
      title: String(body?.title ?? '').trim() || 'عمود درجات',
      maxScore: Number(body?.maxScore ?? 10),
      displayOrder: state.manualColumns.filter((c) => c.groupId === groupId).length,
      createdAt: new Date().toISOString(),
    };
    state.manualColumns.push(col);
    saveDemoState(state);
    return col as T;
  }

  const delGradebookColMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/gradebook\/columns\/([^/]+)$/);
  if (delGradebookColMatch && method === 'DELETE') {
    const colId = delGradebookColMatch[2];
    state.manualColumns = state.manualColumns.filter((c) => c.id !== colId);
    state.manualCells = state.manualCells.filter((c) => c.columnId !== colId);
    saveDemoState(state);
    return { ok: true } as T;
  }

  // Quiz submissions & grading
  const quizSubsMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/quizzes\/([^/]+)\/submissions$/);
  if (quizSubsMatch && method === 'GET') {
    const [, groupId, quizId] = quizSubsMatch;
    const quiz = state.quizzes.find((q) => q.id === quizId);
    if (!quiz) notFound('Quiz not found');
    const studentId = search.get('studentId')?.trim() || undefined;
    const attempts = state.quizAttempts.filter(
      (a) => a.groupId === groupId && a.quizId === quizId && (!studentId || a.studentId === studentId),
    );
    const res: TeacherQuizSubmissions = {
      quiz: { id: quiz.id, title: quiz.title },
      questions: quiz.questions.map((q) => ({
        id: q.id,
        questionType: q.questionType,
        prompt: q.prompt,
        imageUrl: q.imageUrl,
        imageKey: q.imageKey,
        options: q.options,
        points: q.points,
        correctAnswer: q.correctAnswer,
      })),
      submissions: attempts.map((a) => {
        const student = state.students.find((s) => s.id === a.studentId);
        return {
          id: a.id,
          student: {
            id: a.studentId,
            name: student?.name ?? 'طالب',
            phoneNumber: student?.phoneNumber ?? null,
          },
          score: a.score,
          maxScore: a.maxScore,
          pending: a.pending,
          answers: a.answersJson,
          writtenGrades: a.writtenGrades,
          submittedAt: a.submittedAt,
        };
      }),
    };
    return res as T;
  }

  const gradeAttemptMatch = pathname.match(/^\/api\/teacher\/quiz-attempts\/([^/]+)\/grade$/);
  if (gradeAttemptMatch && method === 'PUT') {
    const attempt = state.quizAttempts.find((a) => a.id === gradeAttemptMatch[1]);
    if (!attempt) notFound('Attempt not found');
    const quiz = state.quizzes.find((q) => q.id === attempt.quizId);
    if (!quiz) notFound('Quiz not found');
    attempt.writtenGrades = body?.grades ?? {};
    const evaluated = evaluateQuizAnswers(quiz, attempt.answersJson, attempt.writtenGrades);
    attempt.score = evaluated.score;
    attempt.maxScore = evaluated.maxScore;
    attempt.pending = false;
    saveDemoState(state);
    return attempt as T;
  }

  // Roster
  const rosterMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/roster$/);
  if (rosterMatch && method === 'GET') {
    const groupId = rosterMatch[1];
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) notFound('Group not found');
    const courseLessons = getCourseLessonsOrdered(state, group.courseId, groupId);
    const totalLessons = courseLessons.length;
    const students = state.enrollments
      .filter((e) => e.groupId === groupId)
      .map((e) => {
        const s = state.students.find((st) => st.id === e.studentId);
        if (!s) return null;
        const completedLessons = courseLessons.filter((l) =>
          state.lessonCompletions.some((c) => c.studentId === s.id && c.lessonId === l.id),
        ).length;
        return {
          studentId: s.id,
          name: s.name,
          phoneNumber: s.phoneNumber,
          joinedAt: e.joinedAt,
          completedLessons,
          totalLessons,
          progress: totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const res: TeacherRoster = { group, students };
    return res as T;
  }

  const announceMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/announce$/);
  if (announceMatch && method === 'POST') {
    const groupId = announceMatch[1];
    const msg = String(body?.message ?? '').trim();
    const enrolled = state.enrollments.filter((e) => e.groupId === groupId);
    for (const e of enrolled) {
      addNotification(state, e.studentId, 'ANNOUNCEMENT', `${state.teacher.name}: ${msg}`);
    }
    saveDemoState(state);
    return { sent: enrolled.length } as T;
  }

  const moveStudentMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/students\/([^/]+)\/move$/);
  if (moveStudentMatch && method === 'POST') {
    const [, fromGroupId, studentId] = moveStudentMatch;
    const toGroupId = String(body?.toGroupId ?? '');
    const enrollment = state.enrollments.find(
      (e) => e.groupId === fromGroupId && e.studentId === studentId,
    );
    if (enrollment && toGroupId) {
      enrollment.groupId = toGroupId;
      saveDemoState(state);
    }
    return { ok: true } as T;
  }

  const removeStudentMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/students\/([^/]+)$/);
  if (removeStudentMatch && method === 'DELETE') {
    const [, groupId, studentId] = removeStudentMatch;
    state.enrollments = state.enrollments.filter(
      (e) => !(e.groupId === groupId && e.studentId === studentId),
    );
    saveDemoState(state);
    return { ok: true } as T;
  }

  // Group stats
  const groupStatsMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/stats$/);
  if (groupStatsMatch && method === 'GET') {
    const groupId = groupStatsMatch[1];
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) notFound('Group not found');
    const mods = state.modules
      .filter((m) => m.courseId === group.courseId)
      .sort((a, b) => a.displayOrder - b.displayOrder);
    const courseLessons = getCourseLessonsOrdered(state, group.courseId, groupId);
    const takenLessons = courseLessons.filter((l) => isLessonUnlocked(state, group, l.id));
    const takenUnits = mods.filter((m) =>
      state.lessons
        .filter((l) => l.moduleId === m.id)
        .some((l) => isLessonUnlocked(state, group, l.id)),
    );
    const enrolled = state.enrollments
      .filter((e) => e.groupId === groupId)
      .map((e) => state.students.find((s) => s.id === e.studentId))
      .filter((s): s is DemoStudent => Boolean(s));

    const attendance = courseLessons.map((l) => {
      const mod = mods.find((m) => m.id === l.moduleId);
      const recs = state.attendance.filter((a) => a.groupId === groupId && a.lessonId === l.id);
      const present = recs.filter((r) => r.isPresent).length;
      const total = enrolled.length;
      return {
        lessonId: l.id,
        title: l.title,
        moduleTitle: mod?.title ?? '',
        present,
        total,
        percent: total > 0 ? Math.round((present / total) * 100) : 0,
      };
    });

    const quizAverages = getCourseQuizzes(state, group.courseId).map((q) => {
      const attempts = state.quizAttempts.filter(
        (a) => a.groupId === groupId && a.quizId === q.id && !a.pending,
      );
      const avg =
        attempts.length > 0
          ? Math.round(
              (attempts.reduce((s, a) => s + (a.maxScore > 0 ? (a.score / a.maxScore) * 100 : 0), 0) /
                attempts.length),
            )
          : null;
      const lesson = q.lessonId ? state.lessons.find((l) => l.id === q.lessonId) : null;
      return {
        quizId: q.id,
        title: q.title,
        contextTitle: lesson?.title ?? '',
        average: avg,
        attempts: attempts.length,
      };
    });

    const students = enrolled.map((s) => {
      const gradePercent = buildStudentGrades(state, s.id, groupId).gradePercent;
      const attendancePercent = getStudentAttendancePercent(state, groupId, s.id);
      const combined =
        gradePercent !== null ? Math.round((gradePercent + attendancePercent) / 2) : attendancePercent;
      return {
        id: s.id,
        name: s.name,
        gradePercent,
        attendancePercent,
        combined,
      };
    });

    const stats: TeacherGroupStats = {
      group,
      startDate: group.createdAt,
      lessons: {
        taken: takenLessons.length,
        total: courseLessons.length,
        percent: courseLessons.length > 0 ? Math.round((takenLessons.length / courseLessons.length) * 100) : 0,
      },
      units: {
        taken: takenUnits.length,
        total: mods.length,
        percent: mods.length > 0 ? Math.round((takenUnits.length / mods.length) * 100) : 0,
      },
      attendance,
      quizAverages,
      students,
    };
    return stats as T;
  }

  // Entry codes
  const entryCodesMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/entry-codes$/);
  if (entryCodesMatch && method === 'GET') {
    const groupId = entryCodesMatch[1];
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) notFound('Group not found');
    const res: TeacherEntryCodes = {
      group,
      codes: state.entryCodes.filter((c) => c.groupId === groupId),
    };
    return res as T;
  }
  if (entryCodesMatch && method === 'POST') {
    const groupId = entryCodesMatch[1];
    const code: GroupEntryCode = {
      id: demoId('code'),
      groupId,
      code: `PHY${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      maxUses: Math.max(1, Number(body?.maxUses ?? 10)),
      usedCount: 0,
      usedUp: false,
      createdAt: new Date().toISOString(),
      uses: [],
    };
    state.entryCodes.unshift(code);
    saveDemoState(state);
    return code as T;
  }

  const entryCodeUsagesMatch = pathname.match(
    /^\/api\/teacher\/groups\/([^/]+)\/entry-codes\/([^/]+)\/usages$/,
  );
  if (entryCodeUsagesMatch && method === 'GET') {
    const [, groupId, codeId] = entryCodeUsagesMatch;
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) notFound('Group not found');
    const code = state.entryCodes.find((c) => c.id === codeId && c.groupId === groupId);
    if (!code) notFound('Entry code not found');
    const q = (search.get('q') ?? '').trim().toLowerCase();
    const filtered = code.uses.filter((u) => {
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        (u.phoneNumber ?? '').toLowerCase().includes(q)
      );
    });
    const page = Math.max(1, Number(search.get('page') ?? 1) || 1);
    const limit = Math.max(1, Math.min(100, Number(search.get('limit') ?? 20) || 20));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;
    const res: PaginatedEntryCodeUsages = {
      group: { id: group.id, name: group.name },
      code: {
        id: code.id,
        code: code.code,
        maxUses: code.maxUses,
        usedCount: code.usedCount,
        usedUp: code.usedUp,
        createdAt: code.createdAt,
      },
      items: filtered.slice(start, start + limit),
      pagination: { page: safePage, limit, total, totalPages },
    };
    return res as T;
  }

  // Teacher Question Bank
  if (pathname === '/api/teacher/question-bank' && method === 'GET') {
    const searchQ = (search.get('search') ?? '').trim().toLowerCase();
    const subjectQ = (search.get('subject') ?? '').trim().toLowerCase();
    const gradeIdQ = (search.get('gradeId') ?? '').trim();
    const difficultyQ = (search.get('difficulty') ?? '').trim();
    const tagQ = (search.get('tag') ?? '').trim().toLowerCase();
    const items = (state.questionBank ?? []).filter((item) => {
      if (gradeIdQ && item.gradeId !== gradeIdQ) return false;
      if (difficultyQ && item.difficulty !== difficultyQ) return false;
      if (subjectQ && (item.subject ?? '').trim().toLowerCase() !== subjectQ) return false;
      if (tagQ && !item.tags.some((tg) => tg.trim().toLowerCase() === tagQ)) return false;
      if (searchQ) {
        const hay = [
          item.prompt,
          item.subject ?? '',
          item.explanation ?? '',
          ...item.tags,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(searchQ)) return false;
      }
      return true;
    });
    return items as T;
  }
  if (pathname === '/api/teacher/question-bank' && method === 'POST') {
    const dto = (body ?? {}) as CreateQuestionBankItemDto;
    const nowIso = new Date().toISOString();
    const grade = dto.gradeId ? DEMO_GRADES.find((g) => g.id === dto.gradeId) : null;
    const item: QuestionBankItemDto = {
      id: demoId('qb'),
      teacherId: state.teacher.id,
      subject: dto.subject?.trim() || null,
      gradeId: dto.gradeId ?? null,
      gradeName: grade?.name ?? null,
      difficulty: dto.difficulty ?? 'medium',
      tags: Array.isArray(dto.tags) ? dto.tags.map((t) => String(t).trim()).filter(Boolean) : [],
      questionType: dto.questionType ?? 'MCQ',
      prompt: String(dto.prompt ?? '').trim(),
      imageKey: dto.imageKey ?? null,
      imageUrl: null,
      options: Array.isArray(dto.options) ? dto.options : null,
      correctAnswer: String(dto.correctAnswer ?? ''),
      explanation: dto.explanation?.trim() || null,
      points: Number(dto.points ?? 1) || 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    state.questionBank = [item, ...(state.questionBank ?? [])];
    saveDemoState(state);
    return item as T;
  }
  const qbItemMatch = pathname.match(/^\/api\/teacher\/question-bank\/([^/]+)$/);
  if (qbItemMatch && method === 'PATCH') {
    const list = state.questionBank ?? [];
    const item = list.find((q) => q.id === qbItemMatch[1]);
    if (!item) notFound('Question bank item not found');
    const dto = (body ?? {}) as UpdateQuestionBankItemDto;
    if (dto.subject !== undefined) item.subject = dto.subject?.trim() || null;
    if (dto.gradeId !== undefined) {
      item.gradeId = dto.gradeId || null;
      item.gradeName = dto.gradeId
        ? DEMO_GRADES.find((g) => g.id === dto.gradeId)?.name ?? null
        : null;
    }
    if (dto.difficulty !== undefined) item.difficulty = dto.difficulty;
    if (Array.isArray(dto.tags)) {
      item.tags = dto.tags.map((t) => String(t).trim()).filter(Boolean);
    }
    if (dto.questionType !== undefined) item.questionType = dto.questionType;
    if (dto.prompt !== undefined) item.prompt = dto.prompt.trim();
    if (dto.imageKey !== undefined) item.imageKey = dto.imageKey || null;
    if (dto.options !== undefined) item.options = Array.isArray(dto.options) ? dto.options : null;
    if (dto.correctAnswer !== undefined) item.correctAnswer = String(dto.correctAnswer);
    if (dto.explanation !== undefined) item.explanation = dto.explanation?.trim() || null;
    if (dto.points !== undefined) item.points = Number(dto.points) || 1;
    item.updatedAt = new Date().toISOString();
    state.questionBank = list;
    saveDemoState(state);
    return item as T;
  }
  if (qbItemMatch && method === 'DELETE') {
    state.questionBank = (state.questionBank ?? []).filter((q) => q.id !== qbItemMatch[1]);
    saveDemoState(state);
    return { ok: true } as T;
  }

  const importBankMatch = pathname.match(/^\/api\/teacher\/quizzes\/([^/]+)\/import-from-bank$/);
  if (importBankMatch && method === 'POST') {
    const quiz = state.quizzes.find((q) => q.id === importBankMatch[1]);
    if (!quiz) notFound('Quiz not found');
    const dto = (body ?? {}) as ImportFromQuestionBankDto;
    const bank = state.questionBank ?? [];
    let pool: QuestionBankItemDto[];
    if (Array.isArray(dto.itemIds) && dto.itemIds.length > 0) {
      const idSet = new Set(dto.itemIds);
      pool = bank.filter((item) => idSet.has(item.id));
    } else {
      const subjectQ = dto.subject?.trim().toLowerCase();
      const tagQ = dto.tag?.trim().toLowerCase();
      pool = bank.filter((item) => {
        if (dto.gradeId && item.gradeId !== dto.gradeId) return false;
        if (dto.difficulty && item.difficulty !== dto.difficulty) return false;
        if (subjectQ && (item.subject ?? '').trim().toLowerCase() !== subjectQ) return false;
        if (tagQ && !item.tags.some((tg) => tg.trim().toLowerCase() === tagQ)) return false;
        return true;
      });
      if (dto.randomCount && dto.randomCount > 0 && dto.randomCount < pool.length) {
        const shuffled = [...pool].sort(() => Math.random() - 0.5);
        pool = shuffled.slice(0, dto.randomCount);
      }
    }
    for (const item of pool) {
      quiz.questions.push({
        id: demoId('qq'),
        questionType: item.questionType,
        prompt: item.prompt,
        imageKey: item.imageKey ?? null,
        imageUrl: item.imageUrl ?? null,
        options: item.options ? [...item.options] : null,
        correctAnswer: item.correctAnswer,
        points: item.points,
        explanation: item.explanation,
      });
    }
    saveDemoState(state);
    const res: ImportFromQuestionBankResponse = {
      importedCount: pool.length,
      quiz: toTeacherQuiz(quiz),
    };
    return res as T;
  }

  // Teacher Certificates
  const teacherGroupCertsMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/certificates$/);
  if (teacherGroupCertsMatch && method === 'GET') {
    const groupId = teacherGroupCertsMatch[1];
    const list = (state.certificates ?? [])
      .filter((c) => c.groupId === groupId)
      .sort((a, b) => new Date(b.issuedAt).getTime() - new Date(a.issuedAt).getTime());
    return list as T;
  }
  if (teacherGroupCertsMatch && method === 'POST') {
    const groupId = teacherGroupCertsMatch[1];
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) notFound('Group not found');
    const course = state.courses.find((c) => c.id === group.courseId);
    const dto = (body ?? {}) as IssueCertificatesDto;
    const ids = Array.isArray(dto.studentIds) && dto.studentIds.length > 0
      ? dto.studentIds
      : dto.studentId
        ? [dto.studentId]
        : [];
    const nowIso = new Date().toISOString();
    const created: CertificateDto[] = [];
    for (const sid of ids) {
      const student = state.students.find((s) => s.id === sid);
      if (!student) continue;
      const code = `EMT-DEMO-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const cert: CertificateDto = {
        id: demoId('cert'),
        verificationCode: code,
        teacherId: state.teacher.id,
        studentId: student.id,
        groupId: group.id,
        courseId: group.courseId,
        studentName: student.name,
        teacherName: state.teacher.name,
        courseTitle: course?.title ?? '',
        groupName: group.name,
        scoreSummary: dto.scoreSummary?.trim() || null,
        status: 'valid',
        issuedAt: nowIso,
        revokedAt: null,
        revokedReason: null,
        createdAt: nowIso,
      };
      created.push(cert);
      addNotification(
        state,
        student.id,
        'CERTIFICATE_ISSUED',
        `تم إصدار شهادة جديدة لك في «${cert.courseTitle}».`,
      );
    }
    state.certificates = [...created, ...(state.certificates ?? [])];
    saveDemoState(state);
    return created as T;
  }
  const revokeCertMatch = pathname.match(/^\/api\/teacher\/certificates\/([^/]+)\/revoke$/);
  if (revokeCertMatch && method === 'PATCH') {
    const list = state.certificates ?? [];
    const cert = list.find((c) => c.id === revokeCertMatch[1]);
    if (!cert) notFound('Certificate not found');
    const dto = (body ?? {}) as RevokeCertificateDto;
    cert.status = 'revoked';
    cert.revokedAt = new Date().toISOString();
    cert.revokedReason = dto.revokedReason?.trim() || null;
    state.certificates = list;
    saveDemoState(state);
    return cert as T;
  }

  // Teacher Homework
  const teacherLessonHwMatch = pathname.match(/^\/api\/teacher\/lessons\/([^/]+)\/homework$/);
  if (teacherLessonHwMatch && method === 'GET') {
    const lessonId = teacherLessonHwMatch[1];
    const groupId = search.get('groupId');
    const list = state.homeworks
      .filter((h) => h.lessonId === lessonId && (!groupId || !h.groupId || h.groupId === groupId))
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((hw) => {
        if (!groupId) return hw;
        const acc = state.homeworkGroupAccess.find(
          (a) => a.groupId === groupId && a.homeworkId === hw.id,
        );
        return {
          ...hw,
          dueDate: acc?.dueDate ?? null,
          isHidden: acc?.isHidden ?? false,
        };
      });
    return list as T;
  }
  if (teacherLessonHwMatch && method === 'POST') {
    const lessonId = teacherLessonHwMatch[1];
    const dto = body as CreateHomeworkDto;
    const hw: HomeworkDto = {
      id: demoId('hw'),
      lessonId,
      groupId: dto.groupId ?? null,
      title: dto.title.trim(),
      instructions: dto.instructions ?? null,
      attachmentType: dto.attachmentType ?? 'NONE',
      r2ObjectKey: dto.r2ObjectKey ?? null,
      url: dto.url ?? null,
      fileSizeBytes: dto.fileSizeBytes ?? null,
      mimeType: dto.mimeType ?? null,
      maxScore: dto.maxScore ?? 10,
      displayOrder: state.homeworks.filter((h) => h.lessonId === lessonId).length,
      createdAt: new Date().toISOString(),
    };
    state.homeworks.push(hw);
    saveDemoState(state);
    return hw as T;
  }

  const teacherHwMatch = pathname.match(/^\/api\/teacher\/homework\/([^/]+)$/);
  if (teacherHwMatch && method === 'PATCH') {
    const hw = state.homeworks.find((h) => h.id === teacherHwMatch[1]);
    if (!hw) notFound('Homework not found');
    const dto = body as UpdateHomeworkDto;
    if (dto.title !== undefined) hw.title = dto.title.trim();
    if (dto.instructions !== undefined) hw.instructions = dto.instructions;
    if (dto.maxScore !== undefined) hw.maxScore = dto.maxScore;
    if (dto.attachmentType !== undefined) hw.attachmentType = dto.attachmentType;
    if (dto.url !== undefined) hw.url = dto.url;
    saveDemoState(state);
    return hw as T;
  }
  if (teacherHwMatch && method === 'DELETE') {
    const id = teacherHwMatch[1];
    state.homeworks = state.homeworks.filter((h) => h.id !== id);
    state.homeworkGroupAccess = state.homeworkGroupAccess.filter((a) => a.homeworkId !== id);
    state.homeworkSubmissions = state.homeworkSubmissions.filter((s) => s.homeworkId !== id);
    saveDemoState(state);
    return { success: true } as T;
  }

  const teacherHwAccessMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/homework\/([^/]+)\/access$/);
  if (teacherHwAccessMatch && method === 'PUT') {
    const [, groupId, homeworkId] = teacherHwAccessMatch;
    const dto = body as SetGroupHomeworkAccessDto;
    let acc = state.homeworkGroupAccess.find(
      (a) => a.groupId === groupId && a.homeworkId === homeworkId,
    );
    if (!acc) {
      acc = {
        id: demoId('hwa'),
        groupId,
        homeworkId,
        dueDate: dto.dueDate ?? null,
        isHidden: Boolean(dto.isHidden),
        createdAt: new Date().toISOString(),
      };
      state.homeworkGroupAccess.push(acc);
    } else {
      if (dto.dueDate !== undefined) acc.dueDate = dto.dueDate;
      if (dto.isHidden !== undefined) acc.isHidden = dto.isHidden;
    }
    saveDemoState(state);
    return acc as T;
  }

  const teacherHwSubsMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/homework\/([^/]+)\/submissions$/);
  if (teacherHwSubsMatch && method === 'GET') {
    const [, groupId, homeworkId] = teacherHwSubsMatch;
    const homework = state.homeworks.find((h) => h.id === homeworkId);
    if (!homework) notFound('Homework not found');
    const enrolled = state.enrollments
      .filter((e) => e.groupId === groupId)
      .map((e) => state.students.find((s) => s.id === e.studentId))
      .filter((s): s is DemoStudent => Boolean(s));

    const submissions = enrolled.map((s) => {
      const submission =
        state.homeworkSubmissions.find(
          (sub) => sub.homeworkId === homeworkId && sub.groupId === groupId && sub.studentId === s.id,
        ) ?? null;
      return {
        studentId: s.id,
        studentName: s.name,
        submission,
      };
    });

    const submitted = submissions.filter((x) => x.submission !== null).length;
    const graded = submissions.filter((x) => x.submission?.status === 'GRADED').length;
    const revisionRequested = submissions.filter(
      (x) => x.submission?.status === 'REVISION_REQUESTED',
    ).length;
    const pendingReview = submissions.filter((x) => x.submission?.status === 'SUBMITTED').length;
    const notSubmitted = enrolled.length - submitted;
    const late = submissions.filter((x) => x.submission?.isLate).length;

    const summary: HomeworkRosterSummaryDto = {
      homework,
      stats: {
        totalEnrolled: enrolled.length,
        submitted,
        graded,
        pendingReview,
        revisionRequested,
        notSubmitted,
        late,
      },
      submissions,
    };
    return summary as T;
  }

  const gradeHwMatch = pathname.match(
    /^\/api\/teacher\/groups\/([^/]+)\/homework\/([^/]+)\/submissions\/([^/]+)\/grade$/,
  );
  if (gradeHwMatch && method === 'POST') {
    const [, groupId, homeworkId, studentId] = gradeHwMatch;
    const dto = body as GradeHomeworkSubmissionDto;
    const sub = state.homeworkSubmissions.find(
      (s) => s.homeworkId === homeworkId && s.groupId === groupId && s.studentId === studentId,
    );
    if (!sub) notFound('Submission not found');
    if (dto.action === 'REQUEST_REVISION') {
      sub.status = 'REVISION_REQUESTED';
      sub.teacherFeedback = dto.teacherFeedback ?? null;
      sub.revisionCount += 1;
    } else {
      sub.status = 'GRADED';
      sub.score = dto.score ?? null;
      sub.teacherFeedback = dto.teacherFeedback ?? null;
      sub.gradedAt = new Date().toISOString();
    }
    saveDemoState(state);
    return sub as T;
  }

  // Teacher Live Sessions
  const teacherLiveNextSlotMatch = pathname.match(
    /^\/api\/teacher\/groups\/([^/]+)\/live-sessions\/next-slot$/,
  );
  if (teacherLiveNextSlotMatch && method === 'GET') {
    const groupId = teacherLiveNextSlotMatch[1];
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) notFound('Group not found');
    const teacherTimezone = search.get('teacherTimezone')?.trim() || 'Asia/Muscat';
    const hasSchedule = Boolean(group.days?.trim() && group.time?.trim());
    const now = new Date();
    let startsAtDate: Date;
    if (hasSchedule && group.time) {
      const timeMatch = group.time.trim().match(/^(\d{1,2}):(\d{2})/);
      const hour = timeMatch ? Math.min(23, Math.max(0, Number(timeMatch[1]))) : 18;
      const minute = timeMatch ? Math.min(59, Math.max(0, Number(timeMatch[2]))) : 0;
      startsAtDate = new Date(now.getTime() + 24 * 60 * 60_000);
      startsAtDate.setUTCHours(hour, minute, 0, 0);
      if (startsAtDate.getTime() <= now.getTime()) {
        startsAtDate = new Date(startsAtDate.getTime() + 24 * 60 * 60_000);
      }
    } else {
      startsAtDate = new Date(now.getTime());
      startsAtDate.setUTCMinutes(0, 0, 0);
      startsAtDate.setUTCHours(startsAtDate.getUTCHours() + 1);
    }
    const endsAtDate = new Date(startsAtDate.getTime() + 60 * 60_000);
    const res: NextLiveSessionSlotResponse = {
      startsAt: startsAtDate.toISOString(),
      endsAt: endsAtDate.toISOString(),
      teacherTimezone,
      matchedSchedule: hasSchedule,
    };
    return res as T;
  }

  const teacherLiveListMatch = pathname.match(/^\/api\/teacher\/groups\/([^/]+)\/live-sessions$/);
  if (teacherLiveListMatch && method === 'GET') {
    const groupId = teacherLiveListMatch[1];
    const sessions: LiveSessionDto[] = state.liveSessions
      .filter((s) => s.groupId === groupId)
      .map((s) => ({
        ...s,
        joinCount: state.liveSessionJoins.filter((j) => j.sessionId === s.id).length,
      }));
    return sessions as T;
  }
  if (teacherLiveListMatch && method === 'POST') {
    const groupId = teacherLiveListMatch[1];
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) notFound('Group not found');
    const course = state.courses.find((c) => c.id === group.courseId);
    const dto = body as CreateLiveSessionDto;
    let resolvedLessonId: string | null = dto.lessonId ?? null;
    let resolvedLessonTitle: string | null = null;
    if (resolvedLessonId) {
      const lesson = state.lessons.find((l) => l.id === resolvedLessonId);
      if (!lesson) notFound('Lesson not found');
      if ((lesson.groupId ?? null) !== null && lesson.groupId !== groupId) {
        forbidden('Lesson belongs to another group');
      }
      resolvedLessonTitle = lesson.title;
    } else {
      const extra = createDemoGroupExtraLesson(state, group, {
        title: dto.createLessonTitle?.trim() || dto.title,
        moduleId: dto.moduleId ?? null,
      });
      resolvedLessonId = extra.id;
      resolvedLessonTitle = extra.title;
    }
    const nowIso = new Date().toISOString();
    const session: LiveSessionDto = {
      id: demoId('live'),
      groupId,
      teacherId: state.teacher.id,
      lessonId: resolvedLessonId,
      lessonTitle: resolvedLessonTitle,
      groupName: group.name,
      courseId: group.courseId,
      courseTitle: course?.title,
      teacherName: state.teacher.name,
      title: dto.title.trim(),
      meetingUrl: (dto.meetingUrl ?? 'https://meet.google.com/demo-auto-meet').trim(),
      source: dto.createGoogleMeet ? 'google_calendar' : 'manual',
      cohostStatus: dto.createGoogleMeet ? 'MANUAL_REQUIRED' : 'NOT_APPLICABLE',
      recordingSyncStatus: dto.createGoogleMeet ? 'PENDING' : 'NOT_APPLICABLE',
      recordingSyncAttempts: 0,
      recordingSyncNextAt: null,
      recordingLastError: null,
      recordingSyncedAt: null,
      startsAt: dto.startsAt,
      endsAt: dto.endsAt,
      teacherTimezone: dto.teacherTimezone ?? 'UTC',
      autoMarkAttendance: Boolean(dto.autoMarkAttendance),
      joinCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    state.liveSessions.unshift(session);
    for (const e of state.enrollments.filter((en) => en.groupId === groupId)) {
      addNotification(
        state,
        e.studentId,
        'LIVE_SESSION',
        `تمت جدولة حصة مباشرة جديدة: «${session.title}»`,
      );
    }
    saveDemoState(state);
    return session as T;
  }

  const teacherLiveItemMatch = pathname.match(/^\/api\/teacher\/live-sessions\/([^/]+)$/);
  if (teacherLiveItemMatch && method === 'PATCH') {
    const session = state.liveSessions.find((s) => s.id === teacherLiveItemMatch[1]);
    if (!session) notFound('Live session not found');
    const dto = body as UpdateLiveSessionDto;
    if (dto.title !== undefined) session.title = dto.title.trim();
    if (dto.meetingUrl !== undefined) session.meetingUrl = dto.meetingUrl.trim();
    if (dto.startsAt !== undefined) session.startsAt = dto.startsAt;
    if (dto.endsAt !== undefined) session.endsAt = dto.endsAt;
    if (dto.teacherTimezone !== undefined) session.teacherTimezone = dto.teacherTimezone;
    if (dto.autoMarkAttendance !== undefined) session.autoMarkAttendance = dto.autoMarkAttendance;
    if (dto.lessonId !== undefined) {
      session.lessonId = dto.lessonId;
      session.lessonTitle = dto.lessonId
        ? state.lessons.find((l) => l.id === dto.lessonId)?.title ?? null
        : null;
    }
    session.updatedAt = new Date().toISOString();
    saveDemoState(state);
    return session as T;
  }
  if (teacherLiveItemMatch && method === 'DELETE') {
    const sessionId = teacherLiveItemMatch[1];
    state.liveSessions = state.liveSessions.filter((s) => s.id !== sessionId);
    state.liveSessionJoins = state.liveSessionJoins.filter((j) => j.sessionId !== sessionId);
    saveDemoState(state);
    return { ok: true } as T;
  }

  const liveJoinsMatch = pathname.match(/^\/api\/teacher\/live-sessions\/([^/]+)\/joins$/);
  if (liveJoinsMatch && method === 'GET') {
    const sessionId = liveJoinsMatch[1];
    const session = state.liveSessions.find((s) => s.id === sessionId);
    if (!session) notFound('Live session not found');
    return {
      sessionId: session.id,
      title: session.title,
      joins: state.liveSessionJoins.filter((j) => j.sessionId === sessionId),
    } as T;
  }

  // ==========================================
  // 6. STUDENT APIs
  // ==========================================
  const studentId = state.activeStudentId;

  if (pathname === '/api/student/home' && method === 'GET') {
    const enrolledGroupIds = state.enrollments
      .filter((e) => e.studentId === studentId)
      .map((e) => e.groupId);
    const enrolledGroups = state.groups.filter((g) => enrolledGroupIds.includes(g.id));
    const latestCourses = enrolledGroups.map((g) => buildStudentGroupDto(state, g, studentId));
    const lessonsDone = state.lessonCompletions.filter((c) => c.studentId === studentId).length;
    const gradePercents = enrolledGroups
      .map((g) => buildStudentGrades(state, studentId, g.id).gradePercent)
      .filter((v): v is number => v !== null);
    const averageGrade =
      gradePercents.length > 0
        ? Math.round(gradePercents.reduce((s, v) => s + v, 0) / gradePercents.length)
        : 0;
    const home: StudentHome = {
      stats: {
        activeGroups: enrolledGroups.length,
        lessonsDone,
        averageGrade,
      },
      latestCourses,
    };
    return home as T;
  }

  if (pathname === '/api/student/groups' && method === 'GET') {
    const enrolledGroupIds = state.enrollments
      .filter((e) => e.studentId === studentId)
      .map((e) => e.groupId);
    return state.groups
      .filter((g) => enrolledGroupIds.includes(g.id))
      .map((g) => buildStudentGroupDto(state, g, studentId)) as T;
  }

  if (pathname === '/api/student/groups/join' && method === 'POST') {
    const code = String(body?.joinCode ?? '').trim().toUpperCase();
    const group = state.groups.find((g) => g.joinCode.toUpperCase() === code);
    if (!group) badRequest('Invalid group code');
    if (!group.isActive) badRequest('Group is inactive');
    if (state.enrollments.some((e) => e.groupId === group.id && e.studentId === studentId)) {
      badRequest('Already enrolled');
    }
    state.enrollments.push({
      groupId: group.id,
      studentId,
      joinedAt: new Date().toISOString(),
    });
    saveDemoState(state);
    return { ok: true, groupId: group.id } as T;
  }

  const studentCurrMatch = pathname.match(/^\/api\/student\/groups\/([^/]+)\/curriculum$/);
  if (studentCurrMatch && method === 'GET') {
    const groupId = studentCurrMatch[1];
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) notFound('Group not found');
    const course = state.courses.find((c) => c.id === group.courseId);
    if (!course) notFound('Course not found');
    const completedSet = new Set(
      state.lessonCompletions.filter((c) => c.studentId === studentId).map((c) => c.lessonId),
    );
    const mods = state.modules
      .filter((m) => m.courseId === course.id)
      .sort((a, b) => a.displayOrder - b.displayOrder);

    const curriculum: StudentCurriculum = {
      course,
      teacher: {
        id: state.teacher.id,
        name: state.teacher.name,
        theme: state.teacher.landingTheme,
        bannerUrl: null,
        avatarUrl: null,
        slug: state.teacher.landingSlug,
        isTopTeacher: state.teacher.isTopTeacher,
      },
      group: { id: group.id, name: group.name, joinCode: group.joinCode },
      quizzes: state.quizzes
        .filter((q) => q.courseId === course.id && !q.moduleId && !q.lessonId && !isQuizHidden(state, groupId, q.id))
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map((q) => getQuizWithAttempt(state, q, studentId, groupId)),
      modules: mods.map((m) => ({
        ...m,
        quizzes: state.quizzes
          .filter((q) => q.moduleId === m.id && !q.lessonId && !isQuizHidden(state, groupId, q.id))
          .sort((a, b) => a.displayOrder - b.displayOrder)
          .map((q) => getQuizWithAttempt(state, q, studentId, groupId)),
        lessons: state.lessons
          .filter(
            (l) =>
              l.moduleId === m.id &&
              ((l.groupId ?? null) === null || l.groupId === groupId) &&
              !isLessonHidden(state, groupId, l.id),
          )
          .sort((a, b) => a.displayOrder - b.displayOrder)
          .map((l) => {
            const lessonQuizzes = state.quizzes
              .filter((q) => q.lessonId === l.id && !isQuizHidden(state, groupId, q.id))
              .sort((a, b) => a.displayOrder - b.displayOrder)
              .map((q) => getQuizWithAttempt(state, q, studentId, groupId));
            return {
              ...l,
              unlocked: isLessonUnlocked(state, group, l.id),
              completed: completedSet.has(l.id),
              hasQuiz: lessonQuizzes.length > 0,
              bestAttempt: lessonQuizzes[0]?.bestAttempt ?? null,
              quizzes: lessonQuizzes,
              attachments: state.attachments
                .filter((a) => a.lessonId === l.id)
                .map(({ r2ObjectKey: _rk, ...rest }) => rest),
            };
          }),
      })),
    };
    return curriculum as T;
  }

  const studentLessonViewMatch = pathname.match(/^\/api\/student\/lessons\/([^/]+)\/view$/);
  if (studentLessonViewMatch && method === 'GET') {
    const lessonId = studentLessonViewMatch[1];
    const groupId = search.get('groupId') ?? '';
    const lesson = state.lessons.find((l) => l.id === lessonId);
    if (!lesson) notFound('Lesson not found');
    const group = state.groups.find((g) => g.id === groupId);
    if (group && !isLessonUnlocked(state, group, lessonId)) {
      forbidden('Lesson is locked');
    }
    const completed = state.lessonCompletions.some(
      (c) => c.studentId === studentId && c.lessonId === lessonId,
    );
    const hasQuiz = state.quizzes.some(
      (q) => q.lessonId === lessonId && (!groupId || !isQuizHidden(state, groupId, q.id)),
    );
    const view: StudentLessonView = {
      title: lesson.title,
      content: lesson.content,
      completed,
      attachments: state.attachments
        .filter((a) => a.lessonId === lessonId)
        .map((a) => ({
          id: a.id,
          title: a.title,
          fileType: a.fileType,
          mimeType: a.mimeType,
          url: a.url,
          provider: a.provider ?? 'R2',
          externalId: a.externalId ?? null,
          liveSessionId: a.liveSessionId ?? null,
        })),
      hasQuiz,
    };
    return view as T;
  }

  const completeLessonMatch = pathname.match(/^\/api\/student\/lessons\/([^/]+)\/(complete|incomplete)$/);
  if (completeLessonMatch && method === 'POST') {
    const [, lessonId, action] = completeLessonMatch;
    if (action === 'complete') {
      if (!state.lessonCompletions.some((c) => c.studentId === studentId && c.lessonId === lessonId)) {
        state.lessonCompletions.push({
          studentId,
          lessonId,
          completedAt: new Date().toISOString(),
        });
      }
    } else {
      state.lessonCompletions = state.lessonCompletions.filter(
        (c) => !(c.studentId === studentId && c.lessonId === lessonId),
      );
    }
    saveDemoState(state);
    return { ok: true } as T;
  }

  const studentQuizByGroupMatch = pathname.match(/^\/api\/student\/groups\/([^/]+)\/quizzes\/([^/]+)$/);
  if (studentQuizByGroupMatch && method === 'GET') {
    const [, groupId, quizId] = studentQuizByGroupMatch;
    const quiz = state.quizzes.find((q) => q.id === quizId);
    if (!quiz) notFound('Quiz not found');
    const attempt = getBestAttempt(state, studentId, groupId, quizId);
    const payload: QuizPayload = {
      quiz: {
        id: quiz.id,
        lessonId: quiz.lessonId,
        moduleId: quiz.moduleId,
        courseId: quiz.courseId,
        title: quiz.title,
        displayOrder: quiz.displayOrder,
      },
      questions: quiz.questions.map((q) => ({
        id: q.id,
        questionType: q.questionType,
        prompt: q.prompt,
        imageUrl: q.imageUrl,
        options: q.options,
        points: q.points,
      })),
      attempt: attempt ? toAttemptResult(quiz, attempt) : null,
    };
    return payload as T;
  }

  const studentLessonQuizMatch = pathname.match(/^\/api\/student\/lessons\/([^/]+)\/quiz$/);
  if (studentLessonQuizMatch && method === 'GET') {
    const lessonId = studentLessonQuizMatch[1];
    const groupId = search.get('groupId') ?? '';
    const quiz = state.quizzes.find(
      (q) => q.lessonId === lessonId && (!groupId || !isQuizHidden(state, groupId, q.id)),
    );
    if (!quiz) return { quiz: null, questions: [], attempt: null } as T;
    const attempt = groupId ? getBestAttempt(state, studentId, groupId, quiz.id) : null;
    const payload: QuizPayload = {
      quiz: {
        id: quiz.id,
        lessonId: quiz.lessonId,
        moduleId: quiz.moduleId,
        courseId: quiz.courseId,
        title: quiz.title,
        displayOrder: quiz.displayOrder,
      },
      questions: quiz.questions.map((q) => ({
        id: q.id,
        questionType: q.questionType,
        prompt: q.prompt,
        imageUrl: q.imageUrl,
        options: q.options,
        points: q.points,
      })),
      attempt: attempt ? toAttemptResult(quiz, attempt) : null,
    };
    return payload as T;
  }

  const submitQuizMatch = pathname.match(/^\/api\/student\/quizzes\/([^/]+)\/submit$/);
  if (submitQuizMatch && method === 'POST') {
    const quizId = submitQuizMatch[1];
    const quiz = state.quizzes.find((q) => q.id === quizId);
    if (!quiz) notFound('Quiz not found');
    const groupId = String(body?.groupId ?? '');
    const answers: Record<string, string> = body?.answers ?? {};
    const evaluated = evaluateQuizAnswers(quiz, answers, null);

    const attempt: QuizAttempt = {
      id: demoId('attempt'),
      quizId,
      studentId,
      groupId,
      score: evaluated.score,
      maxScore: evaluated.maxScore,
      answersJson: answers,
      pending: evaluated.pending,
      writtenGrades: null,
      submittedAt: new Date().toISOString(),
    };
    state.quizAttempts = state.quizAttempts.filter(
      (a) => !(a.quizId === quizId && a.studentId === studentId && a.groupId === groupId),
    );
    state.quizAttempts.push(attempt);
    saveDemoState(state);

    const submission: QuizSubmission = {
      score: evaluated.score,
      maxScore: evaluated.maxScore,
      pending: evaluated.pending,
      result: evaluated.result,
    };
    return submission as T;
  }

  const studentGradesMatch = pathname.match(/^\/api\/student\/groups\/([^/]+)\/(grades|gradebook)$/);
  if (studentGradesMatch && method === 'GET') {
    const gb = buildStudentGrades(state, studentId, studentGradesMatch[1]);
    return gb as T;
  }

  const studentHwListMatch = pathname.match(/^\/api\/student\/groups\/([^/]+)\/lessons\/([^/]+)\/homework$/);
  if (studentHwListMatch && method === 'GET') {
    const [, groupId, lessonId] = studentHwListMatch;
    const list: StudentHomeworkDto[] = state.homeworks
      .filter((h) => h.lessonId === lessonId && (!h.groupId || h.groupId === groupId))
      .map((hw) => {
        const acc = state.homeworkGroupAccess.find(
          (a) => a.groupId === groupId && a.homeworkId === hw.id,
        );
        if (acc?.isHidden) return null;
        const submission =
          state.homeworkSubmissions.find(
            (s) => s.homeworkId === hw.id && s.groupId === groupId && s.studentId === studentId,
          ) ?? null;
        return {
          ...hw,
          dueDate: acc?.dueDate ?? null,
          isHidden: false,
          submission,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    return list as T;
  }

  const studentHwSubmitMatch = pathname.match(/^\/api\/student\/groups\/([^/]+)\/homework\/([^/]+)\/submit$/);
  if (studentHwSubmitMatch && method === 'POST') {
    const [, groupId, homeworkId] = studentHwSubmitMatch;
    const dto = body as SubmitHomeworkDto;
    if (dto.r2ObjectKey && !dto.url) {
      throwDemoBlocked();
    }
    const homework = state.homeworks.find((h) => h.id === homeworkId);
    if (!homework) notFound('Homework not found');
    const acc = state.homeworkGroupAccess.find(
      (a) => a.groupId === groupId && a.homeworkId === homeworkId,
    );
    const nowIso = new Date().toISOString();
    const isLate = Boolean(acc?.dueDate && new Date(nowIso).getTime() > new Date(acc.dueDate).getTime());
    const student = state.students.find((s) => s.id === studentId);
    let sub = state.homeworkSubmissions.find(
      (s) => s.homeworkId === homeworkId && s.groupId === groupId && s.studentId === studentId,
    );
    if (sub) {
      sub.content = dto.content ?? null;
      sub.attachmentType = dto.attachmentType ?? 'NONE';
      sub.url = dto.url ?? null;
      sub.status = 'SUBMITTED';
      sub.isLate = isLate;
      sub.submittedAt = nowIso;
    } else {
      sub = {
        id: demoId('hwsub'),
        homeworkId,
        groupId,
        studentId,
        studentName: student?.name,
        content: dto.content ?? null,
        attachmentType: dto.attachmentType ?? 'NONE',
        r2ObjectKey: null,
        url: dto.url ?? null,
        fileSizeBytes: null,
        mimeType: null,
        status: 'SUBMITTED',
        isLate,
        revisionCount: 0,
        score: null,
        maxScore: homework.maxScore,
        teacherFeedback: null,
        submittedAt: nowIso,
        gradedAt: null,
      };
      state.homeworkSubmissions.push(sub);
    }
    addNotification(
      state,
      state.teacher.id,
      'HOMEWORK_SUBMITTED',
      `سلّم الطالب ${student?.name ?? ''} واجب «${homework.title}».`,
    );
    saveDemoState(state);
    return sub as T;
  }

  if (pathname === '/api/student/live-sessions' && method === 'GET') {
    const groupIdFilter = search.get('groupId');
    const enrolledGroupIds = new Set(
      state.enrollments.filter((e) => e.studentId === studentId).map((e) => e.groupId),
    );
    const list: StudentLiveSessionDto[] = state.liveSessions
      .filter((s) => enrolledGroupIds.has(s.groupId) && (!groupIdFilter || s.groupId === groupIdFilter))
      .map((s) => {
        const group = state.groups.find((g) => g.id === s.groupId);
        const course = group ? state.courses.find((c) => c.id === group.courseId) : null;
        const join = state.liveSessionJoins.find(
          (j) => j.sessionId === s.id && j.studentId === studentId,
        );
        return {
          id: s.id,
          groupId: s.groupId,
          groupName: group?.name ?? s.groupName ?? '',
          courseId: course?.id ?? s.courseId ?? '',
          courseTitle: course?.title ?? s.courseTitle ?? '',
          teacherId: s.teacherId,
          teacherName: state.teacher.name,
          lessonId: s.lessonId,
          lessonTitle: s.lessonTitle ?? null,
          title: s.title,
          meetingUrl: s.meetingUrl,
          source: s.source,
          startsAt: s.startsAt,
          endsAt: s.endsAt,
          teacherTimezone: s.teacherTimezone,
          autoMarkAttendance: s.autoMarkAttendance,
          joinedAt: join?.joinedAt ?? null,
          createdAt: s.createdAt,
        };
      });
    return list as T;
  }

  const studentJoinLiveMatch = pathname.match(/^\/api\/student\/live-sessions\/([^/]+)\/join$/);
  if (studentJoinLiveMatch && method === 'POST') {
    const sessionId = studentJoinLiveMatch[1];
    const session = state.liveSessions.find((s) => s.id === sessionId);
    if (!session) notFound('Live session not found');
    const student = state.students.find((s) => s.id === studentId);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    if (!state.liveSessionJoins.some((j) => j.sessionId === sessionId && j.studentId === studentId)) {
      state.liveSessionJoins.push({
        id: demoId('join'),
        sessionId,
        studentId,
        studentName: student?.name ?? 'طالب',
        studentPhone: student?.phoneNumber ?? null,
        joinedAt: nowIso,
      });
    }
    let attendanceMarked = false;
    const startsMs = new Date(session.startsAt).getTime();
    const endsMs = new Date(session.endsAt).getTime();
    if (
      session.autoMarkAttendance &&
      session.lessonId &&
      nowMs >= startsMs - 15 * 60_000 &&
      nowMs <= endsMs + 30 * 60_000
    ) {
      const existing = state.attendance.find(
        (a) =>
          a.groupId === session.groupId &&
          a.lessonId === session.lessonId &&
          a.studentId === studentId,
      );
      if (existing) {
        existing.isPresent = true;
        existing.markedAt = nowIso;
      } else {
        state.attendance.push({
          groupId: session.groupId,
          lessonId: session.lessonId,
          studentId,
          isPresent: true,
          markedAt: nowIso,
        });
      }
      attendanceMarked = true;
    }
    saveDemoState(state);
    return {
      meetingUrl: session.meetingUrl,
      attendanceMarked,
    } as T;
  }

  if (pathname === '/api/student/certificates' && method === 'GET') {
    const list = (state.certificates ?? [])
      .filter((c) => c.studentId === studentId)
      .sort((a, b) => new Date(b.issuedAt).getTime() - new Date(a.issuedAt).getTime());
    return list as T;
  }

  // ==========================================
  // 7. PARENT APIs
  // ==========================================
  if (pathname === '/api/parent/students' && method === 'GET') {
    const linkedIds = state.parentChildLinks
      .filter((l) => l.parentId === DEMO_PARENT_ID)
      .map((l) => l.studentId);
    const children: ParentChild[] = linkedIds
      .map((cid): ParentChild | null => {
        const student = state.students.find((s) => s.id === cid);
        if (!student) return null;
        const enrolledGroups = state.enrollments
          .filter((e) => e.studentId === cid)
          .map((e) => state.groups.find((g) => g.id === e.groupId))
          .filter((g): g is Group => Boolean(g));
        const groups: ParentChildGroup[] = enrolledGroups
          .map((g) => {
            const base = buildStudentGroupDto(state, g, cid);
            const recs = state.attendance.filter((a) => a.groupId === g.id && a.studentId === cid);
            const present = recs.filter((r) => r.isPresent).length;
            const total = recs.length;
            const percent = total > 0 ? Math.round((present / total) * 100) : 0;
            const gradePercent = buildStudentGrades(state, cid, g.id).gradePercent ?? 0;
            return {
              ...base,
              attendance: { present, total, percent },
              averageGrade: gradePercent,
            };
          })
          .sort(
            (a, b) =>
              new Date(b.joinedAt).getTime() - new Date(a.joinedAt).getTime() ||
              a.group.id.localeCompare(b.group.id),
          );
        return {
          id: student.id,
          name: student.name,
          email: student.email,
          phoneNumber: student.phoneNumber,
          gradeId: student.gradeId,
          image: null,
          avatarUrl: null,
          groups,
          reports: state.parentReports.filter((r) => r.studentId === cid),
        };
      })
      .filter((c): c is ParentChild => Boolean(c));
    return children as T;
  }

  const parentReportMatch = pathname.match(/^\/api\/parent\/students\/([^/]+)\/report$/);
  if (parentReportMatch && method === 'GET') {
    const cid = parentReportMatch[1];
    const periodParam = search.get('period');
    const period: ParentReportPeriod = periodParam === 'month' ? 'month' : 'week';
    const dateParam = search.get('date') ?? undefined;
    const { start, end, startDate, endDate } = resolveDemoReportWindow(period, dateParam);
    const startMs = start.getTime();
    const endMs = end.getTime();
    const enrolledGroupIds = new Set(
      state.enrollments.filter((e) => e.studentId === cid).map((e) => e.groupId),
    );

    const attendanceItems: ParentChildPeriodReport['attendance']['items'] = [];
    let present = 0;
    let absent = 0;
    for (const rec of state.attendance) {
      if (rec.studentId !== cid || !enrolledGroupIds.has(rec.groupId)) continue;
      if (isLessonHidden(state, rec.groupId, rec.lessonId)) continue;
      const ts = new Date(rec.markedAt).getTime();
      if (ts < startMs || ts > endMs) continue;
      const group = state.groups.find((g) => g.id === rec.groupId);
      const course = group ? state.courses.find((c) => c.id === group.courseId) : null;
      const lesson = state.lessons.find((l) => l.id === rec.lessonId);
      if (rec.isPresent) present++;
      else absent++;
      attendanceItems.push({
        lessonId: rec.lessonId,
        lessonTitle: lesson?.title ?? '',
        courseTitle: course?.title ?? '',
        groupName: group?.name ?? '',
        isPresent: rec.isPresent,
        markedAt: rec.markedAt,
      });
    }
    attendanceItems.sort(
      (a, b) => new Date(b.markedAt).getTime() - new Date(a.markedAt).getTime(),
    );
    const attTotal = present + absent;

    const gradeItems: ParentChildPeriodReport['grades']['items'] = [];
    let percentSum = 0;
    let gradedQuizCount = 0;
    for (const att of state.quizAttempts) {
      if (att.studentId !== cid || !enrolledGroupIds.has(att.groupId)) continue;
      if (isQuizHidden(state, att.groupId, att.quizId)) continue;
      const ts = new Date(att.submittedAt).getTime();
      if (ts < startMs || ts > endMs) continue;
      const quiz = state.quizzes.find((q) => q.id === att.quizId);
      const group = state.groups.find((g) => g.id === att.groupId);
      const course = group ? state.courses.find((c) => c.id === group.courseId) : null;
      if (!att.pending && att.maxScore > 0) {
        percentSum += (att.score / att.maxScore) * 100;
        gradedQuizCount++;
      }
      gradeItems.push({
        quizId: att.quizId,
        title: quiz?.title ?? '',
        courseTitle: course?.title ?? '',
        groupName: group?.name ?? '',
        score: att.score,
        maxScore: att.maxScore,
        pending: att.pending,
        submittedAt: att.submittedAt,
      });
    }
    gradeItems.sort(
      (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime(),
    );

    const hwItems: ParentChildPeriodReport['homework']['items'] = [];
    let hwGraded = 0;
    let hwLate = 0;
    let hwPending = 0;
    for (const sub of state.homeworkSubmissions) {
      if (sub.studentId !== cid || !enrolledGroupIds.has(sub.groupId)) continue;
      const acc = state.homeworkGroupAccess.find(
        (a) => a.groupId === sub.groupId && a.homeworkId === sub.homeworkId,
      );
      if (acc?.isHidden) continue;
      const ts = new Date(sub.submittedAt).getTime();
      if (ts < startMs || ts > endMs) continue;
      const hw = state.homeworks.find((h) => h.id === sub.homeworkId);
      const group = state.groups.find((g) => g.id === sub.groupId);
      const course = group ? state.courses.find((c) => c.id === group.courseId) : null;
      if (sub.status === 'GRADED') hwGraded++;
      else hwPending++;
      if (sub.isLate) hwLate++;
      hwItems.push({
        homeworkId: sub.homeworkId,
        title: hw?.title ?? '',
        courseTitle: course?.title ?? '',
        groupName: group?.name ?? '',
        status: sub.status,
        score: sub.score ?? null,
        maxScore: hw?.maxScore ?? sub.maxScore ?? 10,
        isLate: sub.isLate,
        teacherFeedback: sub.teacherFeedback ?? null,
        submittedAt: sub.submittedAt,
      });
    }
    hwItems.sort(
      (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime(),
    );

    const report: ParentChildPeriodReport = {
      studentId: cid,
      period,
      startDate,
      endDate,
      attendance: {
        present,
        absent,
        total: attTotal,
        percent: attTotal ? Math.round((present / attTotal) * 100) : 0,
        items: attendanceItems,
      },
      grades: {
        averagePercent: gradedQuizCount ? Math.round(percentSum / gradedQuizCount) : null,
        quizCount: gradeItems.length,
        items: gradeItems,
      },
      homework: {
        submitted: hwItems.length,
        graded: hwGraded,
        late: hwLate,
        pending: hwPending,
        items: hwItems,
      },
    };
    return report as T;
  }

  if (pathname === '/api/parent/link' && method === 'POST') {
    const code = String(body?.monitoringCode ?? '').trim().toUpperCase();
    const student = state.students.find((s) => s.monitoringCode.toUpperCase() === code);
    if (!student) {
      badRequest(currentLang() === 'en' ? 'Invalid monitoring code' : 'رمز المتابعة غير صحيح');
    }
    if (!state.parentChildLinks.some((l) => l.parentId === DEMO_PARENT_ID && l.studentId === student.id)) {
      state.parentChildLinks.push({ parentId: DEMO_PARENT_ID, studentId: student.id });
      saveDemoState(state);
    }
    return { ok: true } as T;
  }

  const unlinkMatch = pathname.match(/^\/api\/parent\/students\/([^/]+)$/);
  if (unlinkMatch && method === 'DELETE') {
    const cid = unlinkMatch[1];
    state.parentChildLinks = state.parentChildLinks.filter(
      (l) => !(l.parentId === DEMO_PARENT_ID && l.studentId === cid),
    );
    saveDemoState(state);
    return { ok: true } as T;
  }

  const parentGradesMatch = pathname.match(/^\/api\/parent\/students\/([^/]+)\/groups\/([^/]+)\/grades$/);
  if (parentGradesMatch && method === 'GET') {
    const [, cid, groupId] = parentGradesMatch;
    const grades: StudentGrades = buildStudentGrades(state, cid, groupId);
    return grades as T;
  }

  const parentHwMatch = pathname.match(/^\/api\/parent\/children\/([^/]+)\/homework$/);
  if (parentHwMatch && method === 'GET') {
    const cid = parentHwMatch[1];
    const enrolledGroupIds = state.enrollments
      .filter((e) => e.studentId === cid)
      .map((e) => e.groupId);
    const items: ParentChildHomeworkDto[] = [];
    for (const gid of enrolledGroupIds) {
      const group = state.groups.find((g) => g.id === gid);
      if (!group) continue;
      const lessonIds = new Set(
        getCourseLessonsOrdered(state, group.courseId, gid).map((l) => l.id),
      );
      for (const hw of state.homeworks) {
        if (!lessonIds.has(hw.lessonId)) continue;
        if (hw.groupId && hw.groupId !== gid) continue;
        const acc = state.homeworkGroupAccess.find(
          (a) => a.groupId === gid && a.homeworkId === hw.id,
        );
        if (acc?.isHidden) continue;
        const sub = state.homeworkSubmissions.find(
          (s) => s.homeworkId === hw.id && s.groupId === gid && s.studentId === cid,
        );
        const dueMs = acc?.dueDate ? new Date(acc.dueDate).getTime() : null;
        const isUrgent = Boolean(
          dueMs && !sub && dueMs - Date.now() <= 24 * 60 * 60_000,
        );
        items.push({
          id: hw.id,
          title: hw.title,
          instructions: hw.instructions,
          maxScore: hw.maxScore,
          groupName: group.name,
          dueDate: acc?.dueDate ?? null,
          isUrgent,
          submission: sub
            ? {
                status: sub.status,
                score: sub.score,
                teacherFeedback: sub.teacherFeedback,
                submittedAt: sub.submittedAt,
                isLate: sub.isLate,
              }
            : null,
        });
      }
    }
    return items as T;
  }

  // Fallback for any other write in demo mode
  if (method !== 'GET') {
    throwDemoBlocked();
  }

  notFound(`Demo endpoint not found: ${pathname}`);
}
