# Step 1: Database Schema

Source file: [`backend/src/db/schema.ts`](../../backend/src/db/schema.ts)

The PostgreSQL database has **50 tables** in 5 groups.

---

## Complete Table Inventory (All 48 Tables)

### Group 1: Identity, Auth, and Roles (7 tables)
| Table | Purpose |
|---|---|
| `user` | All accounts (`ADMIN`, `TEACHER`, `STUDENT`, `PARENT`) |
| `session` | Active login sessions managed by Better Auth |
| `account` | Auth providers and password hashes for Better Auth |
| `verification` | Email/phone verification and reset tokens |
| `admin_roles` | Named permission sets for `ADMIN` users |
| `teacher_grades` | Grades a teacher teaches (many-to-many) |
| `teacher_claim_tokens` | 48-hour SHA-256 tokens for claiming admin-created teacher accounts |

### Group 2: Courses, Groups, and Access Control (10 tables)
| Table | Purpose |
|---|---|
| `courses` | Courses owned by a teacher |
| `modules` | Ordered sections inside a course |
| `lessons` | Ordered lessons inside a module (`group_id` set = group-only extra lesson) |
| `groups` | Cohorts for a course (`join_code`, schedule, defaults) |
| `group_students` | Student enrollments in a group |
| `group_entry_codes` | Usage-capped entry codes for joining a group |
| `group_entry_code_uses` | Records which student used which entry code |
| `group_lesson_access` | Per-group lesson unlock and hide overrides |
| `group_quiz_access` | Per-group quiz hide overrides |
| `lesson_attachments` | Lesson files and synced lecture recordings (course-wide or one-group-only; `provider`, `external_id`, `live_session_id`) |

### Group 3: Homework, Quizzes, and Gradebook (12 tables)
| Table | Purpose |
|---|---|
| `homework` | Homework tasks on a lesson (course-wide or group-only) |
| `group_homework_access` | Per-group due date and hide overrides |
| `homework_submissions` | Student homework uploads, status, and teacher scores |
| `quizzes` | Quizzes attached to one lesson, module, or course |
| `question_bank_items` | Private reusable questions owned by a teacher |
| `quiz_questions` | Questions inside a quiz (`MCQ`, `TRUE_FALSE`, `WRITTEN`) |
| `quiz_attempt_sessions` | Server-side timer and shuffle state for an active quiz attempt |
| `quiz_attempts` | Submitted quiz answers, score, and pending written grades |
| `lesson_completions` | Marks a lesson as completed by a student |
| `lesson_attendance` | Marks a student present or absent for a lesson |
| `manual_grade_columns` | Custom gradebook columns created by a teacher for a group |
| `manual_grade_values` | Student scores inside custom gradebook columns |

### Group 4: Live Sessions, Certificates, Parents, and Notifications (8 tables)
| Table | Purpose |
|---|---|
| `platform_google_connections` | Singleton (`id = 'global'`) platform Google host account with AES-256-GCM encrypted OAuth tokens |
| `live_sessions` | Scheduled manual or automated Google Meet sessions with UTC start/end times, Google event/space/code, co-host status, and recording-sync state |
| `live_session_joins` | Logs when a student joins a live session |
| `certificates` | Issued certificates with copied snapshot fields and verification code |
| `parent_students` | Links a parent account to a student account |
| `parent_reports` | Delivered monthly summary messages to parents |
| `inbox_notifications` | In-app notification inbox per user |
| `notifications` | Outbound notification delivery log (e.g., WhatsApp) |

