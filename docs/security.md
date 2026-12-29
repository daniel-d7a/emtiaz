# Security model

What the API enforces today. Decisions live in the linked ADRs; this page is
the checklist to keep in mind when adding endpoints or screens.

## Authentication

- Better Auth email/password and phone-number/password sessions, stored in
  PostgreSQL and sent as HTTP-only cookies (`/api/auth/*`). Session lifetime is
  30 days, extended every 24 hours. Phone numbers are normalized before lookup;
  phone-only accounts use a synthetic `<digits>@phone.emtyazapp.com` email so email
  sign-in and admin tooling keep working.
- Bulk-added students receive a temporary password equal to their phone digits
  and `must_change_password = true`. The web and mobile apps force those users
  to `/change-password` before any other screen. `POST /api/me/change-password`
  requires the current password and clears the flag.
- Admin-provisioned teachers can claim their account via a 48-hour single-use
  magic login link (`POST /api/onboarding/claim-account`, rate-limited to 10/min
  per IP). Tokens are 32 random bytes stored only as SHA-256 hex digests in
  `teacher_claim_tokens`, consumed atomically (`used_at IS NULL AND expires_at > now()`),
  rejected for suspended or soft-deleted users, and issue a Better Auth session
  cookie with `must_change_password = true`. Re-issuing a login link deletes all
  prior unused tokens for that teacher.
- The global `AuthGuard` trusts Better Auth's signed 5-minute `cookieCache` on
  public and non-sensitive `GET`/`HEAD`/`OPTIONS` routes unless the user has
  `must_change_password = true` or is flagged in `SessionRevocationStore`
  (Redis-backed when `REDIS_URL` is set, with a 310s bypass window marked on
  suspension, soft-delete, password change, or profile updates, failing closed
  to DB verification on Redis errors). Mutations, `/api/admin/*`, and `/api/me*`
  always bypass `cookieCache` (`disableCookieCache: true`) and verify fresh
  against PostgreSQL.
- Suspended users (`is_active = false`) get `403`. Deleting a user is a soft
  delete that also sets `is_active = false` and revokes sessions while keeping
  `group_students` rows intact (roster, gradebook, attendance, count, and
  notification queries filter `users.deleted_at IS NULL` so restoring a student
  restores their group memberships and grades). Temporarily suspended students
  remain visible in teacher rosters and gradebooks; soft-deleted or suspended
  teachers have their courses and groups hidden from public, student, and parent
  views and blocked from new joins. Courses, groups, and parent-child links are
  soft-deleted too: every non-deleted admin, teacher, student, parent, and
  public query filters `deleted_at`. Admins can restore any soft-deleted row
  from the matching directory; restored users are active again, and restored
  courses/groups return to their owner's lists. Restores are audited.
- Inactive groups (`groups.is_active = false`) are read-only for already-enrolled
  students and linked parents, and reject student writes (`submitQuiz`,
  `markComplete`, `unmarkComplete`) as well as new enrollments (`joinGroupByCode`,
  `bulkAddStudents`, `moveStudent`, `adminEnroll`) until reactivated.
- Every sign-in, failed sign-in, registration, failed registration, sign-out,
  and rejected sign-out is written to the admin audit log (`auth.login`,
  `auth.login_failed`, `auth.register`, `auth.register_failed`, `auth.logout`,
  `auth.logout_failed`) with actor, IP, user agent, and HTTP status. Attempts
  whose identifier matches no user are not audited because an audit row
  requires an actor.
- Sign-in lockout: after `LOGIN_LOCKOUT_MAX` failures (default 5) for the same
  email or phone number within `LOGIN_LOCKOUT_WINDOW_MS` (default 15 min), sign-in
  returns `429` with `Retry-After` for `LOGIN_LOCKOUT_MS` (default 15 min). A
  successful sign-in clears the counter.
- IP limits: 300 requests/min globally per IP (with stricter route limits: 10/min on `POST /api/onboarding/claim-account`, 20/min on `POST /api/onboarding/check-availability`, and 60/min on `GET /api/public/courses`, `GET /api/public/certificates/:code`, and `GET /api/public/certificates/:code/og.png`); Better Auth adds 100/min overall
  and 10/min on sign-in/sign-up email and phone sign-in.
