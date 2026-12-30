import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LanguageProvider } from '../../lib/i18n';
import * as apiModule from '../../lib/api';
import {
  StudentLiveSessionsCard,
  TeacherLiveSessionsTab,
  areTimezonesDifferent,
  formatDateTimeInZone,
  formatSessionCountdown,
  getLiveSessionStatus,
  getTimezoneOffsetLabel,
  isGoogleMeetUrl,
  isValidHttpsUrl,
  localInputToUtcIso,
  toDateTimeLocalInput,
} from './index';
import type {
  LiveSessionDto,
  StudentLiveSessionDto,
  TeacherEntitlementsResponse,
} from '../../../../shared/api';

function makeEntitlements(
  overrides?: Partial<{
    googleMeetEnabled: boolean;
    maxMonthlyLiveSessions: number | null;
    monthlyGoogleMeetSessionsCount: number;
  }>,
): TeacherEntitlementsResponse {
  return {
    country: 'OM',
    currency: 'OMR',
    supportWhatsapp: '+96890000000',
    isLockedOut: false,
    activePlan: {
      slug: 'pro',
      nameAr: 'الباقة المتقدمة',
      nameEn: 'Pro Plan',
      tierRank: 2,
      maxStudents: 100,
      maxStorageBytes: 5 * 1024 * 1024 * 1024,
      maxGroups: 10,
      googleMeetEnabled: overrides?.googleMeetEnabled ?? true,
      maxMonthlyLiveSessions:
        overrides?.maxMonthlyLiveSessions !== undefined
          ? overrides.maxMonthlyLiveSessions
          : 10,
      startsAt: null,
      endsAt: null,
      source: 'SUBSCRIPTION',
      status: 'ACTIVE',
    },
    usage: {
      activeStudentCount: 5,
      usedStorageBytes: 1024,
      activeGroupCount: 1,
      monthlyGoogleMeetSessionsCount: overrides?.monthlyGoogleMeetSessionsCount ?? 3,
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
}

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

describe('Live Sessions helpers (timezone & status)', () => {
  it('computes live, upcoming, and ended statuses accurately in UTC', () => {
    const startsAt = '2026-12-20T14:00:00.000Z';
    const endsAt = '2026-12-20T15:00:00.000Z';

    expect(getLiveSessionStatus(startsAt, endsAt, new Date('2026-12-20T13:30:00.000Z'))).toBe('upcoming');
    expect(getLiveSessionStatus(startsAt, endsAt, new Date('2026-12-20T14:00:00.000Z'))).toBe('live');
    expect(getLiveSessionStatus(startsAt, endsAt, new Date('2026-12-20T14:45:00.000Z'))).toBe('live');
    expect(getLiveSessionStatus(startsAt, endsAt, new Date('2026-12-20T15:00:01.000Z'))).toBe('ended');
  });

  it('formats countdown text in Arabic and English', () => {
    const startsAt = '2026-12-20T14:00:00.000Z';
    const endsAt = '2026-12-20T15:00:00.000Z';

    const upcomingAr = formatSessionCountdown(startsAt, endsAt, 'ar', new Date('2026-12-20T13:45:00.000Z'));
    expect(upcomingAr).toBe('تبدأ خلال 15 دقيقة');

    const upcomingEn = formatSessionCountdown(startsAt, endsAt, 'en', new Date('2026-12-20T12:30:00.000Z'));
    expect(upcomingEn).toBe('Starts in 1h 30m');

    const liveAr = formatSessionCountdown(startsAt, endsAt, 'ar', new Date('2026-12-20T14:40:00.000Z'));
    expect(liveAr).toBe('تنتهي خلال 20 دقيقة');

    const endedEn = formatSessionCountdown(startsAt, endsAt, 'en', new Date('2026-12-20T15:10:00.000Z'));
    expect(endedEn).toBe('Ended');
  });

  it('detects timezone differences and formats Oman vs Egypt times distinctly', () => {
    expect(areTimezonesDifferent('Africa/Cairo', 'Asia/Muscat')).toBe(true);
    expect(areTimezonesDifferent('Asia/Muscat', 'Asia/Muscat')).toBe(false);
    expect(areTimezonesDifferent(undefined, 'Asia/Muscat')).toBe(false);

    const utcIso = '2026-12-20T14:00:00.000Z';
    // In winter (Dec), Cairo is UTC+2 (16:00) and Muscat is UTC+4 (18:00)
    const cairoText = formatDateTimeInZone(utcIso, 'en', 'Africa/Cairo');
    const muscatText = formatDateTimeInZone(utcIso, 'en', 'Asia/Muscat');
    expect(cairoText).not.toBe(muscatText);
    expect(cairoText).toContain('16:00');
    expect(muscatText).toContain('18:00');
    expect(getTimezoneOffsetLabel('Asia/Muscat', 'en', new Date(utcIso))).toBe('GMT+4');
    expect(getTimezoneOffsetLabel('Africa/Cairo', 'en', new Date(utcIso))).toBe('GMT+2');
  });

  it('validates HTTPS and Google Meet URLs safely', () => {
    expect(isValidHttpsUrl('https://meet.google.com/abc-defg-hij')).toBe(true);
    expect(isValidHttpsUrl('https://zoom.us/j/123456')).toBe(true);
    expect(isValidHttpsUrl('http://meet.google.com/abc-defg-hij')).toBe(false);
    expect(isValidHttpsUrl('javascript:alert(1)')).toBe(false);
    expect(isGoogleMeetUrl('https://meet.google.com/abc-defg-hij')).toBe(true);
    expect(isGoogleMeetUrl('https://zoom.us/j/123456')).toBe(false);
  });

  it('round-trips local datetime input to UTC ISO', () => {
    const sample = new Date(2026, 11, 20, 18, 30, 0);
    const localStr = toDateTimeLocalInput(sample);
    expect(localStr).toBe('2026-12-20T18:30');
    const utcIso = localInputToUtcIso(localStr);
    expect(utcIso).toBe(sample.toISOString());
  });
});

describe('StudentLiveSessionsCard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('displays dual-timezone hint when student timezone differs from teacherTimezone and handles join flow', async () => {
    const futureStart = new Date(Date.now() + 25 * 60 * 1000).toISOString();
    const futureEnd = new Date(Date.now() + 85 * 60 * 1000).toISOString();

    const mockSessions: StudentLiveSessionDto[] = [
      {
        id: 'ls-1',
        groupId: 'g-1',
        groupName: 'مجموعة التميز',
        courseId: 'c-1',
        courseTitle: 'الفيزياء - الصف 12',
        teacherId: 't-1',
        teacherName: 'أ. سالم',
        lessonId: 'l-1',
        lessonTitle: 'قوانين نيوتن',
        title: 'مراجعة قوانين الحركة',
        meetingUrl: 'https://meet.google.com/abc-defg-hij',
        source: 'manual',
        startsAt: futureStart,
        endsAt: futureEnd,
        teacherTimezone: 'Asia/Muscat',
        autoMarkAttendance: true,
        joinedAt: null,
        createdAt: new Date().toISOString(),
      },
    ];

    vi.spyOn(apiModule.liveSessionsApi, 'listStudentSessions').mockResolvedValue(mockSessions);
    const joinSpy = vi.spyOn(apiModule.liveSessionsApi, 'joinSession').mockResolvedValue({
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      attendanceMarked: true,
    });
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => ({}) as Window);

    renderWithProviders(<StudentLiveSessionsCard studentTimezone="Africa/Cairo" />);

    expect(await screen.findByText('مراجعة قوانين الحركة')).toBeTruthy();
    const dualTzHint = screen.getByTestId('dual-timezone-hint');
    expect(dualTzHint).toBeTruthy();
    expect(dualTzHint.textContent).toContain('Asia/Muscat');

    const joinBtn = screen.getByTestId('join-live-session-ls-1');
    fireEvent.click(joinBtn);

    await waitFor(() => {
      expect(joinSpy).toHaveBeenCalledWith('ls-1');
      expect(openSpy).toHaveBeenCalledWith(
        'https://meet.google.com/abc-defg-hij',
        '_blank',
        'noopener,noreferrer',
      );
    });

    expect(await screen.findByTestId('attendance-marked-feedback')).toBeTruthy();
  });

  it('hides dual-timezone hint when student timezone matches teacherTimezone', async () => {
    const futureStart = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const futureEnd = new Date(Date.now() + 90 * 60 * 1000).toISOString();

    vi.spyOn(apiModule.liveSessionsApi, 'listStudentSessions').mockResolvedValue([
      {
        id: 'ls-2',
        groupId: 'g-1',
        groupName: 'مجموعة أ',
        courseId: 'c-1',
        courseTitle: 'الرياضيات',
        teacherId: 't-1',
        teacherName: 'أ. مريم',
        lessonId: null,
        lessonTitle: null,
        title: 'حصة الجبر',
        meetingUrl: 'https://meet.google.com/xyz-uvwx-rst',
        source: 'manual',
        startsAt: futureStart,
        endsAt: futureEnd,
        teacherTimezone: 'Asia/Muscat',
        autoMarkAttendance: true,
        joinedAt: null,
        createdAt: new Date().toISOString(),
      },
    ]);

    renderWithProviders(<StudentLiveSessionsCard groupId="g-1" studentTimezone="Asia/Muscat" />);

    expect(await screen.findByText('حصة الجبر')).toBeTruthy();
    expect(screen.queryByTestId('dual-timezone-hint')).toBeNull();
  });
});