### Group 5: Billing, Taxonomy, and Operations (13 tables)
| Table | Purpose |
|---|---|
| `grades` | School grade levels (`OM`, `EG`) |
| `categories` | Subject categories |
| `semesters` | Academic semesters |
| `plans` | Teacher subscription plans and limits (incl. `google_meet_enabled`, `max_monthly_live_sessions`) |
| `teacher_subscriptions` | Active/past teacher plans with snapshotted limits (incl. Google Meet entitlements) |
| `promo_codes` | Promo codes that grant plan days |
| `teacher_gifts` | Gift days given to teachers from promos or referrals |
| `teacher_discounts` | Ledger of discount/reward occasions per teacher |
| `teacher_referrals` | Tracks teacher-to-teacher referrals and reward status |
| `notification_settings` | Single global row (`id = 'global'`) for platform settings and branding |
| `audit_logs` | Records admin actions |
| `usage_events` | Records product usage events |
| `teacher_followups` | Admin follow-up status and notes for each teacher |

---

## 1. Identity, Auth, and Roles

One table (`user`) stores all four user roles: `ADMIN`, `TEACHER`, `STUDENT`, and `PARENT`.
Better Auth manages `session`, `account`, and `verification`.

```mermaid
erDiagram
    user ||--o{ session : "has"
    user ||--o{ account : "has"
    user }o--o| admin_roles : "uses"
    user }o--o| categories : "teaches"
    user }o--o| grades : "enrolled in"
    user ||--o{ teacher_grades : "teaches grades"
    grades ||--o{ teacher_grades : "linked to"
    user ||--o{ teacher_claim_tokens : "claims account"
```

### Key Design Rules

1. **Single `user` table**: Role-specific fields live on `user` (for example, `landing_slug` for teachers, `monitoring_code` for students, `admin_role_id` for admins).
2. **Soft delete with partial unique indexes**: Deleted users keep their rows (`deleted_at` is set). Active users still have unique emails, phone numbers, and slugs.

```ts
// backend/src/db/schema.ts (lines 112-118)
deletedAt: timestamp('deleted_at', { withTimezone: true }),
// ...
uniqueIndex('user_email_active_idx').on(t.email).where(sql`${t.deletedAt} IS NULL`),
uniqueIndex('user_phone_number_active_idx').on(t.phoneNumber).where(sql`${t.deletedAt} IS NULL`),
uniqueIndex('user_landing_slug_active_idx').on(t.landingSlug).where(sql`${t.deletedAt} IS NULL`),
```

3. **Claim tokens**: `teacher_claim_tokens` stores SHA-256 token hashes (`token_hash`) with a 48-hour expiry for admin-created teacher accounts.

---

## 2. Courses, Groups, and Access Control

A teacher owns courses. Each course has modules and lessons.
A course also has groups (cohorts). Students enroll in groups, not directly in courses.

```mermaid
erDiagram
    user ||--o{ courses : "owns"
    courses ||--o{ modules : "contains"
    modules ||--o{ lessons : "contains"
    courses ||--o{ groups : "has cohorts"
    groups ||--o{ group_students : "enrolls"
    user ||--o{ group_students : "joins"
    groups ||--o{ group_entry_codes : "requires"
    group_entry_codes ||--o{ group_entry_code_uses : "tracks use"
    groups ||--o{ group_lesson_access : "controls"
    lessons ||--o{ group_lesson_access : "configured in"
    lessons ||--o{ lesson_attachments : "has files"
    groups ||--o{ lesson_attachments : "optional group file"
```

### Key Design Rules

1. **Two-factor group join**:
   - `groups.join_code` identifies the group.
   - If `groups.requires_entry_code` is `true`, the student must also enter a code from `group_entry_codes`.
   - `group_entry_codes` enforces limits with database `CHECK` constraints:

```ts
// backend/src/db/schema.ts (lines 295-296)
check('entry_code_max_uses_check', sql`${table.maxUses} >= 1`),
check('entry_code_used_count_check', sql`${table.usedCount} >= 0`),
```

2. **Per-group pacing and visibility**:
   - `group_lesson_access` sets `is_unlocked` and `is_hidden` per `(group_id, lesson_id)`.
   - If no row exists, the backend uses `groups.unlock_all_by_default`.
   - `group_quiz_access` and `group_homework_access` control quiz and homework visibility per group.