- With `REDIS_URL` set, throttle counters and lockout state are shared atomically across
  API replicas via Lua `EVAL` in `RedisModule`; otherwise they are per-process. See
  [ADR-0014](./adr/0014-redis-shared-state.md).
- `trust proxy` is enabled so limits use the forwarded client IP behind Caddy.

## Roles

`ADMIN`, `TEACHER`, `STUDENT`, `PARENT`. `@Roles(...)` is enforced by the global
`RolesGuard`; `@Public()` bypasses auth for explicitly public endpoints.
Every user row has a role, but ownership checks are still required — a role
alone never grants access to another user's course, group, or child.

An `ADMIN` authenticates via the dedicated administrator portal (`/admin/login`), and also needs the route's admin permission. `admin_roles` stores a
permission list and `user.admin_role_id` links an admin to one; the global
`AdminPermissionGuard` checks `@RequirePermission(...)`. An admin with no
assigned role keeps full access. Assigning a role never grants teacher, student,
or parent ownership rights. Anonymous attempts to access `/admin/*` route guards redirect to `/admin/login`.

### Teacher Impersonation

- Admins with the `teachers` permission may impersonate an active, non-deleted `TEACHER` via `POST /api/admin/teachers/:teacherId/impersonate` (`@Roles('ADMIN')`, `@RequirePermission('teachers')`) and exit via `POST /api/admin/impersonation/stop` (`@Roles('TEACHER', 'ADMIN', 'STUDENT', 'PARENT')`). Non-teacher targets and suspended teachers return `400`; missing or soft-deleted teachers return `404`; nested/chained impersonation or an ineligible admin (`!isActive`, soft-deleted, or `must_change_password = true`) returns `403`.
- **Non-renewable 2-hour TTL:** Impersonation sessions store `session.impersonated_by` (FK to `user.id`, `ON DELETE SET NULL`) and `session.impersonator_session_id` (registered as Better Auth `session.additionalFields` with `input: false`) with a hard 2-hour `expires_at` (`overrideAll = true`). Better Auth's 30-day rolling refresh is prevented at four layers: `impersonate` sets Better Auth's signed `dontRememberToken` cookie (2h maxAge, cleared on stop); `AuthGuard` and `impersonationAuthMiddleware` pass `disableRefresh=true` (while normal web `authApi.session()` calls pass only `disableCookieCache=true` so regular 30-day rolling sessions still refresh every 24 hours); `databaseHooks.session.update.before` clamps `expiresAt` to `<= createdAt + 2h`; and `verifyImpersonatorSession` enforces the hard `createdAt + 2h` / `expiresAt` cap on every request.
- **Full cookie attributes:** Clearing `sessionToken`, `sessionData`, and `dontRememberToken` always passes full cookie attributes (`httpOnly`, `secure`, `sameSite`, `path`, and `domain` when configured) so `__Secure-`-prefixed cookies clear reliably over HTTPS.
- **Strict `/api/auth/*` allowlist:** `impersonationAuthMiddleware` (mounted ahead of `toNodeHandler(auth.handler)`) re-verifies the impersonator and enforces a strict allowlist while impersonating, permitting only `OPTIONS`, `GET /api/auth/get-session` (with forced `disableCookieCache=true&disableRefresh=true`), and `POST /api/auth/sign-out` (attributed in `auth-audit.ts` to `impersonatedBy` with `impersonatedUserId` and `impersonatedUserRole`). All other `/api/auth/*` endpoints (including `GET /list-sessions`, `GET /list-accounts`, `GET /verify-email`, `GET /callback/*`, `GET /delete-user/callback`, `GET /reset-password/:token`, `POST /change-password`, `POST /change-email`, `POST /update-user`, `POST /delete-user`, `POST /revoke-sessions`, `POST /link-social`, etc.) are rejected with `403`.
- **Live admin re-verification & revocation:** Whenever `session.impersonatedBy` is present, `AuthGuard` bypasses `cookieCache` (`disableCookieCache: true, disableRefresh: true`) and verifies in PostgreSQL that the impersonating admin is still active, non-deleted, `role = 'ADMIN'`, `must_change_password = false`, and still holds the effective `teachers` permission (`admin_role_id IS NULL` or `admin_roles.permissions` includes `'teachers'`). If invalid (including mid-session role/permission revocation), the impersonation session is deleted, `sessionToken`/`sessionData`/`dontRememberToken` cookies are cleared, and `403` is returned. `AdminUsersService.resetUserPassword`, `setUserStatus` (suspend), and `deleteUser` delete sessions matching `WHERE user_id = userId OR impersonated_by = userId`; `OnboardingService.changePassword` deletes `WHERE impersonated_by = userId`; and Better Auth `databaseHooks.session.delete.after` deletes impersonation sessions referencing `impersonator_session_id = deletedSession.id` whenever a non-impersonation session is deleted (covering `reset-password`, `revoke-sessions`, `revoke-other-sessions`, `revoke-session`, and `sign-out`), terminating active impersonation sessions immediately and preventing session resurrection on stop.
- **Restricted/no-op account endpoints & UX:** While impersonating, the target teacher's `must_change_password` redirect/gate is bypassed; `POST /api/me/change-password` returns `403`; `PATCH /api/me/changelog-seen` is a no-op returning `{ ok: true, lastSeenChangelogId }` without writing to the database; and `GET /api/me` and `GET /api/me/impersonation` return DB-verified `ImpersonationInfo | null`. If the teacher is suspended mid-session, `GET /api/me/impersonation` and `POST /api/admin/impersonation/stop` remain callable so the impersonation banner stays visible and the admin can exit cleanly.
- **Audit attribution:** Starting and stopping impersonation write single `admin.impersonate.start` and `admin.impersonate.stop` rows (`@SkipAutoAudit()` prevents duplicate interceptor entries). Every impersonated mutation is attributed to `actorId = impersonator.id` with `{ impersonatedUserId, impersonatedUserRole }` spread last (preventing request-body spoofing) across both `AuditInterceptor` and direct service-level `AdminAuditService.audit()` calls via `AsyncLocalStorage` (`impersonationContextMiddleware`).

