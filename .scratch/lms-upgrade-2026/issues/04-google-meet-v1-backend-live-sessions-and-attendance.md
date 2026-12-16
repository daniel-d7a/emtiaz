# 04: Google Meet v1 Backend — Standalone `live-sessions` Module & Timezone-Aware Auto-Attendance

**What to build:** Add live-session scheduling (manual Meet/HTTPS link in v1, schema ready for Google Calendar OAuth v2), student join logging, timezone-safe auto-attendance, and notifications in a standalone Nest module.

**Blocked by:** 01, 02

**Status:** done

## Checklist

- [x] **Schema & migration (`backend/src/db/schema.ts`):**
  - `live_sessions`: `id`, `groupId`, `teacherId`, `lessonId` (nullable FK), `title`, `meetingUrl`, `source` (`'manual' | 'google_calendar'`, default `'manual'`), `startsAt` (`timestamptz`), `endsAt` (`timestamptz`), `teacherTimezone` (IANA string, e.g. `Asia/Muscat` / `Africa/Cairo`), `autoMarkAttendance` (boolean), `createdAt`, `updatedAt`.
  - `live_session_joins`: `id`, `sessionId`, `studentId`, `joinedAt` (`timestamptz`), unique or indexed on `(sessionId, studentId)`.
- [x] **Standalone module (`backend/src/modules/live-sessions/`):**
  - Validate `meetingUrl` as any valid `https://` URL (Meet-first UX; no arbitrary `javascript:` / `http:` links).
  - Teacher endpoints: list/create/update/delete live sessions for an owned group + view join log.
  - Student endpoints: list upcoming/live sessions for enrolled groups + `POST /api/student/live-sessions/:id/join` (verifies enrollment + active/not-deleted status).
  - **Timezone-safe auto-attendance:** Store and compare `startsAt`/`endsAt` strictly in UTC (`timestamptz`). When `autoMarkAttendance` is true and `lessonId` is set, joining inside `[startsAt - 15m, endsAt + 30m]` UTC marks the student `PRESENT` in `lesson_attendance` only if no manual teacher attendance record already exists for `(lessonId, studentId)`.
  - Send notification to enrolled group students when a session is scheduled.
- [x] **Contracts & docs:** Update `shared/api.ts`, `docs/architecture.md`, `docs/security.md`, and add an ADR in `docs/adr/`. *(Skip `mobile/` per exclusion.)*
- [x] **Tests (`live-sessions.spec.ts`):** Allow/deny authz (teacher ownership, student enrollment, cross-tenant denial), URL validation, UTC window boundary tests (before window, inside window, after window, Oman vs Egypt timezone offsets), and no-overwrite of manual teacher attendance.
- [x] Run `cd backend && npm run typecheck && npm test` and confirm green.

## Comments

- Implemented in standalone `LiveSessionsModule` (`backend/src/modules/live-sessions/`), Drizzle migration `backend/drizzle/20261216020638_dazzling_the_hand/`, `shared/api.ts`, `docs/architecture.md`, `docs/security.md`, and `docs/adr/0024-live-sessions-google-meet-v1.md`.
- `cd backend && npm run typecheck && npm test` passed (28 test suites, 321 tests).
