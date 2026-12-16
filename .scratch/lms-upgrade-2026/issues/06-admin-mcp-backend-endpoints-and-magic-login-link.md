# 06: Admin-Only Local MCP Backend — Scoped API Key Endpoints & 48h Magic Teacher Login Link

**What to build:** Add the `teacher_claim_tokens` table, `POST /api/onboarding/claim-account` magic login flow, and standalone `/api/admin/mcp/*` read/create/update endpoints protected by `ADMIN_MCP_API_KEY`.

**Blocked by:** 01, 02

**Status:** done

## Checklist

- [x] **Schema & migration (`backend/src/db/schema.ts`):** Add `teacher_claim_tokens` (`id`, `userId`, `tokenHash` SHA-256 hex, `expiresAt` +48h `timestamptz`, `usedAt` nullable `timestamptz`, `createdByAdminId`, `createdAt`).
- [x] **Standalone module (`backend/src/modules/admin-mcp/`):**
  - `AdminMcpAuthGuard`: constant-time `crypto.timingSafeEqual` check on `X-Admin-Mcp-Key` against `process.env.ADMIN_MCP_API_KEY` (≥ 32-byte random hex), attaches designated admin actor to `req.user` so `AuditInterceptor` logs every call with secret redaction.
  - 9 read/create/update routes (strictly NO DELETE routes):
    - `GET /api/admin/mcp/teachers`
    - `GET /api/admin/mcp/teachers/:id/summary`
    - `POST /api/admin/mcp/teachers` (creates teacher + slug/bio + issues 48h claim link)
    - `POST /api/admin/mcp/teachers/:id/login-link` (revokes prior unused tokens, issues fresh 48h link)
    - `PATCH /api/admin/mcp/teachers/:id/publish`
    - `POST /api/admin/mcp/teachers/:id/courses` (course + units + lessons in one call)
    - `POST /api/admin/mcp/teachers/:id/groups` (returns `joinCode` + WhatsApp invite URL)
    - `POST /api/admin/mcp/teachers/:id/exams` (bulk MCQ/T-F exam attached to lesson/course)
    - `POST /api/admin/mcp/groups/:groupId/enroll`
- [x] **Public claim endpoint (`onboarding.controller.ts`):** Rate-limited `POST /api/onboarding/claim-account` verifying SHA-256 hash, expiry, and `usedAt IS NULL`; marks `usedAt`, sets `users.mustChangePassword = true`, and issues a Better Auth session cookie.
- [x] **Docs & tests:** Update `shared/api.ts`, `docs/security.md`, `docs/architecture.md`; add `admin-mcp.spec.ts` covering 401 on missing/wrong key, audit log creation, single-use & expired claim token rejection, and `mustChangePassword` enforcement.
- [x] Run `cd backend && npm run typecheck && npm test` and confirm green.

## Comments

- Implemented `teacher_claim_tokens` in `backend/src/db/schema.ts` with Drizzle migration `backend/drizzle/20261216022929_eminent_wolf_cub/migration.sql`.
- Added `APP_URL`, `ADMIN_MCP_API_KEY` (min 32 chars when set), and `ADMIN_MCP_ACTOR_EMAIL` to `backend/src/config/env.ts`.
- Implemented `AdminMcpModule` (`backend/src/modules/admin-mcp/`) and `POST /api/onboarding/claim-account`.
- Verified `cd backend && npm run typecheck && npm test`: 29/29 test suites (325/325 tests) passed.
