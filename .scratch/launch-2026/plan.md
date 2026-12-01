# Launch plan — production hardening, auth, growth, and usage tracking

Status: planning. Owner: Eyad. Last updated: 2026-11-30.

## Confirmed decisions

1. **Brand and domain.** Spelling **Emtyaz** everywhere (Arabic stays **امتياز**). Production app: `emtyazapp.com`. API: `api.emtyazapp.com`.
2. **Email addresses.** Rename to `@emtyazapp.com` — synthetic `@phone.emtyazapp.com`, support, seed/admin, docs. Mobile bundle IDs (`om.emtiaz.app`) stay unchanged for now.
3. **Email verification: soft.** Send the email, show a banner, offer resend; never block login. Skip synthetic addresses; trust Google-verified emails.
4. **Google Sign-In.** Allowed from the first sign-in, then a mandatory profile-completion form (role, country, phone, grade/subject) before entering the app.
5. **Backups.** Railway cron service → encrypted dump → R2.
6. **Public-page SEO.** Keep the SPA; use the Worker `HTMLRewriter` to inject meta/JSON-LD/crawlable content. No TanStack Start migration now.
7. **SEO language.** Arabic-first canonical pages now; English mirrors for the top pages later.

## Grounded current state

- Web: Cloudflare Workers Static Assets (`wrangler.jsonc`); API on Railway; Postgres on Railway; files on Cloudflare R2.
- Auth: Better Auth, email+password and phone-number. Many accounts use synthetic `<digits>@phone.emtiaz.om` emails.
- Email: only a swap point (`EmailSender`) with mock/webhook senders. No verification, no password reset.
- Observability: pino JSON logs only. No Sentry, no global Postgres error mapping.
- Backups: `scripts/backup.sh` only works against the local Docker stack. Nothing runs in production.
- Analytics: no product events, no usage dashboard. Admin has directories and counts but not activation/activity/retention.
- SEO: static landing has meta tags, but the SPA and `/t/<slug>` pages are client-rendered; domain/canonical values disagree (`emtiaz.om` in content, `api.emtyazapp.com` in the Worker default); `teachers.html` canonical points at `/landing/`.

## Workstream A — Email, verification, password reset (Resend)

- **A1. Resend sender.** Implement `EmailSender` with the Resend SDK; select it in `NotificationsModule` when `RESEND_API_KEY` is set; keep mock fallback; unit test.
- **A2. Better Auth verification (soft).** Add `emailVerification.sendVerificationEmail`, `sendOnSignUp: true`, `sendOnSignIn: false` (avoids email spam on every login; users have the banner resend button); Arabic/English branded template; skip synthetic addresses. Add `baseURL` (currently missing). Do **not** set `requireEmailVerification`.
- **A3. Verification UX.** Web banner + resend action; `/verify-email` route; handle `?error=invalid_token`; keep phone sign-in unaffected.
- **A4. Password reset.** `sendResetPassword` hook; `/forgot-password` and `/reset-password` pages; revoke other sessions.
- **A5. Deliverability.** Verify `emtyazapp.com` in Resend (SPF/DKIM/DMARC records in Cloudflare DNS), test Gmail/Outlook, set reply-to and support address.
- **A6. Later.** Route monthly summaries and notifications through Resend; add notification preferences.

## Workstream B — Google Sign-In

- **B1. Google Cloud setup.** Project, consent screen, OAuth web client. `gcloud` can create the brand and project but **cannot create regular OAuth web clients**; the client is a Console/UI step (or Terraform). Free: OAuth with `openid email profile` has no billing and no verification requirement.
- **B2. Better Auth provider.** Add `socialProviders.google` with `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`; set `baseURL`; redirect URIs for web and mobile.
- **B3. Web UI and profile completion.** "Continue with Google" on login/register. First-time Google users land on a mandatory profile form (role, country, phone, grade/subject) before entering the app; role locks after completion. Link by verified email. Update `docs/security.md`.
- **B4. Mobile.** Native Google sign-in (Expo) with platform client IDs — separate ticket.
- **B5. Tests.** Callback, profile completion, role assignment, account linking, error paths.

## Workstream C — Observability: Sentry + global exception filter

- **C1. Backend Sentry.** `@sentry/nestjs`; `instrument.ts` imported first; `SentryModule.forRoot()`; `SENTRY_DSN`; environment + release; PII scrubbing; ignore expected 4xx.
- **C2. Global exception filter.** One `@Catch()` filter in `main.ts`:
  - Postgres `22P02` invalid input → 400
  - `23505` unique violation → 409
  - `23503` FK violation → 409
  - `23514` check violation → 400
  - Everything else → 500 + Sentry capture
  - Keep Zod validation errors as 400 with the current shape.
  This removes ad-hoc 500s and gives clients a stable error envelope.
- **C3. Frontend Sentry.** `@sentry/react`, Vite plugin for source maps, release = commit SHA, low trace sample, and `replayIntegration` (`replaysOnErrorSampleRate: 0.1`, `maskAllText: true`, `blockAllMedia: true`) intentionally included.
- **C4. Alerts.** Error-rate and p95 alerts; release health; optional Sentry MCP for agent access.
- **C5. Later.** Mobile Sentry.

## Workstream D — Automated backups (Railway → R2)

