# 03: P0 Frontend & SEO — Code Splitting, Query Caching, Font Picker Fix & `llms.txt`

**What to build:** Split the 1.3 MB frontend bundle, fix unnecessary refetching/polling and the teacher font-picker bug, and add the 4 Egypt SEO guides to `llms.txt`.

**Blocked by:** None (can start immediately).

**Status:** done

## Checklist

- [x] **Route-based code splitting:** Convert routes in `frontend/src/router.tsx` to `lazyRouteComponent` and configure `manualChunks` in `frontend/vite.config.ts` to break up the single JS bundle.
- [x] **Query caching & notification polling:**
  - Set default `staleTime: 30_000` in `frontend/src/lib/queryClient.ts`.
  - Stop `NotificationBell.tsx` from polling the full 30-item inbox while the popover is closed (poll unread count only when closed).
- [x] **Teacher font-picker bug:** Fix `frontend/src/lib/theme.ts` where `"Parastoo"` is hardcoded first in `cairo`/`readex`/`tajawal` font stacks, and remove the duplicate 6-font `@import` in `frontend/src/index.css`.
- [x] **SEO `llms.txt`:** Add the 4 new Egypt guide URLs (`/guides/egypt-teachers-platform`, `/guides/thanaweya-amma-platform`, `/guides/tutoring-center-management-egypt`, `/guides/google-classroom-alternative-egypt`) to `frontend/public/llms.txt`.
- [x] Run `cd frontend && npm run typecheck && npm test && npm run build` and confirm chunk sizes and green build.

## Comments

- Moved route query factories to `frontend/src/lib/queries.ts` and `homeForRole` to `frontend/src/lib/session.ts` so `router.tsx` doesn't statically import page modules.
- Moved all 6 Google Fonts (`Cairo`, `DM Sans`, `Inter`, `Parastoo`, `Readex Pro`, `Tajawal`) into the single `<link>` in `frontend/index.html` and removed the render-blocking `@import` in `frontend/src/index.css`.
- Main JS bundle reduced from `1,331.27 kB` (gzip `370.09 kB`) to `46.42 kB` (gzip `13.46 kB`) entry + split vendor/route chunks (largest vendor chunk `vendor-sentry` at `295.99 kB` / gzip `97.69 kB`).
- Verified `npm run typecheck`, `npm test` (16 files, 66 tests passed), and `npm run build` all pass with zero chunk-size warnings.