3. **Master vs group-only content**:
   - In `lessons`, `lesson_attachments`, and `homework`, `group_id = NULL` means all groups in the course see it.
   - A non-null `group_id` means only that group sees it. A group-only extra lesson keeps a required `module_id` and can be moved between modules of the same course.
   - `lesson_attachments.provider` is `R2`, `GOOGLE_DRIVE`, or `BUNNY_STREAM`; synced recordings also set `external_id` and `live_session_id` (unique partial index on `(live_session_id, external_id)` prevents duplicates).

---

## 3. Homework, Quizzes, and Gradebook

```mermaid
erDiagram
    lessons ||--o{ homework : "has"
    homework ||--o{ group_homework_access : "due date and visibility"
    homework ||--o{ homework_submissions : "receives"
    quizzes ||--o{ quiz_questions : "contains"
    quizzes ||--o{ quiz_attempt_sessions : "starts timer"
    quizzes ||--o{ quiz_attempts : "records score"
    quiz_attempt_sessions ||--o| quiz_attempts : "links to"
    user ||--o{ question_bank_items : "owns bank"
    groups ||--o{ manual_grade_columns : "defines"
    manual_grade_columns ||--o{ manual_grade_values : "stores"
```

### Key Design Rules

1. **Exclusive-arc quiz target**: A quiz belongs to exactly one parent: a `lesson`, a `module`, or a `course`. PostgreSQL enforces this rule:

```ts
// backend/src/db/schema.ts (lines 503-506)
check(
  'quiz_target_chk',
  sql`(${t.lessonId} IS NOT NULL)::int + (${t.moduleId} IS NOT NULL)::int + (${t.courseId} IS NOT NULL)::int = 1`,
),
```

2. **Question bank**: `question_bank_items` stores private reusable questions per teacher (`MCQ`, `TRUE_FALSE`, `WRITTEN`). Importing copies them into `quiz_questions`.
3. **Timed and shuffled quizzes (`quiz_attempt_sessions`)**:
   - A quiz can have a time limit (`time_limit_minutes`), a max attempt limit (`max_attempts`), shuffled questions (`shuffle_questions`), or shuffled MCQ options (`shuffle_options`).
   - When a student starts a quiz, the backend creates one row in `quiz_attempt_sessions`.
   - That row locks in `started_at`, `expires_at`, `question_order`, and `option_orders` on the server.
   - If the student refreshes the page, `startQuiz` returns the same active session instead of starting a new timer or reshuffling.
   - When the student submits, the backend checks `expires_at` (plus a small grace window) and sets `submitted_at` on the session.
   - An expired session with `submitted_at IS NULL` still counts as a used attempt.

```ts
// backend/src/modules/student/student-assessments.service.ts (lines 496-522)
const questionOrder = quiz.shuffleQuestions
  ? shuffleArray(questions.map((q) => q.id))
  : questions.map((q) => q.id);

const expiresAt = quiz.timeLimitMinutes
  ? new Date(now.getTime() + quiz.timeLimitMinutes * 60_000)
  : null;

const [created] = await db
  .insert(quizAttemptSessions)
  .values({
    quizId,
    studentId,
    groupId,
    startedAt: now,
    expiresAt,
    questionOrder,
    optionOrders,
  })
  .returning();
```
4. **Progress and manual grades**:
   - `lesson_completions` and `lesson_attendance` track one row per `(lesson_id, student_id)`.
   - `manual_grade_columns` and `manual_grade_values` let teachers add custom gradebook columns.

---

## 4. Live Sessions, Certificates, Parents, and Notifications

```mermaid
erDiagram
    groups ||--o{ live_sessions : "schedules"
    live_sessions ||--o{ live_session_joins : "logs"
    live_sessions ||--o{ lesson_attachments : "synced recordings"
    user ||--o{ platform_google_connections : "connected by admin"
    groups ||--o{ certificates : "issues"
    courses ||--o{ certificates : "referenced by"
    user ||--o{ certificates : "teacher or student"
    user ||--o{ parent_students : "links parent and student"
    user ||--o{ parent_reports : "monthly summary"
    user ||--o{ inbox_notifications : "receives"
```

