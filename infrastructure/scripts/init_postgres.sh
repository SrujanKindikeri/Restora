#!/usr/bin/env bash
set -euo pipefail

# Safely initialize or sync Restora PostgreSQL role & database inside Docker Compose
# without deleting existing volumes or data.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
ENV_FILE="${1:-${ROOT_DIR}/.env}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "Environment file not found: ${ENV_FILE}" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

PG_DB="${POSTGRES_DB:-restora_db}"
PG_USER="${POSTGRES_USER:-restora_user}"
PG_PASS="${POSTGRES_PASSWORD:-}"

if [[ -z "${PG_PASS}" || "${PG_PASS}" == *"change-me"* ]]; then
  echo "POSTGRES_PASSWORD in ${ENV_FILE} must be set to a non-placeholder value." >&2
  exit 1
fi

ESCAPED_PASS="${PG_PASS//\'/\'\'}"

docker compose exec -T postgres psql -U postgres -d postgres -v ON_ERROR_STOP=1 <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${PG_USER}') THEN
    CREATE ROLE "${PG_USER}" WITH LOGIN PASSWORD '${ESCAPED_PASS}';
  ELSE
    ALTER ROLE "${PG_USER}" WITH LOGIN PASSWORD '${ESCAPED_PASS}';
  END IF;
END
\$\$;
SQL

DB_EXISTS="$(docker compose exec -T postgres psql -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '${PG_DB}'")"
if [[ "${DB_EXISTS}" != "1" ]]; then
  docker compose exec -T postgres psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${PG_DB}\" OWNER \"${PG_USER}\";"
fi

docker compose exec -T postgres psql -U postgres -d "${PG_DB}" -v ON_ERROR_STOP=1 -c "GRANT ALL PRIVILEGES ON DATABASE \"${PG_DB}\" TO \"${PG_USER}\"; GRANT USAGE, CREATE ON SCHEMA public TO \"${PG_USER}\";"

echo "PostgreSQL role '${PG_USER}' and database '${PG_DB}' verified without data loss."
