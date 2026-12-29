# 06: Automated Recording Sync & `VideoProvider` Abstraction (Drive Now → Bunny Later)

**What to build:** Build the `VideoProvider` abstraction (with `GoogleDriveVideoProvider` implemented now and clearly structured for a future `BunnyStreamVideoProvider` swap), the BullMQ progressive recording-sync job (`+30m` → `+12h`, no manual "Sync now" button), dual-strategy discovery (Meet REST API first → Drive/Calendar fallback), multi-part attachment support, and student/teacher notifications.

**Blocked by:** 05

**Status:** done

## Checklist

- [x] **`VideoProvider` interface (`backend/src/modules/live-sessions/video-provider.ts`):**
  - Define clean interface:
    - `readonly provider: 'GOOGLE_DRIVE' | 'BUNNY_STREAM'`
    - `buildEmbedUrl(externalId: string): string`
    - `preparePlaybackAccess(externalId: string): Promise<{ url: string; mimeType?: string; fileSizeBytes?: number }>`
  - Implement `GoogleDriveVideoProvider`:
    - `buildEmbedUrl(fileId)` → `https://drive.google.com/file/d/${fileId}/preview`
    - `preparePlaybackAccess(fileId)`:
      1. `PATCH drive/v3/files/{fileId}` setting `copyRequiresWriterPermission: true` (disables viewer download/print/copy).
      2. `POST drive/v3/files/{fileId}/permissions` granting `{ type: 'anyone', role: 'reader' }` (idempotent; ignore already-exists conflict).
      3. Return `{ url: buildEmbedUrl(fileId), mimeType, fileSizeBytes }`.
  - Add short code comment marking the exact drop-in point for `BunnyStreamVideoProvider`.
- [x] **Recording discovery (`backend/src/modules/live-sessions/google-recording-discovery.service.ts`):**
  - **Strategy 1 (Workspace — exact):** If `session.googleSpaceName` is present, call Meet REST API `GET v2/conferenceRecords?filter=space.name="${spaceName}"` → for each record overlapping `[startsAt - 30m, endsAt + 2h]`, fetch `GET v2/{recordName}/recordings` and extract `driveDestination.file` IDs for `state === 'FILE_GENERATED'`.
  - **Strategy 2 (Personal Pro / fallback):**
    1. Check Calendar event `GET calendar/v3/calendars/primary/events/{googleEventId}` for `attachments[]` containing video MIME types (`video/*`) and extract Drive `fileId`.
    2. If none found yet, search Google Drive `GET drive/v3/files` in `Meet Recordings` folder (mimeType `video/*`, `trashed = false`, `createdTime >= startsAt - 15m` and `createdTime <= endsAt + 12h`) matching `googleMeetCode` or normalized session `title`.
  - Deduplicate discovered Drive file IDs and order chronologically (`createdTime asc`).
  - Handle multi-part recordings cleanly (if 1 file: `"{session.title} — Recording"`; if N files: `"{session.title} — Recording (Part 1)"`, `"(Part 2)"`, etc.).
