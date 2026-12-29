# Spec: Google Meet v2 — Automated Lectures, Group Extra Lessons & Drive Recording Sync (`google-meet-v2`)

## Goal
Upgrade Emtiaz's existing Google Meet v1 (`live-sessions` module on `agent/lms-overhaul`) so a teacher on an eligible plan can create a Google Meet lecture from inside a group's Lessons/Pacing tab (or Live Sessions tab) using the platform's single connected Google host account. The lecture is emailed to the teacher's calendar as organizer-hosted with automatic co-host + auto-recording attempted via Meet REST API (and a graceful `MANUAL_REQUIRED` fallback while on a personal Google One Pro account), auto-scheduled against the group's `days` + `time`, linked to a real lesson (supporting group-scoped extra lessons that can be moved across modules), and automatically synced with its finished recording(s) from Google Drive into in-platform playback (`<iframe>` `/preview` now, behind a `VideoProvider` interface for a later Bunny Stream swap).

## Base Branch & Prerequisites
- **Target branch:** Build on top of **`agent/lms-overhaul`** (which already contains `LiveSessionsModule` v1, `groups.days`/`groups.time`, BullMQ `JobsService`, `NotificationDispatcherService`, `plans` / `teacher_subscriptions`, and `TeacherEntitlementsService`).
- **Current workspace note:** The `daniel-d7a/google-meet-update` branch was originally cut from an older `main` commit (`ea87fbd`). Ticket 01 branches/rebases onto `agent/lms-overhaul` before any code changes.

## Settled Decisions (from Grilling)
1. **Single platform Google host account:** Admin connects one Google account via OAuth2. Start on the owner's personal Google One Pro account with graceful fallback; upgrading to a single Google Workspace Business Standard+ seat later requires only reconnecting in Admin with zero code changes.
2. **Co-host & auto-recording fallback:** Always attempt Google Meet REST API `spaces.members.create` (`COHOST`) + `artifactConfig.recordingConfig.autoRecordingGeneration = 'ON'`. If the connected account rejects it (e.g. `403` / unsupported on consumer Gmail / Google One), save the session cleanly with `cohostStatus = 'MANUAL_REQUIRED'` and alert admin/teacher.
3. **Teacher-only Google Calendar invites:** Invite **only** the teacher (`user.googleCalendarEmail ?? user.email`) via Google Calendar (`sendUpdates: 'all'`). Never add students as Calendar attendees — students receive Emtiaz notifications and join via Emtiaz so auto-attendance keeps working.
4. **Google Calendar lifecycle sync:** Editing title/start/end time or deleting an automated session automatically patches or deletes the Google Calendar event (sending update/cancel emails to the teacher) and reschedules or cancels its BullMQ recording-sync job.
5. **Group-scoped extra lessons:** Add nullable `lessons.group_id` (matching `lesson_attachments` and `homework`). Keep `lessons.module_id` required (defaulting to the latest module, auto-creating one if the course has none). Teachers can move a group extra lesson to a different module in the same course.
6. **Every new live session is linked to a lesson:** If the teacher picks an existing lesson, link to it; if none is selected, Emtiaz automatically creates a group-only extra lesson so recordings always live inside a lesson. (`live_sessions.lesson_id` stays nullable in Postgres for backward compatibility with existing v1 rows.)
7. **Smart auto-scheduling (no duration column):** Auto-fill `startsAt` with the next unscheduled slot matching `groups.days` + `groups.time`. Do **not** add a `sessionDurationMinutes` column on `groups`; default `endsAt` to `startsAt + 60 min`, editable per session.
8. **Group page UX:** Keep the **Live Sessions** tab for the full chronological schedule & join logs. Upgrade the **Pacing / Lessons** tab with an **"Add Extra Lesson"** button (with optional toggle to create/schedule a live session in one step) and an inline **"Schedule Live Session"** button on each lesson row. Primary creation mode = automated Google Meet; secondary = manual HTTPS link.
9. **Automated progressive recording sync (no "Sync now" button):** BullMQ schedules sync starting at `endsAt + 30m` with backoff retries (`+30m`, `+1h`, `+2h`, `+4h`, `+6h`, `+12h`). Supports multi-part recordings (`Part 1`, `Part 2`, …). No manual "Sync recording now" button.
10. **Google Drive playback now → Bunny Stream later:** Keep recordings on Google Drive (do **not** copy video bytes to R2/S3). Set Drive file permissions to viewer-only with download/copy disabled (`copyRequiresWriterPermission: true`), attach as group-scoped `VIDEO` `lesson_attachments` behind a `VideoProvider` interface (`provider = 'GOOGLE_DRIVE'`, `externalId = driveFileId`), and play inside an in-platform `/preview` `<iframe>` with pop-out blocker & sandbox. Keep a clear note/interface for a future `BUNNY_STREAM` provider swap.
11. **Immediate publish & notifications:** Attached recordings become immediately playable (respecting group lesson unlock/hidden state), notify enrolled students via `NotificationDispatcherService` (`LIVE_RECORDING_READY`), and send an in-app notification to the teacher on success or when retries exhaust with no recording found.
12. **Teacher plan gating:** Add `googleMeetEnabled` (`boolean`, default `false` on free plans) and `maxMonthlyLiveSessions` (`integer | null`, `null` = unlimited) to `plans` and `teacher_subscriptions` snapshots, editable in Admin Plans UI and enforced by `TeacherEntitlementsService`. Manual meeting links remain available on all plans.

