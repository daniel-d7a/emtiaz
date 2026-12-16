# Spec: Emtiaz LMS Unified Upgrade & Launch Roadmap (`lms-upgrade-2026`)

## Goal
Execute the full 7-phase Emtiaz LMS upgrade plan combining P0 performance/reliability fixes, Google Meet v1, Admin-Only Local MCP + Magic Teacher Login Link, 1:1 Interactive Demo Sandbox, P1 scalability & frontend polish, Commercial Features (Private Question Bank + Timed/Randomized Quizzes; Verifiable Public Certificates), and P2 modularization + final pre-launch migration squash.

## Explicit Exclusions
- No backups setup/testing
- No `/landing` refactor/redesign/redirect work *(only allowed exception: `/demo/teacher` CTA link on `landing/index.html` and `landing/teachers.html`)*
- No frontend optimistic updates
- No `mobile/` changes *(waiving `mobile/src/api.ts` contract parity for this effort)*
- No Playwright E2E in CI
- No AI Teacher Copilot
- No Academy / multi-teacher mode
- No Google Calendar OAuth in Meet v1 *(tracked in `notes.md` as Google Meet v2)*

## Architectural Guardrails
- **Standalone modules for all new features**: `live-sessions`, `admin-mcp`, `question-bank`, and `certificates` each get their own Nest module and frontend feature folder rather than growing existing god files.
- **Docs travel with changes**: Update `shared/api.ts`, `frontend/src/lib/api.ts`, `docs/architecture.md`, `docs/security.md`, and ADRs alongside each feature.
- **Single migration squash**: Keep incremental Drizzle migrations during Phases 1–6; squash once in Ticket 14.

## Ticket Index

### Phase 1 — P0: Critical Performance, Reliability & Bug Fixes
- [01-p0-backend-auth-entitlements-audit-and-n-plus-one.md](issues/01-p0-backend-auth-entitlements-audit-and-n-plus-one.md)
- [02-p0-backend-transactions-indexes-storage-and-docker.md](issues/02-p0-backend-transactions-indexes-storage-and-docker.md)
- [03-p0-frontend-code-splitting-caching-fonts-and-llms.md](issues/03-p0-frontend-code-splitting-caching-fonts-and-llms.md)

### Phase 2 — Google Meet v1
- [04-google-meet-v1-backend-live-sessions-and-attendance.md](issues/04-google-meet-v1-backend-live-sessions-and-attendance.md)
- [05-google-meet-v1-frontend-teacher-and-student-ui.md](issues/05-google-meet-v1-frontend-teacher-and-student-ui.md)

### Phase 3 — Admin-Only Local MCP + Magic Teacher Login Link
- [06-admin-mcp-backend-endpoints-and-magic-login-link.md](issues/06-admin-mcp-backend-endpoints-and-magic-login-link.md)
- [07-admin-mcp-frontend-claim-page-and-stdio-server.md](issues/07-admin-mcp-frontend-claim-page-and-stdio-server.md)

### Phase 4 — Interactive Demo Sandbox
- [08-interactive-demo-sandbox-1-to-1-and-landing-ctas.md](issues/08-interactive-demo-sandbox-1-to-1-and-landing-ctas.md)

### Phase 5 — P1: Backend Scalability & Frontend Polish
- [09-p1-backend-scalability-redis-bullmq-and-db-hygiene.md](issues/09-p1-backend-scalability-redis-bullmq-and-db-hygiene.md)
- [10-p1-frontend-polish-error-boundaries-pwa-and-a11y.md](issues/10-p1-frontend-polish-error-boundaries-pwa-and-a11y.md)

### Phase 6 — Commercial Features
- [11-commercial-question-bank-and-timed-randomized-quizzes.md](issues/11-commercial-question-bank-and-timed-randomized-quizzes.md)
- [12-commercial-verifiable-public-certificates-and-og-image.md](issues/12-commercial-verifiable-public-certificates-and-og-image.md)

### Phase 7 — P2: Modularization & Cleanup
- [13-p2-backend-modularization-and-schema-parity.md](issues/13-p2-backend-modularization-and-schema-parity.md)
- [14-p2-frontend-modularization-zod-v4-and-migration-squash.md](issues/14-p2-frontend-modularization-zod-v4-and-migration-squash.md)
