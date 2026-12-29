# Emtyaz — working notes

The backlog and UI audit that lived here are now tracked elsewhere:

- Work items: [`.scratch/google-meet-v2/issues/`](.scratch/google-meet-v2/issues/), [`.scratch/lms-upgrade-2026/issues/`](.scratch/lms-upgrade-2026/issues/), [`.scratch/lms-overhaul/issues/`](.scratch/lms-overhaul/issues/), [`.scratch/group-entry-codes/issues/`](.scratch/group-entry-codes/issues/), [`.scratch/top-teacher/issues/`](.scratch/top-teacher/issues/), [`.scratch/teacher-plans/issues/`](.scratch/teacher-plans/issues/), [`.scratch/onboarding-and-guidance/issues/`](.scratch/onboarding-and-guidance/issues/), [`.scratch/homework/issues/`](.scratch/homework/issues/), [`.scratch/platform-ops/issues/`](.scratch/platform-ops/issues/), [`.scratch/security-audit/issues/`](.scratch/security-audit/issues/), [`.scratch/logic-and-adr-audit/issues/`](.scratch/logic-and-adr-audit/issues/)
- Decisions: [`docs/adr/`](docs/adr/)
- Architecture: [`docs/architecture.md`](docs/architecture.md)
- Access rules: [`docs/security.md`](docs/security.md)

Add new work as a ticket under the matching `.scratch/<feature>/issues/`
directory. Record a structural decision as an ADR. Do not keep a parallel
checklist here.

## To test

New features from the Dec 29 Google Meet v2 update (test on `http://localhost:8088`):

- **Live Sessions (Google Meet v2 — complete)**
  - Admin: connect the single platform Google host account under Settings → Google Meet, run capability probe (`WORKSPACE` vs `PERSONAL`), and toggle `googleMeetEnabled` / `maxMonthlyLiveSessions` per plan
  - Teacher: inside a group's Pacing or Live Sessions tab — add group-only extra lessons (movable across modules), schedule automated Google Meet sessions with smart slot suggestions and teacher-only calendar invites, verify `ASSIGNED` or `MANUAL_REQUIRED` co-host status, and verify automatic recording sync (`+30m` → `+12h`) attaches recordings to the lesson
  - Student: watch synced Google Drive recordings in-platform via the sandboxed `/preview` iframe (with pop-out blocker and no download button) and confirm Group B students cannot access Group A's extra lessons or recordings
- **Admin MCP & Teacher Claim-Account Flow**
  - Verify local stdio MCP server (`mcp-admin/`) against the backend `admin-mcp` endpoints
  - Test `/claim-account` with a generated teacher claim token (valid, expired, and already-used states)
- **Regression smoke checks (from modularization, perf & Zod v4 upgrade)**
  - Core flows: login/register, teacher/student/parent dashboards, gradebook, homework, and RustFS file upload/download
  - Form validation (Zod v4): Register, Profile, Admin Settings, Teacher Group, and Teacher Curriculum
  - Deployment: verify incremental migrations apply cleanly on production without manual DB steps (squash commit was reverted in `55798a0`)
- **Dec 23 additions (Notifications Dispatcher & Single-Bot Telegram)**
  - **Notifications Dispatcher & Single-Bot Telegram:** Connect personal Telegram from Profile (1-click deep link / `/start CODE`), configure per-event rules and connect a Telegram channel/group via `/teacher/notifications` (`/link CODE`, zero bot creation)

## Backlog / follow-ups

- **Google Meet v2 follow-ups:**
  - **Bunny Stream migration:** implement `BunnyStreamVideoProvider` alongside `GoogleDriveVideoProvider` behind the `VideoProvider` interface and add background ingestion moving recordings from Drive (`provider = 'GOOGLE_DRIVE'`) to Bunny Stream (`provider = 'BUNNY_STREAM'`, `iframe.mediadelivery.net`)
  - **Mobile live sessions UI:** the `mobile/` API client (`liveSessionsApi`, `googleIntegrationApi`) and Google Drive recording playback in the Lesson screen already exist; still to build are mobile screens for teacher live-session scheduling, group extra lessons, and student live-session join (deferred from `google-meet-v2`)

