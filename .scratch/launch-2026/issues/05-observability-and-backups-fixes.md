# 05: Observability (Sentry) and R2 backup script fixes

**What to build:** Fix Sentry source map generation in Vite, resolve the Sentry Session Replay scope question, fix monthly backup pruning in `backup-r2.sh`, and align restore script naming with `plan.md` and `docs/runbook-backups.md`.

**Blocked by:** None (can start immediately).

**Status:** done

## Checklist

- [x] **C3 Vite source maps:** Add `build: { sourcemap: 'hidden' }` in `frontend/vite.config.ts` so `sentryVitePlugin` actually has `.map` files to upload (without exposing public `sourceMappingURL` comments).
- [x] **C3 Sentry Replay:** Keep `replayIntegration` (`replaysOnErrorSampleRate: 0.1`, `maskAllText: true`, `blockAllMedia: true`) in `frontend/src/instrument.ts` and note it in `.scratch/launch-2026/plan.md`.
- [x] **D2 monthly retention pruning:** Update `ops/backup/backup-r2.sh` so `db/monthly/YYYY-MM.dump.age` archives older than 12 months are actually pruned (currently only daily `db/YYYY/MM/emtyaz-...` keys are matched).
- [x] **D3 restore script alignment:** Keep `scripts/restore-r2.sh` separate from local `scripts/restore.sh` and update `.scratch/launch-2026/plan.md` to reference `scripts/restore-r2.sh`.
- [x] Verify `bash -n ops/backup/backup-r2.sh scripts/restore*.sh` and `cd frontend && npm run build`.
