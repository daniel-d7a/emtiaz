# 02: Admin Platform Google OAuth2 Connection & Teacher Calendar Email

**What to build:** Allow an Admin to connect, probe, inspect, and disconnect Emtiaz's single platform Google host account via OAuth2 (Calendar + Drive + Meet scopes) with AES-256-GCM encrypted token storage and automatic token refresh, plus allow teachers to set an optional `googleCalendarEmail` override on their profile.

**Blocked by:** 01

**Status:** done

## Checklist

- [x] **Token encryption helper (`backend/src/modules/live-sessions/google-token-crypto.ts`):**
  - AES-256-GCM encrypt/decrypt with random 12-byte IV and auth tag (`v1:<iv>:<tag>:<ciphertext>`).
  - Read key from `GOOGLE_OAUTH_ENCRYPTION_KEY`; throw a clear startup/runtime error if missing in production, and derive a deterministic dev-only key from `BETTER_AUTH_SECRET` when not in production.
  - Unit tests covering round-trip, tampered ciphertext rejection, and missing key handling.
- [x] **OAuth & token manager (`backend/src/modules/live-sessions/google-oauth.service.ts`):**
  - Build Google OAuth2 authorization URL requesting `offline` access, `prompt: 'consent'`, and scopes:
    - `openid email`
    - `https://www.googleapis.com/auth/calendar.events`
    - `https://www.googleapis.com/auth/drive.readonly`
    - `https://www.googleapis.com/auth/drive` (per ADR-0025, needed to update permissions/`copyRequiresWriterPermission` on Meet recordings created independently in `Meet Recordings/`)
    - `https://www.googleapis.com/auth/meetings.space.created`
    - `https://www.googleapis.com/auth/meetings.space.settings`
  - CSRF-safe `state` parameter stored in Redis (short TTL, single-use, bound to initiating `adminId`) with in-memory TTL Map fallback when Redis is unconfigured.
  - Callback handler: verify `state`, exchange code for tokens, fetch account email via userinfo, probe Meet REST API support to detect `WORKSPACE` vs `PERSONAL` (`accountTier` + `meetApiSupported`), encrypt & upsert `platform_google_connections` (`id = 'global'`).
  - `getValidAccessToken()`: returns a non-expired access token, refreshing with the decrypted refresh token as needed; marks `status = 'NEEDS_RECONNECT'` and stores sanitized `lastError` if Google returns `invalid_grant`.
  - `disconnect()`: best-effort Google token revoke + mark row `DISCONNECTED` and clear stored tokens (never breaking existing past sessions/attachments).
  - Never log tokens or expose encrypted/plaintext tokens in any API response.
- [x] **Admin endpoints (`backend/src/modules/live-sessions/admin-google-integration.controller.ts`):**
  - `GET /api/admin/integrations/google` — connection status summary (`connected`, `email`, `accountTier`, `meetApiSupported`, `scopes`, `status`, `lastError`, `connectedAt`, `oauthConfigured`).
  - `POST /api/admin/integrations/google/connect` — returns `{ authUrl }` for Admin to redirect to (protected by `@Roles('ADMIN')` + `@RequirePermission('settings')` + `@AuditAction`).
  - `GET /api/admin/integrations/google/callback` — handles Google redirect (`@Public()` because Google redirects cross-origin, validated strictly via single-use Redis/fallback `state` bound to admin user) and redirects back to `/admin/settings?tab=integrations&google=connected|error`.
  - `POST /api/admin/integrations/google/probe` — re-runs Meet API capability probe (`@AuditAction`).
  - `DELETE /api/admin/integrations/google` — disconnects platform Google account (`@AuditAction`).
- [x] **Admin Settings UI (`frontend/src/pages/admin/Settings.tsx` + new `settings/GoogleMeetTab.tsx`):**
  - Add an Integrations / Google Meet tab showing connection status badge (`Connected`, `Needs Reconnect`, `Disconnected`), connected email, detected account tier (`Workspace` vs `Personal Pro — manual co-host fallback active`), Meet API probe button, Connect / Reconnect button, and Disconnect confirmation dialog.
  - Show a clear warning banner when `oauthConfigured === false` (missing `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`).
- [x] **Teacher Profile `googleCalendarEmail`:**
  - Allow teachers to read/update `googleCalendarEmail` (validated as optional valid email or `null`) in `PATCH /api/me` (`onboarding.service.ts`).
  - Add the input field in `frontend/src/pages/Profile.tsx` (teacher-only section) with helper text explaining it defaults to their Emtiaz email if left blank.
- [x] **Tests:**
  - Unit tests covering crypto round-trip, tampered ciphertext/tag/IV rejection, key resolution, missing prod key, OAuth URL scopes, CSRF state replay protection, Redis + fallback state, encrypt-at-rest, Workspace vs Personal tier probe, token refresh, `invalid_grant` -> `NEEDS_RECONNECT`, re-probe upgrade, and disconnect revoke.
  - Note: Full backend DB integration tests for non-admin endpoint guards / `PATCH /api/me` were not run in this unit-focused pass because Ticket 03/04 are modifying sibling modules concurrently.

## Comments

- **2026-12-29:** Implemented Ticket 02 across backend and frontend:
  - Added `backend/src/modules/live-sessions/google-token-crypto.ts` (+ `.spec.ts`), `google-oauth.service.ts` (+ `.spec.ts`), `admin-google-integration.controller.ts`, and wired/exported `GoogleOAuthService` + controller in `live-sessions.module.ts`.
  - Updated `backend/src/modules/onboarding/onboarding.service.ts` so `PATCH /api/me` persists normalized `googleCalendarEmail` (teacher-only, rejecting non-teachers with `BadRequestException`).
  - Added `googleIntegrationApi` in `frontend/src/lib/api.ts`, Arabic-first + English keys in `frontend/src/lib/i18n.tsx`, new `frontend/src/pages/admin/settings/GoogleMeetTab.tsx`, integrated the `integrations` tab (with `?tab=integrations` & `?google=connected|error` callback toast handling) in `frontend/src/pages/admin/Settings.tsx`, and added teacher-only `googleCalendarEmail` input card in `frontend/src/pages/Profile.tsx`.
  - **Verification:**
    - `cd backend && npx jest google-token-crypto google-oauth`: 2/2 suites passed (18/18 tests).
    - `cd backend && npm run typecheck`: passed with 0 errors.
    - `cd frontend && npx vitest run src/lib/i18n.spec.ts`: 1/1 suite passed (7/7 tests).
    - `cd frontend && npm run typecheck`: 0 errors in Ticket 02 files; 4 unrelated errors in `src/pages/teacher/group/PacingTab.tsx` (Ticket 04, in progress in another agent — left untouched).