### Key Design Rules

1. **Live sessions**: `live_sessions` stores UTC timestamps (`starts_at`, `ends_at`) and `teacher_timezone` (default `Asia/Muscat`). `live_session_joins` logs each student join once per session. Automated sessions (`source = 'google_calendar'`) also store `google_event_id`, `google_space_name`, `google_meet_code`, `cohost_status`, and recording-sync fields (`recording_sync_status`, `recording_sync_attempts`, `recording_sync_next_at`, `recording_last_error`, `recording_synced_at`). `user.google_calendar_email` is the teacher's optional invite address.
2. **Immutable certificates**: `certificates` copies `student_name`, `teacher_name`, `course_title`, and `group_name` at issue time. If a group or course is deleted later, `group_id` and `course_id` become `NULL`, and the certificate remains valid.

```ts
// backend/src/db/schema.ts (lines 1090-1096)
groupId: uuid('group_id').references(() => groups.id, { onDelete: 'set null' }),
courseId: uuid('course_id').references(() => courses.id, { onDelete: 'set null' }),
studentName: text('student_name').notNull(),
teacherName: text('teacher_name').notNull(),
courseTitle: text('course_title').notNull(),
groupName: text('group_name').notNull(),
```

3. **Parents**: `parent_students` links parents to students (`unique(parent_id, student_id)`). `parent_reports` stores delivered monthly summaries.
4. **Notifications**: `inbox_notifications` stores in-app messages per user. `notifications` stores outbound channel logs (currently `whatsapp`).

---

## 5. Billing, Taxonomy, and Operations

```mermaid
erDiagram
    plans ||--o{ teacher_subscriptions : "snapshots into"
    plans ||--o{ promo_codes : "unlocks"
    plans ||--o{ teacher_gifts : "grants"
    user ||--o{ teacher_subscriptions : "subscribes"
    user ||--o{ teacher_gifts : "receives"
    user ||--o{ teacher_discounts : "earns"
    user ||--o{ teacher_referrals : "refers"
```

### Key Design Rules

1. **Snapshotted subscriptions**: `teacher_subscriptions` copies `plan_slug`, `tier_rank`, `max_students`, `max_storage_bytes`, and `max_groups` from `plans` when created. Future plan edits do not break active subscriptions.
2. **Anti-griefer gift ledger**: `teacher_gifts`, `teacher_discounts`, and `teacher_referrals` track promo and referral rewards separately from paid cycles.
3. **Global settings**: `notification_settings` has one row (`id = 'global'`) for channel toggles, branding colors, support contacts, and referral settings.
4. **Taxonomy and Ops**:
   - `grades`, `categories`, and `semesters` provide shared filters.
   - `audit_logs` and `usage_events` record admin actions and product events.
   - `teacher_followups` tracks admin outreach status (`NONE`, `CONTACTED`, `RESOLVED`).

---

## 6. Delete Rules Summary

| Pattern | Behavior | Example Tables |
|---|---|---|
| Soft delete (`deleted_at`) | Row stays in DB; partial unique index frees email/slug/code | `user`, `courses`, `groups`, `parent_students` |
| `ON DELETE CASCADE` | Child rows delete when parent row hard-deletes | `modules`, `lessons`, `group_students`, `quiz_questions` |
| `ON DELETE SET NULL` | Reference clears; history or snapshot stays | `certificates.group_id`, `teacher_subscriptions.plan_id`, `usage_events.user_id` |

---

## 7. Unclear Tables and Uncommon Column Types

### Unclear Tables