- **D1. Runner.** Railway cron service (private DB, no public port). It runs a small image with `postgresql-client`, `age`, and `aws-cli`.
- **D2. Dump + encrypt + upload.** `pg_dump --format=custom` → `age` (or gpg) → `aws s3 cp` to R2 under `db/YYYY/MM/`. Retention: 30 daily + 12 monthly.
- **D3. Restore.** `scripts/restore-r2.sh` for R2 artifacts (kept separate from local `scripts/restore.sh`); document a quarterly restore drill in `docs/runbook-backups.md`.
- **D4. Failure alerts.** Sentry cron monitor or healthchecks.io; alert on missed/failed run.
- **D5. Later.** R2 cross-region replication; object-store manifest.

## Workstream E — SEO and AI-agent discoverability

- **E1. Technical fixes.** One canonical domain (`emtyazapp.com`) everywhere; distinct title/description/canonical per page; fix `teachers.html` canonical; OG URLs; `hreflang`; `robots.txt`; sitemap includes landing + legal + public teacher pages.
- **E2. Structured data.** Organization, WebSite + SearchAction, SoftwareApplication with offers, Person/EducationalOrganization on `/t/<slug>`, BreadcrumbList, Article for guides. Use JSON-LD. Do not rely on FAQ rich results (Google removed them in 2026).
- **E3. Server-render public pages.** Worker `HTMLRewriter` injects meta, JSON-LD, and a crawlable summary for `/t/<slug>` and landing pages. Ensure the core content exists in HTML, not only after JS.
- **E4. Content hub.** Arabic-first pages matching real questions, with English mirrors for the top pages:
  - منصة تعليمية للمعلمين في عمان
  - برنامج إدارة الدروس الخصوصية
  - منصة اختبارات إلكترونية
  - متابعة أولياء الأمور للطلاب
  - بديل Google Classroom في عمان
  - منصة حجز الحصص / معلم خصوصي
  Each page: H1 = the question, answer in the first paragraph, comparison table, visible FAQ, internal links.
- **E5. AI-agent readiness.** Allow GPTBot, ClaudeBot, PerplexityBot, Google-Extended in `robots.txt`; add `llms.txt` (Google ignores it, some agents use it); semantic HTML; stable URLs; no content hidden behind interaction.
- **E6. Measurement.** Google Search Console, Bing Webmaster, GA4 or Plausible, Cloudflare Web Analytics, UTM links per channel. Weekly: impressions, queries, CTR, signups by landing page.
- **E7. Keyword/question data.** Search Console (best real data), Google Keyword Planner, Ahrefs/Semrush free tools, AlsoAsked, AnswerThePublic, Google Trends (OM/EG), People Also Ask, competitor sitemaps, teacher Facebook/WhatsApp groups, support questions. Maintain a query → page map and update pages that already get impressions.

## Workstream F — Admin analytics and teacher usage tracking

Goal: see activation, activity, retention, and who to follow up with — inside the
admin dashboard, not in a separate BI tool.

- **F1. Define metrics.** Activation = teacher creates a course + a group + gets a first student within 7 days. DAU/WAU/MAU, time to first student, students per teacher, parent adoption, referral rate, churn (no activity 30 days), onboarding incomplete, at-risk groups.
- **F2. Event model.** Derive core counts from existing tables where possible (users, courses, groups, enrollments, parents). Add an append-only `usage_events` table (`user_id`, `role`, `event`, `entity_id`, `metadata`, `created_at`) for actions and activity. No PII in `metadata`; no message bodies.
- **F3. Admin API.** `GET /api/admin/analytics/overview`, `/funnels`, `/teachers`, `/activity`; date range + filters; admin permission guard; CSV export. Contract changes go through `shared/api.ts` and both clients.
- **F4. Admin dashboard UI.** Overview cards (active teachers/students/parents, new signups, activation rate), activation funnel, activity chart, teacher usage table (last active, students, groups, parents, onboarding state), and an inactive/at-risk follow-up list.
- **F5. Follow-up workflow.** Flags for inactive teachers (7/14/30 days), no students, or onboarding incomplete; simple contacted/notes state or CSV handoff. Do not build a full CRM.
- **F6. Privacy and retention.** Document event fields and retention in `docs/security.md`; exclude PII and message content.
- **F7. Optional.** PostHog/Plausible for web funnels; the in-app dashboard remains the source of truth for teacher usage.

## Execution order

1. Connect services + fix domain/canonical baseline (`emtyazapp.com`, `api.emtyazapp.com`).
2. C1–C2 (Sentry + exception filter) — only needs a DSN.
3. F2–F4 (event model + admin analytics) — instrument before launch so early usage is not lost.
4. A1–A4 (Resend code), then A5 (DNS verification).
5. B1–B3 (Google + profile completion).
6. D1–D3 (backups).
7. E1–E5 (SEO), then E6–E7 (measurement and content iteration).
8. Optional: frontend Sentry, mobile Google, notifications through Resend, F7.

## Connections and secrets needed

- **Domain:** confirmed — `emtyazapp.com`, API `api.emtyazapp.com`.
- **Cloudflare:** `npx wrangler login` (or a scoped API token: Workers Scripts edit, DNS edit, Zone read).
- **Railway:** `railway login` or a project token; confirm the Postgres service.
- **Sentry:** org + project + DSN + auth token for source maps.
- **Resend:** account, API key, `emtyazapp.com` domain to verify.
- **Google:** project ID + OAuth web client (Console step).
- **Analytics:** no extra service for F1–F6; only optional PostHog/Plausible for F7.
- Never paste secrets in chat; put them in `backend/.env` / Railway variables / GitHub secrets.

## Out of scope

- Payment gateways (removed by ADR-0020).
- MFA, email OTP login.
- Full English site translation.
- TanStack Start migration.
- Mobile Sentry and mobile Google in the first pass.
- External BI/analytics platform in the first pass.
