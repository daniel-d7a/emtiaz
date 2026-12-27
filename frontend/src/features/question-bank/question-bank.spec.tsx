import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LanguageProvider } from '../../lib/i18n';
import * as apiModule from '../../lib/api';
import {
  ImportFromBankDialog,
  QuestionBankPage,
  formatCountdown,
  getRemainingMs,
  isExpired,
  isExpiringSoon,
} from './index';
import { StudentQuizRunner } from '../../pages/student/Quiz';
import type {
  GradeItem,
  QuestionBankItemDto,
  QuizPayload,
  StartQuizResponse,
} from '../../../../shared/api';

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

function renderWithProviders(ui: React.ReactElement) {
  localStorage.setItem('lang', 'ar');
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

describe('Timer countdown helpers', () => {
  it('formats remaining milliseconds as MM:SS and HH:MM:SS', () => {
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(500)).toBe('00:01');
    expect(formatCountdown(59_000)).toBe('00:59');
    expect(formatCountdown(5 * 60_000 + 7_000)).toBe('05:07');
    expect(formatCountdown(65 * 60_000 + 9_000)).toBe('01:05:09');
  });

  it('computes remaining ms, expiring-soon threshold (< 60s), and expiry', () => {
    const now = new Date('2026-12-20T10:00:00.000Z').getTime();
    const in45s = '2026-12-20T10:00:45.000Z';
    const in120s = '2026-12-20T10:02:00.000Z';
    const past = '2026-12-20T09:59:59.000Z';

    expect(getRemainingMs(in45s, now)).toBe(45_000);
    expect(isExpiringSoon(45_000)).toBe(true);
    expect(isExpiringSoon(60_000)).toBe(false);
    expect(isExpiringSoon(0)).toBe(false);
    expect(getRemainingMs(in120s, now)).toBe(120_000);
    expect(isExpiringSoon(120_000)).toBe(false);
    expect(getRemainingMs(past, now)).toBe(0);
    expect(isExpired(past, now)).toBe(true);
    expect(isExpired(in45s, now)).toBe(false);
  });
});

