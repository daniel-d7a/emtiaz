import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { LanguageProvider } from '../../../lib/i18n';
import * as apiModule from '../../../lib/api';
import type {
  LiveSessionDto,
  TeacherEntitlementsResponse,
  TeacherPacing,
} from '../../../../../shared/api';

vi.mock('../HomeworkGrading', () => ({
  HomeworkPacingSection: () => null,
  HomeworkSubmissionsDialog: () => null,
}));

import { PacingTab } from './PacingTab';

afterEach(cleanup);

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <LanguageProvider>{ui}</LanguageProvider>
    </QueryClientProvider>,
  );
}

const mockPacing: TeacherPacing = {
  group: {
    id: 'g-1',
    courseId: 'c-1',
    name: 'مجموعة الفيزياء أ',
    joinCode: 'PHY123',
    days: 'الأحد, الثلاثاء',
    time: '18:00',
    whatsappMessage: null,
    requiresEntryCode: false,
    unlockAllByDefault: false,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  modules: [
    { id: 'm-1', title: 'الوحدة الأولى', displayOrder: 1 },
    { id: 'm-2', title: 'الوحدة الثانية', displayOrder: 2 },
  ],
  lessons: [
    {
      id: 'l-1',
      moduleId: 'm-1',
      moduleTitle: 'الوحدة الأولى',
      groupId: null,
      title: 'مقدمة في الحركة',
      content: null,
      displayOrder: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      unlocked: true,
      overridden: false,
      hidden: false,
    },
    {
      id: 'l-2',
      moduleId: 'm-2',
      moduleTitle: 'الوحدة الثانية',
      groupId: 'g-1',
      title: 'مراجعة إضافية',
      content: 'ملخص',
      displayOrder: 2,
      createdAt: '2026-01-01T00:00:00.000Z',
      unlocked: true,
      overridden: false,
      hidden: false,
    },
  ],
  quizzes: [],
};

const mockEntitlements: TeacherEntitlementsResponse = {
  country: 'OM',
  currency: 'OMR',
  supportWhatsapp: '+96890000000',
  isLockedOut: false,
  activePlan: {
    slug: 'pro',
    nameAr: 'المتقدمة',
    nameEn: 'Pro',
    tierRank: 2,
    maxStudents: 100,
    maxStorageBytes: null,
    maxGroups: 10,
    googleMeetEnabled: true,
    maxMonthlyLiveSessions: 10,
    startsAt: null,
    endsAt: null,
    source: 'SUBSCRIPTION',
    status: 'ACTIVE',
  },
  usage: {
    activeStudentCount: 4,
    usedStorageBytes: 0,
    activeGroupCount: 1,
    monthlyGoogleMeetSessionsCount: 1,
  },
  upgradeOptions: [],
  customPlanPrompt: null,
  savedGifts: [],
  referral: {
    referralCode: 'REF',
    usedCount: 0,
    maxReferrals: 5,
    referrals: [],
  },
};

describe('PacingTab extra lessons & inline live scheduling', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    });
  });

  it('shows inline schedule button for unscheduled lesson and status button for scheduled lesson', async () => {
    const futureStart = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const futureEnd = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
    const linkedSession: LiveSessionDto = {
      id: 'ls-1',
      groupId: 'g-1',
      teacherId: 't-1',
      lessonId: 'l-2',
      lessonTitle: 'مراجعة إضافية',
      title: 'حصة مراجعة إضافية',
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      source: 'google_calendar',
      cohostStatus: 'ASSIGNED',
      recordingSyncStatus: 'PENDING',
      recordingSyncAttempts: 0,
      recordingSyncNextAt: null,
      recordingLastError: null,
      recordingSyncedAt: null,
      startsAt: futureStart,
      endsAt: futureEnd,
      teacherTimezone: 'Asia/Muscat',
      autoMarkAttendance: true,
      joinCount: 0,
      createdAt: futureStart,
      updatedAt: futureStart,
    };

    vi.spyOn(apiModule, 'api').mockResolvedValue(mockPacing);
    vi.spyOn(apiModule.liveSessionsApi, 'listGroupSessions').mockResolvedValue([linkedSession]);
    vi.spyOn(apiModule.teacherApi, 'getEntitlements').mockResolvedValue(mockEntitlements);

    renderWithProviders(<PacingTab groupId="g-1" />);

    expect(await screen.findByTestId('schedule-lesson-session-l-1')).toBeTruthy();
    expect(screen.getByTestId('lesson-session-status-l-2')).toBeTruthy();

    // Clicking scheduled lesson indicator opens Edit Live Session dialog
    fireEvent.click(screen.getByTestId('lesson-session-status-l-2'));
    await waitFor(() => {
      const openDialog = document.querySelector('dialog[open]') as HTMLElement | null;
      expect(openDialog).toBeTruthy();
      expect(within(openDialog!).getByText('تعديل الحصة المباشرة')).toBeTruthy();
    });
  });

  it('creates extra lesson + Google Meet session atomically via createSession when inline toggle is enabled', async () => {
    const slotStart = '2026-12-31T14:00:00.000Z';
    const slotEnd = '2026-12-31T15:00:00.000Z';

    vi.spyOn(apiModule, 'api').mockResolvedValue(mockPacing);
    vi.spyOn(apiModule.liveSessionsApi, 'listGroupSessions').mockResolvedValue([]);
    vi.spyOn(apiModule.teacherApi, 'getEntitlements').mockResolvedValue(mockEntitlements);
    vi.spyOn(apiModule.liveSessionsApi, 'getNextSlot').mockResolvedValue({
      startsAt: slotStart,
      endsAt: slotEnd,
      teacherTimezone: 'Asia/Muscat',
      matchedSchedule: true,
    });
    const createGroupLessonSpy = vi.spyOn(apiModule.teacherApi, 'createGroupLesson');
    const createSessionSpy = vi.spyOn(apiModule.liveSessionsApi, 'createSession').mockResolvedValue({
      id: 'ls-new',
      groupId: 'g-1',
      teacherId: 't-1',
      lessonId: 'l-new',
      lessonTitle: 'حصة تقوية',
      title: 'حصة تقوية',
      meetingUrl: 'https://meet.google.com/new-meet-111',
      source: 'google_calendar',
      cohostStatus: 'ASSIGNED',
      recordingSyncStatus: 'PENDING',
      recordingSyncAttempts: 0,
      recordingSyncNextAt: null,
      recordingLastError: null,
      recordingSyncedAt: null,
      startsAt: slotStart,
      endsAt: slotEnd,
      teacherTimezone: 'Asia/Muscat',
      autoMarkAttendance: true,
      joinCount: 0,
      createdAt: slotStart,
      updatedAt: slotStart,
    });

    renderWithProviders(<PacingTab groupId="g-1" />);

    fireEvent.click(await screen.findByTestId('add-extra-lesson-btn'));
    const openDialog = await waitFor(() => {
      const el = document.querySelector('dialog[open]') as HTMLElement | null;
      expect(el).toBeTruthy();
      return el!;
    });
    const titleInput = within(openDialog).getByLabelText(/عنوان الدرس/);
    fireEvent.change(titleInput, { target: { value: 'حصة تقوية' } });

    // Enable inline live session scheduling toggle
    fireEvent.click(within(openDialog).getByTestId('toggle-schedule-live-for-lesson'));
    await waitFor(() => {
      expect(within(openDialog).getByTestId('mode-auto-google-meet').getAttribute('aria-checked')).toBe('true');
    });

    fireEvent.click(within(openDialog).getByRole('button', { name: 'حفظ' }));

    await waitFor(() => {
      expect(createSessionSpy).toHaveBeenCalledTimes(1);
    });
    // Must NOT call createGroupLesson separately (prevents orphan lesson on Meet failure)
    expect(createGroupLessonSpy).not.toHaveBeenCalled();
    expect(createSessionSpy.mock.calls[0][1]).toMatchObject({
      title: 'حصة تقوية',
      createLessonTitle: 'حصة تقوية',
      moduleId: 'm-2',
      createGoogleMeet: true,
      startsAt: slotStart,
      endsAt: slotEnd,
    });
  });

  it('supports editing and moving an extra lesson to another module', async () => {
    vi.spyOn(apiModule, 'api').mockResolvedValue(mockPacing);
    vi.spyOn(apiModule.liveSessionsApi, 'listGroupSessions').mockResolvedValue([]);
    vi.spyOn(apiModule.teacherApi, 'getEntitlements').mockResolvedValue(mockEntitlements);
    const updateSpy = vi.spyOn(apiModule.teacherApi, 'updateGroupLesson').mockResolvedValue({
      ...mockPacing.lessons[1],
      moduleId: 'm-1',
    });

    renderWithProviders(<PacingTab groupId="g-1" />);

    fireEvent.click(await screen.findByRole('button', { name: /تعديل أو نقل الدرس/ }));
    const openDialog = await waitFor(() => {
      const el = document.querySelector('dialog[open]') as HTMLElement | null;
      expect(el).toBeTruthy();
      return el!;
    });
    const moduleSelect = within(openDialog).getByLabelText(/الوحدة/) as HTMLSelectElement;
    fireEvent.change(moduleSelect, { target: { value: 'm-1' } });
    fireEvent.click(within(openDialog).getByRole('button', { name: 'حفظ' }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('g-1', 'l-2', expect.objectContaining({ moduleId: 'm-1' }));
    });
  });

  it('submits create and edit forms via form submit and warns if saving extra-lesson notes fails after creating live session', async () => {
    const slotStart = '2026-12-31T14:00:00.000Z';
    const slotEnd = '2026-12-31T15:00:00.000Z';

    vi.spyOn(apiModule, 'api').mockResolvedValue(mockPacing);
    vi.spyOn(apiModule.liveSessionsApi, 'listGroupSessions').mockResolvedValue([]);
    vi.spyOn(apiModule.teacherApi, 'getEntitlements').mockResolvedValue(mockEntitlements);
    vi.spyOn(apiModule.liveSessionsApi, 'getNextSlot').mockResolvedValue({
      startsAt: slotStart,
      endsAt: slotEnd,
      teacherTimezone: 'Asia/Muscat',
      matchedSchedule: true,
    });
    vi.spyOn(apiModule.liveSessionsApi, 'createSession').mockResolvedValue({
      id: 'ls-notes-fail',
      groupId: 'g-1',
      teacherId: 't-1',
      lessonId: 'l-new',
      lessonTitle: 'حصة بملاحظات',
      title: 'حصة بملاحظات',
      meetingUrl: 'https://meet.google.com/new-meet-222',
      source: 'google_calendar',
      cohostStatus: 'ASSIGNED',
      recordingSyncStatus: 'PENDING',
      recordingSyncAttempts: 0,
      recordingSyncNextAt: null,
      recordingLastError: null,
      recordingSyncedAt: null,
      startsAt: slotStart,
      endsAt: slotEnd,
      teacherTimezone: 'Asia/Muscat',
      autoMarkAttendance: true,
      joinCount: 0,
      createdAt: slotStart,
      updatedAt: slotStart,
    });
    vi.spyOn(apiModule.teacherApi, 'updateGroupLesson').mockRejectedValue(
      new Error('Notes failed'),
    );
    const warnSpy = vi.spyOn(toast, 'warning').mockImplementation(() => '');
    const successSpy = vi.spyOn(toast, 'success').mockImplementation(() => '');

    renderWithProviders(<PacingTab groupId="g-1" />);

    fireEvent.click(await screen.findByTestId('add-extra-lesson-btn'));
    const openDialog = await waitFor(() => {
      const el = document.querySelector('dialog[open]') as HTMLElement | null;
      expect(el).toBeTruthy();
      return el!;
    });

    fireEvent.change(within(openDialog).getByLabelText(/عنوان الدرس/), {
      target: { value: 'حصة بملاحظات' },
    });
    const notesBox = openDialog.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(notesBox, { target: { value: 'ملاحظات مهمة' } });
    fireEvent.click(within(openDialog).getByTestId('toggle-schedule-live-for-lesson'));
    await waitFor(() => {
      expect(within(openDialog).getByTestId('mode-auto-google-meet').getAttribute('aria-checked')).toBe('true');
    });

    const form = openDialog.querySelector('form') as HTMLFormElement;
    expect(form).toBeTruthy();
    fireEvent.submit(form);

    await waitFor(() => {
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });
    expect(successSpy).not.toHaveBeenCalled();
  });

  it('shows extra-lesson materials button only on group-only lessons and opens LessonMaterials dialog', async () => {
    vi.spyOn(apiModule, 'api').mockResolvedValue(mockPacing);
    vi.spyOn(apiModule.liveSessionsApi, 'listGroupSessions').mockResolvedValue([]);
    vi.spyOn(apiModule.teacherApi, 'getEntitlements').mockResolvedValue(mockEntitlements);

    renderWithProviders(<PacingTab groupId="g-1" />);

    const extraMaterialsBtn = await screen.findByTestId('extra-lesson-materials-l-2');
    expect(extraMaterialsBtn).toBeTruthy();
    // Standard curriculum lesson must not render extra-lesson materials button
    expect(screen.queryByTestId('extra-lesson-materials-l-1')).toBeNull();

    fireEvent.click(extraMaterialsBtn);

    const dialog = await waitFor(() => {
      const el = document.querySelector('dialog[open]') as HTMLElement | null;
      expect(el).toBeTruthy();
      return el!;
    });
    expect(within(dialog).getByText(/مراجعة إضافية/)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: /إضافة مادة|Add material/ })).toBeTruthy();
  });
});