### Admin MCP API Key (`/api/admin/mcp/*`)

- Endpoints under `/api/admin/mcp/*` are `@Public()` to Better Auth's session
  `AuthGuard` and guarded instead by `AdminMcpAuthGuard`.
- `AdminMcpAuthGuard` fails closed with `401` whenever `ADMIN_MCP_API_KEY` is
  unset or shorter than 32 characters, or when `X-Admin-Mcp-Key` is missing or
  does not match (compared in constant time with `crypto.timingSafeEqual` over
  SHA-256 digests).
- On success, `AdminMcpAuthGuard` attaches the designated active, non-deleted
  `ADMIN` user (`ADMIN_MCP_ACTOR_EMAIL` if configured, otherwise the earliest
  active `ADMIN`) to `req.user` so `AuditInterceptor` logs every mutating
  `/api/admin/mcp/*` request with full secret redaction.
- v1 exposes strictly read, create, and update operations — no `DELETE` routes.
- `POST /api/admin/mcp/teachers/:id/quiz-image` verifies the target course
  exists, is not deleted, and belongs to `:id`, and issues a presigned PUT URL
  strictly under `courses/<courseId>/quiz/`. Passing `saveToBank: true` on
  `POST /api/admin/mcp/teachers/:id/exams` deduplicates and saves those
  questions strictly into `:id`'s own question bank.

## Authorization matrix

| Action | Admin | Teacher | Student | Parent |
|---|---|---|---|---|
| Global metrics, directories, suspend/delete/restore, taxonomy, audit | with permission | no | no | no |
| Impersonate active teacher / exit impersonation | `teachers` permission (stop while impersonating) | no | no | no |
| Create/edit own courses, modules, lessons, quizzes | no* | owner | no | no |
| Manage private question bank & import into own quizzes | no | owner | no | no |
| Create groups, pacing, roster, announcements, gradebook | no* | owner | no | no |
| Read/write lesson attendance | no | owner | no | no |
| Manage platform Google Meet OAuth integration (`/api/admin/integrations/google*`) | `settings` permission | no | no | no |
| Schedule/edit/delete live sessions & view join logs | no | owner | no | no |
| Read/join upcoming & live sessions | no | no | enrolled | no |
| Read group statistics | no* | owner | no | no |
| Search students by phone to add to a roster | no | students only | no | no |
| Join a group by code | no | no | yes | no |
| Generate/read group entry codes | no | owner | no | no |
| Read own groups, curriculum, lessons, quizzes | no | no | enrolled | no |
| Complete/uncomplete a lesson | no | no | enrolled + unlocked | no |
| Start/submit a quiz | no | no | enrolled + group course | no |
| Grade written quiz answers | no | owner | no | no |
| Read own grades | no | no | enrolled | no |
| Read a linked child's progress, attendance, grades, reports | no | no | no | linked |
| Link/unlink a child by student monitoring code or QR | no | no | no | yes |
| Download lesson attachment | yes | owner | enrolled + unlocked | no |
| Upload/manage attachments | no | owner | no | no |
| Download/view homework file | yes | owner | enrolled + unlocked + visible | linked child enrolled + unlocked + visible |
| Download/view homework submission file | yes | owner | submitting student | linked to submitting student |
| Upload own avatar | yes | yes | yes | yes |
| Upload own banner | no | yes | no | no |
| Read own inbox / mark read | yes | yes | yes | yes |
| Issue/list/revoke certificates for own group | no | owner | no | no |
| Read own certificates | no | no | own | no |
| Public course catalogue/teacher page/course, avatar/banner, certificate verification/OG image, sitemap, robots | public | public | public | public |

