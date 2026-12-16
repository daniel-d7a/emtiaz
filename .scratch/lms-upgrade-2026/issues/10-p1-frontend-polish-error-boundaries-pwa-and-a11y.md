# 10: P1 Frontend Polish — Pagination UX, Error Boundaries, PWA & Accessibility

**What to build:** Polish web UX with smoother paginated browsing, localized per-route error boundaries, PWA installability, and accessibility fixes.

**Blocked by:** 03, 09

**Status:** done

## Checklist

- [x] **Smooth filtering/pagination:** Add `placeholderData: keepPreviousData` in `CourseBrowser.tsx` and update any paginated admin/public views affected by Ticket 09.
- [x] **Per-route error boundaries:** Add localized (AR/EN) TanStack Router `errorComponent`s with retry & home navigation.
- [x] **PWA support:** Add `manifest.webmanifest` (icons, RTL/AR metadata, theme colors) and a lightweight Service Worker for shell caching (without breaking Cloudflare Workers SPA routing).
- [x] **Accessibility fixes:**
  - Fix nested `<main>` in `frontend/src/pages/student/Lesson.tsx`.
  - Wire `aria-describedby` on form inputs with validation/helper messages.
  - Ensure Escape-key dismissal works across all popovers/dropdowns.
- [x] Run `cd frontend && npm run typecheck && npm test && npm run build` and confirm green.

## Comments

- Added `placeholderData: keepPreviousData` in `CourseBrowser.tsx` and admin list queries (`Teachers.tsx`, `Students.tsx`, `Parents.tsx`, `Courses.tsx`, `Audit.tsx`).
- Added localized `RouteErrorFallback` component (AR/EN, RTL-first, Sentry capture, safe message handling without leaking stack traces) wired as `defaultErrorComponent` in `router.tsx` and `errorComponent` on `rootRoute`.
- Added `frontend/public/manifest.webmanifest`, linked it in `frontend/index.html`, added `frontend/public/sw.js` (caching static `/assets/*` and manifest/icons while skipping `/api/*`, `/landing/*`, and navigation requests), and registered `/sw.js` in production in `frontend/src/main.tsx`.
- Replaced nested `<main>` in `frontend/src/pages/student/Lesson.tsx` with `<section aria-label={data.title}>`, wired `aria-describedby` + `aria-invalid` + `hint` support in `Input.tsx` and `Select.tsx` (and connected hints in `Children.tsx`, `Profile.tsx`, `TeacherLiveSessionsTab.tsx`), and added shared `useEscapeDismiss` Escape-key dismissal with focus return to `NotificationBell.tsx`, `AppShell.tsx`, and `ActionMenu.tsx`.
- Verified `cd frontend && npm run typecheck && npm test && npm run build`: 21 test files / 89 tests passed, build succeeded.