describe('QuestionBankPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    });
  });

  const sampleGrades: GradeItem[] = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Grade 10',
      nameAr: 'الصف العاشر',
      nameEn: 'Grade 10',
      country: 'OM',
      displayOrder: 10,
    },
  ];

  const sampleItems: QuestionBankItemDto[] = [
    {
      id: 'qb-1',
      teacherId: 't-1',
      subject: 'الفيزياء',
      gradeId: sampleGrades[0].id,
      gradeName: 'Grade 10',
      difficulty: 'easy',
      tags: ['الحركة'],
      questionType: 'MCQ',
      prompt: 'ما وحدة قياس القوة في النظام الدولي؟',
      options: ['نيوتن', 'جول', 'واط'],
      correctAnswer: 'نيوتن',
      explanation: 'تُقاس القوة بالنيوتن.',
      points: 2,
      createdAt: '2026-12-16T10:00:00.000Z',
      updatedAt: '2026-12-16T10:00:00.000Z',
    },
    {
      id: 'qb-2',
      teacherId: 't-1',
      subject: 'الكيمياء',
      gradeId: null,
      gradeName: null,
      difficulty: 'hard',
      tags: ['الأحماض'],
      questionType: 'TRUE_FALSE',
      prompt: 'الرقم الهيدروجيني للماء النقي يساوي ٧.',
      options: null,
      correctAnswer: 'true',
      explanation: null,
      points: 1,
      createdAt: '2026-12-16T10:00:00.000Z',
      updatedAt: '2026-12-16T10:00:00.000Z',
    },
  ];

  it('filters questions and creates a new question bank item', async () => {
    vi.spyOn(apiModule.onboardingApi, 'listGrades').mockResolvedValue(sampleGrades);
    const listSpy = vi
      .spyOn(apiModule.questionBankApi, 'list')
      .mockImplementation(async (filters) => {
        return sampleItems.filter((item) => {
          if (filters?.difficulty && item.difficulty !== filters.difficulty) return false;
          if (filters?.search && !item.prompt.includes(filters.search)) return false;
          if (filters?.tag && !item.tags.includes(filters.tag)) return false;
          return true;
        });
      });

    const createSpy = vi
      .spyOn(apiModule.questionBankApi, 'create')
      .mockResolvedValue({
        id: 'qb-3',
        teacherId: 't-1',
        subject: 'الرياضيات',
        gradeId: null,
        gradeName: null,
        difficulty: 'medium',
        tags: ['جبر'],
        questionType: 'TRUE_FALSE',
        prompt: 'حاصل ضرب ٢ × ٥ يساوي ١٠.',
        options: null,
        correctAnswer: 'true',
        explanation: null,
        points: 1,
        createdAt: '2026-12-16T11:00:00.000Z',
        updatedAt: '2026-12-16T11:00:00.000Z',
      });

    renderWithProviders(<QuestionBankPage />);

    expect(
      await screen.findByText('ما وحدة قياس القوة في النظام الدولي؟'),
    ).toBeTruthy();
    expect(screen.getByText('الرقم الهيدروجيني للماء النقي يساوي ٧.')).toBeTruthy();

    // Filter by difficulty = hard
    fireEvent.change(screen.getByLabelText('الصعوبة'), { target: { value: 'hard' } });
    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ difficulty: 'hard' }),
      );
    });
    expect(await screen.findByText('الرقم الهيدروجيني للماء النقي يساوي ٧.')).toBeTruthy();
    expect(screen.queryByText('ما وحدة قياس القوة في النظام الدولي؟')).toBeNull();

    // Filter by search
    fireEvent.change(screen.getByLabelText('الصعوبة'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('بحث'), { target: { value: 'القوة' } });
    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'القوة' }),
      );
    });
    expect(await screen.findByText('ما وحدة قياس القوة في النظام الدولي؟')).toBeTruthy();

    // Open create modal and create a TRUE_FALSE question
    fireEvent.click(screen.getByTestId('add-question-bank-btn'));

    fireEvent.change(screen.getByLabelText('نوع السؤال'), {
      target: { value: 'TRUE_FALSE' },
    });
    fireEvent.change(screen.getByPlaceholderText('نص السؤال'), {
      target: { value: 'حاصل ضرب ٢ × ٥ يساوي ١٠.' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'حفظ' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          questionType: 'TRUE_FALSE',
          prompt: 'حاصل ضرب ٢ × ٥ يساوي ١٠.',
          correctAnswer: 'true',
          options: null,
        }),
      );
    });
  });

  it('renders optional question images and uploads an image when creating a question bank item', async () => {
    vi.spyOn(apiModule.onboardingApi, 'listGrades').mockResolvedValue(sampleGrades);
    vi.spyOn(apiModule.questionBankApi, 'list').mockResolvedValue([
      {
        ...sampleItems[0],
        imageKey: 'question-bank/diagram-1.png',
        imageUrl: 'https://cdn.example.com/diagram-1.png',
      },
    ]);
    const presignSpy = vi
      .spyOn(apiModule.questionBankApi, 'presignImage')
      .mockResolvedValue({
        objectKey: 'question-bank/uploaded-diagram.png',
        uploadUrl: 'https://upload.example.com/put',
      });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 200 }));
    const createSpy = vi
      .spyOn(apiModule.questionBankApi, 'create')
      .mockResolvedValue({
        ...sampleItems[1],
        id: 'qb-img',
        imageKey: 'question-bank/uploaded-diagram.png',
        imageUrl: 'https://cdn.example.com/uploaded-diagram.png',
      });

    renderWithProviders(<QuestionBankPage />);

    expect(
      await screen.findByText('ما وحدة قياس القوة في النظام الدولي؟'),
    ).toBeTruthy();
    const imgs = document.querySelectorAll('img');
    expect(Array.from(imgs).some((img) => img.getAttribute('src') === 'https://cdn.example.com/diagram-1.png')).toBe(true);

    fireEvent.click(screen.getByTestId('add-question-bank-btn'));
    fireEvent.change(screen.getByLabelText('نوع السؤال'), {
      target: { value: 'TRUE_FALSE' },
    });

    const fileInput = screen.getByTestId('question-bank-image-input');
    const file = new File(['png-bytes'], 'diagram.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(presignSpy).toHaveBeenCalledWith({
        fileName: 'diagram.png',
        mimeType: 'image/png',
        fileSizeBytes: file.size,
      });
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://upload.example.com/put',
        expect.objectContaining({ method: 'PUT' }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'حفظ' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          imageKey: 'question-bank/uploaded-diagram.png',
          questionType: 'TRUE_FALSE',
        }),
      );
    });
  });
});

