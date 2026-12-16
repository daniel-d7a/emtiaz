# 14: P2 Frontend Modularization, Zod v4 Alignment & Final Pre-Launch Migration Squash

**What to build:** Split giant frontend page files into maintainable feature subfolders, align frontend Zod v3 → v4, clean up remaining `useState` forms where beneficial, and perform the single final pre-launch Drizzle migration squash.

**Blocked by:** 05, 07, 08, 10, 11, 12, 13

**Status:** ready-for-agent

## Checklist

- [ ] **Split giant frontend pages into feature subfolders:**
  - `frontend/src/pages/teacher/Group.tsx`
  - `frontend/src/pages/admin/Settings.tsx`
  - `frontend/src/pages/teacher/Curriculum.tsx`
  - `frontend/src/pages/admin/Teachers.tsx`
  - `frontend/src/pages/Profile.tsx`
  - `frontend/src/pages/admin/Students.tsx`
  - `frontend/src/pages/Register.tsx`
- [ ] **Zod v4 alignment & forms:** Upgrade `frontend/package.json` from `zod` v3 to v4 (matching `backend/`), fix any breaking schema calls, and migrate remaining complex `useState` forms to `react-hook-form` where it reduces boilerplate.
- [ ] **Single pre-launch Drizzle migration squash:** Squash `backend/drizzle/` migrations cleanly into a fresh baseline after all schema changes from Tickets 01–12 have landed, and verify `db:migrate && db:seed` against a clean Postgres DB.
- [ ] **Final full-stack verification:** Run `cd backend && npm run typecheck && npm test` and `cd frontend && npm run typecheck && npm test && npm run build`.

## Comments
