# 12: Commercial Feature — Verifiable Public Certificates (`/c/:code`) & Dynamic OG Image

**What to build:** Add verifiable course certificates issued/revoked freely by teachers (no hard 100% completion lock), printable student PDFs with QR codes, public `/c/:code` verification, and a `1200×630` dynamic OG image wired through the Cloudflare SEO Worker.

**Blocked by:** 01, 02, 03

**Status:** ready-for-agent

## Checklist

- [ ] **Schema & migration (`backend/src/db/schema.ts`):**
  - `certificates`: `id`, `verificationCode` (unique), `teacherId`, `studentId`, `groupId`, `courseId`, immutable snapshots (`studentName`, `teacherName`, `courseTitle`, `scoreSummary`, `issuedAt` `timestamptz`), `revokedAt` (nullable `timestamptz`), `revokedReason`.
- [ ] **Standalone backend module (`backend/src/modules/certificates/`):**
  - Teacher endpoints: single & bulk issue to any enrolled student (auto-populates snapshots without blocking on 100% completion), list issued certificates, revoke certificate.
  - Student endpoint: list "My Certificates".
  - Public endpoints: `GET /api/public/certificates/:code` (returns valid or revoked status + snapshot) and `GET /api/public/certificates/:code/og.png` (`1200×630` dynamic OG image).
- [ ] **Cloudflare SEO Worker (`frontend/worker.js`, `frontend/worker-seo.js`):**
  - Wire `/c/:code` dynamic SEO title, description, canonical, and `og:image` pointing to `/api/public/certificates/:code/og.png`.
- [ ] **Frontend (`frontend/src/features/certificates/`):**
  - Teacher single/bulk issue & revoke UI in Group view.
  - Student "My Certificates" page + printable PDF template with verification QR code.
  - Public `/c/:code` verification page (Arabic/English RTL, clear valid/revoked badge).
- [ ] **Docs & tests:** Update `shared/api.ts`, `frontend/src/lib/api.ts`, `docs/architecture.md`, `docs/security.md`, and add `certificates.spec.ts` (teacher ownership, non-enrolled denial, revocation state, OG PNG response).
- [ ] Run backend & frontend typecheck, tests, and build.

## Comments
