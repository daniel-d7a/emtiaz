# 08: Security Review, Docs Sync & Full Verification

**What to build:** Perform targeted security verification across OAuth token handling, Drive embed safety, cross-tenant group-lesson isolation, and plan-gate enforcement; update repository docs; and run the full backend & frontend verification suites.

**Blocked by:** 02, 03, 04, 05, 06, 07

**Status:** done

## Checklist

- [x] **Security checks & tests:**
  - Confirm `platform_google_connections` encrypted tokens are never returned in any API endpoint, error response, or Pino log line.
  - Confirm `GET /api/admin/integrations/google/callback` strictly rejects missing, expired, replayed, or malformed `state` parameters.
  - Confirm Drive `/preview` URLs are strictly validated via `shared/embed.ts` (rejecting arbitrary hosts, `javascript:`, `http://`, or spoofed subdomains like `drive.google.com.evil.com`).
  - Confirm a student enrolled in Group B cannot view, complete, quiz, or see recordings of Group A's extra lesson (even by guessing UUIDs).
  - Confirm a teacher on a free plan cannot bypass `googleMeetEnabled: false` via direct API call (`createGoogleMeet: true`).
  - Confirm no manual recording-sync route exists anywhere in the controllers.
- [x] **Documentation sync:**
  - Update `docs/architecture.md`: document `platform_google_connections`, `lessons.group_id`, `VideoProvider` seam (Drive now → Bunny Stream later), BullMQ recording sync schedule, and updated `LiveSessionsModule` flow.
  - Update `docs/security.md`: document AES-256-GCM Google token encryption, OAuth CSRF `state`, teacher-only Calendar invites, Drive `copyRequiresWriterPermission` + iframe sandboxing, and group-lesson isolation rules.
  - Update `docs/app-overview.md` if live sessions or group extra lessons are summarized there.
  - Update `notes.md` marking Google Meet v2 items complete and adding a single follow-up entry for **Bunny Stream migration** + **mobile live sessions UI**.
- [x] **Full verification pass:**
  - `cd backend && npm run typecheck && npm test`
  - `cd frontend && npm run typecheck && npm test && npm run build`
  - Verify Drizzle migration applies cleanly on a fresh database (`npm run db:migrate`).
  - Record exact test counts and manual smoke-test checklist (OAuth connect → create Meet → verify teacher email/calendar invite → verify `MANUAL_REQUIRED` or `ASSIGNED` → verify auto-sync attaches recording → verify student in-platform playback) in ticket comments.

## Comments

### Security Audit Summary & Hardening Fixes

- **Token secrecy (`platform_google_connections`):** Only `GoogleOAuthService` touches `platformGoogleConnections`. `getStatus()` explicitly selects non-token columns only. Error sanitizers redact `ya29.*`, `1//*`, and `Bearer` strings, and `AuditInterceptor` redacts keys matching `token`. **Hardening fix:** expanded Pino `redact.paths` in `backend/src/lib/logger.ts` to include `*.accessToken`, `*.refreshToken`, `*.access_token`, `*.refresh_token`, `*.encryptedAccessToken`, and `*.encryptedRefreshToken`.
- **OAuth CSRF `state` (`GET /api/admin/integrations/google/callback`):** Uses 24-byte random single-use `state` stored in Redis (`GETDEL`, 600s TTL; in-memory fallback when Redis is unset). **Hardening fix:** in `backend/src/modules/live-sessions/google-oauth.service.ts`, explicitly check `typeof params.state !== 'string'` and `typeof params.code !== 'string'` so repeated query params (`?state=a&state=b`) return `BadRequestException` instead of a `TypeError`. Added expired, whitespace, and non-string `state` assertions in `google-oauth.service.spec.ts`.
- **Drive `/preview` embed validation & playback:** `shared/embed.ts` enforces `https:`, exact host `drive.google.com`, `/file/d/<id>(/view|/preview|/edit)?`, and `/^[A-Za-z0-9_-]{10,128}$/`. `frontend/src/pages/student/Lesson.tsx` uses `sandbox="allow-scripts allow-same-origin allow-presentation"` (no `allow-popups` / `allow-top-navigation`), `referrerPolicy="no-referrer"`, top-right `drive-popout-blocker`, and hides open-in-new-tab/download buttons. **Hardening fix:** stopped falling back to `<video src={attachmentSrc} />` when `isDriveAttachment && !videoEmbed`, with a new regression test in `Lesson.spec.tsx`.
- **Group extra lesson isolation (`lessons.group_id`):** Audited `student-access.ts`, `student-curriculum.service.ts`, `student-assessments.service.ts`, `student-dashboard.service.ts`, `parent.service.ts`, `public.controller.ts`, and `storage.controller.ts`. All master/public queries filter `isNull(lessons.groupId)`, and group/student/parent/storage access paths enforce `lessons.groupId` membership even when `groupId` is omitted or UUIDs are guessed.
- **Plan gating (`googleMeetEnabled` / `maxMonthlyLiveSessions`):** `LiveSessionsService.createSession` calls `TeacherEntitlementsService.assertCanCreateGoogleMeetSession(teacherId)` whenever `createGoogleMeet: true`, throwing `403` `FEATURE_LOCKED` (or `PLAN_LIMIT_REACHED` at quota). Manual HTTPS links remain allowed on all plans.
- **No manual recording-sync routes:** Confirmed zero recording-sync endpoints exist in `LiveSessionsController`, `AdminGoogleIntegrationController`, or any other `backend/src/modules/*/*.controller.ts`.
- **Non-security observation (follow-up):** `backend/src/modules/teacher/teacher-usage.queries.ts` (`sumTeacherStorageBytes`) sums `lesson_attachments.file_size_bytes` without filtering `r2_object_key IS NOT NULL`, so Google Drive recording sizes returned by `GoogleDriveVideoProvider.preparePlaybackAccess` are currently counted against a teacher's R2 storage quota. Worth excluding Drive/external rows in a small follow-up ticket.

