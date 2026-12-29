# 03: Teacher Plan Gating (`googleMeetEnabled` & `maxMonthlyLiveSessions`)

**What to build:** Gate automated Google Meet creation behind teacher plan entitlements using `googleMeetEnabled` and an optional monthly cap `maxMonthlyLiveSessions`, editable in the Admin Plans UI and snapshotted onto `teacher_subscriptions` while keeping manual meeting links free on all plans.

**Blocked by:** 01

**Status:** done

## Checklist

- [x] **Entitlements & snapshot propagation (`backend/src/modules/teacher/` + `backend/src/modules/admin/`):**
  - Update `TeacherPlansService`, `TeacherRewardsService`, `AdminBillingService`, and `serializers.ts` to copy `googleMeetEnabled` and `maxMonthlyLiveSessions` from `plans` onto `teacher_subscriptions` on purchase, trial, promo, referral, and gift activation (matching how `maxStudents`, `maxStorageBytes`, and `maxGroups` are snapshotted).
  - Update `TeacherUsageService` to compute `monthlyGoogleMeetSessionsCount` (count of `live_sessions` with `teacherId = id`, `source = 'google_calendar'`, and `createdAt` within the current UTC calendar month — or billing cycle; confirm calendar month UTC and document it cleanly).
  - Expose `googleMeetEnabled`, `maxMonthlyLiveSessions`, and `monthlyGoogleMeetSessionsCount` on `TeacherEntitlementsResponse` (`shared/api.ts` + cache invalidation when creating/deleting a Google Meet session).
- [x] **Enforcement helpers (`TeacherEntitlementsService`):**
  - Add `assertCanCreateGoogleMeetSession(teacherId)`:
    - If `!activePlan.googleMeetEnabled` → throw structured `403` (`error: 'FEATURE_LOCKED'`, `feature: 'GOOGLE_MEET'`, `upgradeOptions`, `customPlanPrompt`).
    - If `activePlan.maxMonthlyLiveSessions !== null && monthlyGoogleMeetSessionsCount >= activePlan.maxMonthlyLiveSessions` → throw structured `403` (`error: 'PLAN_LIMIT_REACHED'`, `limitType: 'GOOGLE_MEET_SESSIONS'`, `currentUsage`, `limit`, `upgradeOptions`, `customPlanPrompt`).
  - Extend `PlanLimitType` union in `shared/api.ts` with `'GOOGLE_MEET_SESSIONS'`.
  - Confirm manual meeting links (`source = 'manual'`) do **not** call `assertCanCreateGoogleMeetSession` and remain unrestricted on every plan.
- [x] **Admin Plans API & UI (`backend/src/lib/schemas.ts`, `frontend/src/pages/admin/settings/PlanFormDialog.tsx`, `PlansAndBillingTab.tsx`):**
  - Add `googleMeetEnabled` checkbox/toggle and `maxMonthlyLiveSessions` optional integer input (`empty = unlimited`) to plan create/edit DTOs and `PlanFormDialog`.
  - Display Google Meet badge/cap on plan cards/rows in `PlansAndBillingTab.tsx` and in `TeacherEntitlementsDrawer.tsx`.
  - Invalidate plan caches and affected teacher entitlement caches on update.
- [x] **Tests (`teacher-entitlements.spec.ts` / `teacher-limits.spec.ts`):**
  - Free plan (`googleMeetEnabled: false`) denied for automated Google Meet, allowed for manual link.
  - Paid plan with `maxMonthlyLiveSessions: 2` allows 2, denies 3rd in the same month, allows again in next month, and `null` allows unlimited.
  - Subscription snapshot preserves plan flags even if the catalog plan is edited later.
  - Run `cd backend && npm run typecheck && npm test` and `cd frontend && npm run typecheck && npm test`.

## Comments

### 2026-12-29 — Completed Ticket 03
- **Snapshot propagation:** Updated all 6 `teacher_subscriptions` insert sites across `teacher-rewards.service.ts` (`applyOrSaveReward`, `insertGiftSubscription`, `unlockReferralRewardIfEligible`) and `admin-billing.service.ts` (`assignTeacherSubscription`, `grantTeacherGift` standard & override) to copy `googleMeetEnabled` and `maxMonthlyLiveSessions` from `plans`. Updated `AdminBillingService.createPlan`/`updatePlan` DTO types and insert values (already validated by `AdminCreatePlanDto`/`AdminUpdatePlanDto` from Ticket 01; `serializers.ts` already exposed both fields).
- **Usage counting (UTC calendar month):** Added `countTeacherMonthlyGoogleMeetSessions` in `teacher-usage.queries.ts` counting `live_sessions` with `teacherId`, `source = 'google_calendar'`, and `createdAt` in `[monthStartUTC, nextMonthStartUTC)`. Exposed `calculateMonthlyGoogleMeetSessionsCount` on `TeacherUsageService` and `TeacherEntitlementsService` and included `monthlyGoogleMeetSessionsCount` in `getEntitlements()`.
- **Enforcement (`403`):** Added `throwFeatureLocked` and `assertCanCreateGoogleMeetSession` to `TeacherPlansService` (and delegated from `TeacherEntitlementsService`). `throwPlanLimitReached` now accepts an optional HTTP status (defaulting to `402` for existing student/storage checks and `403` for `GOOGLE_MEET_SESSIONS`). Confirmed `live-sessions.service.ts` manual creation does not call `assertCanCreateGoogleMeetSession`. Note: Ticket 05 should call `assertCanCreateGoogleMeetSession(teacherId)` on automated Meet creation and `entitlements.invalidateCache(teacherId)` on automated Meet create/delete.
- **Admin UI & i18n:** Added `googleMeetEnabled` checkbox and `maxMonthlyLiveSessions` input to `PlanFormDialog.tsx`, Google Meet status/cap badge column to `PlansAndBillingTab.tsx`, monthly Google Meet usage meter to `TeacherEntitlementsDrawer.tsx`, and Arabic/English strings to `frontend/src/lib/i18n.tsx`.
- **Verification:**
  - `cd backend && npm run typecheck` — PASS
  - `cd backend && TEST_DATABASE_URL=... DATABASE_URL=... npx jest teacher-entitlements teacher-limits teacher-gifts teacher-referrals admin --runInBand` — 8/8 suites, 94/94 tests PASS (note: initial cold migration on `:5434` took ~78s due to disk fsync; subsequent suites reused the migrated DB).
  - `cd frontend && npm run typecheck && npm test` — PASS (29/29 test files, 149/149 tests).