## Explicit Exclusions
- No `mobile/` UI or API client changes (deferred to a follow-up).
- No copying/transcoding recording videos into R2/S3 (keep on Google Drive for now; Bunny Stream migration is a later effort).
- No backend HTTP `Range` proxy for Drive streaming (using Drive `/preview` `<iframe>` per Q7 = Option B).
- No headless browser/bot recorder (e.g. Recall.ai / Puppeteer).
- No manual "Sync recording now" button (per Q9).
- No `sessionDurationMinutes` column on `groups` (per Q17).
- No separate `live_session_recordings` table (per Q14 = Alternative B; recordings live as group-scoped `lesson_attachments`).
- No inviting students as Google Calendar attendees.
- No destructive migration squash (append-only Drizzle migrations per repo policy).

## Architectural Guardrails
- **Extend existing bounded modules:** Keep Google OAuth, Calendar, Meet, and Drive recording sync cleanly inside `backend/src/modules/live-sessions/` (plus minimal admin controller wiring for the platform OAuth connect endpoints) rather than bloating `teacher-groups.service.ts` or `teacher-courses.service.ts`.
- **Provider seam for Bunny Stream:** Define a `VideoProvider` interface (`resolveEmbedUrl`, `configurePlaybackAccess`, `deleteVideo` optional) and persist `provider` + `externalId` on `lesson_attachments` so swapping from `GOOGLE_DRIVE` to `BUNNY_STREAM` requires no schema change and no student UI rewrite.
- **No silent overwrites & strict append-only migrations:** Follow existing `drizzle-kit generate` conventions. All new columns are nullable or defaulted.
- **Group-lesson isolation everywhere:** Every query that reads `lessons` for a master course must filter `isNull(lessons.groupId)`, and every query reading lessons for a specific group must filter `or(isNull(lessons.groupId), eq(lessons.groupId, groupId))`.
- **Secrets encrypted at rest:** Encrypt Google OAuth refresh/access tokens using AES-256-GCM derived from a dedicated env var (`GOOGLE_OAUTH_ENCRYPTION_KEY`, falling back in non-production only if unset or failing fast in production) — never log tokens or return them in API responses.
- **Docs & contracts travel together:** Update `shared/api.ts`, `frontend/src/lib/api.ts`, `docs/architecture.md`, `docs/security.md`, and add `docs/adr/0025-google-meet-v2-automated-lectures.md`.

## Future Migration Note: Bunny Stream
When moving off Google Drive later:
- Implement `BunnyStreamVideoProvider` alongside `GoogleDriveVideoProvider` implementing `VideoProvider`.
- Add a one-off or background ingestion job that streams `driveFileId` into Bunny Stream, updates `lesson_attachments.provider = 'BUNNY_STREAM'`, `externalId = bunnyVideoGuid`, and `url = bunnyEmbedUrl`, and optionally removes/archives the Drive copy.
- `shared/embed.ts` adds `iframe.mediadelivery.net` (already supported on `agent/lms-overhaul`!) so student playback needs zero layout changes.

## Ticket Index

1. [01-branch-baseline-and-schema.md](issues/01-branch-baseline-and-schema.md) — Branch from `agent/lms-overhaul`, append-only Drizzle migration, shared contracts, env config & ADR-0025
2. [02-admin-google-oauth-and-integrations.md](issues/02-admin-google-oauth-and-integrations.md) — Platform Google OAuth2 connect flow, encrypted token storage, Workspace probe, Admin UI & teacher `googleCalendarEmail`
3. [03-plan-gating-and-entitlements.md](issues/03-plan-gating-and-entitlements.md) — `googleMeetEnabled` & `maxMonthlyLiveSessions` plan gating, subscription snapshots, Admin Plans UI & enforcement
4. [04-group-extra-lessons-and-module-move.md](issues/04-group-extra-lessons-and-module-move.md) — Group-scoped extra lessons (`lessons.groupId`), module move, isolation across all backend services & Pacing tab UI
5. [05-google-meet-provisioning-and-lifecycle-sync.md](issues/05-google-meet-provisioning-and-lifecycle-sync.md) — Calendar event creation, teacher-only invite, Meet REST API co-host/auto-record fallback, edit/delete sync & smart slot suggestion
6. [06-automated-recording-sync-and-video-provider.md](issues/06-automated-recording-sync-and-video-provider.md) — `VideoProvider` abstraction, BullMQ progressive recording sync, dual-strategy discovery, multi-part Drive attachments & notifications
7. [07-web-teacher-scheduling-and-student-playback.md](issues/07-web-teacher-scheduling-and-student-playback.md) — Teacher Pacing + Live Sessions scheduling UX, Drive `/preview` iframe playback with pop-out blocker & Arabic/English i18n
8. [08-docs-security-review-and-verification.md](issues/08-docs-security-review-and-verification.md) — Security hardening checks, full test verification & docs sync

## Dependency Graph

```text
01 (Baseline & Schema)
├── 02 (Admin Google OAuth & Teacher Calendar Email)
├── 03 (Plan Gating & Entitlements)
└── 04 (Group Extra Lessons & Module Move)
      └── 05 (Meet Provisioning, Smart Slots & Lifecycle Sync)  [also depends on 02, 03]
            └── 06 (Recording Sync & VideoProvider)
                  └── 07 (Web Scheduling & Student Playback)    [also depends on 04, 05]
                        └── 08 (Docs, Security Review & Verification)
```
