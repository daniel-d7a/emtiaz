import { suggestNextSlot } from './slot-suggestion';

describe('suggestNextSlot', () => {
  it('picks the next matching slot in Oman (Asia/Muscat, UTC+4) using Arabic days', () => {
    // 2026-12-29 is Tuesday (UTC 10:00 -> Muscat 14:00)
    const now = new Date('2026-12-29T10:00:00.000Z');
    const result = suggestNextSlot({
      days: 'الأحد، الثلاثاء',
      time: '16:00',
      teacherTimezone: 'Asia/Muscat',
      now,
    });

    expect(result.matchedSchedule).toBe(true);
    expect(result.teacherTimezone).toBe('Asia/Muscat');
    // Tuesday 16:00 Muscat (UTC+4) = 2026-12-29T12:00:00.000Z
    expect(result.startsAt).toBe('2026-12-29T12:00:00.000Z');
    expect(result.endsAt).toBe('2026-12-29T13:00:00.000Z');
  });

  it('skips already-booked slots and advances to the next scheduled day', () => {
    const now = new Date('2026-12-29T10:00:00.000Z'); // Tuesday 14:00 Muscat
    const result = suggestNextSlot({
      days: 'Tue, Thu',
      time: '16:00',
      teacherTimezone: 'Asia/Muscat',
      existingSessions: [
        {
          startsAt: new Date('2026-12-29T12:00:00.000Z'), // Tue 16:00 Muscat (booked)
          endsAt: new Date('2026-12-29T13:00:00.000Z'),
        },
      ],
      now,
    });

    expect(result.matchedSchedule).toBe(true);
    // Next slot is Thursday 2026-12-31 16:00 Muscat = 12:00Z
    expect(result.startsAt).toBe('2026-12-31T12:00:00.000Z');
    expect(result.endsAt).toBe('2026-12-31T13:00:00.000Z');
  });

  it('handles Egypt winter (UTC+2) and summer DST (UTC+3) accurately', () => {
    // Winter: January 2026 in Africa/Cairo is UTC+2
    const winterNow = new Date('2026-01-05T10:00:00.000Z'); // Monday 12:00 Cairo
    const winterSlot = suggestNextSlot({
      days: 'Mon',
      time: '18:00',
      teacherTimezone: 'Africa/Cairo',
      now: winterNow,
    });
    expect(winterSlot.matchedSchedule).toBe(true);
    expect(winterSlot.startsAt).toBe('2026-01-05T16:00:00.000Z'); // 18:00 UTC+2 = 16:00Z

    // Summer DST: July 2026 in Africa/Cairo is UTC+3
    const summerNow = new Date('2026-07-06T10:00:00.000Z'); // Monday 13:00 Cairo
    const summerSlot = suggestNextSlot({
      days: 'Monday',
      time: '18:00',
      teacherTimezone: 'Africa/Cairo',
      now: summerNow,
    });
    expect(summerSlot.matchedSchedule).toBe(true);
    expect(summerSlot.startsAt).toBe('2026-07-06T15:00:00.000Z'); // 18:00 UTC+3 = 15:00Z
  });

  it('falls back to next full hour with matchedSchedule=false when days or time are missing', () => {
    const now = new Date('2026-12-29T10:23:45.123Z');

    const noDays = suggestNextSlot({
      days: null,
      time: '16:00',
      teacherTimezone: 'Asia/Muscat',
      now,
    });
    expect(noDays.matchedSchedule).toBe(false);
    expect(noDays.startsAt).toBe('2026-12-29T11:00:00.000Z');
    expect(noDays.endsAt).toBe('2026-12-29T12:00:00.000Z');

    const noTime = suggestNextSlot({
      days: 'الأحد، الخميس',
      time: '',
      teacherTimezone: 'Asia/Muscat',
      now,
    });
    expect(noTime.matchedSchedule).toBe(false);
    expect(noTime.startsAt).toBe('2026-12-29T11:00:00.000Z');
    expect(noTime.endsAt).toBe('2026-12-29T12:00:00.000Z');
  });

  it('advances past today if the scheduled time already passed in the group timezone', () => {
    // 2026-12-29T13:00:00Z is Tuesday 17:00 Muscat (past 16:00)
    const now = new Date('2026-12-29T13:00:00.000Z');
    const result = suggestNextSlot({
      days: 'الثلاثاء و السبت',
      time: '4:00 م',
      teacherTimezone: 'Asia/Muscat',
      now,
    });
    expect(result.matchedSchedule).toBe(true);
    // Next slot is Saturday 2027-01-02 16:00 Muscat = 12:00Z
    expect(result.startsAt).toBe('2027-01-02T12:00:00.000Z');
    expect(result.endsAt).toBe('2027-01-02T13:00:00.000Z');
  });

  it('parses attached Arabic conjunction و before day names', () => {
    // 2026-12-29 is Tuesday (UTC 10:00 -> Muscat 14:00)
    const now = new Date('2026-12-29T10:00:00.000Z');
    const result = suggestNextSlot({
      days: 'الأحد والثلاثاء',
      time: '16:00',
      teacherTimezone: 'Asia/Muscat',
      now,
    });

    expect(result.matchedSchedule).toBe(true);
    expect(result.startsAt).toBe('2026-12-29T12:00:00.000Z');
  });

  it('resolves nonexistent spring-forward DST wall-clock hours forward in negative-UTC zones', () => {
    // 2026-03-08 is Sunday when America/New_York springs forward 02:00 EST -> 03:00 EDT (07:00Z)
    // 02:30 does not exist; it must resolve forward to 03:30 EDT (07:30Z), not backward to 01:30 EST (06:30Z)
    const now = new Date('2026-03-08T05:00:00.000Z'); // 00:00 EST on Sunday
    const result = suggestNextSlot({
      days: 'Sun',
      time: '02:30',
      teacherTimezone: 'America/New_York',
      now,
    });

    expect(result.matchedSchedule).toBe(true);
    expect(result.startsAt).toBe('2026-03-08T07:30:00.000Z');
    expect(result.endsAt).toBe('2026-03-08T08:30:00.000Z');
  });
});