| Table | Why it exists |
|---|---|
| `teacher_followups` | Admin tracker (`NONE`, `CONTACTED`, `RESOLVED`) for following up with teachers. Uses `teacher_id` as its primary key (1-to-1 with `user`). |
| `teacher_discounts` | Records one-time discount or reward occasions (for example, `LIMIT_CROSS_PRO`) so a teacher cannot claim the same occasion twice. |
| `teacher_gifts` | Records bonus plan days from promos or referrals separately from paid `teacher_subscriptions`. |
| `teacher_claim_tokens` | Holds 48-hour single-use token hashes so an admin-created teacher can set a password and claim their account. |
| `group_entry_code_uses` | Records each `(entry_code_id, student_id)` pair so a student cannot be counted twice against `used_count`. |

### PostgreSQL Enums (`pgEnum`)

| Enum Name | Values | Used In |
|---|---|---|
| `role` | `ADMIN`, `TEACHER`, `STUDENT`, `PARENT` | `user.role` |
| `course_type` | `ACADEMIC`, `GENERAL` | `user.course_focus`, `courses.course_type` |
| `country` | `OM`, `EG` | `user.country`, `grades.country` |
| `question_type` | `MCQ`, `TRUE_FALSE`, `WRITTEN` | `question_bank_items.question_type`, `quiz_questions.question_type` |
| `attachment_type` | `PDF`, `DOC`, `AUDIO`, `IMAGE`, `ARCHIVE`, `LINK`, `VIDEO`, `NONE`, `OTHER` | `lesson_attachments.file_type`, `homework.attachment_type`, `homework_submissions.attachment_type` |

### `jsonb` Columns

The schema uses `jsonb` for structured lists and maps that do not need separate join tables:

```ts
// backend/src/db/schema.ts
landingTheme: jsonb('landing_theme').$type<TeacherTheme>(),           // user: teacher storefront colors, layout, fonts
permissions: jsonb('permissions').$type<string[]>().notNull(),         // admin_roles: list of permission keys
questionOrder: jsonb('question_order').$type<string[]>().notNull(),    // quiz_attempt_sessions: ordered question IDs
optionOrders: jsonb('option_orders').$type<Record<string, number[]> | null>(), // quiz_attempt_sessions: shuffled MCQ option indexes
writtenGrades: jsonb('written_grades').$type<Record<string, number>>(), // quiz_attempts: teacher score per WRITTEN question ID
```

Other `jsonb` columns:
- `question_bank_items.tags` (`string[]`)
- `question_bank_items.options` and `quiz_questions.options` (`string[] | null`, used for `MCQ`)
- `quiz_attempts.answers_json` (student's submitted answers)
- `audit_logs.metadata` and `usage_events.metadata` (`Record<string, unknown> | null`)

### Other Uncommon Column Types

| Column | Type | Why it uses this type |
|---|---|---|
| `user.id`, `session.id`, `account.id`, `verification.id` | `text` | Better Auth generates string IDs, not `uuid`. |
| `notification_settings.id` | `text` (default `'global'`) | Enforces a single global settings row. |
| `plans.max_storage_bytes`, `teacher_subscriptions.max_storage_bytes` | `bigint(..., { mode: 'number' })` | Stores byte limits larger than 2 GB (32-bit `integer` max) as JS `number`. |
| `user.monitoring_code` | `varchar(8)` | Short 8-character code used to link a parent to a student. |
| `user.date_of_birth` | `date` | Stores a calendar date without time or timezone. |
| `platform_google_connections.encrypted_access_token`, `encrypted_refresh_token` | `text` | Versioned AES-256-GCM payload `v1:<iv>:<tag>:<ciphertext>`; plaintext tokens are never stored. |
| `live_sessions.starts_at`, `ends_at`, `teacher_timezone` | `timestamptz` + `text` | Stores UTC timestamps plus the teacher's IANA timezone (default `'Asia/Muscat'`). |
| `notifications.status` | `text` (default `'SENT_MOCK'`) | Marks mocked outbound messages until a live provider is wired. |