### Verification Results

- **Fresh DB migration check (`oman_lms_mig_check` on `:5434`):** `npm run db:migrate` exited `0`; verified `platform_google_connections`, `lessons.group_id` (nullable `uuid`), `lesson_attachments.{provider,external_id,live_session_id}`, all 9 `live_sessions` v2 columns, `plans` & `teacher_subscriptions` `{google_meet_enabled,max_monthly_live_sessions}`, `user.google_calendar_email`, `attachment_live_session_idx`, and `attachment_session_external_unique_idx`. Dropped `oman_lms_mig_check` cleanly afterward.
- **Backend (`cd backend && npm run typecheck && npm test`):**
  - `typecheck`: passed
  - `jest --runInBand`: **40 passed, 1 failed (41 total suites) | 434 passed, 8 failed (442 total tests)** in 463.422s
  - Note: all 8 failures are pre-existing env-only failures in `src/modules/storage/storage.controller.spec.ts` (`503` instead of `302` redirect to presigned URL because R2/MinIO/RustFS is not running). All Google Meet v2 suites passed.
- **Frontend (`cd frontend && npm run typecheck && npm test && npm run build`):**
  - `typecheck`: passed
  - `vitest run`: **32 passed (32 total files) | 161 passed (161 total tests)** in 6.95s
  - `build`: passed in 660ms

### Manual Smoke-Test Checklist (Live Google Account)

- [ ] Admin connects the single platform Google host account via Settings → Google Meet and confirms capability probe status (`WORKSPACE` or `PERSONAL`).
- [ ] Admin enables `googleMeetEnabled` on a teacher's plan and verifies a teacher on the free plan receives `403 FEATURE_LOCKED` on `createGoogleMeet: true`.
- [ ] Eligible teacher creates an automated Google Meet session from a group's Pacing or Live Sessions tab (verifying smart slot suggestion against group `days`/`time` and auto-created group extra lesson when no lesson is picked).
- [ ] Verify teacher receives Google Calendar invite email (`googleCalendarEmail ?? email`) and **no** students are added as Calendar attendees.
- [ ] Verify session `cohostStatus` is `ASSIGNED` (Workspace) or `MANUAL_REQUIRED` with teacher/admin notifications (personal Google One Pro).
- [ ] Edit session time/title and confirm Calendar event updates; delete a test session and confirm Calendar cancellation email + job cancellation.
- [ ] After a recorded session ends, verify BullMQ progressive sync (`+30m` → `+12h`) attaches the Drive recording(s) as group-scoped `VIDEO` `lesson_attachments` (`Part 1`, `Part 2`, … if split) and sends `LIVE_RECORDING_READY`.
- [ ] Verify enrolled Group A student plays the recording in-platform inside the sandboxed `/preview` iframe (pop-out blocked, no download/external link), and Group B student cannot view, complete, quiz, or access the recording.