### Production Readiness & Infrastructure

- WhatsApp Business API / SMS gateway for Oman & Egypt
  - attendance absent alerts
  - homework / quiz deadlines
- deploy Railway cron service for automated R2 backups (`ops/backup/Dockerfile`, see `Pending verification` below)

### Cleanup (remove later)

- **Legacy service worker / stale-CSS migration (shipped in `8333ce7`, Dec 30 2026):** after a few weeks, once active users have loaded the site at least once, remove the transitional bits:
  - `cleanupLegacyServiceWorkers()` and its `legacySwCleanup` usage in `frontend/src/main.tsx`
  - the `emtiaz-assets-*` cache purge in `frontend/public/sw.js`, plus `frontend/src/lib/sw.spec.ts`
  - **keep** `frontend/public/sw.js` itself (self-unregistering stub) for a long time: if `/sw.js` 404s or falls back to HTML, browsers that still have the old worker can never update it and stay broken
  - **keep** `installStylesheetRecovery` and the `/assets/*` 404 / immutable handling in `frontend/worker.js` and `frontend/public/_headers` (they guard against future bad deploys)
- Once the CSS-after-reload bug is confirmed fixed in prod, reconsider `"/assets/*"` in `run_worker_first` (`wrangler.jsonc`, `frontend/wrangler.jsonc`): it invokes the Worker for every asset request. Possible alternative: `Clear-Site-Data: "cache"` on HTML / `/sw.js` (avoid `"storage"`, it wipes localStorage/IndexedDB).

### Developer Experience

- convert paths to absolute imports using `@/` as root (`tsconfig.json`, `vite.config.ts`)
- check monorepo config if needed
- contract parity check (ensure `shared/api.ts`, `frontend/src/lib/api.ts`, and `mobile/src/api.ts` stay aligned)

### Future Product & Engagement Ideas

- WhatsApp automated weekly digest for parents (attendance, homework completion, quiz grades)
- think about AI features that could be added
  - if teachers can upload the whole course curriculum to the platform, use AI to generate quizzes, questions, and extra materials
  - chatbot to answer questions about the platform for all kinds of users
  - AI tutor to guide students in answering homework/quiz questions without giving direct answers
- mobile offline caching (TanStack Query persistence with SQLite / MMKV for curriculum and instructions)
- recorded courses and online video library
- custom single-teacher sub-platforms with custom themes/domains

## Competitive notes: Cambly / Preply

They are consumer marketplaces for 1:1 language lessons. We are a cohort LMS for
teachers. Compete on the teacher's workflow, not on marketplace lead-gen.

Positioning: **Emtyaz is the operating system for your teaching business — not a
marketplace that owns your students.**

### What to steal

- Public tutor storefront: intro video, credentials, reviews, availability, and a
clear join/booking CTA on `/t/<slug>`.
- Trial / intro lesson and simple booking with WhatsApp/email reminders.
- Reviews, ratings, and visible social proof.
- Messaging between teacher, student, and parent.
- Package/subscription pricing and referral credits.
- Mobile-first, low-friction access to lessons.
- AI helpers: lesson summaries, practice questions, parent-report drafts.

### Our moat

- Cohorts and classes, not just 1:1: pacing, unlock rules, entry codes, rosters,
attendance.
- Parents in the loop: read-only progress, grades, attendance, monthly reports.
- Full teaching workflow: curriculum, homework, auto-graded quizzes, gradebook,
manual grading.
- Arabic-first and local curriculum (Oman grades and semesters).
- The teacher keeps their students and brand; no marketplace commission or
disintermediation.
- WhatsApp-native communication, local payments, low-bandwidth/offline tolerance.
- Data ownership and export.

## Launch and marketing playbook

### Founding teachers (pre-launch)

