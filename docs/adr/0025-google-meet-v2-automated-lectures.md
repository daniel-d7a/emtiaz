# ADR-0025: Google Meet v2 — Automated Lectures, Group Extra Lessons & Drive Recording Sync

Date: 2026-12-29

## Context

Google Meet v1 (`ADR-0024`) let teachers paste an `https://` meeting link and track student joins with UTC auto-attendance. Teachers now need Emtiaz to:
1. Provision Google Meet lectures automatically under the platform's single paid Google account, emailing and calendaring only the teacher as co-host so they can run and record the lecture.
2. Schedule lectures smoothly against each group's `days` + `time` and let groups add group-specific extra lessons (movable across course modules) without altering shared master curriculum.
3. Automatically fetch finished lecture recordings from Google Drive after the lecture ends and embed them inside the lesson in Emtiaz (without copying video bytes to R2/S3 yet, while staying ready to swap to Bunny Stream later).
4. Gate automated Google Meet creation behind teacher subscription plans while leaving manual links available to all teachers.

## Decisions

1. **Single platform Google host account with AES-256-GCM encrypted tokens.** Admin connects one Google account via OAuth2 (`platform_google_connections`, singleton `id = 'global'`). Refresh/access tokens are encrypted at rest with AES-256-GCM using `GOOGLE_OAUTH_ENCRYPTION_KEY` (required in production; dev/test falls back to a deterministic secret derived from `BETTER_AUTH_SECRET`).
2. **Workspace-ready Meet REST API with personal Pro fallback.** On session creation, Emtiaz always creates a Calendar event (`conferenceDataVersion: 1`, `sendUpdates: 'all'`) with **only the teacher** as attendee (`googleCalendarEmail ?? email`), never students. It then attempts Meet REST API `spaces.members.create` (`COHOST`) and `artifactConfig.recordingConfig.autoRecordingGeneration = 'ON'`. If the connected personal Google One Pro account rejects Meet REST API (`403`/unsupported), creation still succeeds with `cohostStatus = 'MANUAL_REQUIRED'` and alerts the teacher. Upgrading to a single Google Workspace Business Standard+ seat later requires only reconnecting in Admin.
3. **OAuth scopes.** We request `openid email`, `calendar.events`, `drive`, `meetings.space.created`, `meetings.space.settings`, and `meetings.space.readonly` (the last is needed to read `conferenceRecords` and `recordings` during sync). Only `calendar.events` and `drive` are enforced as required at callback time. The `drive` scope (rather than `drive.file`) is required because Google Meet saves recordings independently into the organizer's `Meet Recordings/` folder, not as app-created files, so Emtiaz needs permission to set `copyRequiresWriterPermission: true` and viewer-only sharing on those recordings. Note: `drive` is a restricted Google OAuth scope requiring verification before wide public launch; while restricted to the single platform admin account in testing/internal mode this works directly.
4. **Group-scoped extra lessons (`lessons.group_id`).** `lessons.group_id` is nullable (`NULL` = master course lesson; populated = group-only extra lesson), matching `lesson_attachments` and `homework`. `lessons.module_id` remains `NOT NULL` so existing inner joins stay intact; teachers can move extra lessons across modules in the same course. Every new live session links to a lesson (auto-creating a group-only extra lesson if none is specified).
5. **Automated recording sync & `VideoProvider` seam.** BullMQ runs progressive sync checks at `endsAt + 30m`, `+1h`, `+2h`, `+4h`, `+6h`, and `+12h` (no manual "Sync now" button). Discovery tries Meet REST API `conferenceRecords.recordings` first, then falls back to Calendar `attachments[]` and Drive `Meet Recordings/` matching by time window + meet code/title. Recordings are stored as group-scoped `VIDEO` `lesson_attachments` with `provider = 'GOOGLE_DRIVE'`, `externalId = driveFileId`, and `liveSessionId` (unique partial index prevents duplicates on multi-part or retried syncs). Playback uses Google Drive's `/preview` `<iframe>` with sandboxing (omitting `allow-popups`) and a corner pop-out blocker. Implementing `BunnyStreamVideoProvider` later is a drop-in swap behind `VideoProvider`.
6. **Plan gating.** `plans` and `teacher_subscriptions` gain `google_meet_enabled` (`boolean`, default `false`) and `max_monthly_live_sessions` (`integer | null`, `null` = unlimited). Automated Google Meet creation enforces both via `TeacherEntitlementsService.assertCanCreateGoogleMeetSession(teacherId)`; manual links stay free on all plans.

## Consequences

- **No R2/S3 bandwidth or storage surge** while recordings remain on Google Drive, with a clear migration path to Bunny Stream (`provider = 'BUNNY_STREAM'`).
- **Predictable upgrade path** from personal Google One Pro to Google Workspace Business Standard+ via a single Admin reconnect and capability probe.
- **Zero disruption to existing v1 rows** thanks to strictly append-only nullable/defaulted schema additions.
- **Trade-off (Drive `/preview` iframe):** Students stay inside Emtiaz without download buttons, though Drive's viewer permission requires the file to be link-accessible (with `copyRequiresWriterPermission: true`) and Drive enforces undocumented per-file playback rate limits at scale — motivating the planned Bunny Stream migration.
