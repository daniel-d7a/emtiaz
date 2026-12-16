# 01: P0 Backend — AuthGuard, Entitlements Redis Cache, AuditInterceptor & N+1 Fixes

**What to build:** Eliminate per-request DB overhead and hot-path N+1 queries across auth, teacher entitlements, admin auditing, and core student/parent/public endpoints.

**Blocked by:** None (can start immediately).

**Status:** done

## Checklist

- [x] **Entitlements Redis cache:** Cache `getEntitlements(teacherId)` in Redis (60s TTL) inside `backend/src/auth/teacher-entitlements.guard.ts` / `teacher-entitlements.service.ts`, with explicit cache invalidation on enrollment, upload, group, and plan/code changes.
- [x] **Fix `AuthGuard` cookie cache bypass:** Update `backend/src/auth/auth.guard.ts` so `disableCookieCache: true` does not execute on every request (especially `@Public()` routes).
- [x] **Fix N+1 and duplicate queries:**
  - `ParentService.myStudents()` and `ParentService.getChildHomework()`
  - `StudentService.home()` and `StudentService.curriculum()`
  - `PublicController`, `OnboardingService.me()`, and `StorageController.courseForLesson()`
- [x] **Non-blocking `AuditInterceptor`:** Make `backend/src/modules/admin/audit.interceptor.ts` non-blocking (fire-and-forget with error logging) and remove ~18 duplicate pre-mutation `admin.audit()` calls in `AdminController`.
- [x] Run `cd backend && npm run typecheck && npm test` and confirm green.

## Comments

- Added `EntitlementsCache` (`backend/src/auth/entitlements-cache.ts`, 60s TTL capped to `activePlan.endsAt`, fail-open to DB when Redis is unset or unreachable) and wired explicit invalidation across enrollment, upload/attachment/homework/lesson/module/course, group, plan/promo/referral/gift/subscription, and notification-settings mutations.
- Updated `AuthGuard` (`backend/src/auth/auth.guard.ts`) + `SessionRevocationStore` (`backend/src/auth/session-revocation.ts`) to skip `getSession` on credential-less `@Public()` routes, use `cookieCache` on non-sensitive `GET` reads, and enforce `disableCookieCache: true` on mutations, `/api/admin/*`, `/api/me*`, `mustChangePassword` flows, and suspended/deleted/password-changed users. (Follow-up: update `docs/security.md` line 17-19 outside this backend-only ticket.)
- Batched queries and eliminated duplicate lookups in `StudentService.home()`, `StudentService.curriculum()`, `ParentService.myStudents()`, `ParentService.getChildHomework()`, `PublicController`, `OnboardingService.me()`, and `StorageController.courseForLesson()`.
- Switched `AuditInterceptor` to fire-and-forget `tap` with error logging and replaced the 18 pre-mutation `admin.audit()` calls in `AdminController` with post-mutation `@AuditAction(...)` metadata on `AuditInterceptor`.
- Verified `cd backend && npm run typecheck && npm test` with `test-db` running on `:5434`: 27/27 test suites, 303/303 tests passed.
