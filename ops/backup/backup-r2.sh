#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
: "${BACKUP_AGE_PUBLIC_KEY:?BACKUP_AGE_PUBLIC_KEY is required}"
: "${R2_ENDPOINT:?R2_ENDPOINT is required}"
: "${R2_BUCKET_NAME:?R2_BUCKET_NAME is required}"
: "${AWS_ACCESS_KEY_ID:?AWS_ACCESS_KEY_ID is required}"
: "${AWS_SECRET_ACCESS_KEY:?AWS_SECRET_ACCESS_KEY is required}"

HEARTBEAT="${BACKUP_HEARTBEAT_URL:-}"
if [ -n "$HEARTBEAT" ]; then
  curl -fsS -m 10 "${HEARTBEAT}/start" >/dev/null 2>&1 || true
fi

cleanup() {
  rm -f /tmp/emtyaz.dump /tmp/emtyaz.dump.age
}
trap cleanup EXIT

on_error() {
  if [ -n "$HEARTBEAT" ]; then
    curl -fsS -m 10 "${HEARTBEAT}/fail" >/dev/null 2>&1 || true
  fi
}
trap on_error ERR

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
YEAR="$(date -u +%Y)"
MONTH="$(date -u +%m)"
DAY="$(date -u +%d)"

KEY_DAILY="db/${YEAR}/${MONTH}/emtyaz-${STAMP}.dump.age"

echo "==> Dumping Postgres"
pg_dump --format=custom --no-owner --no-acl "$DATABASE_URL" > /tmp/emtyaz.dump

echo "==> Encrypting with age"
age -r "$BACKUP_AGE_PUBLIC_KEY" -o /tmp/emtyaz.dump.age /tmp/emtyaz.dump
rm -f /tmp/emtyaz.dump

echo "==> Uploading to R2: s3://${R2_BUCKET_NAME}/${KEY_DAILY}"
aws s3 cp /tmp/emtyaz.dump.age "s3://${R2_BUCKET_NAME}/${KEY_DAILY}" --endpoint-url "$R2_ENDPOINT"

if [ "$DAY" = "01" ]; then
  KEY_MONTHLY="db/monthly/${YEAR}-${MONTH}.dump.age"
  echo "==> Copying monthly snapshot: s3://${R2_BUCKET_NAME}/${KEY_MONTHLY}"
  aws s3 cp "s3://${R2_BUCKET_NAME}/${KEY_DAILY}" "s3://${R2_BUCKET_NAME}/${KEY_MONTHLY}" --endpoint-url "$R2_ENDPOINT"
fi

# Retention: prune daily backups > 30 days and monthly backups > 12 months
CUTOFF_DAILY="$(date -u -d '@'"$(($(date -u +%s) - 30 * 86400))" +%Y%m%d)"
CUTOFF_MONTHLY="$(printf '%04d%s' "$((10#$YEAR - 1))" "$MONTH")"

ALL_KEYS="$(aws s3 ls "s3://${R2_BUCKET_NAME}/db/" --recursive --endpoint-url "$R2_ENDPOINT" | awk '{print $4}')"

while IFS= read -r key; do
  [ -z "$key" ] && continue
  case "$key" in
    db/[0-9][0-9][0-9][0-9]/[0-9][0-9]/emtyaz-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T*)
      fdate="$(echo "$key" | sed -n 's/.*emtyaz-\([0-9]\{8\}\)T.*/\1/p')"
      if [ -n "$fdate" ] && [ "$fdate" -lt "$CUTOFF_DAILY" ]; then
        aws s3 rm "s3://${R2_BUCKET_NAME}/${key}" --endpoint-url "$R2_ENDPOINT"
      fi
      ;;
    db/monthly/[0-9][0-9][0-9][0-9]-[0-9][0-9].dump.age)
      fmonth="$(echo "$key" | sed -n 's|^db/monthly/\([0-9]\{4\}\)-\([0-9]\{2\}\)\.dump\.age$|\1\2|p')"
      if [ -n "$fmonth" ] && [ "$fmonth" -lt "$CUTOFF_MONTHLY" ]; then
        aws s3 rm "s3://${R2_BUCKET_NAME}/${key}" --endpoint-url "$R2_ENDPOINT"
      fi
      ;;
  esac
done <<< "$ALL_KEYS"

if [ -n "$HEARTBEAT" ]; then
  curl -fsS -m 10 "$HEARTBEAT" >/dev/null 2>&1 || true
fi

echo "Backup complete: ${KEY_DAILY}"
