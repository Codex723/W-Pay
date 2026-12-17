#!/usr/bin/env bash
# Copies an encrypted backup and its checksum to S3-compatible storage in a
# separate account or region, then downloads the copy and verifies it.
#
# Usage:
#   BACKUP_S3_URI=s3://bucket/wpay scripts/backup-offsite.sh <dump.gpg>
#
# Set BACKUP_S3_ENDPOINT for providers other than AWS. Credentials come from the
# standard AWS_* variables and only need to write and read this prefix.
set -euo pipefail

DUMP="${1:?usage: backup-offsite.sh <dump.gpg>}"
: "${BACKUP_S3_URI:?set BACKUP_S3_URI}"

case "$DUMP" in
  *.gpg) ;;
  *)
    echo "error: refusing to upload an unencrypted dump: $DUMP" >&2
    exit 1
    ;;
esac
if [ ! -s "$DUMP" ] || [ ! -s "$DUMP.sha256" ]; then
  echo "error: dump or checksum sidecar is missing or empty: $DUMP" >&2
  exit 1
fi

s3() {
  if [ -n "${BACKUP_S3_ENDPOINT:-}" ]; then
    aws --endpoint-url "$BACKUP_S3_ENDPOINT" s3 "$@"
  else
    aws s3 "$@"
  fi
}

DIR="$(cd "$(dirname "$DUMP")" && pwd)"
NAME="$(basename "$DUMP")"
TARGET="${BACKUP_S3_URI%/}/$(date -u +%Y%m%dT%H%M%SZ)"

( cd "$DIR" && sha256sum -c "$NAME.sha256" )
s3 cp "$DIR/$NAME" "$TARGET/$NAME" --only-show-errors
s3 cp "$DIR/$NAME.sha256" "$TARGET/$NAME.sha256" --only-show-errors

CHECK="$(mktemp -d)"
trap 'rm -rf "$CHECK"' EXIT
s3 cp "$TARGET/$NAME" "$CHECK/$NAME" --only-show-errors
( cd "$CHECK" && sha256sum -c "$DIR/$NAME.sha256" )
echo "off-site copy verified: $NAME"
