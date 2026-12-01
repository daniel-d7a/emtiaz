# 04: Frontend admin analytics UI standards and F1/F3 wiring

**What to build:** Bring `frontend/src/pages/admin/Analytics.tsx` into full compliance with `emtiaz-ui` and `DESIGN.md`, and wire up the new F1/F3 metrics and date-range filters from Ticket 02.

**Blocked by:** 02

**Status:** done

## Checklist

- [x] **i18n & date formatting:** Move all hardcoded Arabic/English strings in `frontend/src/pages/admin/Analytics.tsx` into `frontend/src/lib/i18n.tsx`, and replace ISO `.slice(...)` formatting with `formatDateTime`.
- [x] **TanStack Table:** Replace the raw `<table>` in `Analytics.tsx` with `@tanstack/react-table` featuring sticky header, sticky first column, sortable headers with `aria-sort`, and pagination per `emtiaz-ui`.
- [x] **Design tokens & One Warm Accent Rule:** Remove `variant="secondary"` (terracotta) from multiple filter buttons (use neutral/primary pill styling), and replace raw `stone-*`/`emerald-*`/`amber-*` Tailwind palette classes with semantic tokens from `DESIGN.md`.
- [x] **Mutation feedback:** Add `toast.success` / `toast.error` feedback on follow-up status/note mutations in `Analytics.tsx`.
- [x] **F1/F3 UI wiring:** Add date-range (`from`/`to`) controls and display `timeToFirstStudentDays`, `referralRate`, and `atRiskGroups` in the overview/follow-up views.
- [x] Run `cd frontend && npm run typecheck && npm test && npm run build`.
