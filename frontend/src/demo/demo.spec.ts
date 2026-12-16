import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { api, authApi, liveSessionsApi, teacherApi } from '../lib/api';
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
});
