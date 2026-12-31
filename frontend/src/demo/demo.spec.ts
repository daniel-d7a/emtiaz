import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import {
  api,
  authApi,
  certificatesApi,
  changelogApi,
  liveSessionsApi,
  notificationsDispatcherApi,
  parentApi,
  questionBankApi,
  reviewsApi,
  teacherApi,
} from '../lib/api';
import type {
  ParentChild,
  PublicTeacherPage,
  QuizSubmission,
  StudentCurriculum,
  StudentGrades,
  TeacherAttendance,
  TeacherGradebook,
} from '../../../shared/api';
import { DemoBlockedError } from './mockApi';
import {
  DEMO_STORAGE_KEY,
  enterDemo,
  exitDemo,
  getDemoRole,
  isDemoMode,
  loadDemoState,
  resetDemo,
  switchDemoRole,
} from './store';

describe('Interactive Demo Sandbox', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    exitDemo();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('manages demo mode lifecycle in sessionStorage', async () => {
    expect(isDemoMode()).toBe(false);
    expect(getDemoRole()).toBeNull();

    enterDemo('TEACHER');
    expect(isDemoMode()).toBe(true);
    expect(getDemoRole()).toBe('TEACHER');
    expect(sessionStorage.getItem(DEMO_STORAGE_KEY)).not.toBeNull();

    const teacherSession = await authApi.session();
    expect(teacherSession?.user.role).toBe('TEACHER');
    expect(teacherSession?.user.name).toBe('أ. أحمد الشريف');
    expect(teacherSession?.user.landingSlug).toBe('demo-teacher');

    switchDemoRole('STUDENT');
    expect(getDemoRole()).toBe('STUDENT');
    const studentSession = await authApi.session();
    expect(studentSession?.user.role).toBe('STUDENT');
    expect(studentSession?.user.name).toContain('يوسف');

    switchDemoRole('PARENT');
    expect(getDemoRole()).toBe('PARENT');
    const parentSession = await authApi.session();
    expect(parentSession?.user.role).toBe('PARENT');
    expect(parentSession?.user.name).toContain('ولي أمر');

    exitDemo();
    expect(isDemoMode()).toBe(false);
    expect(sessionStorage.getItem(DEMO_STORAGE_KEY)).toBeNull();
  });

  it('migrates legacy v1 sessionStorage demo state to fresh country-neutral seed while keeping role', () => {
    sessionStorage.setItem(
      'emtyaz:demo:state:v1',
      JSON.stringify({ version: 1, activeRole: 'STUDENT', students: [{ name: 'يوسف بن سالم الحارثي' }] }),
    );

    expect(isDemoMode()).toBe(true);
    expect(sessionStorage.getItem('emtyaz:demo:state:v1')).toBeNull();
    expect(sessionStorage.getItem(DEMO_STORAGE_KEY)).not.toBeNull();

    const migrated = loadDemoState();
    expect(migrated?.activeRole).toBe('STUDENT');
    expect(migrated?.students[0].name).toBe('يوسف سالم');
    expect(migrated?.teacher.country).toBe('OTHER');
  });

  it('shares teacher lesson unlock state with student curriculum and resets cleanly', async () => {
    enterDemo('TEACHER');

    // Initially lesson 4 is locked for demo-group-1
    switchDemoRole('STUDENT');
    const initialCurr = await api<StudentCurriculum>('/api/student/groups/demo-group-1/curriculum');
    const initialLesson4 = initialCurr.modules
      .flatMap((m) => m.lessons)
      .find((l) => l.id === 'demo-lesson-4');
    expect(initialLesson4?.unlocked).toBe(false);

    // Teacher unlocks lesson 4
    switchDemoRole('TEACHER');
    await api('/api/teacher/groups/demo-group-1/lessons/demo-lesson-4/access', {
      body: { isUnlocked: true },
    });

    // Student immediately sees lesson 4 unlocked
    switchDemoRole('STUDENT');
    const updatedCurr = await api<StudentCurriculum>('/api/student/groups/demo-group-1/curriculum');
    const unlockedLesson4 = updatedCurr.modules
      .flatMap((m) => m.lessons)
      .find((l) => l.id === 'demo-lesson-4');
    expect(unlockedLesson4?.unlocked).toBe(true);

    // Reset restores initial locked state
    resetDemo();
    const resetCurr = await api<StudentCurriculum>('/api/student/groups/demo-group-1/curriculum');
    const resetLesson4 = resetCurr.modules
      .flatMap((m) => m.lessons)
      .find((l) => l.id === 'demo-lesson-4');
    expect(resetLesson4?.unlocked).toBe(false);
  });

  it('auto-grades the 5-question live MCQ exam and reflects scores across student, teacher, and parent', async () => {
    enterDemo('STUDENT');

    // 4 correct out of 5 MCQ questions (2 points each => 8/10)
    const submission = await api<QuizSubmission>('/api/student/quizzes/demo-quiz-2/submit', {
      body: {
        groupId: 'demo-group-1',
        answers: {
          'dq2-1': 'm/s²',
          'dq2-2': '12 m/s',
          'dq2-3': 'صفراً',
          'dq2-4': 'التسارع',
          'dq2-5': '40 m', // wrong; correct is '20 m'
        },
      },
    });

    expect(submission.score).toBe(8);
    expect(submission.maxScore).toBe(10);
    expect(submission.pending).toBe(false);
    expect(submission.result).toHaveLength(5);
    expect(submission.result.filter((r) => r.correct)).toHaveLength(4);

    // Teacher gradebook reflects Yusuf's new 8/10 score
    switchDemoRole('TEACHER');
    const gradebook = await api<TeacherGradebook>('/api/teacher/groups/demo-group-1/gradebook');
    expect(gradebook.quizCells['demo-student-1:demo-quiz-2']).toBe(8);

    // Parent view reflects Yusuf's new quiz score
    switchDemoRole('PARENT');
    const children = await api<ParentChild[]>('/api/parent/students');
    expect(children).toHaveLength(1);
    expect(children[0].id).toBe('demo-student-1');

    const parentGrades = await api<StudentGrades>(
      '/api/parent/students/demo-student-1/groups/demo-group-1/grades',
    );
    const quiz2Grade = parentGrades.quizzes.find((q) => q.quizId === 'demo-quiz-2');
    expect(quiz2Grade?.score).toBe(8);
    expect(quiz2Grade?.maxScore).toBe(10);
  });

  it('records live session join and marks attendance for teacher view', async () => {
    enterDemo('STUDENT');
    const joinRes = await liveSessionsApi.joinSession('demo-live-1');
    expect(joinRes.meetingUrl).toContain('meet.google.com');
    expect(joinRes.attendanceMarked).toBe(true);

    switchDemoRole('TEACHER');
    const att = await api<TeacherAttendance>(
      '/api/teacher/groups/demo-group-1/lessons/demo-lesson-2/attendance',
    );
    const yusufAtt = att.students.find((s) => s.studentId === 'demo-student-1');
    expect(yusufAtt?.isPresent).toBe(true);
  });

  it('blocks unsupported actions cleanly with a localized demo notice', async () => {
    const toastSpy = vi.spyOn(toast, 'info').mockImplementation(() => 'toast-id');
    enterDemo('TEACHER');

    localStorage.setItem('lang', 'ar');
    await expect(authApi.changePassword('oldpass123', 'newpass123')).rejects.toThrow(
      'غير متاح في الوضع التجريبي',
    );
    expect(toastSpy).toHaveBeenCalledWith('غير متاح في الوضع التجريبي', { id: 'demo-blocked' });

    localStorage.setItem('lang', 'en');
    await expect(teacherApi.redeemCode('PROMO30')).rejects.toBeInstanceOf(DemoBlockedError);
    expect(toastSpy).toHaveBeenCalledWith('Not available in demo', { id: 'demo-blocked' });

    await expect(
      api('/api/storage/presigned-upload', { body: { fileName: 'test.pdf' } }),
    ).rejects.toThrow('Not available in demo');
  });

  it('serves /t/demo-teacher both directly and with live demo updates', async () => {
    // Direct visit outside demo mode falls back to demo teacher seed if backend returns 404/unavailable
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ message: 'Not found' }), { status: 404 }));

    const directPage = await api<PublicTeacherPage>('/api/public/teachers/demo-teacher');
    expect(directPage.teacher.name).toBe('أ. أحمد الشريف');
    expect(directPage.courses.length).toBeGreaterThanOrEqual(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Inside demo mode, teacher profile edits reflect on /t/demo-teacher without network fetch
    enterDemo('TEACHER');
    await api('/api/me', {
      method: 'PATCH',
      body: { landingBio: 'نبذة محدثة في الوضع التجريبي' },
    });
    const state = loadDemoState();
    expect(state?.teacher.landingBio).toBe('نبذة محدثة في الوضع التجريبي');

    const demoPage = await api<PublicTeacherPage>('/api/public/teachers/demo-teacher');
    expect(demoPage.teacher.bio).toBe('نبذة محدثة في الوضع التجريبي');
  });

  it('handles reviews, notification rules, telegram status, and changelog in demo mode', async () => {
    enterDemo('TEACHER');

    const status = await notificationsDispatcherApi.getTelegramStatus();
    expect(status.linked).toBe(false);

    const rules = await notificationsDispatcherApi.getTeacherRules();
    expect(rules.rules.length).toBeGreaterThan(0);

    const updated = await notificationsDispatcherApi.updateTeacherRules({
      rules: [{ eventType: 'NEW_LECTURE', channel: 'TELEGRAM_DM', enabled: false }],
    });
    expect(
      updated.rules.find((r) => r.eventType === 'NEW_LECTURE' && r.channel === 'TELEGRAM_DM')
        ?.enabled,
    ).toBe(false);

    const curated = await reviewsApi.createTeacherReview({
      authorName: 'طالب مجتهد',
      rating: 5,
      comment: 'شرح رائع ومبسط',
    });
    expect(curated.status).toBe('APPROVED');

    // Paginated teacher reviews (8 seeded + 1 curated = 9 total)
    const page1 = await reviewsApi.listTeacherReviews({ page: 1, limit: 4 });
    expect(page1.items).toHaveLength(4);
    expect(page1.pagination.total).toBe(9);
    expect(page1.pagination.totalPages).toBe(3);

    const page3 = await reviewsApi.listTeacherReviews({ page: 3, limit: 4 });
    expect(page3.items).toHaveLength(1);

    // Moderation changes approved count on public page
    const demoPageBefore = await api<PublicTeacherPage>('/api/public/teachers/demo-teacher');
    expect(demoPageBefore.reviews).toHaveLength(6); // 5 seeded APPROVED + 1 curated
    expect(demoPageBefore.teacher.ratingCount).toBe(6);

    await reviewsApi.moderateReview(curated.id, { status: 'HIDDEN' });
    const demoPageAfter = await api<PublicTeacherPage>('/api/public/teachers/demo-teacher');
    expect(demoPageAfter.reviews).toHaveLength(5);
    expect(demoPageAfter.teacher.ratingCount).toBe(5);
    expect(demoPageAfter.teacher.ratingAverage).toBe(4.8);

    await reviewsApi.deleteReview(curated.id);

    const seen = await changelogApi.markSeen('2026-12-23-test');
    expect(seen.ok).toBe(true);

    switchDemoRole('STUDENT');
    // Student curriculum includes teacher.id for rating the teacher
    const curr = await api<StudentCurriculum>('/api/student/groups/demo-group-1/curriculum');
    expect(curr.teacher.id).toBe('demo-teacher-1');

    // Telegram endpoints stay safely disabled in Student & Parent demo
    const studentTg = await notificationsDispatcherApi.getTelegramStatus();
    expect(studentTg.botConfigured).toBe(false);
    expect(studentTg.linked).toBe(false);

    const reviewable = await reviewsApi.listReviewableTeachers();
    expect(reviewable).toHaveLength(1);
    const studentReview = await reviewsApi.submitStudentReview('demo-teacher-1', {
      rating: 5,
      comment: 'ممتاز جداً في الشرح والمتابعة',
    });
    expect(studentReview.authorRole).toBe('STUDENT');
    expect(studentReview.status).toBe('PENDING');

    switchDemoRole('PARENT');
    const parentTg = await notificationsDispatcherApi.getTelegramStatus();
    expect(parentTg.botConfigured).toBe(false);
    expect(parentTg.linked).toBe(false);

    const parentReview = await reviewsApi.submitParentReview('demo-teacher-1', {
      rating: 5,
      comment: 'متابعة ممتازة مع ولي الأمر',
    });
    expect(parentReview.authorRole).toBe('PARENT');
  });

  it('supports student certificates, public verification, and teacher issue/revoke in demo mode', async () => {
    enterDemo('STUDENT');
    const myCerts = await certificatesApi.listMyCertificates();
    expect(myCerts).toHaveLength(2);
    expect(myCerts.some((c) => c.scoreSummary === '96%')).toBe(true);
    expect(myCerts.some((c) => c.scoreSummary === null)).toBe(true);

    const verified = await certificatesApi.verifyPublic('EMT-DEMO-2026-01');
    expect(verified.status).toBe('valid');
    expect(verified.scoreSummary).toBe('96%');

    switchDemoRole('TEACHER');
    const groupCerts = await certificatesApi.listGroupCertificates('demo-group-1');
    expect(groupCerts).toHaveLength(2);

    const issued = await certificatesApi.issueCertificates('demo-group-1', {
      studentId: 'demo-student-2',
      scoreSummary: '98%',
    });
    expect(issued).toHaveLength(1);
    expect(issued[0].status).toBe('valid');

    const revoked = await certificatesApi.revokeCertificate(issued[0].id, {
      revokedReason: 'إصدار تجريبي',
    });
    expect(revoked.status).toBe('revoked');
    expect(revoked.revokedReason).toBe('إصدار تجريبي');

    const verifiedRevoked = await certificatesApi.verifyPublic(issued[0].verificationCode);
    expect(verifiedRevoked.status).toBe('revoked');

    // Outside demo mode, direct visits to seeded EMT-DEMO-* codes fall back if backend returns 404
    exitDemo();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() =>
        Promise.resolve(new Response(JSON.stringify({ message: 'Not found' }), { status: 404 })),
      );
    const directCert = await certificatesApi.verifyPublic('EMT-DEMO-2026-01');
    expect(directCert.verificationCode).toBe('EMT-DEMO-2026-01');
    expect(directCert.status).toBe('valid');
    await expect(certificatesApi.verifyPublic('EMT-DEMO-NOTFOUND')).rejects.toThrow();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('supports teacher question bank CRUD, filtering, image presign, and quiz import in demo mode', async () => {
    enterDemo('TEACHER');

    const all = await questionBankApi.list();
    expect(all.length).toBeGreaterThanOrEqual(8);

    const hardOnly = await questionBankApi.list({ difficulty: 'hard' });
    expect(hardOnly.length).toBeGreaterThan(0);
    expect(hardOnly.every((q) => q.difficulty === 'hard')).toBe(true);

    const bySubject = await questionBankApi.list({ subject: 'الرياضيات' });
    expect(bySubject).toHaveLength(1);

    const byGrade = await questionBankApi.list({ gradeId: 'grade-12' });
    expect(byGrade.length).toBe(2);

    const byTag = await questionBankApi.list({ tag: 'التسارع' });
    expect(byTag).toHaveLength(1);

    const bySearch = await questionBankApi.list({ search: 'Momentum' });
    expect(bySearch).toHaveLength(1);

    const created = await questionBankApi.create({
      subject: 'الفيزياء',
      gradeId: 'grade-11',
      difficulty: 'medium',
      tags: ['تجريبي'],
      questionType: 'TRUE_FALSE',
      prompt: 'سؤال تجريبي جديد في بنك الأسئلة',
      correctAnswer: 'true',
      points: 2,
    });
    expect(created.id).toBeTruthy();

    const updated = await questionBankApi.update(created.id, {
      prompt: 'سؤال محدث في بنك الأسئلة',
      points: 4,
    });
    expect(updated.prompt).toBe('سؤال محدث في بنك الأسئلة');
    expect(updated.points).toBe(4);

    const imported = await questionBankApi.importIntoQuiz('demo-quiz-1', {
      itemIds: [created.id],
    });
    expect(imported.importedCount).toBe(1);
    expect(imported.quiz.questions.some((q) => q.prompt === 'سؤال محدث في بنك الأسئلة')).toBe(true);

    const upload = await questionBankApi.presignImage({
      fileName: 'diagram.png',
      mimeType: 'image/png',
      fileSizeBytes: 1234,
    });
    expect(upload.objectKey).toContain('diagram.png');
    expect(upload.uploadUrl).toBeTruthy();

    await questionBankApi.remove(created.id);
    const afterDelete = await questionBankApi.list({ tag: 'تجريبي' });
    expect(afterDelete).toHaveLength(0);
  });

  it('supports parent demo period reports, child metadata, and teacher entry-code usages pagination', async () => {
    enterDemo('PARENT');

    const children = await api<ParentChild[]>('/api/parent/students');
    expect(children[0]).toHaveProperty('image');
    expect(children[0]).toHaveProperty('avatarUrl');

    const weekly = await parentApi.getChildReport('demo-student-1', { period: 'week' });
    expect(weekly.period).toBe('week');
    expect(weekly.attendance.total).toBeGreaterThanOrEqual(1);
    expect(weekly.grades.quizCount).toBeGreaterThanOrEqual(1);
    expect(weekly.homework.submitted).toBeGreaterThanOrEqual(1);

    const monthly = await parentApi.getChildReport('demo-student-1', { period: 'month' });
    expect(monthly.period).toBe('month');
    expect(monthly.startDate.endsWith('-01')).toBe(true);

    switchDemoRole('TEACHER');
    const usagesPage1 = await teacherApi.getEntryCodeUsages('demo-group-1', 'demo-code-1', {
      page: 1,
      limit: 2,
    });
    expect(usagesPage1.items).toHaveLength(2);
    expect(usagesPage1.pagination.total).toBe(5);
    expect(usagesPage1.pagination.totalPages).toBe(3);

    const usagesSearch = await teacherApi.getEntryCodeUsages('demo-group-1', 'demo-code-1', {
      q: 'سارة',
    });
    expect(usagesSearch.items).toHaveLength(1);
    expect(usagesSearch.items[0].name).toContain('سارة');
  });
});
