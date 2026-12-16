# 11: Commercial Feature — Private Question Bank & Timed/Randomized Quizzes

**What to build:** Add a private per-teacher Question Bank (`question_bank_items`) and upgrade quizzes with server-enforced time limits, question/option shuffling, and attempt limits in a standalone `question-bank` module.

**Blocked by:** 01, 02, 03

**Status:** ready-for-agent

## Checklist

- [ ] **Schema & migration (`backend/src/db/schema.ts`):**
  - `question_bank_items`: `id`, `teacherId` (strictly scoped private per teacher), `subject`, `gradeId` (nullable), `difficulty`, `tags` (text[]), `type`, `prompt`, `options`, `correctAnswer`, `explanation`, `createdAt`, `updatedAt`.
  - Quiz settings columns: `timeLimitMinutes` (nullable), `shuffleQuestions` (boolean), `shuffleOptions` (boolean), `maxAttempts` (nullable), plus attempt `startedAt` / `expiresAt` (`timestamptz`) for server-enforced countdown.
- [ ] **Standalone backend module (`backend/src/modules/question-bank/`):**
  - Teacher CRUD + filter/search (by subject, grade, difficulty, tags) + "Import / Pick N Random from Bank" endpoint into a quiz.
  - Server-enforced quiz timer validation on submit, deterministic/seeded or per-attempt question & option shuffling, and `maxAttempts` enforcement.
- [ ] **Frontend (`frontend/src/features/question-bank/`):**
  - `/teacher/question-bank` management page (create/edit/delete/filter questions).
  - Quiz Builder integration: "Import from Bank" & "Pick N Random" modal + controls for `timeLimitMinutes`, `shuffleQuestions`, `shuffleOptions`, `maxAttempts`.
  - Student Quiz Runner: live countdown timer (auto-submit on expiry), shuffled order support, and remaining attempts indicator.
- [ ] **Docs & tests:** Update `shared/api.ts`, `frontend/src/lib/api.ts`, `docs/architecture.md`, `docs/security.md`, and add `question-bank.spec.ts` (cross-teacher isolation, timer expiry rejection, maxAttempts enforcement).
- [ ] Run backend & frontend typecheck, tests, and build.

## Comments
