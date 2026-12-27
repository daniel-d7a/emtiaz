import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LanguageProvider } from '../../lib/i18n';
import * as apiModule from '../../lib/api';
import { JoinGroupModal } from './JoinGroupModal';
import { RateTeacherModal } from './RateTeacherModal';
import { StudentQuizRunner } from './Quiz';
import type { QuizPayload, TeacherReviewItem } from '../../../../shared/api';

afterEach(cleanup);

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>{ui}</LanguageProvider>
    </QueryClientProvider>,
  );
}

describe('Student Experience Overhaul', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    });
  });

  it('JoinGroupModal submits joinCode and optional entryCode and closes', async () => {
    const apiSpy = vi.spyOn(apiModule, 'api').mockResolvedValue({});
    const onOpenChange = vi.fn();

    renderWithProviders(<JoinGroupModal open onOpenChange={onOpenChange} />);

    fireEvent.change(screen.getByPlaceholderText('OM123456'), {
      target: { value: 'AB1234' },
    });
    const inputs = screen.getAllByRole('textbox');
    fireEvent.change(inputs[1], { target: { value: 'EC99' } });

    fireEvent.click(screen.getByRole('button', { name: /انضم/ }));

    await waitFor(() => {
      expect(apiSpy).toHaveBeenCalledWith('/api/student/groups/join', {
        body: { joinCode: 'AB1234', entryCode: 'EC99' },
      });
    });
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it('RateTeacherModal preloads existing review and submits updates', async () => {
    const existing: TeacherReviewItem = {
      id: 'rev-1',
      teacherId: 'teacher-1',
      studentId: 'student-1',
      authorName: 'سالم',
      authorRole: 'STUDENT',
      rating: 4,
      comment: 'شرح ممتاز',
      verified: true,
      status: 'APPROVED',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    };
    const submitSpy = vi.spyOn(apiModule.reviewsApi, 'submitStudentReview').mockResolvedValue({
      ...existing,
      rating: 5,
      comment: 'أفضل معلم',
      status: 'PENDING',
    });
    const onOpenChange = vi.fn();

    renderWithProviders(
      <RateTeacherModal
        open
        onOpenChange={onOpenChange}
        teacherId="teacher-1"
        teacherName="أ. أحمد"
        existingReview={existing}
      />,
    );

    expect(screen.getByText('تعديل التقييم')).toBeTruthy();
    expect(screen.getByText('منشور')).toBeTruthy();
    expect(screen.getByDisplayValue('شرح ممتاز')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '5/5' }));
    fireEvent.change(screen.getByDisplayValue('شرح ممتاز'), {
      target: { value: 'أفضل معلم' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'إرسال التقييم' }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith('teacher-1', {
        rating: 5,
        comment: 'أفضل معلم',
      });
    });
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it('StudentQuizRunner renders progress bar for active timed session', async () => {
    const now = Date.now();
    const payload: QuizPayload = {
      quiz: {
        id: 'quiz-1',
        lessonId: null,
        moduleId: null,
        courseId: 'course-1',
        title: 'اختبار الوحدة',
        displayOrder: 0,
        timeLimitMinutes: 10,
        shuffleQuestions: false,
        shuffleOptions: false,
        maxAttempts: null,
      },
      questions: [
        {
          id: 'q-1',
          questionType: 'MCQ',
          prompt: 'سؤال 1',
          imageUrl: null,
          options: ['أ', 'ب'],
          points: 2,
        },
      ],
      activeSession: {
        id: 'sess-1',
        quizId: 'quiz-1',
        groupId: 'grp-1',
        startedAt: new Date(now - 5 * 60_000).toISOString(),
        expiresAt: new Date(now + 5 * 60_000).toISOString(),
        questionOrder: ['q-1'],
        optionOrders: null,
      },
      attempt: null,
      attemptsUsed: 0,
      maxAttempts: null,
    };

    vi.spyOn(apiModule, 'api').mockResolvedValue(payload);

    renderWithProviders(<StudentQuizRunner groupId="grp-1" quizId="quiz-1" />);

    const bar = await screen.findByTestId('quiz-timer-progress');
    expect(bar).toBeTruthy();
    expect(bar.getAttribute('role')).toBe('progressbar');
    const val = Number(bar.getAttribute('aria-valuenow'));
    expect(val).toBeGreaterThan(40);
    expect(val).toBeLessThanOrEqual(55);
  });

  it('StudentQuizRunner renders side-by-side answer boxes and questionNote for written questions', async () => {
    const payload: QuizPayload = {
      quiz: {
        id: 'quiz-2',
        lessonId: null,
        moduleId: null,
        courseId: 'course-1',
        title: 'اختبار مقالي',
        displayOrder: 0,
        timeLimitMinutes: null,
        shuffleQuestions: false,
        shuffleOptions: false,
        maxAttempts: null,
      },
      questions: [
        {
          id: 'q-w',
          questionType: 'WRITTEN',
          prompt: 'اشرح قانون أوم',
          imageUrl: null,
          options: null,
          points: 10,
        },
      ],
      attempt: {
        answers: { 'q-w': 'الجهد يساوي التيار في المقاومة' },
        score: 8,
        maxScore: 10,
        pending: false,
        writtenGrades: { 'q-w': 8 },
        submittedAt: '2026-12-20T12:00:00.000Z',
        result: [
          {
            questionId: 'q-w',
            correct: true,
            expected: 'V = I × R',
            explanation: 'راجع وحدة القياس لكل مقدار.',
          },
        ],
      },
      activeSession: null,
      attemptsUsed: 1,
      maxAttempts: null,
    };

    vi.spyOn(apiModule, 'api').mockResolvedValue(payload);

    renderWithProviders(<StudentQuizRunner groupId="grp-1" quizId="quiz-2" />);

    expect(await screen.findByText('اشرح قانون أوم', { exact: false })).toBeTruthy();
    expect(screen.getByText('إجابتك')).toBeTruthy();
    expect(screen.getByText('الإجابة الصحيحة')).toBeTruthy();
    expect(screen.getByText('الجهد يساوي التيار في المقاومة')).toBeTruthy();
    expect(screen.getByText('V = I × R')).toBeTruthy();
    expect(screen.getByText(/ملاحظة السؤال/)).toBeTruthy();
    expect(screen.getByText('راجع وحدة القياس لكل مقدار.')).toBeTruthy();
    expect(screen.getAllByText('8/10').length).toBeGreaterThanOrEqual(2);
  });
});
