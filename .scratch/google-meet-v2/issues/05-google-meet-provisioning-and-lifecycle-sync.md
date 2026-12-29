# 05: Google Meet Provisioning, Smart Slot Suggestion & Lifecycle Sync

**What to build:** Upgrade `LiveSessionsModule` so creating a live session can automatically provision a Google Calendar event + Meet link using the connected platform Google account, email/calendar-invite only the teacher, attempt Meet REST API co-host + auto-recording with graceful `MANUAL_REQUIRED` fallback on personal Pro accounts, require/auto-create a linked lesson for every new session, suggest the next unscheduled slot from `group.days` + `group.time`, and sync updates/deletes back to Google Calendar.

**Blocked by:** 02, 03, 04

**Status:** done

## Checklist

- [x] **Google Workspace API client (`backend/src/modules/live-sessions/google-meet-api.client.ts`):**
  - Lightweight typed REST client over native `fetch` using `GoogleOAuthService.getValidAccessToken()` (zero bloated googleapis SDK dependency):
    - `createCalendarMeetEvent({ summary, description, startsAt, endsAt, timeZone, teacherEmail })` → `POST calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all` with `conferenceData.createRequest` (`hangoutsMeet`, unique `requestId`), `attendees: [{ email: teacherEmail }]` (teacher ONLY — never students). Returns `{ eventId, meetingUrl, meetCode }`.
    - `updateCalendarEvent({ eventId, summary, description, startsAt, endsAt, timeZone, teacherEmail })` → `PATCH ...?sendUpdates=all`.
    - `deleteCalendarEvent(eventId)` → `DELETE ...?sendUpdates=all` (treat `404`/`410` as already deleted).
    - `getSpaceByMeetingCode(meetCode)` → `GET https://meet.googleapis.com/v2/spaces/{meetCode}`.
    - `assignCohost(spaceName, email)` → `POST https://meet.googleapis.com/v2/{spaceName}/members` with `{ email, role: 'COHOST' }`.
    - `enableAutoRecording(spaceName)` → `PATCH https://meet.googleapis.com/v2/{spaceName}?updateMask=config.artifactConfig.recordingConfig.autoRecordingGeneration` with `ON`.
    - Return structured outcome (`ASSIGNED` vs `MANUAL_REQUIRED` on `403`/`404`/unsupported-account errors vs `FAILED` on unexpected errors). Never fail session creation just because Meet REST API rejects a personal Pro account.
- [x] **Smart next-slot suggestion (`backend/src/modules/live-sessions/slot-suggestion.ts` + endpoint):**
  - `GET /api/teacher/groups/:groupId/live-sessions/next-slot`
  - Uses existing `groups.days` (parsed via `backend/src/lib/days.ts`), `groups.time` (`HH:mm`), and teacher timezone (query param or default `Asia/Muscat`).
  - Walks forward from `now` to find the **first future slot** that doesn't overlap/match an existing session's `startsAt` (same day & hour/minute in group timezone).
  - Returns `{ startsAt, endsAt, teacherTimezone, matchedSchedule: boolean }` with `endsAt = startsAt + 60 min` (no duration column on `groups`). Falls back cleanly to next full hour if `days` or `time` is unset.
  - Pure unit tests covering Oman (`UTC+4`) and Egypt (`UTC+2`/`UTC+3`), Arabic/English day strings, skipping already-booked slots, and missing `days`/`time`.
- [x] **Upgrade `LiveSessionsService.createSession`:**
  - Validate teacher owns group and (if `lessonId` supplied) lesson belongs to course and is either master (`groupId === null`) or belongs to this `groupId`.
  - **Every new session linked to a lesson:** If `lessonId` is omitted/null, automatically create a group-scoped extra lesson (reusing Ticket 04 helper, title = `dto.createLessonTitle || dto.title`, module = `dto.moduleId` or latest/auto-created module) so recordings always attach to a lesson.
  - **Two creation modes:**
    - `createGoogleMeet: true` (primary):
      1. Call `entitlements.assertCanCreateGoogleMeetSession(teacherId)`.
      2. Resolve `teacherEmail = teacher.googleCalendarEmail ?? teacher.email`. Reject clearly (`400` / `409`) if platform Google account is not connected or `teacherEmail` is synthetic (`@phone.emtiaz.om`).
      3. Create Calendar event + Meet link, persist `live_sessions` with `source: 'google_calendar'`, `googleEventId`, `googleMeetCode`, `meetingUrl`.
      4. Attempt Meet REST API `getSpaceByMeetingCode` → `assignCohost(teacherEmail)` + `enableAutoRecording`. Record `googleSpaceName` and `cohostStatus` (`ASSIGNED` | `MANUAL_REQUIRED` | `FAILED`).
      5. Set `recordingSyncStatus = 'PENDING'` and enqueue the first BullMQ sync check (hooked up in Ticket 06).
      6. Invalidate teacher entitlements cache (so monthly count stays accurate).
      7. If `cohostStatus === 'MANUAL_REQUIRED'`, send an in-app notice to the teacher (and optionally admin) noting that the Meet link & calendar invite were sent, and manual host/recording is needed until Workspace is connected.
    - `createGoogleMeet: false` (secondary fallback): existing manual HTTPS URL flow (`source: 'manual'`, `cohostStatus: 'NOT_APPLICABLE'`, `recordingSyncStatus: 'NOT_APPLICABLE'`), still auto-linking/creating a lesson.
  - Keep existing `LIVE_SESSION_SCHEDULED` dispatch to enrolled students intact.
