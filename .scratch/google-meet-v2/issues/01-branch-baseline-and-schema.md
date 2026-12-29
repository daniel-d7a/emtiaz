# 01: Branch Baseline from `agent/lms-overhaul` & Append-Only Schema Migration

**What to build:** Establish `agent/lms-overhaul` as the base for this branch and add the append-only Drizzle schema migration, shared TypeScript contracts, Zod schemas, env configuration, and ADR-0025 covering all Google Meet v2 data structures.

**Blocked by:** none

**Status:** done

## Checklist

- [ ] **Git baseline:** Rebase or reset `daniel-d7a/google-meet-update` onto `agent/lms-overhaul` (preserving `.scratch/google-meet-v2/`). Confirm existing `LiveSessionsModule` v1, BullMQ `JobsService`, and `plans` tables are present.
- [ ] **Schema (`backend/src/db/schema.ts`):** Add append-only schema additions (all new columns nullable or with safe defaults):
  - `platform_google_connections`:
    - `id` (`text` primary key, default `'global'`)
    - `email` (`text`, not null)
    - `encryptedRefreshToken` (`text`, not null)
    - `encryptedAccessToken` (`text`, nullable)
    - `accessTokenExpiresAt` (`timestamptz`, nullable)
    - `scopes` (`text[]` or `jsonb` `string[]`, not null)
    - `accountTier` (`'WORKSPACE' | 'PERSONAL' | 'UNKNOWN'`, default `'UNKNOWN'`)
    - `meetApiSupported` (`boolean`, nullable — result of last capability probe)
    - `status` (`'CONNECTED' | 'NEEDS_RECONNECT' | 'DISCONNECTED'`, default `'CONNECTED'`)
    - `lastError` (`text`, nullable)
    - `connectedByAdminId` (`text`, FK -> `users.id` `onDelete: 'set null'`)
    - `connectedAt`, `updatedAt` (`timestamptz`)
  - `users`:
    - `googleCalendarEmail` (`text`, nullable) — optional teacher override for Calendar invites
  - `lessons`:
    - `groupId` (`uuid`, nullable, FK -> `groups.id` `onDelete: 'cascade'`) + index `lesson_group_idx`
    - Keep `moduleId` `NOT NULL`
  - `live_sessions`:
    - `googleEventId` (`text`, nullable)
    - `googleSpaceName` (`text`, nullable) — e.g. `spaces/{spaceId}`
    - `googleMeetCode` (`text`, nullable) — e.g. `abc-defg-hij`
    - `cohostStatus` (`text` `$type<'NOT_APPLICABLE' | 'ASSIGNED' | 'MANUAL_REQUIRED' | 'FAILED'>()`, not null, default `'NOT_APPLICABLE'`)
    - `recordingSyncStatus` (`text` `$type<'NOT_APPLICABLE' | 'PENDING' | 'SYNCED' | 'NOT_FOUND' | 'FAILED'>()`, not null, default `'NOT_APPLICABLE'`)
    - `recordingSyncAttempts` (`integer`, not null, default `0`)
    - `recordingSyncNextAt` (`timestamptz`, nullable)
    - `recordingLastError` (`text`, nullable)
    - `recordingSyncedAt` (`timestamptz`, nullable)
    - Index on `(recordingSyncStatus, recordingSyncNextAt)` for recovery/observability
  - `lesson_attachments`:
    - `provider` (`text` `$type<'R2' | 'GOOGLE_DRIVE' | 'BUNNY_STREAM'>()`, not null, default `'R2'`)
    - `externalId` (`text`, nullable) — e.g. Drive file ID or future Bunny video GUID
    - `liveSessionId` (`uuid`, nullable, FK -> `live_sessions.id` `onDelete: 'set null'`)
    - Index on `liveSessionId` + unique partial index on `(liveSessionId, externalId)` where `externalId IS NOT NULL` (idempotent multi-part recording attach)
  - `plans` and `teacher_subscriptions`:
    - `googleMeetEnabled` (`boolean`, not null, default `false`)
    - `maxMonthlyLiveSessions` (`integer`, nullable — `null` = unlimited)
- [ ] **Migration:** Generate append-only Drizzle migration via `cd backend && npm run db:generate` (never edit prior migrations or squash). Verify `npm run db:migrate` applies cleanly on both fresh DB and existing schema snapshot.
- [ ] **Seed (`backend/src/db/seed-plans.ts`):** Ensure free/default plan keeps `googleMeetEnabled: false`, and paid/Pro plans set `googleMeetEnabled: true` (with a sensible `maxMonthlyLiveSessions`, e.g. `null` for Pro or configured per tier).
- [ ] **Config & env (`backend/src/config/env.ts`, `backend/.env.example`):**
  - Add `GOOGLE_OAUTH_REDIRECT_URI` (optional string; defaults cleanly from `BETTER_AUTH_URL` when unset)
  - Add `GOOGLE_OAUTH_ENCRYPTION_KEY` (optional in dev/test; validated in production when Google OAuth is enabled — 32-byte base64/hex key for AES-256-GCM)
  - Document required Google Cloud APIs (Calendar API, Drive API, Meet REST API) and OAuth scopes in `.env.example` comments.
- [ ] **Shared contracts & validation (`shared/api.ts`, `backend/src/lib/schemas.ts`, `backend/src/lib/serializers.ts`):**
  - Add `LIVE_RECORDING_READY` to `NOTIFICATION_EVENT_TYPES`.
  - Add types for `PlatformGoogleConnectionStatus`, `LiveSessionCohostStatus`, `RecordingSyncStatus`, `AttachmentVideoProvider`, updated `LiveSessionDto`, `CreateLiveSessionDto` (`source` / `createGoogleMeet`, optional `createLessonTitle`), `Plan`, `TeacherEntitlementsResponse`, `Lesson` (`groupId`), and `LessonAttachment` (`provider`, `externalId`, `liveSessionId`).
- [ ] **ADR:** Add `docs/adr/0025-google-meet-v2-automated-lectures.md` documenting: single platform Google host account, graceful personal Pro fallback, teacher-only Calendar invites, Drive `/preview` iframe behind `VideoProvider` (Bunny Stream later), group-scoped extra lessons, and plan gating.
- [ ] **Verify:** Run `cd backend && npm run typecheck && npm test` and confirm green.

## Comments

- Planning completed via grilling session; all decisions recorded in `.scratch/google-meet-v2/spec.md`.
