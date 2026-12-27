# Step 2: Request Pipeline & Infrastructure

Source files:
- [`backend/src/main.ts`](../../backend/src/main.ts)
- [`backend/src/app.module.ts`](../../backend/src/app.module.ts)
- [`backend/src/auth/auth.guard.ts`](../../backend/src/auth/auth.guard.ts)
- [`backend/src/modules/redis/cache-keys.ts`](../../backend/src/modules/redis/cache-keys.ts)
- [`backend/src/modules/jobs/jobs.service.ts`](../../backend/src/modules/jobs/jobs.service.ts)

---

## 1. Request Flow Overview

Every HTTP request enters Express first. Auth routes (`/api/auth/*`) stop at Better Auth. All other `/api/*` routes pass through 5 global NestJS guards before they reach a controller.

```mermaid
flowchart TD
    Req["Incoming HTTP Request"] --> Express["Express Middleware (main.ts)"]
    Express --> AuthCheck{"Path starts with /api/auth?"}
    AuthCheck -- "Yes" --> Audit["authAuditMiddleware + loginLockoutMiddleware"]
    Audit --> BetterAuth["Better Auth Handler (toNodeHandler)"]
    AuthCheck -- "No" --> G1["1. AppThrottlerGuard (300 req / 60s)"]
    G1 --> G2["2. AuthGuard (Session + Active + Password Check)"]
    G2 --> G3["3. RolesGuard (@Roles check)"]
    G3 --> G4["4. TeacherEntitlementsGuard (Upgrade Gate)"]
    G4 --> G5["5. AdminPermissionGuard (@AdminPermissions)"]
    G5 --> Ctrl["Controller -> Service -> Drizzle DB"]
    Ctrl -. "On error" .-> Filter["GlobalExceptionFilter"]
```

---

## 2. Express Middleware (`main.ts`)

`createApp()` sets up Express middleware in this order:

1. `trust proxy = 1`: Reads real client IP behind Caddy or Nginx.
2. `compression()`: Compresses HTTP responses.
3. `pinoHttp`: Logs JSON lines with a request ID.
4. `helmet()`: Sets security headers.
5. `enableCors()`: Allows requests from `config.trustedOrigins` with cookies (`credentials: true`).
6. `json({ limit: '2mb' })`: Parses request bodies up to 2 MB.
7. `/api/auth` middlewares:
   - `authAuditMiddleware()`: Logs auth events.
   - `loginLockoutMiddleware()`: Blocks repeated failed logins (uses Redis when available, or memory).
   - `toNodeHandler(auth.handler)`: Hands `/api/auth/*` directly to Better Auth.

```ts
// backend/src/main.ts (lines 44-48)
const redis = app.get(RedisService).getClient();
const lockout = redis ? new RedisLoginLockout(redis) : new LoginLockout();
app.use('/api/auth', authAuditMiddleware());
app.use('/api/auth', loginLockoutMiddleware(lockout));
app.use('/api/auth', toNodeHandler(auth.handler));
```

---

## 3. Global NestJS Guards (`app.module.ts`)

NestJS runs global guards in the exact order they are registered in `AppModule`:

```ts
// backend/src/app.module.ts (lines 61-69)
providers: [
  { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  DatabaseLifecycle,
  { provide: APP_GUARD, useClass: AppThrottlerGuard },
  { provide: APP_GUARD, useClass: AuthGuard },
  { provide: APP_GUARD, useClass: RolesGuard },
  { provide: APP_GUARD, useClass: TeacherEntitlementsGuard },
  { provide: APP_GUARD, useClass: AdminPermissionGuard },
],
```

### Guard 1: `AppThrottlerGuard`
- Limits each IP to **300 requests per 60 seconds** (`ttl: 60_000, limit: 300`).
- Uses `RedisThrottlerStorage` when Redis is configured, or in-memory storage otherwise.

