# 09: P1 Backend Scalability — Pagination, Shared RedisModule, BullMQ, Throttling & DB Hygiene

**What to build:** Harden backend scalability with pagination on unbounded list endpoints, a single shared Redis module with atomic rate-limit Lua script, Redis read caching, BullMQ background jobs, HTTP compression, strict public throttling, and `timestamptz` / soft-delete unique index consistency.

**Blocked by:** 01, 02

**Status:** done

## Checklist

- [x] **Pagination:** Add cursor/offset pagination to `PublicController.catalogue`, `AdminAnalyticsService.teachers`, and `AdminService.list*` (update `shared/api.ts` and `frontend/src/lib/api.ts` callers).
- [x] **Shared `RedisModule`:** Consolidate the 3 separate `ioredis` clients into 1 shared Nest `RedisModule` and replace multi-step rate-limit/lockout logic with an atomic Lua script.
- [x] **Redis read caching:** Cache `notification_settings`, taxonomy, `plans`, `/t/:slug`, and `sitemap.xml` with explicit invalidation on admin/teacher mutations.
- [x] **BullMQ job queue:** Offload `MonthlySummaryService`, bulk enrollment, and group/platform announcements to BullMQ workers.
- [x] **Compression & throttling:** Enable HTTP `compression` middleware and add strict `@Throttle()` limits on `check-availability` and `/api/public/courses`.
- [x] **DB hygiene (`backend/src/db/schema.ts` + migration):** Standardize `timestamptz` consistency and convert soft-deleted unique constraints to partial unique indexes (`WHERE deleted_at IS NULL`).
- [x] Run `cd backend && npm run typecheck && npm test` and confirm green.

## Comments

- **Pagination compatibility:** `PublicController.catalogue` (`/api/public/courses`), `AdminAnalyticsService.teachers` (`/api/admin/analytics/teachers`), and all `AdminService.list*` endpoints accept `page` & `limit` (capped at `MAX_PAGE_LIMIT = 100`, default `50`) and return `X-Total-Count`, `X-Page`, and `X-Limit` response headers. `CourseCatalogue` also includes an optional additive `pagination` object in `shared/api.ts`. Admin endpoints preserve their array response bodies so existing `frontend/src/lib/api.ts` callers continue to work without edits until Ticket 10.
- **Verification:** `cd backend && npm run typecheck && npm test` passed (31/31 test suites, 333/333 tests, with `test-db` on `:5434`). Drizzle migration generated at `backend/drizzle/20261216030059_messy_revanche/migration.sql`.
