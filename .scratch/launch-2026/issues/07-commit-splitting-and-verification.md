# 07: Split working tree into clean commits and run full verification

**What to build:** Unstage the current 104-file working tree blob and commit all existing + remediation changes in logical, reviewable commits grouped by workstream, after running the full verification suite.

**Blocked by:** 01, 02, 03, 04, 05, 06

**Status:** done

## Checklist

- [x] **Full pre-commit verification:**
  - `cd backend && npm run typecheck && npm test`
  - `cd frontend && npm run typecheck && npm test && npm run build`
  - `cd mobile && npm run typecheck`
- [x] **Unstage current blob:** `git reset HEAD` (preserving working tree).
- [x] **Create logical commits** (exact file grouping verified with `git status` before each commit):
  1. `refactor(backend): add typed ConfigModule and centralize env access` (`backend/src/config/*` + env-access updates in existing services)
  2. `chore(brand): migrate domain and synthetic emails to emtyazapp.com` (domain/email renames across backend, frontend, mobile, landing, `.env.example`, `wrangler.jsonc`)
  3. `feat(observability): add Sentry instrumentation and global Postgres exception filter` (`instrument.ts`, `exception.filter*`, `vite.config.ts`, `package*.json`)
  4. `feat(ops): add encrypted R2 backup cron and restore script` (`ops/backup/*`, `scripts/restore*.sh`, `docs/runbook-backups.md`)
  5. `feat(auth): add Resend email verification and password reset` (`resend-email.sender*`, `auth.ts`, `VerifyEmail.tsx`, `ForgotPassword.tsx`, `ResetPassword.tsx`, `AppShell.tsx` banner, `i18n.tsx`)
  6. `feat(auth): add Google Sign-In and mandatory profile completion` (`GoogleSignInButton.tsx`, `CompleteProfile.tsx`, `onboarding.*`, `session.ts`, `schemas.ts`, specs)
  7. `feat(analytics): add usage events, admin analytics API, and dashboard` (Drizzle migration, `schema.ts`, `analytics/*`, `admin-analytics.service.ts`, `admin.*`, `shared/api.ts`, `frontend/src/lib/api.ts`, `mobile/src/api.ts`, `Analytics.tsx`, specs)
  8. `feat(seo): add Worker HTMLRewriter SEO, llms.txt, and landing metadata` (`frontend/worker*.js`, `frontend/index.html`, `frontend/public/*`, `landing/*.html`)
  9. `docs: update architecture and security docs for launch workstreams` (`docs/architecture.md`, `docs/security.md`)
  10. `docs: add launch plan, remediation tickets, and product notes` (`.scratch/launch-2026/*`, `notes.md`)
- [x] Verify `git status` is clean (or only intended untracked scratch/notes files remain) and `git log -n 10 --oneline` reads cleanly.
