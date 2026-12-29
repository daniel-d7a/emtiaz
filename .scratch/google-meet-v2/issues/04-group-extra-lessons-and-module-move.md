# 04: Group-Scoped Extra Lessons & Module Reassignment

**What to build:** Allow groups to deviate from the master course curriculum by adding extra lessons scoped solely to one group (`lessons.groupId`), keeping `lessons.moduleId` required (defaulting to the latest module, auto-creating one if none exists), letting teachers move group extra lessons across modules in the same course, and strictly isolating visibility everywhere in backend & web UI.

**Blocked by:** 01

**Status:** done

## Checklist

- [x] **Teacher endpoints (`backend/src/modules/teacher/teacher-groups.controller.ts` & `teacher-groups.service.ts`):**
  - `POST /api/teacher/groups/:groupId/lessons` — creates a group-scoped lesson (`lessons.groupId = groupId`, optional `moduleId` defaulting to the course's last module by `displayOrder`; if the course has 0 modules, auto-create a default module e.g. `"الدروس الإضافية" / "Extra Lessons"` inside a transaction). Supports `title`, `content`, `moduleId?`.
  - `PATCH /api/teacher/groups/:groupId/lessons/:lessonId` — edits title/content and allows moving `moduleId` to any other module **in the same course** (recomputing `displayOrder` cleanly to the end of the target module). Rejects moving master course lessons (`lesson.groupId === null`) via this endpoint or moving to another course's module.
  - `DELETE /api/teacher/groups/:groupId/lessons/:lessonId` — deletes a group-scoped extra lesson only (rejects master lessons so teachers can't accidentally wipe shared curriculum from a group tab).
  - Include `groupId` and `moduleId` + `moduleTitle` on `groupPacing()` response items (grouped or annotated with module info) so the UI can badge group-only lessons and pick/change modules.
- [x] **Master vs. group isolation audit across all `lessons` queries:**
  - Audit every file on `agent/lms-overhaul` that queries `lessons` / `lessons.moduleId`:
    - `teacher-courses.service.ts`: master curriculum (`getCourseCurriculum`) & course counts exclude group-only lessons (`isNull(lessons.groupId)`).
    - `teacher-groups.service.ts`: `groupPacing`, `groupRoster`, `stats`, and attendance counts include `or(isNull(lessons.groupId), eq(lessons.groupId, groupId))` — never leaking Group A's extra lessons into Group B.
    - `teacher-gradebook.service.ts`: scope lesson-level quiz columns to master + this group's extra lessons.
    - `teacher-access.ts`: `assertOwnsLesson` continues to work; add/verify group scope checks when modifying group lesson access/attachments/homework.
    - `student-curriculum.service.ts`, `student-assessments.service.ts`, `student-dashboard.queries.ts`: students only see master lessons + extra lessons belonging to their enrolled `groupId` (deny direct lesson-view / complete / quiz / homework calls for another group's extra lesson with `403`).
    - `parent.service.ts`: child progress & attendance include master + that child's group extra lessons only.
    - `public.controller.ts`: public course previews show master lessons only (`isNull(lessons.groupId)`).
    - `storage.controller.ts`: downloading attachments on a group extra lesson checks enrollment in that exact `groupId`.
    - `admin-users.service.ts` / `admin-mcp.service.ts` / `question-bank.service.ts`: exclude group-only lessons where master counts are expected.
    - `live-sessions.service.ts`: `assertLessonInCourse` also rejects a `lessonId` whose `groupId` is non-null and `!== session.groupId`.
- [x] **Shared contracts & client (`shared/api.ts`, `frontend/src/lib/api.ts`):**
  - Update `TeacherPacing` lesson entries to include `groupId: string | null`, `moduleId: string`, `moduleTitle: string`, and expose `modules: Array<{ id: string; title: string }>` on `TeacherPacing` for the module picker.
  - Add API helpers for creating, updating/moving, and deleting group extra lessons.
- [x] **Web UI (`frontend/src/pages/teacher/group/PacingTab.tsx`):**
  - Add **"Add Extra Lesson"** button opening a clean dialog (`title`, `content`, `moduleId` select defaulting to the latest module).
  - Visually badge group-only extra lessons (e.g. `مخصص للمجموعة` / `Group only`) with actions to **Edit / Move to module** and **Delete**.
  - Group lessons cleanly by module (or show module chip + filter) so moving an extra lesson visibly relocates it.
- [x] **Tests:**
  - Create extra lesson with explicit `moduleId`, default latest module, and course with 0 modules (auto-creates module).
  - Move extra lesson to another module in same course (succeeds); move to another course's module (403/404); move/delete master lesson via group endpoint (403).
  - Strict cross-group isolation tests: Group B teacher pacing, Group B student curriculum, Group B student direct `lesson-view`/`complete`/`download`, and master course curriculum must **not** see Group A's extra lesson.
  - Verify Group A live session rejects linking Group B's extra lesson.
  - Run `cd backend && npm run typecheck && npm test` and `cd frontend && npm run typecheck && npm test`.

## Comments

- Implemented Ticket 04 on top of Ticket 01's baseline schema/contracts (did not modify `backend/src/db/schema.ts`, `shared/api.ts`, or Drizzle migrations).
- Extracted reusable `createGroupExtraLesson` and `assertLessonAccessibleForGroup` helpers in `backend/src/modules/teacher/teacher-access.ts` (and re-exported `createGroupExtraLesson` from `teacher-groups.service.ts`) so Ticket 05's `LiveSessionsService` can reuse them directly.
- Added `POST/PATCH/DELETE /api/teacher/groups/:groupId/lessons(/:lessonId)` with strict ownership, course-module validation, master-lesson protection (403), cross-group protection (403), transactional module reassignment with recomputed `displayOrder`, and automatic `"الدروس الإضافية"` module creation when a course has 0 modules.
- Audited and enforced master (`isNull(lessons.groupId)`) vs. group (`or(isNull(lessons.groupId), eq(lessons.groupId, groupId))`) isolation across `teacher-courses.service.ts`, `teacher-groups.service.ts`, `teacher-gradebook.service.ts`, `teacher-assessments.service.ts`, `student-access.ts`, `student-curriculum.service.ts`, `student-assessments.service.ts`, `student-dashboard.queries.ts`, `student-dashboard.service.ts`, `parent.service.ts`, `public.controller.ts`, `storage.controller.ts`, `admin-users.service.ts`, `admin-mcp.service.ts`, and `live-sessions.service.ts`. (`question-bank.service.ts` only uses `lessons.moduleId` for course lookup.)
- Updated `frontend/src/lib/api.ts` (`createGroupLesson`, `updateGroupLesson`, `deleteGroupLesson`), `frontend/src/lib/i18n.tsx` (Arabic-first + English keys), and `frontend/src/pages/teacher/group/PacingTab.tsx` (lessons grouped by module, "Add extra lesson" dialog defaulting to latest module, "Group only" badge, Edit/Move to module dialog, and Delete confirmation dialog).
- Verification:
  - `cd backend && npm run typecheck` — passed.
  - `cd frontend && npm run typecheck` — passed.
  - `cd frontend && npm test` — passed (29 files, 149/149 tests).
  - `npx jest group-extra-lessons` (isolated `oman_lms_test_t04`) — passed (17/17 tests).
  - Targeted backend suites on `oman_lms_test_t04`: `teacher.spec.ts`, `parent.spec.ts`, `student.spec.ts`, `live-sessions.spec.ts`, `teacher-referrals.spec.ts`, `teacher-gifts.spec.ts`, `teacher-limits.spec.ts`, `teacher-entitlements.spec.ts`, `storage.service.spec.ts`, `google-oauth.service.spec.ts`, `google-token-crypto.spec.ts`, `redis-throttler.storage.spec.ts` all passed. `storage.controller.spec.ts` had 8 presigned-URL redirect tests return `503` (MinIO/R2 not configured in this env; all authz/403 assertions passed).
