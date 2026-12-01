# 01: Backend auth, email verification, and onboarding fixes + specs

**What to build:** Close the backend auth/onboarding gaps from the launch review: align `sendOnSignIn`, centralize synthetic email detection, enforce required `gradeId`/`subject` on profile completion, and add full allow/deny backend specs for `POST /api/me/complete-profile` and Google account linking.

**Blocked by:** None (can start immediately).

**Status:** done

## Checklist

- [x] **A2 `sendOnSignIn`:** Keep `sendOnSignIn: false` in `backend/src/auth/auth.ts` (avoids email spam on every login; users have the banner resend button) and update `.scratch/launch-2026/plan.md` to match.
- [x] **Centralize synthetic email check:** Reuse `SYNTHETIC_EMAIL_SUFFIX` / `isSyntheticEmail()` from `backend/src/modules/notifications/resend-email.sender.ts` (or move to a shared helper) across `onboarding.service.ts`, `admin.service.ts`, `teacher.service.ts`, and `public.controller.ts` instead of repeating `'@phone.emtyazapp.com'`.
- [x] **B3 required profile fields:** In `backend/src/lib/schemas.ts`, make `gradeId` required when `role === 'STUDENT'` and `subject` required when `role === 'TEACHER'` in `completeProfileSchema` (via `superRefine`), matching `plan.md` ("role, country, phone, grade/subject").
- [x] **B5 backend specs:** Add tests in `backend/src/modules/onboarding/onboarding.spec.ts` covering:
  - Unauthenticated caller → 401
  - First-time Google/incomplete user completing profile as STUDENT (requires `gradeId`) and as TEACHER (requires `subject`) → 200 and role/fields persisted
  - Missing required `gradeId` (student) or `subject` (teacher) → 400
  - Calling `/api/me/complete-profile` again after completion → role lock / rejection
  - Account linking by verified email and error paths
- [x] Run `cd backend && npm run typecheck && npm test` and confirm green.
