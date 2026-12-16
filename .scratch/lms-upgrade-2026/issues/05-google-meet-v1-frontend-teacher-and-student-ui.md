# 05: Google Meet v1 Frontend — Teacher Live Sessions Tab & Student Upcoming/Join Card

**What to build:** Build the teacher and student web UI for live sessions in a standalone feature folder (`frontend/src/features/live-sessions/`) with clear local timezone rendering relative to the teacher's timezone.

**Blocked by:** 03, 04

**Status:** done

## Checklist

- [x] **API client (`frontend/src/lib/api.ts`):** Add typed `liveSessionsApi` methods matching `shared/api.ts`.
- [x] **Teacher UI (`frontend/src/features/live-sessions/`):**
  - Add "Live Sessions" tab to Teacher Group view: schedule form (title, `meet.google.com` / HTTPS URL, start/end date-time with teacher timezone captured from browser IANA TZ, optional linked lesson, `autoMarkAttendance` toggle), edit/cancel actions, copy meeting link, and join log drawer/table.
- [x] **Student UI (`frontend/src/features/live-sessions/`):**
  - "Upcoming / Live Now" card on Student Dashboard and Student Group view with live countdown.
  - Render times in the student's local timezone; when student timezone differs from `teacherTimezone`, show a subtle dual-timezone note so Oman/Egypt students never misread session time.
  - Clicking **Join** calls the join endpoint (logging join + auto-attendance) and opens `meetingUrl` in a new tab.
- [x] **i18n (`frontend/src/lib/i18n.tsx`):** Full Arabic (source, RTL) and English copy.
- [x] Run `cd frontend && npm run typecheck && npm test && npm run build` and confirm green.

## Comments