\* Admin endpoints manage courses/groups only for moderation (soft-delete and
restore); editing course content still belongs to the owning teacher. Admin can
download any attachment and manually enroll a student. Teacher course creation may resolve a missing shared grade or skill
name into the taxonomy; editing or deleting taxonomy entries stays admin-only.

### Teacher Plans & Entitlements

- Students and parents are permanently free; only teachers hold subscription
  entitlements ([ADR-0020](./adr/0020-teacher-plans-and-entitlements.md)).
- Plan upgrades are fulfilled by Administration via WhatsApp (`supportWhatsapp`),
  promo codes, or referral codes — there is no automated payment gateway or
  public billing webhook.
- Expired teachers whose active student count or lesson storage exceeds `Free`
  plan limits enter the Upgrade Gate (blocking teacher workspace mutations except
  viewing plans, redeeming codes, or contacting Administration), while enrolled
  students and linked parents keep normal access.

## Content access rules

- Group entry codes are owner-only. Joining a protected group requires a code that belongs to that group and has remaining uses. Re-joining an existing membership does not consume a use. A use is recorded per `(entry_code, student)` and the counter is incremented only when that student first uses the code.
- A student is "in a course" only through `group_students` → `groups.course_id`.
- Lesson access requires enrollment in that course and an unlocked lesson for
  at least one of the student's groups. `group_lesson_access` overrides the
  group's `unlock_all_by_default`.
- A hidden lesson is absent from curriculum, lesson views, completion writes,
  progress totals, group stats, and gradebook attendance calculations. A hidden
  quiz is absent from curriculum, group stats, and gradebook columns, and is
  rejected by direct reads and submissions for that group; `group_quiz_access`
  stores only per-group visibility, never quiz content.
- Attendance is owner-only for the group's course. Marks are upserted per
  `(lesson, student)` and only for students enrolled in that group; the lesson
  must belong to the group's course. Student attendance percentage across
  Parent, Admin, and Teacher views divides `is_present = true` marks by total
  marked (`is_present` recorded) visible lessons for that student (`0%` when no
  lessons have been marked yet).
- Live sessions (`live_sessions`, `live_session_joins`) enforce group/course
  ownership for teachers (and reject `lessonId` outside the group's course,
  non-`https://` URLs, invalid IANA timezones, and `endsAt <= startsAt`).
  Automated Google Meet creation (`createGoogleMeet: true`) additionally
  enforces teacher plan entitlements (`googleMeetEnabled = true` and
  `maxMonthlyLiveSessions` via `TeacherEntitlementsService.assertCanCreateGoogleMeetSession`,
  returning `403` `FEATURE_LOCKED` or `PLAN_LIMIT_REACHED`). Manual HTTPS links
  remain available on all plans. Editing/deleting an automated session syncs
  the Google Calendar event (`sendUpdates=all`) and reschedules/cancels its
  BullMQ recording-sync job; there is no manual recording-sync HTTP endpoint.
  Google Calendar invites include **only** the teacher
  (`user.googleCalendarEmail ?? user.email`), never students. Student reads and
  joins require active enrollment in a non-deleted group and course owned by an
  active, non-deleted teacher; joins also require `groups.is_active = true`.
  Auto-attendance only inserts `is_present = true` when
  `auto_mark_attendance = true`, `lesson_id` is set, and `now` falls in
  `[starts_at - 15m, ends_at + 30m]` UTC, using `ON CONFLICT DO NOTHING` so
  existing manual teacher marks are never overwritten.
