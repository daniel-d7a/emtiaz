# 03: Frontend auth and onboarding UI standards

**What to build:** Fix profile-completion route enforcement, bring all new auth/onboarding pages up to `emtiaz-ui` and `AGENTS.md` standards (RHF+Zod, i18n, `localizeName`, design tokens, error handling), and remove duplicated Google button divider markup.

**Blocked by:** 01

**Status:** done

## Checklist

- [x] **B3 route enforcement:** Enforce `/complete-profile` redirect in `requireAuth()` as well as `requireRole()` in `frontend/src/lib/session.ts` so incomplete users cannot enter shared authenticated routes (e.g. `/profile`).
- [x] **RHF + Zod forms:** Refactor `frontend/src/pages/CompleteProfile.tsx`, `ForgotPassword.tsx`, and `ResetPassword.tsx` to use `react-hook-form` + `zodResolver` per `emtiaz-ui`, requiring `gradeId` for students and `subject` for teachers in `CompleteProfile.tsx`.
- [x] **Taxonomy localization:** Use `localizeName` for country/grade/subject options in `frontend/src/pages/CompleteProfile.tsx`.
- [x] **Move hardcoded strings to `i18n.tsx`:** Replace all inline `isAr ? ... : ...` / `lang === 'ar' ? ... : ...` copy in `CompleteProfile.tsx`, `ForgotPassword.tsx`, `ResetPassword.tsx`, `VerifyEmail.tsx`, `AppShell.tsx`, `GoogleSignInButton.tsx`, `Login.tsx`, and `Register.tsx` with keys in `frontend/src/lib/i18n.tsx`.
- [x] **A3 resend error handling & tokens:** Wrap `authApi.sendVerificationEmail` in `frontend/src/components/AppShell.tsx` in `try/catch` with `toast.success` / `toast.error`, and replace raw `stone-*`/`emerald-*`/`amber-*` classes with design tokens from `DESIGN.md`.
- [x] **Deduplicate synthetic email & Google divider:** Import a shared synthetic-email helper in `AppShell.tsx` and `VerifyEmail.tsx`; extract the repeated `"أو"/"or"` divider + `<GoogleSignInButton />` block used in `Login.tsx` and `Register.tsx`.
- [x] Run `cd frontend && npm run typecheck && npm test && npm run build`.
