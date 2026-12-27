import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LanguageProvider } from '../../lib/i18n';
import * as apiModule from '../../lib/api';
import { parentApi } from '../../lib/api';
import ParentChildren from './Children';
import ParentChildDetail from './ChildDetail';
import ParentChildCourseDetail from './ChildCourseDetail';
import type {
  ParentChild,
  ParentChildHomeworkDto,
  ParentChildPeriodReport,
  StudentGrades,
} from '../../../../shared/api';

const mockNavigate = vi.fn();
let mockParams: Record<string, string> = {};
let mockSearch: Record<string, unknown> = {};

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    params,
    ...rest
  }: {
    children: React.ReactNode;
    to: string;
    params?: Record<string, string>;
    [key: string]: unknown;
  }) => {
    let href = to;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        href = href.replace(`$${k}`, v);
      }
    }
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  },
  useNavigate: () => mockNavigate,
  useParams: () => mockParams,
  useSearch: () => mockSearch,
}));

function ensureDialogPolyfill() {
  if (typeof HTMLDialogElement === 'undefined') return;
  if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.open = true;
    };
  }
  if (typeof HTMLDialogElement.prototype.close !== 'function') {
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  }
}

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

const sampleChild: ParentChild = {
  id: 'child-1',
  name: 'أحمد السالمي',
  email: 'ahmed@example.com',
  phoneNumber: '+96891234567',
  gradeId: 'grade-10',
  image: null,
  avatarUrl: 'https://cdn.example.com/ahmed.jpg',
  groups: [
    {
      group: {
        id: 'grp-older',
        courseId: 'course-1',
        name: 'مجموعة أ',
        joinCode: 'AAA111',
        days: null,
        time: null,
        whatsappMessage: null,
        requiresEntryCode: false,
        unlockAllByDefault: false,
        isActive: true,
        createdAt: '2026-09-01T10:00:00Z',
      },
      course: {
        id: 'course-1',
        title: 'الفيزياء - الصف العاشر',
        description: null,
        courseType: 'ACADEMIC',
        teacherId: 't-1',
        gradeId: 'grade-10',
        semester: null,
        categoryId: null,
        image: null,
        previewUrl: null,
        isPublished: true,
        createdAt: '2026-08-01T10:00:00Z',
      },
      joinedAt: '2026-09-10T10:00:00Z',
      teacher: {
        name: 'أ. خالد المعمري',
        subject: 'الفيزياء',
        theme: null,
        bannerUrl: null,
      },
      progress: 60,
      completedLessons: 6,
      totalLessons: 10,
      attendance: { present: 8, total: 10, percent: 80 },
      averageGrade: 88,
    },
    {
      group: {
        id: 'grp-newer',
        courseId: 'course-2',
        name: 'مجموعة ب',
        joinCode: 'BBB222',
        days: null,
        time: null,
        whatsappMessage: null,
        requiresEntryCode: false,
        unlockAllByDefault: false,
        isActive: true,
        createdAt: '2026-10-01T10:00:00Z',
      },
      course: {
        id: 'course-2',
        title: 'الرياضيات المتقدمة',
        description: null,
        courseType: 'ACADEMIC',
        teacherId: 't-2',
        gradeId: 'grade-10',
        semester: null,
        categoryId: null,
        image: null,
        previewUrl: null,
        isPublished: true,
        createdAt: '2026-09-01T10:00:00Z',
      },
      joinedAt: '2026-11-15T10:00:00Z',
      teacher: {
        name: 'أ. مريم الحارثي',
        subject: 'الرياضيات',
        theme: null,
        bannerUrl: null,
      },
      progress: 90,
      completedLessons: 9,
      totalLessons: 10,
      attendance: { present: 10, total: 10, percent: 100 },
      averageGrade: 95,
    },
  ],
  reports: [
    {
      id: 'rep-1',
      message: 'أداء ممتاز خلال الشهر الماضي',
      createdAt: '2026-11-01T08:00:00Z',
    },
  ],
};

const syntheticChild: ParentChild = {
  ...sampleChild,
  id: 'child-2',
  name: 'سارة البلوشي',
  email: '96899998888@phone.emtyazapp.com',
  phoneNumber: '+96899998888',
  avatarUrl: null,
  groups: [],
  reports: [],
};

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.restoreAllMocks();
  ensureDialogPolyfill();
  localStorage.setItem('lang', 'ar');
  mockNavigate.mockReset();
  mockParams = {};
  mockSearch = {};
});

