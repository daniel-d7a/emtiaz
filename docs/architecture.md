# Architecture

Current system overview. This is the authoritative description of what is
deployed; [`master_plan.md`](../master_plan.md) is the original product brief
and is historical.

## Surfaces

| Surface | Path | Stack | Served by |
|---|---|---|---|
| Web app | `/` | React 18, Vite 8, Tailwind v4, TanStack Router/Query | Caddy (`web/`) |
| Marketing | `/landing/`, `/landing/teachers` | Static HTML/CSS/JS, bilingual | Caddy (`landing/`) |
| Teacher page | `/t/<slug>` | Web app + public API | Caddy + API |
| Mobile | Expo / React Native | React Navigation native stacks | Expo Go / app stores |
| API | `/api/*` | NestJS 11, Drizzle 1, Better Auth | Caddy → API |

## Runtime topology

```text
browser / phone
      |
      v
Caddy :80 (host :8088)
  ├── /                 -> built React SPA
  ├── /landing/*        -> static marketing pages
  ├── /sitemap.xml      -> API
  ├── /robots.txt       -> API
  └── /api/*            -> Nest API :3000 (host :3100)
                                ├── PostgreSQL 16
                                ├── Redis 7 (optional shared state)
                                └── RustFS (dev) / Cloudflare R2 (prod)
```

Docker Compose runs `web`, `api`, `db`, `redis`, and `rustfs`; a one-shot
`rustfs-init` container creates the bucket. See
[`docker-compose.yml`](../docker-compose.yml).

## Backend modules

| Module | Responsibility |
|---|---|
| `onboarding` | Role signup, `GET/PATCH /api/me`, avatar URL, categories, health |
| `student` | Groups, join-by-code, curriculum, lesson view/completion, quizzes, grades. Decomposed into `StudentDashboardService`, `StudentCurriculumService`, and `StudentAssessmentsService` (with shared `student-access` guards and `StudentService` facade). |
| `teacher` | Home stats, course/module/lesson CRUD, quizzes, homework, group settings/pacing/visibility, entry codes, roster, announcements, gradebook, group statistics, and plan entitlements. Decomposed into feature-scoped controllers (`TeacherController`, `TeacherAssessmentsController`, `TeacherGroupsController`, `TeacherGradebookController`) and bounded-context services: `TeacherCoursesService`, `TeacherAssessmentsService`, `TeacherGroupsService`, `TeacherGradebookService` (via `TeacherService` facade & `teacher-access` guards), plus `TeacherUsageService`, `TeacherPlansService`, and `TeacherRewardsService` (via `TeacherEntitlementsService` facade). |
| `admin` | Global metrics, directories, suspend/delete/restore, manual enrollment, teacher impersonation, taxonomy, billing/plans/promos, notifications, audit. Decomposed into `AdminController`, `AdminUsersController`, `AdminContentController`, `AdminBillingController`, `AdminAuditController`, and `AdminImpersonationController`, backed by `AdminUsersService`, `AdminContentService`, `AdminBillingService`, `AdminAuditService` (via `AdminService` facade), `AdminAnalyticsService`, and `AdminImpersonationService`. |
| `parent` | Link/unlink children by student phone, read-only progress, attendance, grades, and delivered reports |
| `public` | Published course catalogue, teacher storefront/course detail, avatar/banner, branding/support, sitemap, robots |
| `storage` | Presigned uploads, attachment records/downloads, avatars, banners |
| `notifications` | In-app inbox, announcements, enrollment notices, monthly parent summaries, channel settings |
| `live-sessions` | Group live-session scheduling (Google Meet v2): single platform Google OAuth2 host (`GoogleOAuthService` + `AdminGoogleIntegrationController`), Calendar event & Meet REST API provisioning with `MANUAL_REQUIRED` fallback (`GoogleMeetApiClient`), smart slot suggestions against group `days`/`time`, join logs & UTC auto-attendance, `VideoProvider` seam (`GoogleDriveVideoProvider` now → `BunnyStreamVideoProvider` later), and automated progressive recording sync (`GoogleRecordingDiscoveryService` + `RecordingSyncService`). See [ADR-0025](./adr/0025-google-meet-v2-automated-lectures.md). |
| `question-bank` | Private per-teacher question bank CRUD, filtering, and explicit/random quiz import |
| `certificates` | Single/bulk group certificate issuance with immutable snapshots, revocation, student listing, public verification & `1200×630` OG PNG rendering |
| `admin-mcp` | Scoped API-key-protected admin onboarding/provisioning endpoints (`/api/admin/mcp/*`, no DELETE routes) and 48h teacher claim link issuance |
| `redis` | Global `RedisModule` / `RedisService`: single shared `ioredis` connection (fail-open when `REDIS_URL` is unset), atomic Lua throttling/lockout storage, read caching with explicit invalidation (`notification_settings`, taxonomy, `plans`, `/t/:slug`, `sitemap.xml`), session revocation bypass, and entitlements cache |
| `jobs` | Global `JobsModule` / `JobsService`: BullMQ queue/worker over Redis when `REDIS_URL` is set, with synchronous inline fallback when unset; processes `monthly-summary`, `bulk-enrollment-notify`, `group-announcement`, and `live-session.sync-recording` delayed jobs |