### Guard 2: `AuthGuard`
1. Checks `@Public()`. If the route is public and has no cookie or `Authorization` header, it allows the request immediately.
2. Reads the session via Better Auth (`auth.api.getSession`).
   - On normal `GET` routes, it trusts Better Auth's signed `cookieCache` for speed.
   - On mutations (`POST`, `PATCH`, `PUT`, `DELETE`), `/api/admin/*`, `/api/me*`, or users in `sessionRevocationStore`, it forces a fresh database check (`disableCookieCache: true`).
3. Checks `session.user.isActive`. Suspended users get `403 Account suspended`.
4. Checks `session.user.mustChangePassword`. If true, only `/api/me/change-password`, `GET /api/me`, and `/api/auth/sign-out` are allowed.
5. Attaches `request.user` and `request.session`.

```ts
// backend/src/auth/auth.guard.ts (lines 46-60)
const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase());
const isSensitiveRoute =
  !isPublic &&
  (isMutation ||
    path.startsWith('/api/admin') ||
    path === '/api/me' ||
    path.startsWith('/api/me/'));

let session: AuthSession = await auth.api.getSession({
  headers,
  ...(isSensitiveRoute ? { query: { disableCookieCache: true } } : {}),
});
```

### Guard 3: `RolesGuard`
- Reads `@Roles(...)` from the route or controller.
- Skips `@Public()` routes.
- Checks if `request.user.role` is in the allowed list.

### Guard 4: `TeacherEntitlementsGuard` (Upgrade Gate)
- Runs only for `TEACHER` users on **mutations** (`POST`, `PATCH`, `PUT`, `DELETE`) under `/api/teacher/*` or `/api/storage/*`.
- Allows `GET` requests, `/api/me/*`, `/api/auth/*`, and `/api/teacher/entitlements/*`.
- Calls `entitlementsService.getEntitlements(user.id)`. If `isLockedOut` is true (expired plan and usage above Free limits), it throws HTTP `402 Payment Required` (`UPGRADE_GATE_LOCKED`).

### Guard 5: `AdminPermissionGuard`
- Reads `@AdminPermissions(...)` on admin routes.
- Loads the admin's `admin_roles.permissions` and checks that at least one required permission is granted.

---

## 4. Redis Caching (`RedisModule`)

`RedisModule` is global and **fail-open**. If `REDIS_URL` is not set, `RedisService.getClient()` returns `null` and the app skips Redis without crashing.

Cached keys and TTLs in [`cache-keys.ts`](../../backend/src/modules/redis/cache-keys.ts):

| Key / Prefix | TTL | What it caches |
|---|---|---|
| `cache:notification-settings:global` | 300s | Global platform settings and branding |
| `cache:taxonomy:grades:{OM\|EG\|ALL}` | 300s | Grade list per country |
| `cache:taxonomy:categories` | 300s | Subject categories |
| `cache:taxonomy:semesters` | 300s | Semesters |
| `cache:plans:all` / `cache:plans:public` | 300s | Subscription plans |
| `cache:public:teacher:{slug}` | 120s | Public teacher storefront (`/t/:slug`) |
| `cache:public:sitemap` | 300s | Generated `/sitemap.xml` |

When data changes (for example, a teacher updates their profile or courses), the service calls `invalidatePublicTeacherCaches(redis, slug)` to delete the stale keys.

---

## 5. Background Jobs (`JobsModule`)

`JobsService` wraps **BullMQ** (`emtiaz-jobs` queue, concurrency `5`, `3` retry attempts with exponential backoff).

```ts
// backend/src/modules/jobs/jobs.service.ts (lines 65-87)
async enqueue<TData = any>(name: string, data: TData, opts?: JobsOptions) {
  if (this.queue) {
    const job = await this.queue.add(name, data, { ... });
    return { queued: true, jobId: job.id };
  }
  const handler = this.handlers.get(name);
  await handler(data);
  return { queued: false };
}
```

- **With Redis (`REDIS_URL` set):** Jobs run asynchronously in the BullMQ worker.
- **Without Redis (inline fallback):** `enqueue()` runs the handler immediately in the same request, so local dev and tests work without Redis.
