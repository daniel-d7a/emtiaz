import { WEEKDAYS, normalizeDays } from '../../lib/days';
import type { NextLiveSessionSlotResponse } from '../../../shared/api';

const DEFAULT_DURATION_MS = 60 * 60 * 1000;
const MAX_LOOKAHEAD_DAYS = 366;

type LocalDateParts = {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  weekday: number; // 0 (Sun) - 6 (Sat)
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
};

export type ExistingSlotWindow = {
  startsAt: Date;
  endsAt?: Date;
};

export type SuggestNextSlotInput = {
  days: string | null | undefined;
  time: string | null | undefined;
  teacherTimezone?: string | null;
  existingSessions?: ExistingSlotWindow[];
  now?: Date;
};

const WEEKDAY_INDEX: Record<string, number> = Object.fromEntries(
  WEEKDAYS.map((day, idx) => [day, idx]),
);

function parseScheduleWeekdays(rawDays: string | null | undefined): Set<number> {
  const normalized = normalizeDays(rawDays);
  if (!normalized) return new Set();
  const indices = new Set<number>();
  for (const token of normalized.split(',')) {
    const trimmed = token.trim();
    if (trimmed in WEEKDAY_INDEX) {
      indices.add(WEEKDAY_INDEX[trimmed]);
    }
  }
  return indices;
}

function parseScheduleTime(
  rawTime: string | null | undefined,
): { hour: number; minute: number } | null {
  if (!rawTime) return null;
  const trimmed = rawTime.trim();
  if (!trimmed) return null;

  // Match HH:mm (optional :ss) with optional AM/PM or Arabic ص/م
  const match = trimmed.match(
    /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm|ص|م)?$/i,
  );
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3]?.toLowerCase();

  if (minute < 0 || minute > 59) return null;

  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    const isPm = meridiem === 'pm' || meridiem === 'م';
    if (isPm && hour < 12) hour += 12;
    if (!isPm && hour === 12) hour = 0;
  } else if (hour < 0 || hour > 23) {
    return null;
  }

  return { hour, minute };
}

function getLocalParts(date: Date, timeZone: string): LocalDateParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }

  const rawHour = Number(map.hour ?? 0);
  const weekdayStr = map.weekday ?? 'Sun';
  const weekday = WEEKDAY_INDEX[weekdayStr] ?? 0;

  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    weekday,
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(map.minute ?? 0),
    second: Number(map.second ?? 0),
  };
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const p = getLocalParts(new Date(utcMs), timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
  // Drop sub-second milliseconds from utcMs so comparison aligns with second precision.
  const roundedUtc = Math.floor(utcMs / 1000) * 1000;
  return asUtc - roundedUtc;
}

function matchesLocalDateTime(
  parts: LocalDateParts,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): boolean {
  return (
    parts.year === year &&
    parts.month === month &&
    parts.day === day &&
    parts.hour === hour &&
    parts.minute === minute
  );
}

function localDateTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const guessUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const offset1 = getTimeZoneOffsetMs(guessUtc, timeZone);
  const candidate1 = guessUtc - offset1;
  // Second pass handles DST boundary transitions cleanly (e.g. Africa/Cairo UTC+2 <-> UTC+3).
  const offset2 = getTimeZoneOffsetMs(candidate1, timeZone);
  if (offset2 === offset1) {
    return new Date(candidate1);
  }
  const candidate2 = guessUtc - offset2;
  const parts2 = getLocalParts(new Date(candidate2), timeZone);
  if (matchesLocalDateTime(parts2, year, month, day, hour, minute)) {
    return new Date(candidate2);
  }
  const parts1 = getLocalParts(new Date(candidate1), timeZone);
  if (matchesLocalDateTime(parts1, year, month, day, hour, minute)) {
    return new Date(candidate1);
  }
  // Nonexistent spring-forward wall-clock time (e.g. 02:30 on America/New_York DST start):
  // advance forward across the skipped hour instead of jumping backward.
  return new Date(Math.max(candidate1, candidate2));
}

function formatSlotKey(p: Pick<LocalDateParts, 'year' | 'month' | 'day' | 'hour' | 'minute'>): string {
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

function nextFullHour(now: Date): Date {
  const next = new Date(now.getTime());
  next.setUTCMinutes(0, 0, 0);
  next.setUTCHours(next.getUTCHours() + 1);
  return next;
}

/**
 * Pure helper that finds the next unscheduled live session slot matching a group's
 * `days` + `time` in the given timezone. Defaults `endsAt` to `startsAt + 60 min`.
 * Falls back cleanly to the next full hour when `days` or `time` is unset/unparseable.
 */
export function suggestNextSlot(input: SuggestNextSlotInput): NextLiveSessionSlotResponse {
  const teacherTimezone = input.teacherTimezone?.trim() || 'Asia/Muscat';
  const now = input.now ?? new Date();
  const weekdays = parseScheduleWeekdays(input.days);
  const parsedTime = parseScheduleTime(input.time);

  if (weekdays.size === 0 || !parsedTime) {
    const startsAt = nextFullHour(now);
    const endsAt = new Date(startsAt.getTime() + DEFAULT_DURATION_MS);
    return {
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      teacherTimezone,
      matchedSchedule: false,
    };
  }

  const existing = input.existingSessions ?? [];
  const bookedKeys = new Set<string>(
    existing.map((s) => formatSlotKey(getLocalParts(s.startsAt, teacherTimezone))),
  );

  const nowParts = getLocalParts(now, teacherTimezone);
  const startUtcCalendarDay = Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day);

  for (let offset = 0; offset <= MAX_LOOKAHEAD_DAYS; offset++) {
    const dayDate = new Date(startUtcCalendarDay + offset * 86_400_000);
    const weekday = dayDate.getUTCDay();
    if (!weekdays.has(weekday)) continue;

    const year = dayDate.getUTCFullYear();
    const month = dayDate.getUTCMonth() + 1;
    const day = dayDate.getUTCDate();

    const candidateStart = localDateTimeToUtc(
      year,
      month,
      day,
      parsedTime.hour,
      parsedTime.minute,
      teacherTimezone,
    );

    if (candidateStart.getTime() <= now.getTime()) continue;

    const candidateEnd = new Date(candidateStart.getTime() + DEFAULT_DURATION_MS);
    const candidateKey = formatSlotKey(getLocalParts(candidateStart, teacherTimezone));

    if (bookedKeys.has(candidateKey)) continue;

    const overlapsExisting = existing.some((s) => {
      const sStart = s.startsAt.getTime();
      const sEnd = (s.endsAt ?? new Date(sStart + DEFAULT_DURATION_MS)).getTime();
      return sStart < candidateEnd.getTime() && sEnd > candidateStart.getTime();
    });
    if (overlapsExisting) continue;

    return {
      startsAt: candidateStart.toISOString(),
      endsAt: candidateEnd.toISOString(),
      teacherTimezone,
      matchedSchedule: true,
    };
  }

  const fallbackStart = nextFullHour(now);
  return {
    startsAt: fallbackStart.toISOString(),
    endsAt: new Date(fallbackStart.getTime() + DEFAULT_DURATION_MS).toISOString(),
    teacherTimezone,
    matchedSchedule: false,
  };
}
