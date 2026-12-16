# ADR-0024: Live sessions (Google Meet v1 manual HTTPS + UTC auto-attendance)

Date: 2026-12-16

Teachers schedule live sessions for a cohort in a standalone `live-sessions` Nest module (`live_sessions` and `live_session_joins`), supplying a validated `https://` meeting URL (Meet-first UX, accepting any valid `https://` meeting link and rejecting `http://`, `javascript:`, and malformed URLs) rather than integrating Google Calendar OAuth in v1.

Session timestamps (`starts_at`, `ends_at`) are stored in PostgreSQL `timestamptz` (UTC) alongside the teacher's IANA timezone (`teacher_timezone`, e.g., `Asia/Muscat` or `Africa/Cairo`) for display context. When `auto_mark_attendance` is enabled and a course `lesson_id` is linked, student join checks compare `now` strictly in UTC epoch milliseconds against `[starts_at - 15m, ends_at + 30m]` and insert `PRESENT` into `lesson_attendance` using `ON CONFLICT DO NOTHING` so existing manual teacher attendance marks are never overwritten.

## Consequences

- **Oman & Egypt timezone safety**: Storing and comparing timestamps in UTC `timestamptz` while capturing `teacher_timezone` eliminates UTC+4 / UTC+2/+3 offset mismatches during join auto-attendance.
- **Google Meet v2 readiness**: `live_sessions.source` (`'manual' | 'google_calendar'`, default `'manual'`) prepares the schema for future Google Calendar OAuth link generation without blocking v1 launch or introducing OAuth token storage/verification overhead before launch.
- **No module bloat**: Scheduling, join logging, and attendance triggers live in `backend/src/modules/live-sessions/` instead of growing `teacher.service.ts` or `student.service.ts`.