Global providers in `app.module.ts`: `RedisModule`, `JobsModule`, Redis-backed throttler (when configured),
`AuthGuard`, `RolesGuard`, and `AdminPermissionGuard`. Express middleware in `main.ts` mounts
`impersonationContextMiddleware` (per-request `AsyncLocalStorage` impersonation context for audit
attribution) and HTTP `compression`. Better Auth handles `/api/auth/*` directly, fronted by
`authAuditMiddleware`, `loginLockoutMiddleware`, and `impersonationAuthMiddleware` (blocking
mutating `/api/auth/*` routes except sign-out and disabling refresh on `/api/auth/get-session`
while impersonating).

## Identity and data model

There is one authentication identity table, `user`, with a `role` enum:
`ADMIN`, `TEACHER`, `STUDENT`, `PARENT`. Sessions (`session`, including nullable
`impersonated_by` referencing `user.id` with `ON DELETE SET NULL` and
`impersonator_session_id` for admin teacher impersonation) and accounts reference that
row. Role-specific fields live on the same row (`landing_*` for teachers,
`grade_id` and `date_of_birth` for students, `subject_category_id` for teachers).
The rationale and the future profile-table option are in
[ADR-0015](./adr/0015-single-user-table.md), reaffirmed on 2026-10-29.

Core relationships:

- `courses.teacher_id → user.id`
- `groups.course_id → courses.id`; `groups` holds the display schedule
  (`days`, `time`), join code, status, and WhatsApp join message
- `group_students(group_id, student_id)` — enrollment, unique pair
- `groups.requires_entry_code` gates joins; `group_entry_codes(group_id, code,
  max_uses, used_count)` holds teacher-issued codes, and
  `group_entry_code_uses(entry_code_id, student_id)` records each first use
- `group_lesson_access(group_id, lesson_id, is_unlocked, is_hidden)` — per-group
  pacing and visibility; absence falls back to `groups.unlock_all_by_default`
- `group_quiz_access(group_id, quiz_id, is_hidden)` — per-group quiz visibility
- `parent_students(parent_id, student_id)` — many-to-many, unique pair
- `lessons.group_id` (nullable) — `NULL` for shared master course lessons, populated for group-only extra lessons (matching `lesson_attachments` and `homework`); `lessons.module_id` stays required and group extra lessons can be moved across modules in the same course
- `lesson_attachments.lesson_id`, optional `group_id` for group-only files, plus `provider` (`'R2' | 'GOOGLE_DRIVE' | 'BUNNY_STREAM'`), `external_id`, and `live_session_id` for synced lecture recordings (unique partial index prevents duplicates on multi-part or retried syncs)
- `quizzes` target exactly one of lesson, module, or course; a target may hold
  many quizzes, ordered by `display_order`, with optional `time_limit_minutes`,
  `shuffle_questions`, `shuffle_options`, and `max_attempts` settings
- `question_bank_items(teacher_id, grade_id, difficulty)` — private per-teacher
  reusable question items (`MCQ`, `TRUE_FALSE`, `WRITTEN`) with tags, subject,
  difficulty, points, and explanation; imported into `quiz_questions` as copies
- `quiz_attempt_sessions(quiz_id, student_id, group_id, started_at, expires_at)` —
  server-enforced timed/shuffled attempt sessions holding per-attempt
  `question_order` and `option_orders` until submitted
- `quiz_attempts(student_id, group_id, quiz_id)` — best graded (`pending = false`)
  score feeds the gradebook and grade averages; attempts with written questions
  stay `pending` until manually graded; optionally links `session_id` and `started_at`
- `quiz_questions` are `MCQ`, `TRUE_FALSE`, or `WRITTEN`; written questions keep a
  model answer and are graded by the teacher out of `quiz_questions.points`
  (default 10)
