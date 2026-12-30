#!/usr/bin/env bash
set -euo pipefail

# Fetch production secrets from Azure Key Vault using VM Managed Identity
# and write .env from the unified .env.example without printing secret values.

VAULT_NAME="${AZURE_KEY_VAULT_NAME:?Set AZURE_KEY_VAULT_NAME}"
ENV_OUT="${1:-/opt/restora/.env}"
TEMPLATE="${2:-/opt/restora/.env.example}"

az login --identity --allow-no-subscriptions >/dev/null

set_env_var() {
  local key="$1"
  local val="$2"
  python3 - "$ENV_OUT" "$key" "$val" <<'PY'
import sys
path, key, val = sys.argv[1], sys.argv[2], sys.argv[3]
with open(path, "r", encoding="utf-8") as f:
    lines = f.read().splitlines()
updated = False
out = []
for line in lines:
    if line.startswith(f"{key}="):
        out.append(f"{key}={val}")
        updated = True
    else:
        out.append(line)
if not updated:
    out.append(f"{key}={val}")
with open(path, "w", encoding="utf-8") as f:
    f.write("\n".join(out) + "\n")
PY
}

umask 077
cp "${TEMPLATE}" "${ENV_OUT}"
set_env_var "DJANGO_DEBUG" "False"
set_env_var "POSTGRES_SSLMODE" "require"
set_env_var "DJANGO_SECRET_KEY" "$(az keyvault secret show --vault-name "${VAULT_NAME}" --name "DJANGO-SECRET-KEY" --query value -o tsv)"
set_env_var "POSTGRES_PASSWORD" "$(az keyvault secret show --vault-name "${VAULT_NAME}" --name "POSTGRES-PASSWORD" --query value -o tsv)"
set_env_var "MONGODB_URI" "$(az keyvault secret show --vault-name "${VAULT_NAME}" --name "MONGODB-URI" --query value -o tsv)"
set_env_var "REDIS_URL" "$(az keyvault secret show --vault-name "${VAULT_NAME}" --name "REDIS-URL" --query value -o tsv)"
set_env_var "EMAIL_HOST_PASSWORD" "$(az keyvault secret show --vault-name "${VAULT_NAME}" --name "SMTP-PASSWORD" --query value -o tsv)"
chmod 600 "${ENV_OUT}"

echo "Azure Key Vault secrets written to ${ENV_OUT} (mode 600)."
