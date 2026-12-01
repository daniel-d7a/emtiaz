# Emtyaz — working notes

The backlog and UI audit that lived here are now tracked elsewhere:

- Work items: [`.scratch/lms-overhaul/issues/`](.scratch/lms-overhaul/issues/), [`.scratch/group-entry-codes/issues/`](.scratch/group-entry-codes/issues/), [`.scratch/top-teacher/issues/`](.scratch/top-teacher/issues/), [`.scratch/teacher-plans/issues/`](.scratch/teacher-plans/issues/), [`.scratch/onboarding-and-guidance/issues/`](.scratch/onboarding-and-guidance/issues/), [`.scratch/homework/issues/`](.scratch/homework/issues/), [`.scratch/platform-ops/issues/`](.scratch/platform-ops/issues/), [`.scratch/security-audit/issues/`](.scratch/security-audit/issues/), [`.scratch/logic-and-adr-audit/issues/`](.scratch/logic-and-adr-audit/issues/)
- Decisions: [`docs/adr/`](docs/adr/)
- Architecture: [`docs/architecture.md`](docs/architecture.md)
- Access rules: [`docs/security.md`](docs/security.md)

Add new work as a ticket under the matching `.scratch/<feature>/issues/`
directory. Record a structural decision as an ADR. Do not keep a parallel
checklist here.

- add jest types for the backend
- how to test backups
- setup staging on railway
- try out email
- stop sentry in local dev please
- check what is done
- integrate google meet asap

### Production Readiness & Infrastructure

- buy a domain & configure SSL/DNS
- transactional gateway (WhatsApp Business API / SMS gateway for Oman & Egypt, and email provider)
  - attendance absent alerts
  - homework / quiz deadlines
  - admin password delivery
- automated database backups (`pg_dump` encrypted & pushed to Cloudflare R2 bucket)
- production error tracking & observability (Sentry / APM)
- global NestJS `PostgresExceptionFilter` (map `22P02` invalid UUID to 400 Bad Request, `23505` to 409 Conflict)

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
- SEO pages for `منصة تعليمية للمعلمين في عمان`, `إدارة صفوف اللغة الإنجليزية`,
  `بديل Google Classroom`, `متابعة أولياء الأمور`.
- Referrals: teacher-refers-teacher, parent invites, student join links.
- Paid ads only after activation works: small Meta/Instagram and Google Search
  budget targeted at Oman English teachers.

### Product-led loops

- Shareable `/t/<slug>` storefront with "Powered by Emtyaz".
- Group QR codes and join links.
- Parent portal invites — each parent is a user and a distribution channel.

### Metrics to track in the admin dashboard

- Activation: teacher creates a course, a group, and gets a first student within
  7 days.
- Time to first student; students per teacher; parent adoption.
- DAU/WAU/MAU; weekly active teachers; last-active time per teacher.
- Referral rate; churn (no activity for 30 days); signups by landing page/UTM.
- Follow-up lists: inactive teachers, onboarding incomplete, at-risk groups.

### Avoid

- Broad "LMS for everyone" positioning.
- Building a marketplace (two-sided cold start, payments, trust).
- Paid ads before activation works.
- Feature dumps; sell outcomes.

## Production migrations & multi-replica safety

- **Current behavior:** `backend/Dockerfile` runs `run-migrate.js` (Drizzle migrations from `backend/drizzle/`) and `db/bootstrap.js` (idempotent production seed/bootstrap) on container startup before `main.js`.
- **Single replica:** Safe and automatic on every Railway deploy (as long as `backend/drizzle/` is committed).
- **Multiple replicas caveat:** `applyMigrations` in `backend/src/db/migrate.ts` and `bootstrapProduction` in `backend/src/db/bootstrap.ts` do not currently hold a Postgres advisory lock. Two replicas booting simultaneously on a fresh migration or empty DB can race.
- **When scaling past 1 replica:** Either:
  1. Move `run-migrate.js && db/bootstrap.js` to Railway's **Pre-Deploy Command** so only one container runs migrations before replicas roll out, and keep `CMD` focused on `main.js`; or
  2. Wrap `applyMigrations` and `bootstrapProduction` in `pg_advisory_lock(...)` so concurrent replicas wait cleanly.

## Codebase architecture & patterns review

### Patterns that are fine as-is (no need to change)

- **Mixed `useState` vs `react-hook-form` on frontend:** Admin CRUD and larger forms (`NewCourse.tsx`, `Children.tsx`, `Teachers.tsx`, `Students.tsx`, `Parents.tsx`, `Courses.tsx`) use `react-hook-form`, while small 1–3 field forms (`Login.tsx`, `Register.tsx`, `Profile.tsx`, `Join.tsx`) use `useState`. Keeping `useState` for simple forms avoids unnecessary boilerplate.
- **Direct Drizzle `db` calls in services (no Repository pattern):** Skipping a generic repository layer on top of Drizzle is pragmatic—repositories with Drizzle mostly add indirection and complicate joins/transactions.
- **No `@/*` import alias in backend:** `frontend/tsconfig.json` has `@shared/*`; `backend/tsconfig.json` uses relative imports. Purely cosmetic, and adding `@/*` in NestJS + `ts-jest` requires keeping `tsconfig`, `nest build`, and Jest `moduleNameMapper` in sync.
- **Jest in backend / Vitest in frontend:** Frontend already uses Vitest; backend uses Jest, which is the NestJS default and works cleanly with `emitDecoratorMetadata` and `@nestjs/testing`.
- **Inline SVG in `GoogleSignInButton.tsx`:** Uses the official 4-color Google "G" SVG (`lucide-react` does not include multi-color brand icons).

### Patterns worth refactoring

- **Very large backend controllers & "god services":** Unrelated sub-domains (courses, groups, homework, grading, attendance, etc.) are bundled into single files:
  - Controllers: `admin.controller.ts` (840 lines), `teacher.controller.ts` (601 lines), `storage.controller.ts` (519 lines), `public.controller.ts` (478 lines).
  - Services: `teacher.service.ts` (3,233 lines), `admin.service.ts` (2,090 lines), `teacher-entitlements.service.ts` (1,422 lines), `student.service.ts` (1,392 lines).
  - **Fix:** Split `teacher` and `admin` into smaller feature-scoped controllers/services rather than introducing a repository layer.
- **Giant frontend page components:** Several pages are 1,000+ lines in a single file:
  - `frontend/src/pages/teacher/Group.tsx` (1,795 lines)
  - `frontend/src/pages/admin/Settings.tsx` (1,528 lines)
  - `frontend/src/pages/teacher/Curriculum.tsx` (1,415 lines)
  - `frontend/src/pages/admin/Teachers.tsx` (1,128 lines)
  - `frontend/src/pages/Profile.tsx` (963 lines)
  - **Fix:** Extract focused subcomponents and custom hooks.
- **Zod major version split (minor):** `backend/package.json` uses `zod` `^4.6.7` while `frontend/package.json` uses `zod` `^3.25.76`. Fine while `shared/` only exports TypeScript types, but align versions if Zod schemas are ever shared across both.

## Pending verification

- **Database backups not yet tested end-to-end:** `ops/backup/backup-r2.sh` and `scripts/restore-r2.sh` have passed syntax checks (`bash -n`), but have **not** been tested against a real Postgres dump + `age` encryption + R2 upload/restore cycle yet. Run a full backup & restore drill before relying on them in production.