- Recruit 10 English teachers in Oman (school and freelance); free early access
plus concierge setup.
- Do the setup for them: import the roster, create the first group, send parent
invites, print the QR sheet.
- Collect 2–3 testimonials and one case study.
- Fix the top 3 friction points before public launch.

### Launch channels (first 30 days)

- Oman teacher Facebook groups, English-teacher WhatsApp/Telegram groups, expat
teacher groups, and LinkedIn.
- Partnerships: language institutes, teacher-training centres, British
Council/AMIDEAST alumni, school principals, teacher meetups.
- Content: short Instagram/TikTok/YouTube videos in Arabic and English — "one
link for your class", "how parents see progress", "auto-graded quizzes in 5
minutes".
- Referrals: teacher-refers-teacher, parent invites, student join links.
- Paid ads only after activation works: small Meta/Instagram and Google Search
budget targeted at Oman English teachers.

### Product-led loops

- Shareable `/t/<slug>` storefront with "Powered by Emtyaz".
- Group QR codes and join links.
- Parent portal invites — each parent is a user and a distribution channel.

### Avoid

- Broad "LMS for everyone" positioning.
- Building a marketplace (two-sided cold start, payments, trust).
- Paid ads before activation works.
- Feature dumps; sell outcomes.

## Codebase architecture & patterns review

### Patterns that are fine as-is (no need to change)

- **Mixed `useState` vs `react-hook-form` on frontend:** Admin CRUD and larger forms (`NewCourse.tsx`, `Children.tsx`, `Teachers.tsx`, `Students.tsx`, `Parents.tsx`, `Courses.tsx`) use `react-hook-form`, while small 1–3 field forms (`Login.tsx`, `Register.tsx`, `Profile.tsx`, `Join.tsx`) use `useState`. Keeping `useState` for simple forms avoids unnecessary boilerplate.
- **Direct Drizzle `db` calls in services (no Repository pattern):** Skipping a generic repository layer on top of Drizzle is pragmatic—repositories with Drizzle mostly add indirection and complicate joins/transactions.
- **No `@/*` import alias in backend:** `frontend/tsconfig.json` has `@shared/*`; `backend/tsconfig.json` uses relative imports. Purely cosmetic, and adding `@/*` in NestJS + `ts-jest` requires keeping `tsconfig`, `nest build`, and Jest `moduleNameMapper` in sync.
- **Jest in backend / Vitest in frontend:** Frontend already uses Vitest; backend uses Jest, which is the NestJS default and works cleanly with `emitDecoratorMetadata` and `@nestjs/testing`.
- **Inline SVG in `GoogleSignInButton.tsx`:** Uses the official 4-color Google "G" SVG (`lucide-react` does not include multi-color brand icons).

### Patterns worth refactoring

- **Remaining large backend controllers:** `teacher`, `admin`, and `student` were split into bounded-context controllers/services, leaving:
  - `backend/src/modules/public/public.controller.ts` (605 lines)
  - `backend/src/modules/storage/storage.controller.ts` (590 lines)

## Pending verification

- **Database backups not yet tested end-to-end:** `ops/backup/backup-r2.sh` and `scripts/restore-r2.sh` have passed syntax checks (`bash -n`), but have **not** been tested against a real Postgres dump + `age` encryption + R2 upload/restore cycle yet. Run a full backup & restore drill before relying on them in production.

---

# my notes

## teacher

- disable the notification page for the demo

\- instead of the telegram note about the env var, just remove the telegram part if no env var

\- in the teacher public page put the preview and its settings at the top please, and make the preview above the settings

\- the certificate text is filling so little of the actual certificate, especially in the print, we can make some of the texts bigger to fill that or what do you think?

\- in the teacher profile add a button to view the public page up above the settings in the public page tab

\- remove any pills in the reviews cards please

\- the group statistics charts shouldn't scroll vertically, they are doing that now

\- make the default trials for a quiz 1

\- remove "أعمدة الدرجات" from student  
\- make "مقرراتي" or the mainpage have the group or course card full width and have them under each other