- Group-scoped extra lessons (`lessons.group_id IS NOT NULL`) are isolated to
  their owning group: master course and public outline queries filter
  `isNull(lessons.groupId)`, while group queries filter
  `or(isNull(lessons.groupId), eq(lessons.groupId, groupId))`. A student
  enrolled in Group B cannot view, complete, submit homework/quizzes for, or
  access attachments/recordings of Group A's extra lesson (even by guessing
  UUIDs); `lessonEnrollments`, `assertQuizAccess`, `assertStudentCanAccessQuiz`,
  and `StorageController` all enforce `lessons.groupId` membership.
- Recorded lecture playback (Google Drive): `GoogleDriveVideoProvider` sets
  `copyRequiresWriterPermission: true` and unlisted link-only viewer access on
  discovered Drive recordings. All embed URLs are strictly validated via
  `shared/embed.ts` (HTTPS only, exact host `drive.google.com`, valid file ID
  regex, rejecting arbitrary hosts, `javascript:`, `http://`, and spoofed
  subdomains such as `drive.google.com.evil.com`). The web player renders Drive
  recordings in a sandboxed `/preview` `<iframe>`
  (`sandbox="allow-scripts allow-same-origin allow-presentation"`, omitting
  `allow-popups` and `allow-top-navigation`, `referrerPolicy="no-referrer"`)
  with a top-right pop-out blocker overlay, hides download/open-in-new-tab
  actions, and never falls back to a raw `<video>` tag if embed validation fails.
- Lesson completion is an upsert only after the enrollment + unlock check.
  Uncompleting is allowed for the student's own completion row.
- Direct quiz reads resolve the quiz's course (lesson, module, or course quiz),
  require enrollment, and require the lesson to be unlocked when the quiz
  belongs to a lesson. Submissions additionally require the quiz to belong to
  the target group's course. Timed quizzes (`time_limit_minutes` set) omit
  questions from `GET` payloads until the student starts an attempt via
  `POST /api/student/quizzes/:quizId/start`, enforce `expires_at` server-side
  with a 15-second network grace window on submit, and enforce `max_attempts`
  across submitted attempts and expired unsubmitted sessions.
- Question bank items (`question_bank_items`) are strictly private per teacher
  (`teacher_id === req.user.id`); reads, updates, deletes, and quiz imports
  reject cross-teacher access with `403`, and importing into a quiz verifies
  ownership of the quiz's course.
- Written answers are never auto-graded. An attempt with written questions
  stays pending until the course-owning teacher grades every written question;
  grading is owner-only, validates the attempt belongs to that teacher's
  course, and recomputes the score from objective answers plus written grades
  (`0..question.points` each, default 10).
- Attachment download checks the attachment's course and optional group. Master
  files (no group) are visible to any enrolled group in the course; group files
  only to that group; both still require the lesson to be unlocked and visible
  in that group (`StudentService.getLesson` only returns group-scoped attachments
  for the requested `groupId`, or for enrolled groups where that lesson is
  currently visible and unlocked). External
  link materials live on the attachment row and are only returned to readers
  who can see the lesson; deleting a material is owner-only and also deletes
  the stored object when one exists.
- Teachers can only attach objects under
  `courses/<courseId>/lessons/<lessonId>/` and set a course cover under
  `courses/<courseId>/cover/` for a course they own. Avatar keys must stay under
  `avatars/<userId>/`; banner keys under `banners/<userId>/`.
- Parents are read-only and must have a `parent_students` row (`deleted_at IS NULL`
  and non-deleted student). They cannot call student write endpoints, curriculum,
  lessons, quizzes, or attachments. Child attendance, delivered reports, and
  period reports (`GET /api/parent/students/:studentId/report?period=week|month`)
  are returned only for linked students and respect hidden lesson/quiz/homework
  group overrides.
- Entry-code usage listings (`GET /api/teacher/groups/:groupId/entry-codes/:codeId/usages`)
  require group ownership and confirm `:codeId` belongs to `:groupId`.
- Student progress is computed from visible, unlocked lessons only, so locking
  or hiding a lesson cannot produce progress above 100%.
