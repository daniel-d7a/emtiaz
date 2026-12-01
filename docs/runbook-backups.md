# Automated Backups & Restore Runbook

## Architecture

- **Runner:** Railway cron service built from [ops/backup/Dockerfile](file:///home/eyad/programming/web/emtiaz/ops/backup/Dockerfile), running [backup-r2.sh](file:///home/eyad/programming/web/emtiaz/ops/backup/backup-r2.sh) daily at `02:00 UTC`.
- **Encryption:** `age` public-key encryption before upload. The private identity key is **never** stored on Railway or in R2.
- **Storage:** Cloudflare R2 under `db/YYYY/MM/emtyaz-YYYYMMDDTHHMMSSZ.dump.age` (30-day retention) and `db/monthly/YYYY-MM.dump.age` (12-month retention).
- **Alerts:** Set `BACKUP_HEARTBEAT_URL` (Healthchecks.io or Sentry Cron Monitor) to alert on missed or failed runs.

## Setup

1. Generate an `age` keypair offline:
   ```bash
   age-keygen -o emtyaz-backup.key
   ```
   Store `emtyaz-backup.key` in your password manager. Copy the `age1...` public key.
2. Create a Railway service in the same project pointing to `ops/backup/Dockerfile` with cron schedule `0 2 * * *` and no public domain.
3. Set Railway variables on the backup service:
   - `DATABASE_URL` (private Railway Postgres reference `${{Postgres.DATABASE_URL}}`)
   - `BACKUP_AGE_PUBLIC_KEY` (`age1...`)
   - `R2_ENDPOINT`, `R2_BUCKET_NAME`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`
   - `BACKUP_HEARTBEAT_URL` (optional)

## Quarterly Restore Drill

1. Spin up a temporary Postgres database (e.g., local Docker or a staging Railway DB).
2. Run:
   ```bash
   DATABASE_URL="postgres://..." \
   BACKUP_AGE_IDENTITY_FILE="/path/to/emtyaz-backup.key" \
   R2_ENDPOINT="https://<account>.r2.cloudflarestorage.com" \
   R2_BUCKET_NAME="<bucket>" \
   scripts/restore-r2.sh --yes db/YYYY/MM/emtyaz-....dump.age
   ```
3. Verify row counts (`users`, `courses`, `groups`, `usage_events`) and confirm the app boots against the restored DB.
