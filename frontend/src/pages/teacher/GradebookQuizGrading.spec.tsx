import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LanguageProvider } from '../../lib/i18n';
import * as apiModule from '../../lib/api';
import { GradebookTab } from './group/GradebookTab';
import { QuizSubmissionsDialog } from './group/QuizSubmissionsDialog';
import type { TeacherGradebook, TeacherQuizSubmissions } from '../../../../shared/api';

afterEach(cleanup);

function createTestClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
}

function renderWithProviders(ui: React.ReactElement, queryClient = createTestClient()) {
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <LanguageProvider>{ui}</LanguageProvider>
      </QueryClientProvider>,
    ),
  };
}

const mockGradebook: TeacherGradebook = {
  group: {
    id: 'group-1',
    courseId: 'course-1',
    name: 'Grade 10A',
    joinCode: '123456',
    days: null,
    time: null,
    whatsappMessage: null,
    requiresEntryCode: false,
    unlockAllByDefault: true,
    isActive: true,
    createdAt: '2026-10-01T00:00:00Z',
  },
  students: [
    { id: 's-graded', name: 'Salim Al-Harthi', phoneNumber: null },
    { id: 's-pending-one', name: 'Maryam Al-Lawati', phoneNumber: null },
    { id: 's-pending-many', name: 'Khalid Al-Balushi', phoneNumber: null },
    { id: 's-none', name: 'Noura Al-Kindi', phoneNumber: null },
  ],
  attendance: {
    's-graded': 100,
    's-pending-one': 90,
    's-pending-many': 80,
    's-none': 70,
  },
  quizColumns: [
    { quizId: 'quiz-1', lessonTitle: 'Forces Quiz', maxScore: 15 },
    { quizId: 'quiz-2', lessonTitle: 'Energy Quiz', maxScore: 10 },
  ],
  quizCells: {
    's-graded:quiz-1': 14,
    's-pending-one:quiz-1': 5,
    's-pending-many:quiz-1': 11,
  },
  quizCellStatuses: {
    's-graded:quiz-1': { status: 'graded', pendingCount: 0, attemptCount: 1 },
    's-pending-one:quiz-1': { status: 'pending', pendingCount: 1, attemptCount: 1 },
    's-pending-many:quiz-1': { status: 'pending', pendingCount: 2, attemptCount: 3 },
  },
  manualColumns: [],
  manualCells: [],
  homeworkColumns: [],
  homeworkCells: {},
};

const mockSingleStudentMultiAttempt: TeacherQuizSubmissions = {
  quiz: { id: 'quiz-1', title: 'Forces Quiz' },
  questions: [
    {
      id: 'q-mcq',
      questionType: 'MCQ',
      prompt: 'What is the SI unit of force?',
      imageUrl: 'https://example.com/force.png',
      imageKey: 'courses/c1/quiz/force.png',
      options: ['Newton', 'Joule', 'Watt'],
      points: 2,
      correctAnswer: 'Newton',
      explanation: 'Force is measured in Newtons (kg⋅m/s²).',
    },
    {
      id: 'q-tf',
      questionType: 'TRUE_FALSE',
      prompt: 'Velocity is a scalar quantity.',
      imageUrl: null,
      imageKey: null,
      options: null,
      points: 3,
      correctAnswer: 'false',
      explanation: 'Velocity includes direction, so it is a vector.',
    },
    {
      id: 'q-written',
      questionType: 'WRITTEN',
      prompt: 'Explain Newton’s second law.',
      imageUrl: null,
      imageKey: null,
      options: null,
      points: 10,
      correctAnswer: 'Force equals mass times acceleration (F = ma).',
      explanation: null,
    },
  ],
  submissions: [
    {
      id: 'att-graded',
      student: { id: 's-pending-many', name: 'Khalid Al-Balushi', phoneNumber: null },
      score: 11,
      maxScore: 15,
      pending: false,
      answers: {
        'q-mcq': 'Newton',
        'q-tf': 'false',
        'q-written': 'F equals m times a.',
      },
      writtenGrades: { 'q-written': 6 },
      submittedAt: '2026-11-01T10:00:00.000Z',
    },
    {
      id: 'att-pending-old',
      student: { id: 's-pending-many', name: 'Khalid Al-Balushi', phoneNumber: null },
      score: 2,
      maxScore: 15,
      pending: true,
      answers: {
        'q-mcq': 'Joule',
        'q-tf': 'true',
        'q-written': 'First pending draft answer.',
      },
      writtenGrades: null,
      submittedAt: '2026-11-02T10:00:00.000Z',
    },
    {
      id: 'att-pending-new',
      student: { id: 's-pending-many', name: 'Khalid Al-Balushi', phoneNumber: null },
      score: 2,
      maxScore: 15,
      pending: true,
      answers: {
        'q-mcq': 'Newton',
        'q-tf': 'true',
        'q-written': 'Second pending written answer explaining F=ma.',
      },
      writtenGrades: null,
      submittedAt: '2026-11-03T10:00:00.000Z',
    },
  ],
};

