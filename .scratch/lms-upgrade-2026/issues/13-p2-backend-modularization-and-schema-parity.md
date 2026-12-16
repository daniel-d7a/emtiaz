# 13: P2 Backend Modularization & Contract/OpenAPI Parity

**What to build:** Break up the remaining monolithic backend services/controllers into smaller bounded-context Nest modules and tighten `shared/api.ts` / OpenAPI parity.

**Blocked by:** 04, 06, 09, 11, 12

**Status:** ready-for-agent

## Checklist

- [ ] **Split god services & controllers:**
  - `teacher.service.ts` (~3.2k LOC) & `teacher.controller.ts` → bounded-context modules/services (courses/curriculum, groups/rosters, homework/grading, attendance/gradebook).
  - `teacher-entitlements.service.ts` (~1.4k LOC) → focused plan/usage/code services.
  - `admin.service.ts` (~2.1k LOC) & `admin.controller.ts` → focused admin user/content/settings/audit services.
  - `student.service.ts` (~1.4k LOC) → focused dashboard/curriculum/assessment services.
- [ ] **Contract & OpenAPI parity:** Audit `shared/api.ts` against Nest controllers/DTOs and eliminate any type drift. *(Skip `mobile/src/api.ts` per exclusion.)*
- [ ] **Docs:** Update `docs/architecture.md` module map to reflect the new bounded-context structure.
- [ ] Run `cd backend && npm run typecheck && npm test` and confirm zero regressions.

## Comments