- [ ] **BullMQ progressive sync job (`backend/src/modules/live-sessions/recording-sync.service.ts`):**
  - [x] Register job handler `live-session.sync-recording` via `JobsService.registerHandler`.
  - [x] Fixed retry schedule offsets relative to `session.endsAt`:
    - Attempt 1: `+30 min`
    - Attempt 2: `+1 hour`
    - Attempt 3: `+2 hours`
    - Attempt 4: `+4 hours`
    - Attempt 5: `+6 hours`
    - Attempt 6: `+12 hours`
  - [x] Expose `scheduleSync(sessionId, endsAt, attemptIndex = 0)` using deterministic jobId (`recording-sync:${sessionId}`) so rescheduling replaces any pending job cleanly (`remove` + `add` with `delay`), and `cancelSync(sessionId)` called on session delete.
  - [ ] Wire into `LiveSessionsModule`, `LiveSessionsService.createSession`, `updateSession`, and `deleteSession` (from Ticket 05).
  - [x] **Idempotent attachment:** For each discovered Drive file:
    1. Call `videoProvider.preparePlaybackAccess(fileId)`.
    2. Insert into `lesson_attachments` (`lessonId: session.lessonId`, `groupId: session.groupId`, `fileType: 'VIDEO'`, `provider: 'GOOGLE_DRIVE'`, `externalId: fileId`, `liveSessionId: session.id`, `url`, `r2ObjectKey: null`) with `onConflictDoNothing` on `(liveSessionId, externalId)`.
  - [x] **Wait for late parts vs finalize:** When at least 1 recording is found and attached, mark `recordingSyncStatus = 'SYNCED'`, `recordingSyncedAt = now`, send notifications (below). If 0 recordings are found:
    - If more retry offsets remain: increment `recordingSyncAttempts`, update `recordingSyncNextAt`, and enqueue next delay.
    - If all 6 offsets are exhausted: mark `recordingSyncStatus = 'NOT_FOUND'`, clear `recordingSyncNextAt`, and notify the teacher in-app.
  - [x] On transient API/token error: log warning, record sanitized `recordingLastError`, keep retrying (marking `FAILED` only if account is `NEEDS_RECONNECT` or retries exhaust).
  - [x] **No manual "Sync recording now" endpoint or button.**
- [x] **Notifications (`NotificationDispatcherService` + `NotificationsService`):**
  - Add `LIVE_RECORDING_READY` to `GROUP_BROADCAST_EVENTS` in `notification-dispatcher.service.ts` (note: teacher notification settings i18n label belongs to Ticket 07/UI wiring).
  - When recording(s) are attached:
    - Dispatch `LIVE_RECORDING_READY` to enrolled active students in `session.groupId` (only when the linked lesson is not hidden for the group; respect existing notification rules).
    - Send in-app confirmation notification to the teacher (`TEACHER` type).
  - When retries exhaust with `NOT_FOUND` (or permanent `FAILED`):
    - Send in-app alert notification to the teacher explaining no recording was found in Google Drive for that lecture.
- [x] **Startup/periodic safeguard:** On module init (or lightweight safety check), ensure `JobsService` handler is registered cleanly; document Redis persistence note.
- [x] **Tests (`recording-sync.spec.ts`):**
  - Strategy 1 (Workspace Meet API) returns 2 recordings → attaches `Part 1` and `Part 2`, sets `copyRequiresWriterPermission: true`, grants viewer permission, sets `SYNCED`, notifies students + teacher.
  - Strategy 2 (Personal Pro fallback): Meet API unavailable → finds recording via Calendar `attachments[]` or Drive `Meet Recordings/` search → attaches idempotently.
  - Re-running sync on already-attached file IDs creates zero duplicates and sends zero duplicate notifications.
  - Retry schedule advances `+30m -> +1h -> +2h -> +4h -> +6h -> +12h`, marks `NOT_FOUND` after attempt 6, and notifies teacher once.
  - Rescheduling `endsAt` replaces pending job delay; deleting session cancels pending job.
  - `shared/embed.ts` Google Drive `/preview` helper added with `frontend/src/lib/embed.spec.ts`.

## Comments

- **Core services complete (awaiting coordinator wiring):** `video-provider.ts`, `google-recording-discovery.service.ts`, `recording-sync.service.ts`, `recording-sync.spec.ts`, `jobs.service.ts` (`removeJob` + `JobContext.reschedule` via BullMQ `moveToDelayed`/`DelayedError`), `notification-dispatcher.service.ts` (`LIVE_RECORDING_READY` in `GROUP_BROADCAST_EVENTS`), and `shared/embed.ts` (+ `frontend/src/lib/embed.spec.ts`) are implemented and tested.
- **Remaining:** Wire `GoogleDriveVideoProvider`, `{ provide: VIDEO_PROVIDER, useExisting: GoogleDriveVideoProvider }`, `GoogleRecordingDiscoveryService`, and `RecordingSyncService` into `LiveSessionsModule`, call `scheduleSync`/`cancelSync` from `LiveSessionsService.createSession`/`updateSession`/`deleteSession`, and add the `LIVE_RECORDING_READY` label in teacher notification settings UI (Ticket 07).