- `lesson_completions(lesson_id, student_id)` — unique pair
- `lesson_attendance(lesson_id, student_id, is_present)` — unique pair
- `platform_google_connections` — singleton (`id = 'global'`) storing the connected platform Google host account email, scopes, `account_tier` (`WORKSPACE | PERSONAL | UNKNOWN`), `meet_api_supported`, connection `status`, and AES-256-GCM encrypted OAuth access/refresh tokens (`encrypted_access_token`, `encrypted_refresh_token`)
- `live_sessions(group_id, teacher_id, lesson_id)` — scheduled live sessions (`timestamptz` UTC + `teacher_timezone`, `source` `'manual' | 'google_calendar'`, `google_event_id`, `google_space_name`, `google_meet_code`, `cohost_status`, and recording-sync tracking fields `recording_sync_status`, `recording_sync_attempts`, `recording_sync_next_at`, `recording_last_error`, `recording_synced_at`)
- `live_session_joins(session_id, student_id)` — unique pair recording student joins for join logs and UTC auto-attendance
- `certificates(verification_code, teacher_id, student_id, group_id, course_id)` — verifiable certificates with immutable snapshots (`student_name`, `teacher_name`, `course_title`, `group_name`, `score_summary`, `issued_at`) and revocation (`revoked_at`, `revoked_reason`); `group_id` and `course_id` use `ON DELETE SET NULL` to preserve issued certificates
- `teacher_claim_tokens(user_id, token_hash, expires_at, used_at, created_by_admin_id)` — SHA-256-hashed 48h single-use claim tokens for `POST /api/onboarding/claim-account`
- `parent_reports(parent_id, student_id, message)` — delivered monthly summaries
- `manual_grade_columns` + `manual_grade_values` — teacher-entered columns
- `inbox_notifications.user_id`, `notifications`, `audit_logs.actor_id`
- `grades`, `semesters`, `categories` — admin-managed taxonomy shared by
  teacher course creation and public filters
- `admin_roles` + `user.admin_role_id` — permission sets for admins
  ([ADR-0018](./adr/0018-admin-permissions.md))
- `notification_settings` — single global row (`id = 'global'`) holding channel
  toggles, platform support contacts, and branding colours/logo

Users are soft-deleted (`deleted_at`) and can be suspended (`is_active`).
Domain rows generally cascade from `user` or `course` where history is not
needed; audit and notification history remain.

## Authorization invariants

Full matrix and storage/export rules: [`security.md`](./security.md).

- Students can read/complete a lesson only when enrolled in a group for that
  course and the lesson is unlocked for at least one of those groups.
- Direct quiz reads and submissions enforce the same enrollment/course check;
  lesson quizzes also require the lesson to be unlocked.
- Attachments require the owning teacher, an admin, or an enrolled student in
  the attachment's group (or any enrolled group for master files) with the
  lesson unlocked.
- Group extra lessons (`lessons.group_id IS NOT NULL`) are isolated to that
  group: master course queries filter `isNull(lessons.groupId)`, while group
  queries filter `or(isNull(lessons.groupId), eq(lessons.groupId, groupId))`.
- Automated live-session recording sync runs exclusively via BullMQ delayed jobs
  (`live-session.sync-recording`) at `endsAt + 30m`, `+1h`, `+2h`, `+4h`, `+6h`,
  and `+12h` (no manual sync endpoint). `GoogleRecordingDiscoveryService` tries
  Meet REST API `conferenceRecords.recordings`, then Calendar `attachments[]`,
  then Drive `Meet Recordings/` folder search by time window + meet code/title.
  Discovered recordings are prepared via the `VideoProvider` interface
  (`GOOGLE_DRIVE` today via `/preview` iframe; swappable to `BUNNY_STREAM`
  without schema changes or student UI rewrites) and attached as group-scoped
  `VIDEO` `lesson_attachments`.
- Group joins are student-only. Parents are read-only and must be linked to the
  student through `parent_students`. A protected group also requires an entry
  code owned by that group with remaining uses; re-joining consumes nothing.
- Progress counts only currently unlocked lessons, so locking a lesson cannot
  push progress above 100%.

## Storage

Uploads are direct-to-object-store using presigned PUT URLs. The API stores
object keys, never permanent URLs. Two S3 clients exist because the endpoint
reachable by the API container differs from the endpoint reachable by the
browser ([ADR-0009](./adr/0009-two-s3-clients.md)). `npm run s3:init` creates
the bucket and sets browser CORS for the configured frontend origins.

