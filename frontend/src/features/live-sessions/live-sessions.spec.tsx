import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import type { LiveSessionDto, StudentLiveSessionDto } from '../../../../shared/api';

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
      lessons: [{ id: 'l-1', title: 'الدرس الأول' }],
      quizzes: [],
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

    // Open join log sheet
    fireEvent.click(screen.getByRole('button', { name: /2.*انضم/ }));
    await waitFor(() => {
      expect(joinsSpy).toHaveBeenCalledWith('ls-t1');
    });
    expect(await screen.findByText('خالد البلوشي')).toBeTruthy();

    // Open schedule dialog and create session
    fireEvent.click(screen.getByTestId('schedule-live-session-btn'));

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
});