- Certificates (`certificates`) require group/course ownership for teacher list/issue
  actions and `teacher_id === req.user.id` for revocation. Issuance requires
  every target student to be a non-deleted `STUDENT` enrolled in the target
  group (with no hard 100% completion gate) and records immutable snapshots
  (`student_name`, `teacher_name`, `course_title`, `group_name`,
  `score_summary`, `issued_at`) with `ON DELETE SET NULL` on `group_id` and
  `course_id`. Students can read only their own certificates; public
  verification (`GET /api/public/certificates/:code` and `.../og.png`) is
  rate-limited to 60/min per IP and exposes only public verification status
  and snapshots (no internal IDs or contact PII).

## Storage

- Presigned PUT for uploads (15 min) and presigned GET for downloads (1 hour);
  the API stores object keys, not durable URLs.
- Avatars: images only, max 2 MB. Lesson attachments: max 100 MB. Quiz question
  images: images only, max 5 MB. Uploads are typed from the declared MIME type;
  URL materials are classified as a YouTube video or an external link.
- Replaced/cleared avatars, banners, and course covers are deleted best-effort.
  Client cleanup after a failed save is limited to the caller's own
  `avatars/<userId>/` or `banners/<userId>/` prefix, or a course they own.
  Objects uploaded but never attached still need a bucket lifecycle rule.
- Public teacher avatars and banners are served through a published-teacher
  check, not a public bucket listing. Public catalogue and course detail
  resolve only published courses of a published, active teacher and expose no
  storage keys or lesson content.
- Quiz question and question-bank images are images only (max 5 MB). Question
  bank uploads (`POST /api/storage/question-bank-image`) are scoped to
  `question-bank/<teacherId>/` and client cleanup allows that prefix. Quiz
  question images are signed only on quiz payloads after enrollment/unlock
  checks; teachers may use only keys under their course's `quiz/` prefix or
  their own `question-bank/<teacherId>/` prefix, and any referenced
  `bankItemId` must belong to the same teacher.
- Lesson materials are readable only through the attachment download/file
  endpoints, which repeat the teacher ownership and student enrollment/unlock
  checks. The file endpoint 302s to a short-lived signed URL so inline previews
  do not expose bucket keys.
- Homework files (`/api/storage/homework/:id/file`) require course ownership
  (teacher), enrollment in an active group with the lesson unlocked and homework
  not hidden (student), or an active child link to an eligible enrolled student
  (parent); admins have full read access. Homework objects must stay under
  `courses/<courseId>/lessons/<lessonId>/` or `courses/<courseId>/`.
- Homework submission files (`/api/storage/homework-submissions/:id/file`)
  are restricted to the submitting student, the course teacher, or a parent
  linked to the submitting student (and admins). Submission objects must stay
  under `submissions/<homeworkId>/`. Deletion on update/delete is strictly
  constrained to these respective key prefixes.

## Exports

Teacher CSV exports go through `frontend/src/lib/csv.ts`, and admin teacher-usage
CSV exports (`GET /api/admin/analytics/teachers?export=csv`) apply the same
formula-injection sanitization:

- RFC-4180 quoting for commas, quotes, and newlines.
- Any value starting with `=`, `+`, `-`, `@`, tab, or CR is prefixed with an
  apostrophe to stop spreadsheet formula execution.
- Files are UTF-8 with a BOM so Arabic renders correctly in Excel.

## Analytics and usage events

- `usage_events` is an append-only table storing `user_id` (nullable, `ON DELETE SET NULL`),
  `role`, `event`, `entity_id`, `metadata` (JSONB), and `created_at`.
- `UsageService` strips sensitive keys (`email`, `phone`, `phoneNumber`, `name`,
  `password`, `token`, `body`, `message`, `content`, `text`) from `metadata`;
  no PII or message bodies are recorded.
- Public landing visit beacon (`POST /api/public/analytics/visit`) is rate-limited
  (60/min) and only stores path, UTM tags, and referrer (no PII).
- Admin analytics endpoints (`/api/admin/analytics/*`, including `/landing`) and follow-up updates
  (`PATCH /api/admin/analytics/teachers/:id/followup`) require `ADMIN` role and
  `overview` (or `teachers`) permission.
- Retention: `usage_events` rows are retained for product activation/retention
  reporting and anonymized automatically if a user row is hard-deleted.

## Teacher reviews, intro videos, and Telegram webhooks