describe('TeacherLiveSessionsTab', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    });
  });

  it('lists sessions, schedules a new Google Meet session, and views join log', async () => {
    const futureStart = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const futureEnd = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

    const existingSession: LiveSessionDto = {
      id: 'ls-t1',
      groupId: 'g-1',
      teacherId: 't-1',
      lessonId: 'l-1',
      lessonTitle: 'الدرس الأول',
      title: 'حصة مراجعة أولى',
      meetingUrl: 'https://meet.google.com/aaa-bbbb-ccc',
      source: 'manual',
      cohostStatus: 'NOT_APPLICABLE',
      recordingSyncStatus: 'NOT_APPLICABLE',
      recordingSyncAttempts: 0,
      recordingSyncNextAt: null,
      recordingLastError: null,
      recordingSyncedAt: null,
      startsAt: futureStart,
      endsAt: futureEnd,
      teacherTimezone: 'Asia/Muscat',
      autoMarkAttendance: true,
      joinCount: 2,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    vi.spyOn(apiModule, 'api').mockResolvedValue({
      group: { id: 'g-1', name: 'مجموعة أ' },
      lessons: [{ id: 'l-1', title: 'الدرس الأول', groupId: null }],
      quizzes: [],
    });
    vi.spyOn(apiModule.teacherApi, 'getEntitlements').mockResolvedValue(
      makeEntitlements({ googleMeetEnabled: true, maxMonthlyLiveSessions: 10, monthlyGoogleMeetSessionsCount: 3 }),
    );
    vi.spyOn(apiModule.liveSessionsApi, 'getNextSlot').mockResolvedValue({
      startsAt: '2026-12-30T14:00:00.000Z',
      endsAt: '2026-12-30T15:00:00.000Z',
      teacherTimezone: 'Asia/Muscat',
      matchedSchedule: true,
    });
    vi.spyOn(apiModule.liveSessionsApi, 'listGroupSessions').mockResolvedValue([existingSession]);
    const createSpy = vi.spyOn(apiModule.liveSessionsApi, 'createSession').mockResolvedValue({
      ...existingSession,
      id: 'ls-t2',
      title: 'حصة مراجعة ثانية',
    });
    const joinsSpy = vi.spyOn(apiModule.liveSessionsApi, 'getSessionJoins').mockResolvedValue({
      sessionId: 'ls-t1',
      title: 'حصة مراجعة أولى',
      joins: [
        {
          id: 'j-1',
          sessionId: 'ls-t1',
          studentId: 's-1',
          studentName: 'خالد البلوشي',
          studentPhone: '+96890000001',
          joinedAt: new Date().toISOString(),
        },
      ],
    });

    renderWithProviders(<TeacherLiveSessionsTab groupId="g-1" />);

    expect(await screen.findByText('حصة مراجعة أولى')).toBeTruthy();
    expect(await screen.findByTestId('live-sessions-quota-badge')).toBeTruthy();
    expect(screen.getByTestId('live-sessions-quota-badge').textContent).toBe('3 / 10');

    // Open join log sheet
    fireEvent.click(screen.getByRole('button', { name: /2.*انضم/ }));
    await waitFor(() => {
      expect(joinsSpy).toHaveBeenCalledWith('ls-t1');
    });
    expect(await screen.findByText('خالد البلوشي')).toBeTruthy();

    // Open schedule dialog, switch to manual link mode, and create session
    fireEvent.click(screen.getByTestId('schedule-live-session-btn'));

    // Auto Google Meet mode should be selected by default for entitled teachers
    const autoBtn = await screen.findByTestId('mode-auto-google-meet');
    await waitFor(() => {
      expect(autoBtn.getAttribute('aria-checked')).toBe('true');
    });
    expect(apiModule.liveSessionsApi.getNextSlot).toHaveBeenCalledWith('g-1', expect.any(String));

    // Switch to manual mode
    fireEvent.click(screen.getByTestId('mode-manual-link'));

    const titleInput = screen.getByPlaceholderText(/مثال: مراجعة الوحدة/);
    const urlInput = screen.getByPlaceholderText('https://meet.google.com/abc-defg-hij');
    fireEvent.change(titleInput, { target: { value: 'حصة مراجعة ثانية' } });
    fireEvent.change(urlInput, { target: { value: 'https://meet.google.com/ddd-eeee-fff' } });

    const submitBtn = screen.getByRole('button', { name: 'حفظ' });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
    });
    const [calledGroupId, calledDto] = createSpy.mock.calls[0];
    expect(calledGroupId).toBe('g-1');
    expect(calledDto.title).toBe('حصة مراجعة ثانية');
    expect(calledDto.meetingUrl).toBe('https://meet.google.com/ddd-eeee-fff');
    expect(calledDto.startsAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
    expect(calledDto.endsAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
    expect(calledDto.teacherTimezone).toBeTruthy();
  });

  it('defaults to automated Google Meet, prefills next slot, and submits createGoogleMeet', async () => {
    const slotStart = '2026-12-31T14:00:00.000Z';
    const slotEnd = '2026-12-31T15:00:00.000Z';

    vi.spyOn(apiModule, 'api').mockResolvedValue({
      group: { id: 'g-1', name: 'مجموعة أ' },
      lessons: [
        { id: 'l-1', title: 'الدرس الأول', groupId: null },
        { id: 'l-extra', title: 'مراجعة خاصة', groupId: 'g-1' },
      ],
      quizzes: [],
    });
    vi.spyOn(apiModule.teacherApi, 'getEntitlements').mockResolvedValue(
      makeEntitlements({ googleMeetEnabled: true, maxMonthlyLiveSessions: 10, monthlyGoogleMeetSessionsCount: 2 }),
    );
    const slotSpy = vi.spyOn(apiModule.liveSessionsApi, 'getNextSlot').mockResolvedValue({
      startsAt: slotStart,
      endsAt: slotEnd,
      teacherTimezone: 'Asia/Muscat',
      matchedSchedule: true,
    });
    vi.spyOn(apiModule.liveSessionsApi, 'listGroupSessions').mockResolvedValue([]);
    const createSpy = vi.spyOn(apiModule.liveSessionsApi, 'createSession').mockResolvedValue({
      id: 'ls-auto-1',
      groupId: 'g-1',
      teacherId: 't-1',
      lessonId: 'l-auto',
      lessonTitle: 'محاضرة تلقائية',
      title: 'محاضرة تلقائية',
      meetingUrl: 'https://meet.google.com/auto-meet-123',
      source: 'google_calendar',
      cohostStatus: 'MANUAL_REQUIRED',
      recordingSyncStatus: 'PENDING',
      recordingSyncAttempts: 0,
      recordingSyncNextAt: '2026-12-31T15:30:00.000Z',
      recordingLastError: null,
      recordingSyncedAt: null,
      startsAt: slotStart,
      endsAt: slotEnd,
      teacherTimezone: 'Asia/Muscat',
      autoMarkAttendance: true,
      joinCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    renderWithProviders(<TeacherLiveSessionsTab groupId="g-1" />);
    fireEvent.click(await screen.findByTestId('schedule-live-session-btn'));

    await waitFor(() => {
      expect(slotSpy).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.getByTestId('mode-auto-google-meet').getAttribute('aria-checked')).toBe('true');
    });

    expect(screen.getByTestId('google-meet-quota-indicator').textContent).toBe('2 / 10');

    // Prefilled dates match slot response in local datetime-local format
    const expectedStart = toDateTimeLocalInput(slotStart);
    const expectedEnd = toDateTimeLocalInput(slotEnd);
    await waitFor(() => {
      const inputs = Array.from(document.querySelectorAll('input[type="datetime-local"]')) as HTMLInputElement[];
      expect(inputs[0].value).toBe(expectedStart);
      expect(inputs[1].value).toBe(expectedEnd);
    });

    fireEvent.change(screen.getByPlaceholderText(/مثال: مراجعة الوحدة/), {
      target: { value: 'محاضرة تلقائية' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
    });
    expect(createSpy.mock.calls[0][1]).toMatchObject({
      title: 'محاضرة تلقائية',
      createGoogleMeet: true,
      lessonId: null,
      startsAt: slotStart,
      endsAt: slotEnd,
    });
  });

  it('shows inline plan-gate lock UX when googleMeetEnabled is false or quota is reached', async () => {
    vi.spyOn(apiModule, 'api').mockResolvedValue({
      group: { id: 'g-1', name: 'مجموعة أ' },
      lessons: [],
      quizzes: [],
    });
    vi.spyOn(apiModule.teacherApi, 'getEntitlements').mockResolvedValue(
      makeEntitlements({ googleMeetEnabled: false, maxMonthlyLiveSessions: null, monthlyGoogleMeetSessionsCount: 0 }),
    );
    vi.spyOn(apiModule.liveSessionsApi, 'getNextSlot').mockResolvedValue({
      startsAt: '2026-12-31T14:00:00.000Z',
      endsAt: '2026-12-31T15:00:00.000Z',
      teacherTimezone: 'Asia/Muscat',
      matchedSchedule: false,
    });
    vi.spyOn(apiModule.liveSessionsApi, 'listGroupSessions').mockResolvedValue([]);

    renderWithProviders(<TeacherLiveSessionsTab groupId="g-1" />);
    fireEvent.click(await screen.findByTestId('schedule-live-session-btn'));

    // Click automated mode to see the inline locked state
    fireEvent.click(await screen.findByTestId('mode-auto-google-meet'));
    expect(await screen.findByTestId('google-meet-plan-lock')).toBeTruthy();
    expect(screen.getByTestId('google-meet-upgrade-btn')).toBeTruthy();
    // Save button should be blocked while locked auto mode is selected
    expect((screen.getByRole('button', { name: 'حفظ' }) as HTMLButtonElement).disabled).toBe(true);

    // Switching back to manual link keeps manual mode one click away
    fireEvent.click(screen.getByTestId('mode-manual-link'));
    expect(screen.queryByTestId('google-meet-plan-lock')).toBeNull();
    expect((screen.getByRole('button', { name: 'حفظ' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('renders read-only co-host and recording sync statuses with NO Sync now button', async () => {
    const baseTime = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const endTime = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const nextCheck = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    const makeSession = (id: string, overrides: Partial<LiveSessionDto>): LiveSessionDto => ({
      id,
      groupId: 'g-1',
      teacherId: 't-1',
      lessonId: 'l-1',
      lessonTitle: 'الدرس الأول',
      title: `جلسة ${id}`,
      meetingUrl: 'https://meet.google.com/aaa-bbbb-ccc',
      source: 'google_calendar',
      cohostStatus: 'ASSIGNED',
      recordingSyncStatus: 'PENDING',
      recordingSyncAttempts: 1,
      recordingSyncNextAt: nextCheck,
      recordingLastError: null,
      recordingSyncedAt: null,
      startsAt: baseTime,
      endsAt: endTime,
      teacherTimezone: 'Asia/Muscat',
      autoMarkAttendance: true,
      joinCount: 0,
      createdAt: baseTime,
      updatedAt: baseTime,
      ...overrides,
    });

    vi.spyOn(apiModule, 'api').mockResolvedValue({
      group: { id: 'g-1', name: 'مجموعة أ' },
      lessons: [],
      quizzes: [],
    });
    vi.spyOn(apiModule.teacherApi, 'getEntitlements').mockResolvedValue(
      makeEntitlements({ googleMeetEnabled: true, maxMonthlyLiveSessions: null }),
    );
    vi.spyOn(apiModule.liveSessionsApi, 'listGroupSessions').mockResolvedValue([
      makeSession('s-pending', { cohostStatus: 'MANUAL_REQUIRED', recordingSyncStatus: 'PENDING' }),
      makeSession('s-synced', { cohostStatus: 'ASSIGNED', recordingSyncStatus: 'SYNCED', recordingSyncNextAt: null }),
      makeSession('s-notfound', { cohostStatus: 'FAILED', recordingSyncStatus: 'NOT_FOUND', recordingSyncNextAt: null }),
      makeSession('s-failed', { cohostStatus: 'ASSIGNED', recordingSyncStatus: 'FAILED', recordingSyncNextAt: null }),
    ]);

    renderWithProviders(<TeacherLiveSessionsTab groupId="g-1" />);

    await screen.findByTestId('recording-status-s-pending');
    expect(screen.queryByTestId('cohost-status-s-pending')).toBeNull();
    expect(screen.queryByText(/يتطلب إدارة\/تسجيل يدوي/)).toBeNull();
    expect(screen.getByTestId('cohost-status-s-synced').textContent).toContain('مضيف مساعد مفعّل');
    expect(screen.getByTestId('cohost-status-s-notfound').textContent).toContain('تعذر تعيين المضيف المساعد');

    expect(screen.getByTestId('recording-status-s-pending').textContent).toContain('بانتظار التسجيل');
    expect(screen.getByTestId('recording-status-s-pending').textContent).not.toContain('الفحص القادم');
    expect(screen.getByTestId('recording-status-s-synced').textContent).toContain('تم إرفاق التسجيل');
    expect(screen.getByTestId('recording-status-s-notfound').textContent).toContain('لم يُعثر على تسجيل');
    expect(screen.getByTestId('recording-status-s-failed').textContent).toContain('فشلت مزامنة التسجيل');

    // Explicit exclusion: NO manual "Sync now" button anywhere
    expect(screen.queryByRole('button', { name: /مزامنة الآن|Sync now/i })).toBeNull();
  });

  it('omits empty lesson option when editing an automated Google Meet session with a linked lesson and resets stale save errors on reopen', async () => {
    const futureStart = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const futureEnd = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

    const autoSession: LiveSessionDto = {
      id: 'ls-auto-edit',
      groupId: 'g-1',
      teacherId: 't-1',
      lessonId: 'l-1',
      lessonTitle: 'الدرس الأول',
      title: 'حصة آلية',
      meetingUrl: 'https://meet.google.com/auto-edit-123',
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

    vi.spyOn(apiModule, 'api').mockResolvedValue({
      group: { id: 'g-1', name: 'مجموعة أ' },
      lessons: [
        { id: 'l-1', title: 'الدرس الأول', groupId: null },
        { id: 'l-2', title: 'الدرس الثاني', groupId: 'g-1' },
      ],
      quizzes: [],
    });
    vi.spyOn(apiModule.teacherApi, 'getEntitlements').mockResolvedValue(
      makeEntitlements({ googleMeetEnabled: true }),
    );
    vi.spyOn(apiModule.liveSessionsApi, 'listGroupSessions').mockResolvedValue([autoSession]);
    vi.spyOn(apiModule.liveSessionsApi, 'updateSession').mockRejectedValue(
      new Error('فشل التحديث'),
    );

    renderWithProviders(<TeacherLiveSessionsTab groupId="g-1" />);

    fireEvent.click(await screen.findByRole('button', { name: 'تعديل' }));

    const dialog = await waitFor(() => {
      const el = document.querySelector('dialog[open]') as HTMLElement | null;
      expect(el).toBeTruthy();
      return el!;
    });

    const lessonSelect = within(dialog).getByRole('combobox') as HTMLSelectElement;
    const optionValues = Array.from(lessonSelect.options).map((o) => o.value);
    expect(optionValues).not.toContain('');
    expect(optionValues).toEqual(['l-1', 'l-2']);

    // Trigger save failure to render ErrorBox
    fireEvent.click(within(dialog).getByRole('button', { name: 'حفظ' }));
    expect(await within(dialog).findByRole('alert')).toBeTruthy();

    // Close and reopen: stale ErrorBox must be cleared
    fireEvent.click(within(dialog).getByRole('button', { name: 'إلغاء' }));
    fireEvent.click(screen.getByRole('button', { name: 'تعديل' }));

    await waitFor(() => {
      const reopened = document.querySelector('dialog[open]') as HTMLElement | null;
      expect(reopened).toBeTruthy();
      expect(within(reopened!).queryByRole('alert')).toBeNull();
    });
  });
});
