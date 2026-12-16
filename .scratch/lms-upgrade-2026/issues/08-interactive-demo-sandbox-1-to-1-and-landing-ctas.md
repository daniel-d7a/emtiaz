# 08: Interactive Demo Sandbox (`/demo/*` + `/t/demo-teacher`) — 1:1 Client Sandbox & Landing CTAs

**What to build:** Build a 100% client-side `sessionStorage` demo sandbox matching the real Teacher, Student, Parent, and `/t/demo-teacher` app 1:1 wherever possible, with unsupported actions cleanly blocked with a simple localized notice (`غير متاح في الوضع التجريبي` / `Not available in demo`).

**Blocked by:** 03, 05

**Status:** done

## Checklist

- [x] **Demo data & state (`frontend/src/demo/seed.ts`, `frontend/src/demo/store.ts`):**
  - Neutral Arabic persona: `أ. أحمد الشريف — الفيزياء`.
  - Shared cross-role `sessionStorage` state (`emtyaz:demo:state:v1`): 2 groups (`المجموعة الصباحية`, `المجموعة المسائية`), 1 course (2 units, 4 lessons — 3 unlocked, 1 locked for drip demo), 8 realistic students, 1 completed auto-graded exam + 1 open live MCQ exam (5 questions), homework items, gradebook, attendance, upcoming live session card, and linked parent (`ولي أمر: والد الطالب يوسف`).
  - `enterDemo(role)`, `switchDemoRole(role)`, `exitDemo()`, `resetDemo()`, `isDemoMode()`.
- [x] **1:1 API interceptor (`frontend/src/demo/mockApi.ts`, `frontend/src/lib/api.ts`):**
  - Intercept `api()` and `authApi.session()` when `isDemoMode()` is active.
  - Full 1:1 interactive behavior across Teacher, Student, Parent, and `/t/demo-teacher` (drip lesson unlock, live MCQ auto-grading, creating groups/lessons/quizzes/live sessions, attendance & gradebook updates, parent live visibility).
  - For actions that cannot run client-side (password change, billing/codes, real R2 uploads, external OAuth), return a typed demo-blocked response and show a simple localized notice (`غير متاح في الوضع التجريبي` / `Not available in demo`) without breaking the UI.
- [x] **Demo UX & routes (`frontend/src/demo/DemoBanner.tsx`, `__root.tsx`, `router.tsx`):**
  - Persistent top banner: `وضع تجريبي — لا يتم حفظ أي بيانات`, role switcher pills (`معلم` | `طالب` | `ولي أمر` | `صفحة المعلم العامة`), `إعادة ضبط` (Reset), and `ابدأ مجاناً` (`/register/teacher`).
  - Routes `/demo` (→ `/demo/teacher`), `/demo/teacher`, `/demo/student`, `/demo/parent`.
- [x] **Landing CTAs (explicit allowed exception):** Add `"جرّب المنصة مجاناً (عرض تجريبي)"` linking to `/demo/teacher` in `landing/index.html` and `landing/teachers.html`.
- [x] Run `cd frontend && npm run typecheck && npm test && npm run build` and verify full cross-role walkthrough + Reset.

## Comments
