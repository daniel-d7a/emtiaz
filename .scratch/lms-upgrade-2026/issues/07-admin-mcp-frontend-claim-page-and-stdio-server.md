# 07: Admin-Only Local MCP — Frontend `/claim-account` Page & Local `stdio` MCP Server (`mcp-admin/`)

**What to build:** Build the `/claim-account?token=...` frontend page and the local `stdio` MCP server (`mcp-admin/`) exposing the 9 validated admin onboarding tools for Antigravity & OpenClaw.

**Blocked by:** 03, 06

**Status:** done

## Checklist

- [x] **Frontend claim page (`frontend/src/pages/ClaimAccountPage.tsx`, `router.tsx`, `api.ts`, `i18n.tsx`):**
  - `/claim-account?token=...` auto-submits the token on mount, establishes the session, and redirects immediately to `/change-password`.
  - Renders clear Arabic/English error states for missing, expired, or already-used tokens.
- [x] **Local `stdio` MCP server (`mcp-admin/`):**
  - Minimal Node/TypeScript package using `@modelcontextprotocol/sdk` + Zod schemas, reading `EMTYAZ_API_URL` and `ADMIN_MCP_API_KEY` from local `.env` (never committed).
  - Exposes all 9 tools: `list_teachers`, `get_teacher_summary`, `create_teacher_and_profile`, `generate_teacher_login_link`, `publish_teacher_page`, `create_course_and_lessons`, `create_group`, `create_exam_with_questions`, `enroll_student_in_group`.
  - Include `mcp-admin/README.md` with setup & config snippets for Antigravity (`mcp_config.json`) and OpenClaw (`openclaw.json`).
- [x] **Security & verification:**
  - Verify `ADMIN_MCP_API_KEY` is never referenced anywhere in `frontend/`.
  - Run `cd frontend && npm run typecheck && npm test && npm run build` and `mcp-admin` typecheck/smoke test against local backend.

## Comments

- Implemented `onboardingApi.claimAccount(token)`, `ClaimAccountPage.tsx` (StrictMode-safe `useRef` guard, session query refresh, AR/EN error states with `/login` link), `/claim-account` route in `router.tsx`, localized claim/account error messages in `errors.ts` & `i18n.tsx`, and unit tests in `ClaimAccountPage.spec.tsx`.
- Implemented self-contained `mcp-admin/` `stdio` MCP server (`@modelcontextprotocol/sdk` + `zod`) with fail-fast key validation (>=32 chars), `X-Admin-Mcp-Key` client, all 9 tools (no DELETE tools), `.env.example`, `.gitignore`, and `README.md` with Antigravity & OpenClaw configs.
- Verified `frontend` (`tsc -b`, 19 test files / 84 tests, `vite build`), `mcp-admin` (`tsc --noEmit`, `tsc`, stdio protocol + mock-HTTP smoke test), and empty `ADMIN_MCP_API_KEY` grep across `frontend/`.