describe('Parent Portal — Children Overview (/parent/children)', () => {
  it('shows welcoming empty state and opens Connect a Child modal', async () => {
    vi.spyOn(apiModule, 'api').mockImplementation(async (path) => {
      if (path === '/api/parent/students') return [];
      if (path === '/api/me') return { user: { id: 'p-1', onboardingCompletedAt: '2026-10-01' } };
      return {};
    });

    renderWithProviders(<ParentChildren />);

    expect(await screen.findByText('لم تقم بربط أي ابن أو ابنة بعد')).toBeTruthy();

    // Open modal from empty state action button
    const buttons = screen.getAllByRole('button', { name: /ربط ابن\/ابنة/ });
    expect(buttons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(buttons[1]);

    expect(await screen.findByLabelText('رمز متابعة الطالب')).toBeTruthy();
  });

  it('renders child summary cards with photo, email, phone, and View Data button without inline courses', async () => {
    vi.spyOn(apiModule, 'api').mockImplementation(async (path) => {
      if (path === '/api/parent/students') return [sampleChild, syntheticChild];
      if (path === '/api/me') return { user: { id: 'p-1', onboardingCompletedAt: '2026-10-01' } };
      return {};
    });

    renderWithProviders(<ParentChildren />);

    expect(await screen.findByText('أحمد السالمي')).toBeTruthy();
    expect(screen.getByText('سارة البلوشي')).toBeTruthy();

    // Photo rendered for child with avatarUrl
    const img = screen.getByRole('img', { name: 'أحمد السالمي' }) as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('https://cdn.example.com/ahmed.jpg');

    // Real email shown, synthetic email hidden
    expect(screen.getByText('ahmed@example.com')).toBeTruthy();
    expect(screen.queryByText('96899998888@phone.emtyazapp.com')).toBeNull();

    // Phone numbers shown
    expect(screen.getByText('+96891234567')).toBeTruthy();
    expect(screen.getByText('+96899998888')).toBeTruthy();

    // Primary View Data links point to /parent/children/$studentId
    const viewLinks = screen.getAllByRole('link', { name: 'عرض البيانات' });
    expect(viewLinks).toHaveLength(2);
    expect(viewLinks[0].getAttribute('href')).toBe('/parent/children/child-1');
    expect(viewLinks[1].getAttribute('href')).toBe('/parent/children/child-2');

    // Courses/grades/reports are NOT rendered inline
    expect(screen.queryByText('الفيزياء - الصف العاشر')).toBeNull();
    expect(screen.queryByText('أداء ممتاز خلال الشهر الماضي')).toBeNull();
  });

  it('submits monitoring code inside Connect a Child modal and closes on success', async () => {
    const apiSpy = vi.spyOn(apiModule, 'api').mockImplementation(async (path) => {
      if (path === '/api/parent/students') return [];
      if (path === '/api/me') return { user: { id: 'p-1', onboardingCompletedAt: '2026-10-01' } };
      if (path === '/api/parent/link') return { ok: true };
      return {};
    });

    renderWithProviders(<ParentChildren />);
    expect(await screen.findByText('لم تقم بربط أي ابن أو ابنة بعد')).toBeTruthy();

    // Click header button
    fireEvent.click(screen.getAllByRole('button', { name: /ربط ابن\/ابنة/ })[0]);

    const input = await screen.findByLabelText('رمز متابعة الطالب');
    fireEvent.change(input, { target: { value: 'abcd2345' } });
    fireEvent.click(screen.getByRole('button', { name: /ربط الطالب/ }));

    await waitFor(() => {
      expect(apiSpy).toHaveBeenCalledWith('/api/parent/link', {
        body: { monitoringCode: 'ABCD2345' },
      });
    });
  });
});

describe('Parent Portal — Child Detail (/parent/children/$studentId)', () => {
  it('renders Courses tab sorted by newest enrollment date first', async () => {
    mockParams = { studentId: 'child-1' };
    mockSearch = { tab: 'courses' };
    vi.spyOn(apiModule, 'api').mockResolvedValue([sampleChild]);

    renderWithProviders(<ParentChildDetail />);

    expect(await screen.findByText('الرياضيات المتقدمة')).toBeTruthy();
    expect(screen.getByText('الفيزياء - الصف العاشر')).toBeTruthy();

    const newerCard = screen.getByTestId('child-course-card-grp-newer');
    const olderCard = screen.getByTestId('child-course-card-grp-older');
    // newerCard should appear before olderCard in DOM order
    expect(
      Boolean(newerCard.compareDocumentPosition(olderCard) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    expect(newerCard.getAttribute('href')).toBe('/parent/children/child-1/groups/grp-newer');
    expect(screen.getByText('95%')).toBeTruthy();
    expect(screen.getByText('100%')).toBeTruthy();
    expect(screen.getByText('80%')).toBeTruthy();
    expect(screen.getByText('88%')).toBeTruthy();
  });

  it('toggles Weekly / Monthly in Reports tab and displays attendance, grades, and homework data', async () => {
    mockParams = { studentId: 'child-1' };
    mockSearch = { tab: 'reports' };
    vi.spyOn(apiModule, 'api').mockResolvedValue([sampleChild]);

    const weeklyReport: ParentChildPeriodReport = {
      studentId: 'child-1',
      period: 'week',
      startDate: '2026-12-20',
      endDate: '2026-12-26',
      attendance: {
        present: 3,
        absent: 1,
        total: 4,
        percent: 75,
        items: [
          {
            lessonId: 'l-1',
            lessonTitle: 'قوانين نيوتن',
            courseTitle: 'الفيزياء - الصف العاشر',
            groupName: 'مجموعة أ',
            isPresent: true,
            markedAt: '2026-12-21T10:00:00Z',
          },
        ],
      },
      grades: {
        averagePercent: 90,
        quizCount: 1,
        items: [
          {
            quizId: 'q-1',
            title: 'اختبار الحركة',
            courseTitle: 'الفيزياء - الصف العاشر',
            groupName: 'مجموعة أ',
            score: 9,
            maxScore: 10,
            pending: false,
            submittedAt: '2026-12-22T10:00:00Z',
          },
        ],
      },
      homework: {
        submitted: 1,
        graded: 1,
        late: 0,
        pending: 0,
        items: [
          {
            homeworkId: 'hw-1',
            title: 'واجب السرعة',
            courseTitle: 'الفيزياء - الصف العاشر',
            groupName: 'مجموعة أ',
            status: 'GRADED',
            score: 10,
            maxScore: 10,
            isLate: false,
            teacherFeedback: 'أحسنت يا أحمد',
            submittedAt: '2026-12-23T10:00:00Z',
          },
        ],
      },
    };

    const monthlyReport: ParentChildPeriodReport = {
      ...weeklyReport,
      period: 'month',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      attendance: { present: 0, absent: 0, total: 0, percent: 0, items: [] },
      grades: { averagePercent: null, quizCount: 0, items: [] },
      homework: { submitted: 0, graded: 0, late: 0, pending: 0, items: [] },
    };

    const reportSpy = vi
      .spyOn(parentApi, 'getChildReport')
      .mockImplementation(async (_id, params) =>
        params?.period === 'month' ? monthlyReport : weeklyReport,
      );

    renderWithProviders(<ParentChildDetail />);

    expect(await screen.findByText('قوانين نيوتن')).toBeTruthy();
    expect(screen.getByText('اختبار الحركة')).toBeTruthy();
    expect(screen.getByText('واجب السرعة')).toBeTruthy();
    expect(screen.getByText('أحسنت يا أحمد')).toBeTruthy();
    expect(screen.getByText('75%')).toBeTruthy();
    expect(screen.getByText('90%')).toBeTruthy();
    // Legacy report also shown
    expect(screen.getByText('أداء ممتاز خلال الشهر الماضي')).toBeTruthy();

    // Switch to monthly
    fireEvent.click(screen.getByRole('button', { name: 'شهري' }));
    await waitFor(() => {
      expect(reportSpy).toHaveBeenCalledWith(
        'child-1',
        expect.objectContaining({ period: 'month' }),
      );
    });
    expect(await screen.findByText('لا توجد بيانات مسجّلة خلال هذه الفترة.')).toBeTruthy();
  });
});

describe('Parent Portal — Child Course Detail (/parent/children/$studentId/groups/$groupId)', () => {
  const mockGrades: StudentGrades = {
    quizzes: [
      {
        quizId: 'q-1',
        title: 'اختبار الفصل الأول',
        unitTitle: 'الوحدة 1',
        lessonTitle: 'الدرس 1',
        score: 18,
        maxScore: 20,
        pending: false,
      },
      {
        quizId: 'q-2',
        title: 'اختبار مقالي',
        unitTitle: 'الوحدة 2',
        lessonTitle: 'الدرس 3',
        score: 0,
        maxScore: 10,
        pending: true,
      },
    ],
    manual: [
      {
        columnId: 'm-1',
        title: 'المشاركة الصفية',
        maxScore: 5,
        score: 5,
        note: 'تفاعل ممتاز في الحصة',
      },
    ],
    homework: [
      {
        homeworkId: 'hw-1',
        title: 'واجب المعادلات',
        maxScore: 10,
        dueDate: '2026-12-20T10:00:00Z',
        score: 9,
        status: 'GRADED',
        isLate: false,
        teacherFeedback: 'حل مرتب وصحيح',
      },
      {
        homeworkId: 'hw-2',
        title: 'واجب الرسم البياني',
        maxScore: 10,
        dueDate: null,
        score: null,
        status: 'NOT_SUBMITTED',
        isLate: false,
        teacherFeedback: null,
      },
    ],
  };

  const mockParentHomework: ParentChildHomeworkDto[] = [];

  it('shows Homework tab with item name, grade/status, and teacher notes', async () => {
    mockParams = { studentId: 'child-1', groupId: 'grp-older' };
    mockSearch = { tab: 'homework' };

    vi.spyOn(apiModule, 'api').mockImplementation(async (path) => {
      if (path === '/api/parent/students') return [sampleChild];
      if (path === '/api/parent/students/child-1/groups/grp-older/grades') return mockGrades;
      return {};
    });
    vi.spyOn(parentApi, 'getChildHomework').mockResolvedValue(mockParentHomework);

    renderWithProviders(<ParentChildCourseDetail />);

    expect(await screen.findByText('واجب المعادلات')).toBeTruthy();
    expect(screen.getByText('9/10')).toBeTruthy();
    expect(screen.getByText('حل مرتب وصحيح')).toBeTruthy();

    expect(screen.getByText('واجب الرسم البياني')).toBeTruthy();
    expect(screen.getByText('لم يسلّم')).toBeTruthy();
  });

  it('shows Exams tab with quiz and manual grade items, scores, and teacher notes', async () => {
    mockParams = { studentId: 'child-1', groupId: 'grp-older' };
    mockSearch = { tab: 'exams' };

    vi.spyOn(apiModule, 'api').mockImplementation(async (path) => {
      if (path === '/api/parent/students') return [sampleChild];
      if (path === '/api/parent/students/child-1/groups/grp-older/grades') return mockGrades;
      return {};
    });
    vi.spyOn(parentApi, 'getChildHomework').mockResolvedValue(mockParentHomework);

    renderWithProviders(<ParentChildCourseDetail />);

    expect(await screen.findByText('اختبار الفصل الأول')).toBeTruthy();
    expect(screen.getByText('18/20')).toBeTruthy();

    expect(screen.getByText('اختبار مقالي')).toBeTruthy();
    expect(screen.getByText('بانتظار التصحيح')).toBeTruthy();

    expect(screen.getByText('المشاركة الصفية')).toBeTruthy();
    expect(screen.getByText('5/5')).toBeTruthy();
    expect(screen.getByText('تفاعل ممتاز في الحصة')).toBeTruthy();
  });

  it('falls back to parentApi.getChildHomework filtered by group name when grades.homework is empty', async () => {
    mockParams = { studentId: 'child-1', groupId: 'grp-older' };
    mockSearch = { tab: 'homework' };

    vi.spyOn(apiModule, 'api').mockImplementation(async (path) => {
      if (path === '/api/parent/students') return [sampleChild];
      if (path === '/api/parent/students/child-1/groups/grp-older/grades') {
        return { quizzes: [], manual: [] };
      }
      return {};
    });
    vi.spyOn(parentApi, 'getChildHomework').mockResolvedValue([
      {
        id: 'hw-match',
        title: 'واجب الفيزياء الأول',
        instructions: null,
        maxScore: 15,
        groupName: 'مجموعة أ',
        dueDate: null,
        isUrgent: false,
        submission: {
          status: 'GRADED',
          score: 14,
          teacherFeedback: 'ممتاز',
          submittedAt: '2026-11-05T12:00:00Z',
          isLate: false,
        },
      },
      {
        id: 'hw-other',
        title: 'واجب مجموعة أخرى',
        instructions: null,
        maxScore: 10,
        groupName: 'مجموعة ب',
        dueDate: null,
        isUrgent: false,
        submission: null,
      },
    ]);

    renderWithProviders(<ParentChildCourseDetail />);

    expect(await screen.findByText('واجب الفيزياء الأول')).toBeTruthy();
    expect(screen.getByText('14/15')).toBeTruthy();
    expect(screen.getByText('ممتاز')).toBeTruthy();
    expect(screen.queryByText('واجب مجموعة أخرى')).toBeNull();
  });
});
