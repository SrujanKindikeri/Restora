#!/usr/bin/env bash
set -euo pipefail

PG_BACKUP="${1:?Usage: restore_verify.sh <postgres_backup.sql.gz>}"
sha256sum -c "${PG_BACKUP}.sha256"

TEST_DB="restora_restore_verify_$(date +%s)"
psql -h "${POSTGRES_HOST:-postgres}" -U "${POSTGRES_USER:-restora_user}" -d postgres -c "CREATE DATABASE ${TEST_DB};"
gunzip -c "$PG_BACKUP" | psql -h "${POSTGRES_HOST:-postgres}" -U "${POSTGRES_USER:-restora_user}" -d "$TEST_DB" > /dev/null
psql -h "${POSTGRES_HOST:-postgres}" -U "${POSTGRES_USER:-restora_user}" -d "$TEST_DB" -c "SELECT COUNT(*) FROM organizations_organization;"
psql -h "${POSTGRES_HOST:-postgres}" -U "${POSTGRES_USER:-restora_user}" -d postgres -c "DROP DATABASE ${TEST_DB};"
echo "Isolated restore verification succeeded for $PG_BACKUP"
