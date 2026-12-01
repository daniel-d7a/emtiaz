# 02: Backend admin analytics standards, missing metrics, and specs

**What to build:** Fix security/standards violations in `admin-analytics.service.ts` and `admin.controller.ts`, complete the missing F1/F3 metrics and date-range filters across the API contract (`shared/api.ts`, web, mobile), and add allow/deny backend specs.

**Blocked by:** None (can start immediately).

**Status:** done

## Checklist

- [x] **UTF-8 BOM on CSV export:** Prepend `\uFEFF` in `teachersCsv()` in `backend/src/modules/admin/admin-analytics.service.ts` per `docs/security.md`.
- [x] **Soft-delete filtering:** Filter `users.deleted_at IS NULL` in `enrolledPairs`, `linkedStudentsRow`, `students_count`, and `parents_count` queries in `backend/src/modules/admin/admin-analytics.service.ts` per `docs/security.md`.
- [x] **Move inline DTO to `schemas.ts`:** Extract the inline `z.object(...)` in `admin.controller.ts` (`analyticsUpdateFollowup`) into `backend/src/lib/schemas.ts` per `emtiaz-api` §3.
- [x] **Complete F1/F3 metrics & date-range filters:**
  - Add `timeToFirstStudentDays` (or median/avg), `referralRate` (alongside `referralCount`), and `atRiskGroups` to `AdminAnalyticsOverviewDto` in `shared/api.ts` and compute them in `admin-analytics.service.ts`.
  - Support explicit `from` / `to` ISO date-range query params (in addition to `days`) on `/api/admin/analytics/overview`, `/funnels`, `/teachers`, and `/activity`.
  - Propagate contract updates to `frontend/src/lib/api.ts` and `mobile/src/api.ts`.
- [x] **Backend allow/deny specs:** Add tests in `backend/src/modules/admin/admin.spec.ts` covering:
  - Admin access to `/overview`, `/funnels`, `/teachers`, `/teachers?export=csv` (asserting `\uFEFF` BOM), `/activity`, and follow-up update
  - Non-admin roles (teacher, student, parent) and unauthenticated callers → 401/403
  - Soft-deleted students/parents excluded from counts
- [x] Run `cd backend && npm run typecheck && npm test` and `cd mobile && npm run typecheck`.
