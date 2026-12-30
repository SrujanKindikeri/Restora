#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/restora}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"

PG_FILE="$BACKUP_DIR/postgres_${STAMP}.sql.gz"
MONGO_DIR="$BACKUP_DIR/mongo_${STAMP}"

pg_dump -h "${POSTGRES_HOST:-postgres}" -U "${POSTGRES_USER:-restora_user}" "${POSTGRES_DB:-restora_db}" | gzip > "$PG_FILE"
sha256sum "$PG_FILE" > "${PG_FILE}.sha256"

mongodump --uri="${MONGO_URI:-mongodb://mongodb:27017/}" --db="${MONGO_DB_NAME:-restora_analytics}" --out="$MONGO_DIR"
tar -czf "${MONGO_DIR}.tar.gz" -C "$BACKUP_DIR" "mongo_${STAMP}"
rm -rf "$MONGO_DIR"
sha256sum "${MONGO_DIR}.tar.gz" > "${MONGO_DIR}.tar.gz.sha256"

# Retain 30 days of backups
find "$BACKUP_DIR" -type f -mtime +30 -delete
echo "Backup completed: $PG_FILE and ${MONGO_DIR}.tar.gz"
