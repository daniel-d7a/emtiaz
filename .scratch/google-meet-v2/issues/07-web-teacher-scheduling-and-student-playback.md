# 07: Web UI — Teacher Group Scheduling, Extra Lessons & In-Platform Drive Playback

**What to build:** Deliver the teacher and student web experience for Google Meet v2: enhanced Pacing/Lessons tab ("Add Extra Lesson" with optional live session toggle + inline "Schedule Live Session" per lesson), upgraded Live Sessions tab (Google Meet primary, manual link secondary, smart next-slot autofill, plan-gate prompt, co-host/recording status badges, no "Sync now" button), in-platform Google Drive `/preview` `<iframe>` playback with pop-out blocker/sandbox, and full Arabic-first + English i18n copy.

**Blocked by:** 04, 05, 06

**Status:** done

## Checklist

- [x] **Shared Drive embed helper (`shared/embed.ts`):**
  - Recognize `drive.google.com/file/d/{id}/...` (and `preview`/`view` URLs) and return canonical `https://drive.google.com/file/d/{id}/preview`.
  - Keep existing YouTube, Vimeo, Bunny (`iframe.mediadelivery.net`), and Loom support intact.
  - Add unit test cases for Drive URL normalization and rejecting malicious URLs.
- [x] **In-platform Drive playback (`frontend/src/pages/student/Lesson.tsx` + `frontend/src/lib/attachment.ts`):**
  - Render Google Drive `VIDEO` attachments inside the lesson preview area using an `<iframe>` with:
    - `sandbox="allow-scripts allow-same-origin allow-presentation"` (omitting `allow-popups` and `allow-top-navigation` so the pop-out button cannot open Google Drive in a new tab)
    - `allow="fullscreen"` and `referrerPolicy="no-referrer"`
    - Transparent corner overlay blocking clicks on the top-right Drive pop-out button (RTL/LTR tested — note Google Drive's own player UI is LTR-positioned top-right, verify exact placement)
  - Hide the direct "Download" / external Drive link button for `provider === 'GOOGLE_DRIVE'` attachments so students stay inside Emtiaz.
  - Note: Keep `iframe.mediadelivery.net` (future Bunny Stream) rendering natively through the same `embedUrl` branch with zero layout change.
- [x] **Teacher Live Session Form (`frontend/src/features/live-sessions/TeacherLiveSessionsTab.tsx`):**
  - On opening the create modal, call `GET /api/teacher/groups/:groupId/live-sessions/next-slot` and pre-fill `startsAt` & `endsAt` (editable by teacher, displaying teacher timezone).
  - Primary mode toggle: **"Create Google Meet automatically"** (default when entitled & Google account connected) vs secondary **"Paste meeting link manually"**.
  - When teacher lacks `googleMeetEnabled` or hit `maxMonthlyLiveSessions`, show an inline locked state with upgrade prompt (opening/linking to existing upgrade flow) while keeping **"Paste meeting link manually"** one click away.
  - Show remaining monthly quota badge when `maxMonthlyLiveSessions !== null` (e.g. `3 / 10`).
  - Lesson selector lists master + this group's extra lessons, with clear hint that leaving it blank auto-creates a group-only extra lesson.
  - **Session cards status badges (read-only — NO "Sync now" button):**
    - `source`: Google Meet (automated) vs Manual link
    - `cohostStatus`: `Assigned` vs `Manual host/record needed` (with subtle tooltip explaining Pro account fallback)
    - `recordingSyncStatus`: `Waiting for recording` (with next check time) / `Recording attached` / `No recording found` / `Sync failed`
  - Keep existing Live Sessions tab for full chronological schedule + join logs.
- [x] **Teacher Pacing / Lessons Tab (`frontend/src/pages/teacher/group/PacingTab.tsx`):**
  - Add **"Add Extra Lesson"** button opening a modal with: `title`, `content`, `moduleId` select (default latest module), and an optional toggle **"Schedule a live session for this lesson"** (reusing the same Live Session form fields inline — smart slot prefill + Google Meet / manual toggle).
  - On every lesson row, show an inline **"Schedule Live Session"** action button (if unscheduled) or a compact pill showing the next scheduled session time + status (clicking navigates to or opens the session modal).
  - Keep group-only extra lesson badges + **Edit / Move module** + **Delete** actions from Ticket 04.
- [x] **Teacher Profile & Notification Settings:**
  - Confirm `googleCalendarEmail` field in `frontend/src/pages/Profile.tsx` is wired with i18n and validation.
  - Add `LIVE_RECORDING_READY` label/toggle in the teacher notification preferences UI (wherever `NOTIFICATION_EVENT_TYPES` are rendered).
- [x] **i18n (`frontend/src/lib/i18n/`):**
  - Add genuine Arabic-first copy (matching Emtiaz tone) and English translations for every new label, status badge, fallback notice, empty state, and plan-gate message.
  - Verify RTL mirroring and mobile responsiveness (`390px` viewport).
- [x] **Frontend tests:**
  - Component tests for `TeacherLiveSessionsTab` (auto-slot prefill, Google Meet primary vs manual secondary, plan-gate lock UX, `MANUAL_REQUIRED` badge, recording status badges, absence of "Sync now" button).
  - Component tests for `StudentLesson` Drive preview iframe (sandbox omits `allow-popups`, download link hidden for `GOOGLE_DRIVE`).
  - Component tests for `PacingTab` ("Add Extra Lesson" with inline live session toggle + move module).
  - Run `cd frontend && npm run typecheck && npm test && npm run build`.

## Comments

### Completion summary (2026-12-29)
- Confirmed `shared/embed.ts` Google Drive `/preview` normalization (`frontend/src/lib/embed.spec.ts`) and `Profile.tsx` `googleCalendarEmail` field were already complete.
- Updated `StudentLessonView` contract (`shared/api.ts`), backend lesson view projection (`backend/src/modules/student/student-curriculum.service.ts`), and demo mock (`frontend/src/demo/mockApi.ts`) to expose optional `provider`, `externalId`, and `liveSessionId` on student lesson view attachments.
- Added `isGoogleDrivePreviewUrl` / `isGoogleDriveAttachment` in `frontend/src/lib/attachment.ts` and updated `frontend/src/pages/student/Lesson.tsx` to render Google Drive videos inside a sandboxed `/preview` iframe (`sandbox="allow-scripts allow-same-origin allow-presentation"`, `allow="fullscreen"`, `referrerPolicy="no-referrer"`) with a physical `right-0 top-0` pop-out blocker overlay, hiding Download and "Open in new tab" links for Drive attachments while keeping Bunny Stream (`iframe.mediadelivery.net`) unchanged.
- Extracted reusable `LiveSessionFormFields` (with `useLiveSessionEligibility` & `useSuggestedLiveSlot`) and `LiveSessionFormDialog`, added `liveSessionsApi.getNextSlot`, and upgraded `TeacherLiveSessionsTab` with automatic Google Meet primary / manual secondary toggle, smart next-slot prefill, inline plan-gate lock UX opening `TeacherPlansModal`, monthly quota badge (`used / max`), auto-create extra lesson hint, and read-only `source` / `cohostStatus` / `recordingSyncStatus` indicators (with no "Sync now" button and respecting AGENTS.md pill restraint).
- Upgraded `PacingTab` with an inline "Schedule a live session for this lesson" toggle in the Add Extra Lesson dialog (calling `liveSessionsApi.createSession` with `createLessonTitle` & `moduleId` atomically so zero orphan lesson is created if Google Meet fails, then non-fatally updating lesson `content` if provided) plus per-lesson inline Schedule / active-session status buttons opening `LiveSessionFormDialog`.
- Added `LIVE_RECORDING_READY` toggle row to `NotificationsSettingsPage.tsx` and Arabic-first + English translations in `frontend/src/lib/i18n.tsx`.
- Added/updated unit tests in `live-sessions.spec.tsx`, `Lesson.spec.tsx`, and `PacingTab.spec.tsx`. Verified `frontend` (`npm run typecheck && npm test && npm run build`) and `backend` (`npm run typecheck`).