- Lesson attachments: uploads live under `courses/<courseId>/lessons/<lessonId>/…` (max 100 MB); external links and YouTube URLs are stored directly on the attachment row.
- Quiz question images: uploads live under `courses/<courseId>/quiz/…` (max 5 MB); quiz reads return a fresh signed URL, never the key to students.
- Avatars: `avatars/<userId>/…`, images only, max 2 MB; `user.image` holds the
  key and `GET /api/me/avatar` redirects to a fresh presigned GET.
- Published teacher avatars are available publicly at
  `/api/public/teachers/<slug>/avatar`.
- Replaced/cleared avatars are deleted best-effort; orphaned uploads still need
  a bucket lifecycle rule.

## Notifications

- In-app inbox: list, unread count, mark one/all read.
- Teacher announcements and bulk-enrollment welcome notifications enqueue through `JobsModule` (BullMQ when `REDIS_URL` is set, inline otherwise) and notify enrolled students and deduplicated linked parents.
- Manual enrollment and moves notify the student and linked parents.
- Monthly parent summary runs on the 1st, with a Redis `SET NX` lock and BullMQ job deduplication so only one replica sends it. It uses in-app, email, and WhatsApp adapters and stores one delivered report per child in `parent_reports`.
- WhatsApp/email adapters are selected by environment; without provider
  configuration they fall back to mock senders. Notification failures are
  logged and never fail the primary action.

## Analytics

- Global `AnalyticsModule` (`UsageService`) records product events into
  `usage_events` (signup, onboarding completion, course/group/quiz/homework
  creation, student enrollment, lesson completion, quiz/homework submission,
  parent linking) without storing PII or message content.
- `AdminAnalyticsService` computes DAU/WAU/MAU, 7-day teacher activation rate,
  activation funnels, daily activity, per-teacher usage, at-risk flags, and
  CSV export, backed by `teacher_followups` for outreach tracking.

## Web app

- Code-based TanStack Router with role guards in `beforeLoad` and query
  prefetching in loaders ([ADR-0008](./adr/0008-tanstack-router.md)).
- TanStack Query owns server state; there is no Zustand store.
- Pages: home, public course catalogue, login/register, join, profile,
  student home/catalogue/group/lesson/quiz, teacher dashboard/new course/
  course groups/course/group/public landing/public course, parent children/
  profile, admin overview plus separate analytics/teachers/students/parents/
  courses/settings/audit pages.
- Arabic-first RTL with an English switch; shared strings live in
  `frontend/src/lib/i18n.tsx`. `SiteBranding` reads `/api/public/site` and
  overrides the theme CSS variables and logo across the SPA; the static landing
  pages apply the same values through `landing/branding.js`.
- Teachers own a theme in `user.landing_theme` (layout, two colours, marquee,
  Arabic/English fonts) plus a banner key. `ThemeSurface`/`ThemeHero`
  (`frontend/src/components/TeacherTheme.tsx`) apply it to the public page,
  teacher dashboard, and student group view. Missing or invalid values fall back
  to `DESIGN.md` defaults via `normalizeTheme`.
- The profile page is an update flow split into account and public-page
  columns; the public-page column is a live theme preview.

## Mobile app

- Expo / React Native with role-specific React Navigation native stacks
  ([ADR-0013](./adr/0013-mobile-react-navigation.md)). Each role has a bottom
  tab for home, notifications, and profile; detail screens push over the tabs
  ([ADR-0019](./adr/0019-mobile-bottom-tabs.md)).
- Student: home, groups, join, curriculum, lesson, quiz, profile, notifications.
- Teacher: courses, curriculum (modules, lessons, materials, quizzes), groups,
  pacing, roster, gradebook, stats, announcements, landing-page theme, profile,
  notifications.
- Parent: link/unlink children, progress, attendance, grades, delivered reports, notifications.
- Admin remains web-only.
- API base derives from Metro `hostUri` in development; release builds need a
  hardcoded production URL in `mobile/src/api.ts`.

## Landing

`landing/index.html` is the primary teacher-focused bilingual marketing page (also mirrored at `landing/teachers.html`). Both share `styles.css` and an inline `data-t` translation
dictionary, so there is no build step. Caddy resolves extensionless page URLs.
Per-teacher pages are not static: `/t/<slug>` is a web route backed by
`GET /api/public/teachers/<slug>`, and published slugs are listed in
`sitemap.xml`. The storefront filters published courses by type and links to
`/t/<slug>/courses/<id>`, backed by
`GET /api/public/teachers/<slug>/courses/<id>` (course image, description,
preview video/link, and an outline of module/lesson titles). `/courses` is a
public catalogue backed by `GET /api/public/courses`, with server-side search
and teacher, specialization, grade, type, and semester filters. It only returns
published courses from published, active teachers, and each card carries its
teacher's theme. Both storefront pages share the teacher theme and a footer with
the teacher's contact details plus the admin-configured platform support
contacts.