describe('ImportFromBankDialog', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    });
  });

  it('imports selected items and random filtered items into an existing quiz', async () => {
    vi.spyOn(apiModule.onboardingApi, 'listGrades').mockResolvedValue([]);
    vi.spyOn(apiModule.questionBankApi, 'list').mockResolvedValue([
      {
        id: 'qb-10',
        teacherId: 't-1',
        subject: 'الفيزياء',
        gradeId: null,
        gradeName: null,
        difficulty: 'medium',
        tags: ['وحدة-١'],
        questionType: 'TRUE_FALSE',
        prompt: 'السرعة كمية متجهة.',
        imageKey: 'question-bank/velocity.png',
        imageUrl: 'https://cdn.example.com/velocity.png',
        options: null,
        correctAnswer: 'true',
        explanation: null,
        points: 1,
        createdAt: '2026-12-16T10:00:00.000Z',
        updatedAt: '2026-12-16T10:00:00.000Z',
      },
    ]);

    const importSpy = vi
      .spyOn(apiModule.questionBankApi, 'importIntoQuiz')
      .mockResolvedValue({
        importedCount: 1,
        quiz: {
          id: 'quiz-1',
          lessonId: null,
          moduleId: null,
          courseId: 'c-1',
          title: 'اختبار ١',
          displayOrder: 0,
          questions: [],
        },
      });

    const onImportedQuiz = vi.fn();
    renderWithProviders(
      <ImportFromBankDialog
        open
        onOpenChange={() => {}}
        quizId="quiz-1"
        onImportedQuiz={onImportedQuiz}
      />,
    );

    const checkbox = await screen.findByRole('checkbox');
    const dialogImgs = document.querySelectorAll('img');
    expect(Array.from(dialogImgs).some((img) => img.getAttribute('src') === 'https://cdn.example.com/velocity.png')).toBe(true);
    fireEvent.click(checkbox);
    fireEvent.click(screen.getByRole('button', { name: 'استيراد (1)' }));

    await waitFor(() => {
      expect(importSpy).toHaveBeenCalledWith('quiz-1', { itemIds: ['qb-10'] });
      expect(onImportedQuiz).toHaveBeenCalled();
    });
  });
});

describe('StudentQuizRunner countdown & auto-submit', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    });
  });

  it('shows pre-start card, starts timed quiz, highlights <60s, and auto-submits once at 00:00', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'));

    const initialPayload: QuizPayload = {
      quiz: {
        id: 'quiz-timed',
        lessonId: null,
        moduleId: null,
        courseId: 'course-1',
        title: 'اختبار الفيزياء الموقوت',
        displayOrder: 0,
        timeLimitMinutes: 1,
        shuffleQuestions: true,
        shuffleOptions: true,
        maxAttempts: 2,
      },
      questions: [],
      attempt: null,
      activeSession: null,
      attemptsUsed: 0,
      maxAttempts: 2,
    };

    const startResponse: StartQuizResponse = {
      quiz: initialPayload.quiz!,
      session: {
        id: 'sess-1',
        quizId: 'quiz-timed',
        groupId: 'grp-1',
        startedAt: '2026-12-20T12:00:00.000Z',
        expiresAt: '2026-12-20T12:00:05.000Z',
        questionOrder: ['q-1'],
        optionOrders: { 'q-1': [1, 0] },
      },
      questions: [
        {
          id: 'q-1',
          questionType: 'MCQ',
          prompt: 'عاصمة سلطنة عُمان؟',
          imageUrl: null,
          options: ['دبي', 'مسقط'],
          points: 2,
        },
      ],
      attemptsUsed: 0,
      maxAttempts: 2,
    };

    const apiSpy = vi.spyOn(apiModule, 'api').mockImplementation(async (path, opts) => {
      if (path === '/api/student/groups/grp-1/quizzes/quiz-timed') {
        return initialPayload;
      }
      if (path === '/api/student/quizzes/quiz-timed/submit') {
        expect(opts?.body).toEqual({
          groupId: 'grp-1',
          sessionId: 'sess-1',
          answers: { 'q-1': 'مسقط' },
        });
        return {
          score: 2,
          maxScore: 2,
          pending: false,
          result: [
            {
              questionId: 'q-1',
              correct: true,
              expected: 'مسقط',
              explanation: 'مسقط هي العاصمة.',
            },
          ],
        };
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    const startSpy = vi
      .spyOn(apiModule.studentApi, 'startQuiz')
      .mockResolvedValue(startResponse);

    renderWithProviders(<StudentQuizRunner groupId="grp-1" quizId="quiz-timed" />);

    expect(await screen.findByTestId('quiz-prestart-card')).toBeTruthy();
    expect(screen.getByText(/المحاولات المتبقية: 2 من 2/)).toBeTruthy();

    fireEvent.click(screen.getByTestId('start-quiz-btn'));

    await waitFor(() => {
      expect(startSpy).toHaveBeenCalledWith('quiz-timed', { groupId: 'grp-1' });
    });

    const countdownEl = await screen.findByTestId('quiz-countdown');
    expect(countdownEl.textContent).toBe('00:05');
    // Under 60s -> warning banner visible
    expect(screen.getByText(/تبقى أقل من دقيقة/)).toBeTruthy();

    // Select an answer before time runs out
    fireEvent.click(screen.getByRole('button', { name: 'مسقط' }));

    // Advance 5 seconds so countdown reaches 00:00 and triggers auto-submit
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    const submitCalls = apiSpy.mock.calls.filter(
      ([p]) => p === '/api/student/quizzes/quiz-timed/submit',
    );
    expect(submitCalls).toHaveLength(1);
    expect(await screen.findByText('2/2')).toBeTruthy();
  });
});