- **Student/parent reviews (`POST /api/student/teachers/:teacherId/reviews`, `POST /api/parent/teachers/:teacherId/reviews`):** Require an active enrollment (or active `parent_students` link to an enrolled student) in a non-deleted group/course owned by `:teacherId`. Submissions default to `PENDING` and only appear publicly on `/t/<slug>` after teacher approval (`PATCH /api/teacher/reviews/:id`, owner-scoped).
- **Teacher intro video (`landingVideoUrl`):** Restricted to `TEACHER` role and allow-listed HTTPS video hosts (`youtube.com`, `youtu.be`, `youtube-nocookie.com`, `vimeo.com`, `loom.com`, `iframe.mediadelivery.net`).
- **Telegram linking & webhook (`POST /api/public/telegram/webhook`):** Single-use short-lived tokens (`telegram_link_tokens`, 15m DM / 30m channel) are consumed atomically; linking a specific LMS group verifies teacher ownership of that group. Incoming webhook requests must present a matching `X-Telegram-Bot-Api-Secret-Token` header (compared in constant time) whenever `TELEGRAM_WEBHOOK_SECRET` is configured, and requests are rejected with `401` if `TELEGRAM_WEBHOOK_SECRET` is missing in production or whenever `TELEGRAM_BOT_TOKEN` is configured.

## Secrets and configuration

- **Platform Google Meet OAuth (`GET /api/admin/integrations/google/callback`):** Stores refresh/access tokens in `platform_google_connections` encrypted at rest with AES-256-GCM (`v1:<iv>:<tag>:<ciphertext>`) keyed by `GOOGLE_OAUTH_ENCRYPTION_KEY` (required in production; dev/test derives a deterministic key from `BETTER_AUTH_SECRET`). Encrypted and plaintext tokens are never returned by API endpoints, error responses, Pino logs, or `audit_logs` (sanitized error helpers redact `ya29.*`, `1//*`, and `Bearer` strings; Pino and `AuditInterceptor` redact token fields). The callback enforces CSRF protection using a 24-byte random single-use `state` token stored in Redis (`GETDEL`, 600s TTL; in-memory fallback when Redis is unset) and strictly rejects missing, expired, replayed, malformed, or non-string `state` values. HTTP request logging in `main.ts` strips `code`, `state`, `token`, `access_token`, and `refresh_token` query parameters so OAuth callback secrets never reach Pino logs.
- Teacher `googleCalendarEmail` (the only attendee on automated Meet invites) must be a valid email and may not be a synthetic phone-login address (`@phone.emtyazapp.com`, `@phone.emtiaz.om`); automated Meet creation falls back to the account email and rejects synthetic ones.
- `BETTER_AUTH_SECRET`, `ADMIN_MCP_API_KEY`, `GOOGLE_OAUTH_ENCRYPTION_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, database credentials, and R2 credentials are
  environment variables, never committed. `ADMIN_MCP_API_KEY` (and optional `ADMIN_MCP_ACTOR_EMAIL`)
  is backend-only and must never be referenced or bundled in `frontend/`.
- `FRONTEND_URL` controls CORS and trusted origins; `BETTER_AUTH_URL` must match
  the public origin that serves `/api/auth` to browsers (for example,
  `https://emtyazapp.com` when the Cloudflare Worker proxies `/api/*`, not the
  direct `api.emtyazapp.com` backend host). Otherwise host-only OAuth state and
  session cookies set on the frontend origin are not sent to the OAuth callback.
  `onAPIError.errorURL` redirects auth errors back to `<FRONTEND_URL>/login`.
- `.env` files are local only. Production should inject secrets through the
  platform or a secret manager.

## Known gaps

- No MFA flow yet; email verification is soft (banner + resend, never blocks login)
  and skipped for synthetic `@phone.emtyazapp.com` addresses. Password reset
  revokes existing sessions.
- Google Sign-In links accounts by verified email (`trustedProviders: ['google']`).
  First-time Google users have `phoneNumber = null` and are routed to
  `/complete-profile` (`POST /api/me/complete-profile`), which locks `role` once
  `phoneNumber` is saved.
- No malware scanning for uploaded files; uploads are size/type limited and
  served through presigned URLs.
- Redis is optional. Without it, lockout and throttle counters are per replica;
  losing Redis resets counters and the monthly-summary lock.
- Parent linking uses the student's unique `monitoring_code` or QR code;
  knowledge of phone number alone does not grant access to student records.