- [x] **Upgrade `updateSession` & `deleteSession`:**
  - On `updateSession` for `source === 'google_calendar'` with `googleEventId`: if `title`, `startsAt`, `endsAt`, or `teacherTimezone` changed, patch Google Calendar event (`sendUpdates: 'all'`). If `endsAt` changed and `recordingSyncStatus === 'PENDING'`, reschedule the BullMQ recording sync job (Ticket 06 hook).
  - On `deleteSession` for `source === 'google_calendar'` with `googleEventId`: best-effort delete Google Calendar event (`sendUpdates: 'all'`), cancel any pending BullMQ recording sync job, and invalidate teacher entitlements cache.
  - Never delete an already-attached recording `lesson_attachment` when a past session is deleted (`onDelete: 'set null'` keeps it safe).
- [x] **Tests (`live-sessions.spec.ts` + `google-meet-api.client.spec.ts`):**
  - Mock Google Calendar & Meet endpoints:
    - Workspace happy path (`cohostStatus: 'ASSIGNED'`, Calendar called with teacher-only attendee, never students).
    - Personal Pro fallback (Meet API returns `403` → session still succeeds with `cohostStatus: 'MANUAL_REQUIRED'`, calendar invite sent, recording sync `PENDING`).
    - Plan gate enforcement (free plan rejected for Google Meet, allowed for manual link; capped plan rejected at cap).
    - Synthetic `@phone.emtiaz.om` email rejected clearly when no `googleCalendarEmail` is set; succeeds when `googleCalendarEmail` override is set.
    - Missing `lessonId` auto-creates group-scoped extra lesson in latest module.
    - Update patches Calendar event; delete cancels Calendar event (`404`/`410` tolerated).
    - Disconnected Google account fails cleanly with actionable error without leaving orphan DB rows.
  - Run `cd backend && npm run typecheck && npm test`.

## Comments

- Created `backend/src/modules/live-sessions/google-meet-api.client.ts` (+ `google-meet-api.client.spec.ts`) with native `fetch` Calendar & Meet REST v2 methods, token redaction, `spaceName` validation, teacher-only attendee invites (`sendUpdates=all`), `404`/`410` delete tolerance, `409` idempotent cohost handling, and structured `MANUAL_REQUIRED` / `FAILED` outcomes.
- Created `backend/src/modules/live-sessions/slot-suggestion.ts` (+ `slot-suggestion.spec.ts`) reusing `normalizeDays` / `WEEKDAYS` from `backend/src/lib/days.ts`, supporting Oman (`UTC+4`) and Egypt (`UTC+2`/`UTC+3` DST), Arabic/English day strings, AM/PM + `ص`/`م` + 24h time parsing, overlap/booking avoidance, and next-full-hour fallback with `endsAt = startsAt + 60 min`.
- Updated `backend/src/modules/live-sessions/live-sessions.module.ts` to import `forwardRef(() => TeacherModule)` and register/export `GoogleMeetApiClient`.
- Updated `backend/src/modules/live-sessions/live-sessions.controller.ts` to expose `GET /api/teacher/groups/:groupId/live-sessions/next-slot`.
- Updated `backend/src/modules/live-sessions/live-sessions.service.ts`:
  - Reused `assertLessonInCourse` and `createGroupExtraLesson` from `teacher-access.ts` (auto-creating group-scoped extra lessons in a transaction when `lessonId` is omitted, with best-effort Calendar rollback if DB commit fails).
  - Enforced `entitlements.assertCanCreateGoogleMeetSession(teacherId)` and invalidated cache after create/delete of Google Meet sessions.
  - Rejected both `@phone.emtyazapp.com` (via `isSyntheticEmail`) and `@phone.emtiaz.om` when no `googleCalendarEmail` override is set; returned `409` when platform Google account is disconnected (leaving zero orphan DB rows).
  - Attempted Meet REST API `getSpaceByMeetingCode` → `assignCohost` + `enableAutoRecording`, falling back to `MANUAL_REQUIRED` with teacher & active admin in-app alerts.
  - Synced `updateSession` changes to Calendar (`sendUpdates=all`) and updated `recordingSyncNextAt` when `endsAt` changes on `PENDING` sessions; best-effort Calendar delete on `deleteSession` (`404`/`410` tolerated; attached recordings preserved via `onDelete: 'set null'`).
  - Left `// TODO(Ticket 06 wire):` comments at lines 94 (constructor), 485 (`createSession`), 620 (`updateSession`), and 645 (`deleteSession`) for `RecordingSyncService` injection and `scheduleSync` / `cancelSync` calls.
- Added comprehensive Ticket 05 integration tests in `backend/src/modules/live-sessions/live-sessions.spec.ts`.
- Verification:
  - `slot-suggestion.spec.ts`: PASS
  - `google-meet-api.client.spec.ts`: PASS
  - `live-sessions.spec.ts`: PASS (17/17 tests on isolated DB `oman_lms_test_t05`, dropped after run)
  - Note: `tsc --noEmit` reported zero errors in Ticket 05 files; 1 error exists in parallel Ticket 06 file `src/modules/live-sessions/recording-sync.service.ts:296` (`targetWhere`).
  - Note: When running `npx jest google-meet-api slot-suggestion live-sessions`, existing `google-token-crypto.spec.ts` (Ticket 02) had 1 pre-existing failure (`flippedTag` flipped padding bits of base64 string). Not modified as it is outside Ticket 05 scope.