describe('Gradebook quiz status marks & QuizSubmissionsDialog', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    });
  });

  it('renders check mark for graded, amber mark for pending with count tooltip, plain dash for no attempt, and column pending count', async () => {
    vi.spyOn(apiModule, 'api').mockResolvedValue(mockGradebook);

    renderWithProviders(<GradebookTab groupId="group-1" />);

    expect(await screen.findByText('Salim Al-Harthi')).toBeTruthy();

    // Column header shows subtle amber indicator with count 2 for quiz-1 (two students pending)
    const pendingHeader = screen.getByLabelText(/2 طالب\/طلاب لديهم محاولات بانتظار التصحيح|2 student\(s\) with attempts pending grading/);
    expect(pendingHeader.textContent?.trim()).toBe('2');

    // Graded cell button tooltip & emerald check icon
    const gradedBtn = screen.getByRole('button', {
      name: /مصحّح بالكامل|Fully graded/,
    });
    expect(gradedBtn.textContent).toContain('14');
    expect(gradedBtn.textContent).toContain('/15');
    expect(gradedBtn.querySelector('.text-emerald-600')).toBeTruthy();

    // Single pending attempt cell
    const singlePendingBtn = screen.getByRole('button', {
      name: /^5\/15 — (بانتظار التصحيح اليدوي للأسئلة المقالية|Pending manual grading for written questions)$/,
    });
    expect(singlePendingBtn.textContent).toContain('5');
    expect(singlePendingBtn.querySelector('.text-amber-600')).toBeTruthy();

    // Multiple pending attempts cell (pendingCount = 2)
    const multiPendingBtn = screen.getByRole('button', {
      name: /2 محاولات غير مصحّحة|2 ungraded attempts/,
    });
    expect(multiPendingBtn.textContent).toContain('11');
    expect(multiPendingBtn.querySelector('.text-amber-600')).toBeTruthy();

    // No-attempt student row has plain dash with NO quiz buttons
    const noAttemptRow = screen.getByText('Noura Al-Kindi').closest('tr')!;
    expect(within(noAttemptRow).queryAllByRole('button')).toHaveLength(0);
    expect(within(noAttemptRow).getAllByText('—').length).toBeGreaterThanOrEqual(2);
  });

  it('clicking a student cell calls getQuizSubmissions with that studentId and opens scoped dialog', async () => {
    vi.spyOn(apiModule, 'api').mockResolvedValue(mockGradebook);
    const subsSpy = vi
      .spyOn(apiModule.teacherApi, 'getQuizSubmissions')
      .mockResolvedValue({
        ...mockSingleStudentMultiAttempt,
        submissions: [mockSingleStudentMultiAttempt.submissions[0]],
      });

    renderWithProviders(<GradebookTab groupId="group-1" />);

    const multiPendingBtn = await screen.findByRole('button', {
      name: /2 محاولات غير مصحّحة|2 ungraded attempts/,
    });
    fireEvent.click(multiPendingBtn);

    await waitFor(() => {
      expect(subsSpy).toHaveBeenCalledWith('group-1', 'quiz-1', 's-pending-many');
    });

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByText(/Khalid Al-Balushi/).length).toBeGreaterThanOrEqual(1);
    expect(within(dialog).queryByText('Salim Al-Harthi')).toBeNull();
  });

  it('defaults to latest pending attempt, switches attempts, renders auto-graded & written questions, validates integer grades, and saves', async () => {
    const subsSpy = vi
      .spyOn(apiModule.teacherApi, 'getQuizSubmissions')
      .mockResolvedValue(mockSingleStudentMultiAttempt);
    const apiSpy = vi.spyOn(apiModule, 'api').mockResolvedValue({ ok: true });
    const queryClient = createTestClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    renderWithProviders(
      <QuizSubmissionsDialog
        groupId="group-1"
        quizId="quiz-1"
        title="Forces Quiz"
        studentId="s-pending-many"
        studentName="Khalid Al-Balushi"
        onClose={() => {}}
      />,
      queryClient,
    );

    expect(subsSpy).toHaveBeenCalledWith('group-1', 'quiz-1', 's-pending-many');

    // Wait for dialog content
    expect(await screen.findByText('What is the SI unit of force?')).toBeTruthy();

    // Defaults to the latest pending attempt (att-pending-new)
    expect(screen.getByText('Second pending written answer explaining F=ma.')).toBeTruthy();
    const attemptButtons = screen.getAllByRole('button', { name: /المحاولة|Attempt/ });
    expect(attemptButtons).toHaveLength(3);
    expect(attemptButtons[2].getAttribute('aria-pressed')).toBe('true');

    // Auto-graded MCQ shows image, correct state, and explanation
    expect(screen.getByRole('img', { name: 'What is the SI unit of force?' }).getAttribute('src')).toBe(
      'https://example.com/force.png',
    );
    expect(screen.getByText('Force is measured in Newtons (kg⋅m/s²).')).toBeTruthy();
    expect(screen.getByText(/إجابة صحيحة|Correct/)).toBeTruthy();

    // Auto-graded TRUE_FALSE (wrong: answered 'true', correct is 'false') localizes labels and reveals correct answer + explanation
    expect(screen.getByText(/إجابة خاطئة|Incorrect/)).toBeTruthy();
    expect(screen.getByText(/^(صح|True)$/)).toBeTruthy();
    expect(screen.getByText(/^(خطأ|False)$/)).toBeTruthy();
    expect(screen.getByText('Velocity includes direction, so it is a vector.')).toBeTruthy();

    // Written model answer is visible
    expect(screen.getByText('Force equals mass times acceleration (F = ma).')).toBeTruthy();

    // Inline integer validation: decimal, negative, and out-of-range values disable Save Grades
    const gradeInput = screen.getByLabelText(/الدرجة \(0 - 10\)|Points \(0 - 10\)/);
    const saveBtn = screen.getByRole('button', { name: /حفظ الدرجات|Save grades/ });
    expect(saveBtn.hasAttribute('disabled')).toBe(true);

    fireEvent.change(gradeInput, { target: { value: '7.5' } });
    expect(screen.getByRole('alert').textContent).toMatch(/0.*10/);
    expect(saveBtn.hasAttribute('disabled')).toBe(true);

    fireEvent.change(gradeInput, { target: { value: '12' } });
    expect(screen.getByRole('alert').textContent).toMatch(/0.*10/);
    expect(saveBtn.hasAttribute('disabled')).toBe(true);

    fireEvent.change(gradeInput, { target: { value: '-1' } });
    expect(screen.getByRole('alert').textContent).toMatch(/0.*10/);
    expect(saveBtn.hasAttribute('disabled')).toBe(true);

    // Valid integer enables Save Grades and submits PUT
    fireEvent.change(gradeInput, { target: { value: '8' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(saveBtn.hasAttribute('disabled')).toBe(false);

    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(apiSpy).toHaveBeenCalledWith('/api/teacher/quiz-attempts/att-pending-new/grade', {
        method: 'PUT',
        body: { grades: { 'q-written': 8 } },
      });
    });

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['quiz-submissions', 'group-1', 'quiz-1'] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['gradebook', 'group-1'] });
    });

    // Selected attempt stays on attempt 3 after save/refetch
    expect(attemptButtons[2].getAttribute('aria-pressed')).toBe('true');

    // Switch to Attempt 1 (graded)
    fireEvent.click(attemptButtons[0]);
    expect(attemptButtons[0].getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('F equals m times a.')).toBeTruthy();
    expect((screen.getByLabelText(/الدرجة \(0 - 10\)|Points \(0 - 10\)/) as HTMLInputElement).value).toBe('6');
  });

  it('supports non-studentId group-wide review mode', async () => {
    const subsSpy = vi.spyOn(apiModule.teacherApi, 'getQuizSubmissions').mockResolvedValue({
      ...mockSingleStudentMultiAttempt,
      submissions: [
        mockSingleStudentMultiAttempt.submissions[0],
        {
          ...mockSingleStudentMultiAttempt.submissions[2],
          id: 'att-other',
          student: { id: 's-other', name: 'Amina Al-Zadjali', phoneNumber: null },
        },
      ],
    });

    renderWithProviders(
      <QuizSubmissionsDialog
        groupId="group-1"
        quizId="quiz-1"
        title="Forces Quiz"
        onClose={() => {}}
      />,
    );

    await waitFor(() => {
      expect(subsSpy).toHaveBeenCalledWith('group-1', 'quiz-1', undefined);
    });

    expect(await screen.findByText('Khalid Al-Balushi')).toBeTruthy();
    expect(screen.getByText('Amina Al-Zadjali')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /حفظ الدرجات|Save grades/ })).toHaveLength(2);
  });
});
