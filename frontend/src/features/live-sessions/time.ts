import type { Lang } from '../../lib/i18n';

export type LiveSessionStatus = 'live' | 'upcoming' | 'ended';

/** Return the browser's current IANA timezone, defaulting to Asia/Muscat. */
export function getBrowserTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && tz.trim() ? tz.trim() : 'Asia/Muscat';
  } catch {
    return 'Asia/Muscat';
  }
}

/** Validate that a URL uses HTTPS and fits backend length constraints. */
export function isValidHttpsUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2000) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Check whether a URL points to Google Meet. */
export function isGoogleMeetUrl(raw: string | null | undefined): boolean {
  if (!isValidHttpsUrl(raw)) return false;
  try {
    const { hostname } = new URL(raw!.trim());
    return hostname === 'meet.google.com' || hostname.endsWith('.meet.google.com');
  } catch {
    return false;
  }
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Format a Date or ISO timestamp into `YYYY-MM-DDTHH:mm` in browser local time. */
export function toDateTimeLocalInput(value: string | Date): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Convert a `YYYY-MM-DDTHH:mm` local input string into a UTC ISO-8601 string. */
export function localInputToUtcIso(localValue: string): string | null {
  if (!localValue || !localValue.trim()) return null;
  const d = new Date(localValue);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

/** Build a sensible default local start/end window (next whole hour, 60 min duration). */
export function defaultSessionWindowLocal(now = new Date()): { startsAt: string; endsAt: string } {
  const start = new Date(now.getTime());
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  return {
    startsAt: toDateTimeLocalInput(start),
    endsAt: toDateTimeLocalInput(end),
  };
}

/** Compute live/upcoming/ended status using UTC epoch comparison. */
export function getLiveSessionStatus(
  startsAt: string,
  endsAt: string,
  now = new Date(),
): LiveSessionStatus {
  const nowMs = now.getTime();
  const startMs = new Date(startsAt).getTime();
  const endMs = new Date(endsAt).getTime();
  if (nowMs >= startMs && nowMs <= endMs) return 'live';
  if (nowMs < startMs) return 'upcoming';
  return 'ended';
}

function formatDurationParts(diffMs: number, lang: Lang): string {
  const totalSeconds = Math.max(0, Math.floor(diffMs / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days >= 1) {
    if (lang === 'ar') {
      if (days === 1) return hours > 0 ? `يوم و${hours} س` : 'يوم واحد';
      if (days === 2) return hours > 0 ? `يومين و${hours} س` : 'يومين';
      return `${days} أيام`;
    }
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }

  if (hours >= 1) {
    if (lang === 'ar') {
      return minutes > 0 ? `${hours} س ${minutes} د` : `${hours} ساعة`;
    }
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }

  if (minutes >= 1) {
    return lang === 'ar' ? `${minutes} دقيقة` : `${minutes}m`;
  }

  return lang === 'ar' ? `${Math.max(1, seconds)} ثانية` : `${Math.max(1, seconds)}s`;
}

/** Human-readable countdown label for upcoming/live/ended sessions. */
export function formatSessionCountdown(
  startsAt: string,
  endsAt: string,
  lang: Lang,
  now = new Date(),
): string {
  const status = getLiveSessionStatus(startsAt, endsAt, now);
  const nowMs = now.getTime();
  if (status === 'live') {
    const remaining = new Date(endsAt).getTime() - nowMs;
    const dur = formatDurationParts(remaining, lang);
    return lang === 'ar' ? `تنتهي خلال ${dur}` : `Ends in ${dur}`;
  }
  if (status === 'upcoming') {
    const untilStart = new Date(startsAt).getTime() - nowMs;
    const dur = formatDurationParts(untilStart, lang);
    return lang === 'ar' ? `تبدأ خلال ${dur}` : `Starts in ${dur}`;
  }
  return lang === 'ar' ? 'انتهت' : 'Ended';
}

/** Format a date/time in an explicit IANA timezone (or browser local if omitted). */
export function formatDateTimeInZone(
  value: string | Date,
  lang: Lang,
  timeZone?: string,
): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const locale = lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB';
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      ...(timeZone ? { timeZone } : {}),
    }).format(d);
  } catch {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(d);
  }
}

/** Format only the time-of-day in an explicit IANA timezone. */
export function formatTimeInZone(
  value: string | Date,
  lang: Lang,
  timeZone?: string,
): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const locale = lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB';
  try {
    return new Intl.DateTimeFormat(locale, {
      timeStyle: 'short',
      ...(timeZone ? { timeZone } : {}),
    }).format(d);
  } catch {
    return new Intl.DateTimeFormat(locale, {
      timeStyle: 'short',
    }).format(d);
  }
}

/** Extract a concise GMT offset label (e.g. `GMT+4`) for a timezone at a given date. */
export function getTimezoneOffsetLabel(
  timeZone: string,
  lang: Lang,
  referenceDate = new Date(),
): string {
  try {
    const parts = new Intl.DateTimeFormat(lang === 'ar' ? 'en-GB' : 'en-GB', {
      timeZone,
      timeZoneName: 'shortOffset',
    }).formatToParts(referenceDate);
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value;
    return tzPart || timeZone;
  } catch {
    return timeZone;
  }
}

/** True when student and teacher IANA timezones differ. */
export function areTimezonesDifferent(
  tzA?: string | null,
  tzB?: string | null,
): boolean {
  const a = tzA?.trim();
  const b = tzB?.trim();
  if (!a || !b) return false;
  return a !== b;
}
