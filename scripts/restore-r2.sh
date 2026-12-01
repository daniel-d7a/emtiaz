#!/usr/bin/env bash
# Decrypt and restore an R2 backup produced by ops/backup/backup-r2.sh.
# Usage:
#   DATABASE_URL=postgres://... BACKUP_AGE_IDENTITY_FILE=~/.age/key.txt \
#     scripts/restore-r2.sh --yes db/2026/11/emtyaz-20261130T000000Z.dump.age
set -euo pipefail

if [ "${1:-}" != "--yes" ]; then
  echo "This overwrites the target database. Re-run with --yes <r2-key-or-local-file>." >&2
  exit 1
fi
shift
TARGET="${1:?Provide an R2 object key or local .dump.age file}"

: "${DATABASE_URL:?DATABASE_URL is required}"
: "${BACKUP_AGE_IDENTITY_FILE:?BACKUP_AGE_IDENTITY_FILE is required}"

TMP_AGE="/tmp/emtyaz-restore-$$.dump.age"
TMP_DUMP="/tmp/emtyaz-restore-$$.dump"
trap 'rm -f "$TMP_AGE" "$TMP_DUMP"' EXIT

if [ -f "$TARGET" ]; then
  cp "$TARGET" "$TMP_AGE"
else
  : "${R2_ENDPOINT:?R2_ENDPOINT is required for R2 keys}"
  : "${R2_BUCKET_NAME:?R2_BUCKET_NAME is required for R2 keys}"
  aws s3 cp "s3://${R2_BUCKET_NAME}/${TARGET}" "$TMP_AGE" --endpoint-url "$R2_ENDPOINT"
fi

age -d -i "$BACKUP_AGE_IDENTITY_FILE" -o "$TMP_DUMP" "$TMP_AGE"
pg_restore --clean --if-exists --no-owner --no-acl --dbname="$DATABASE_URL" "$TMP_DUMP"

echo "Restore complete."
