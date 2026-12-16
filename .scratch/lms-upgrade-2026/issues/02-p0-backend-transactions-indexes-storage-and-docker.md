# 02: P0 Backend — Transactions, DB Indexes, Pool Hardening, Upload Validation & Docker Safety

**What to build:** Close reliability, concurrency, storage-security, and container-hardening gaps before building new backend features.

**Blocked by:** None (can run in parallel with 01, or immediately after).

**Status:** done

## Checklist

- [x] **Missing transactions & atomic code redemption:**
  - Wrap `joinGroupByCode` (`backend/src/lib/group-join.ts`), `TeacherService.updateQuiz`, `TeacherService.moveStudent`, and `OnboardingService.syncTeacherGrades` in DB transactions.
  - Make `TeacherEntitlementsService.redeemCode` atomic (`WHERE used_count < max_uses`).
- [x] **DB indexes (`backend/src/db/schema.ts` + Drizzle migration):**
  - Add missing indexes on `quizzes`, `manualGradeColumns`, `lessonAttachments`, `courses`, `users`, `groupStudents.joinedAt`, `sessions.expiresAt`, and `verifications`.
  - Drop the 5 redundant duplicate indexes. (Dropped all 6 redundant indexes: `plans_slug_idx`, `promo_codes_code_idx`, `teacher_discounts_teacher_idx`, `teacher_referrals_taker_idx`, `teacher_grades_teacher_idx`, and `group_homework_group_idx`.)
- [x] **Harden Postgres pool (`backend/src/db/index.ts`):** Configure `max`, connection/idle timeouts, and attach `pool.on('error', ...)`.
- [x] **Server-side upload validation:** Enforce file size & MIME/type server-side in `StorageService.presignedPut()` and verify uploaded objects via `HeadObjectCommand` in `attach()` / `submitHomework()` (fix or remove unused `objectExists()`).
- [x] **Container & migration safety:** Run `backend/Dockerfile` as non-root `USER node`, and guard startup `applyMigrations` / `bootstrapProduction` with a Postgres advisory lock.
- [x] Run `cd backend && npm run typecheck && npm test` and confirm green.

## Comments

- Also updated `docs/security.md` (Ticket 01 follow-up) to reflect `AuthGuard` cookie-cache + `SessionRevocationStore` behavior, and `backend/scripts/storage-check.ts` to use `verifyUploadedObject()`.
- Verification: `cd backend && npm run typecheck` passed; `cd backend && npm test` passed (27/27 suites, 311/311 tests).
