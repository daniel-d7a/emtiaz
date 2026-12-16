# Implementation Plan — Interactive Demo Sandbox & Admin-Only MCP

## Part 1 — Public Interactive Demo (`/demo/*`)

### Architecture
- **100% client-side sandbox** stored in `sessionStorage` (`emtyaz:demo:state:v1`). Auto-wipes on tab close; zero DB writes; zero vandalism risk.
- **API interception**: Single hook point inside [api.ts](file:///D:/programming/emtiaz/frontend/src/lib/api.ts) (`api()` + `authApi.session()`) checks `isDemoMode()` and routes all `teacherApi`, `studentApi`, `parentApi`, `publicApi` calls to a local `demoApi` handler.
- **Shared cross-role state**: Teacher unlocks a lesson or adds a group → Student takes the live MCQ exam → Parent/Teacher immediately sees the updated score & attendance.

### Files to Create / Modify
1. **Create `frontend/src/demo/seed.ts`**
   - Neutral Arabic persona: `أ. أحمد الشريف — الفيزياء`.
   - 2 groups (`المجموعة الصباحية`, `المجموعة المسائية`), 1 course (2 units, 4 lessons — 3 unlocked, 1 locked for drip demo), 8 realistic students, 1 completed auto-graded exam + 1 open live MCQ exam (5 questions) visitors can submit, gradebook entries, attendance, and linked parent (`ولي أمر: والد الطالب يوسف`).
2. **Create `frontend/src/demo/store.ts`**
   - `sessionStorage` load/save/reset, active demo role (`TEACHER` | `STUDENT` | `PARENT`), `enterDemo(role)`, `exitDemo()`, `resetDemo()`.
3. **Create `frontend/src/demo/mockApi.ts`**
   - Handles all `GET`/`POST`/`PATCH`/`DELETE` routes used by Teacher, Student, Parent, and `/t/demo-teacher` pages (including real MCQ auto-grading when submitting the live exam, drip lesson toggling, attendance/grade updates, creating groups/lessons/quizzes).
   - File uploads simulated cleanly in memory (no real R2 upload).
4. **Create `frontend/src/demo/DemoBanner.tsx`**
   - Persistent top bar rendered in `__root.tsx` when `isDemoMode()` is true:
     - Label: `وضع تجريبي — لا يتم حفظ أي بيانات`
     - Role switcher pills: `معلم` | `طالب` | `ولي أمر` | `صفحة المعلم العامة`
     - Buttons: `إعادة ضبط` (Reset) + `ابدأ مجاناً` (`/register/teacher`).
5. **Modify [api.ts](file:///D:/programming/emtiaz/frontend/src/lib/api.ts), [__root.tsx](file:///D:/programming/emtiaz/frontend/src/routes/__root.tsx), [router.tsx](file:///D:/programming/emtiaz/frontend/src/router.tsx)**
   - Intercept `api()` & `authApi.session()` in demo mode.
   - Add routes `/demo` (redirects to `/demo/teacher`), `/demo/teacher`, `/demo/student`, `/demo/parent` that activate demo mode for that role and navigate into the real dashboard (`/teacher/dashboard`, `/student/dashboard`, `/parent/children`).
6. **Modify [teachers.html](file:///D:/programming/emtiaz/landing/teachers.html) & [index.html](file:///D:/programming/emtiaz/landing/index.html)**
   - Add `"جرّب المنصة مجاناً (عرض تجريبي)"` CTA linking to `/demo/teacher`.

### Verification (Part 1)
- `npm --prefix frontend run typecheck && npm --prefix frontend run test && npm --prefix frontend run build`
- Manual walkthrough: `/demo/teacher` → unlock lesson → switch to `طالب` → submit live MCQ exam → switch to `ولي أمر` & `معلم` → verify new score appears → click `إعادة ضبط` → verify clean reset.

---

## Part 2 — Admin-Only Local MCP Server + Magic Teacher Login Link

### Security Model
- **Local `stdio` MCP only** (`mcp-admin/`): never hosted publicly; plugs directly into local Antigravity & OpenClaw configs.
- **Scoped API Key Auth**: New `AdminMcpAuthGuard` validates `X-Admin-Mcp-Key` header via `crypto.timingSafeEqual` against `process.env.ADMIN_MCP_API_KEY` (minimum 32-byte random hex), attaches a designated admin actor `req.user` so existing [audit.interceptor.ts](file:///D:/programming/emtiaz/backend/src/modules/admin/audit.interceptor.ts) logs every call automatically with full secret redaction.
- **No DELETE tools**: v1 strictly read/create/update only.
- **One-Time Magic Login Link (`/claim-account?token=...`)**:
  - Single-use 32-byte random token, stored as **SHA-256 hash** in new `teacher_claim_tokens` table (`id`, `userId`, `tokenHash`, `expiresAt` = +48h, `usedAt`, `createdByAdminId`).
  - Consuming `POST /api/auth/claim-account` verifies hash + expiry + `usedAt IS NULL`, marks `usedAt`, sets `users.mustChangePassword = true`, creates a real Better Auth session cookie, and frontend immediately routes to existing `/change-password` flow.
  - Re-issuable anytime via MCP (revokes prior unused tokens for that teacher).

### Files to Create / Modify
1. **Backend DB Schema & Migration (`backend/src/db/schema.ts`)**
   - Add `teacherClaimTokens` table (`id`, `userId`, `tokenHash`, `expiresAt`, `usedAt`, `createdByAdminId`, `createdAt`).
2. **Backend Auth & Admin MCP Endpoints (`backend/src/modules/admin-mcp/`)**
   - `admin-mcp.guard.ts`: Constant-time `X-Admin-Mcp-Key` verification + attaches configured admin actor user.
   - `admin-mcp.controller.ts` & `admin-mcp.service.ts` (all under `/api/admin/mcp/*`, reusing existing `onboarding`, `teacher`, `admin` services — no DELETE routes):
     - `GET /api/admin/mcp/teachers` (`list_teachers`)
     - `GET /api/admin/mcp/teachers/:id/summary` (`get_teacher_summary`)
     - `POST /api/admin/mcp/teachers` (`create_teacher_and_profile` — creates teacher + slug/bio + issues 48h claim link)
     - `POST /api/admin/mcp/teachers/:id/login-link` (`generate_teacher_login_link`)
     - `PATCH /api/admin/mcp/teachers/:id/publish` (`publish_teacher_page`)
     - `POST /api/admin/mcp/teachers/:id/courses` (`create_course_and_lessons` — course + units + lessons in one call)
     - `POST /api/admin/mcp/teachers/:id/groups` (`create_group` — returns joinCode + WhatsApp invite URL)
     - `POST /api/admin/mcp/teachers/:id/exams` (`create_exam_with_questions` — bulk MCQ/T-F exam attached to lesson/course)
     - `POST /api/admin/mcp/groups/:groupId/enroll` (`enroll_student_in_group`)
   - Public claim endpoint in `onboarding.controller.ts`: `POST /api/onboarding/claim-account` (rate-limited, consumes 48h token → Better Auth session cookie + `mustChangePassword = true`).
3. **Frontend Claim Route (`frontend/src/pages/ClaimAccountPage.tsx`, `router.tsx`)**
   - `/claim-account?token=...`: auto-submits token on load → sets session → redirects to `/change-password` (or shows clear Arabic expired/used message).
4. **Local MCP Server (`mcp-admin/`)**
   - Minimal Node + `@modelcontextprotocol/sdk` `stdio` server reading `EMTYAZ_API_URL` & `ADMIN_MCP_API_KEY` from local `.env`.
   - Exposes the 9 validated Zod-typed tools above.
   - Config snippet for Antigravity (`mcp_config.json`) & OpenClaw (`openclaw.json`).

### Verification (Part 2)
- Backend unit/integration tests (`admin-mcp.spec.ts`): invalid/missing key rejected (`401`), valid key audited, claim token single-use & expiry enforced, `mustChangePassword` redirect enforced.
- Live `stdio` MCP smoke test against local backend (`list_teachers`, `create_teacher_and_profile`, `generate_teacher_login_link`).
- Verify `ADMIN_MCP_API_KEY` is never referenced in `frontend/`.
