# Launch 2026 — Remediation & Commit Plan

Status: approved. Owner: Eyad. Updated: 2026-12-01.

This plan resolves every **Standards** and **Spec** finding from the review of the current working tree diff against `HEAD` (104 staged files implementing `.scratch/launch-2026/plan.md`), then splits all existing + new changes into clean, logical commits.

## Ticket Sequence

| # | Ticket | Focus | Blocked by |
| :--- | :--- | :--- | :--- |
| 01 | [01-backend-auth-email-and-tests.md](./issues/01-backend-auth-email-and-tests.md) | `sendOnSignIn: false` alignment, synthetic email helper, required `gradeId`/`subject`, B5 backend specs | None |
| 02 | [02-backend-analytics-standards-and-metrics.md](./issues/02-backend-analytics-standards-and-metrics.md) | CSV BOM, `deleted_at IS NULL` filters, schema extraction, F1/F3 metrics & date range, analytics specs | None |
| 03 | [03-frontend-auth-and-onboarding-ui-standards.md](./issues/03-frontend-auth-and-onboarding-ui-standards.md) | `requireAuth()` guard, RHF+Zod forms, i18n, `localizeName`, resend error handling, Google divider | 01 |
| 04 | [04-frontend-admin-analytics-ui-standards.md](./issues/04-frontend-admin-analytics-ui-standards.md) | TanStack Table, i18n, `formatDateTime`, design tokens & accent rule, toasts, F1/F3 UI | 02 |
| 05 | [05-observability-and-backups-fixes.md](./issues/05-observability-and-backups-fixes.md) | Vite hidden sourcemaps, keep Sentry Replay (documented), monthly backup pruning, `restore-r2.sh` doc alignment | None |
| 06 | [06-seo-worker-and-landing-fixes.md](./issues/06-seo-worker-and-landing-fixes.md) | Distinct landing meta/titles, Worker HTMLRewriter coverage & split, all 6 E4 Arabic SEO guide pages | None |
| 07 | [07-commit-splitting-and-verification.md](./issues/07-commit-splitting-and-verification.md) | Unstage 104-file blob, commit in 10 logical workstream slices (including docs/notes), full verification | 01–06 |

## Confirmed Decisions

1. **`sendOnSignIn` (Ticket 01):** Keep `sendOnSignIn: false` in `auth.ts` and update `plan.md`.
2. **Sentry Session Replay (Ticket 05):** Keep `replayIntegration` (`replaysOnErrorSampleRate: 0.1`) and document it in `plan.md`.
3. **Restore script naming (Ticket 05):** Keep `scripts/restore-r2.sh` separate from local `scripts/restore.sh` and update `plan.md`.
4. **E4 SEO Content Hub (Ticket 06):** Build all 6 Arabic-first guide pages in Ticket 06 before committing.
5. **`notes.md` & `.scratch/launch-2026/` (Ticket 07):** Commit in a dedicated docs commit.