## Deployment and operations

- `web/Dockerfile` builds the SPA and copies `landing/` into Caddy.
- Caddy (dev container) and the Cloudflare Worker static-asset handler `frontend/worker.js` (production, paired with `frontend/public/_headers`) set security headers, compress, proxy `/api`, serve `/version.json` with `Cache-Control: no-store, no-cache, must-revalidate`, serve `/sw.js` and HTML responses with `Cache-Control: no-cache`, serve hashed `/assets/*` with `Cache-Control: public, max-age=31536000, immutable` (returning `404` with `Cache-Control: no-store` instead of an HTML SPA fallback when an asset is missing), and fall back to `index.html` for SPA routes. Production Vite builds emit `dist/version.json` (`{ version, builtAt }`) matching the compile-time `__APP_BUILD_ID__` define so `versionCheck` (`vite:preloadError`, dynamic-import errors, and stylesheet errors) displays a non-dismissible `UpdateBanner`; `frontend/public/sw.js` acts as a self-unregistering cleanup worker alongside `main.tsx` legacy SW/cache cleanup and once-per-href stylesheet failure recovery (`installStylesheetRecovery`).
- GitHub Actions runs backend/frontend/mobile typecheck, backend/frontend
  tests, the frontend build, and a Compose validation/build.
- Postgres and the object store are backed up by `scripts/backup.sh`; see
  [`runbook-backups.md`](./runbook-backups.md). Redis is ephemeral and is not
  backed up.
- Structured JSON request logs with request IDs are documented in
  [ADR-0010](./adr/0010-structured-logging.md). Mutating authenticated API
  calls also write sanitized `audit_logs` rows (actor, endpoint, action,
  response type, request data); rows older than 30 days are pruned at startup.
  Error-level logs are mirrored to `ERROR_LOG_FILE` (default `logs/error.log`)
  and tailed from the admin audit page.

## Documentation map

- **Multi-country & USD pricing (`shared/countries.ts`):** Supports all Arab League ISO country codes plus `OTHER`, with `OM -> OMR`, `EG -> EGP`, and all other countries resolving to `USD`. Non-OM/EG countries automatically fall back to the `OTHER` Grade 1–12 taxonomy while still allowing custom grades.
- **Teacher reviews (`backend/src/modules/reviews/`):** Enrolled students and linked parents submit reviews (`PENDING` until teacher approval), while teachers can moderate reviews and add curated testimonials; approved reviews and aggregate rating appear on `/t/<slug>` alongside the teacher's validated intro video embed (`landing_video_url`).
- **Notification dispatcher & Telegram (`backend/src/modules/notifications/`):** `NotificationDispatcherService` dispatches domain events (`NEW_LECTURE`, `NEW_HOMEWORK`, `LIVE_SESSION_SCHEDULED`, `LIVE_RECORDING_READY`, `ABSENT_ALERT`, `HOMEWORK_GRADED`, `CERTIFICATE_ISSUED`, `PARENT_WEEKLY_REPORT`) over BullMQ (or inline fallback) using per-teacher, per-event channel rules (`IN_APP`, `TELEGRAM_DM`, `TELEGRAM_CHANNEL`, plus pluggable `WHATSAPP`). `TelegramService` operates through a single platform bot (`TELEGRAM_BOT_TOKEN` / `TELEGRAM_BOT_USERNAME` / `TELEGRAM_WEBHOOK_SECRET`) with single-use deep-link and `/link` tokens so neither students nor teachers need to create a bot.
- **Landing analytics & changelog:** `landing/branding.js` records deduplicated visits via `POST /api/public/analytics/visit` and preserves UTM/landing attribution through registration (`GET /api/admin/analytics/landing`). Teachers see a one-time What's New modal synced via `PATCH /api/me/changelog-seen` plus the `/updates` changelog page.
- **Named query helpers (`*.queries.ts`):** Complex Drizzle queries are extracted into co-located named functions (`teacher-usage.queries.ts`, `student-dashboard.queries.ts`, `admin-analytics.queries.ts`) instead of a generic repository layer.

- [`README.md`](./README.md) — docs index and ADR list
- [`security.md`](./security.md) — authorization matrix and hardening
- [`gradebook.md`](./gradebook.md) — quiz vs manual grade columns
- [`runbook-backups.md`](./runbook-backups.md) — backup/restore
- [`adr/`](./adr/) — architecture decisions
