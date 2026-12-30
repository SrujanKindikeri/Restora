#!/usr/bin/env bash
set -euo pipefail

# Fetch production secrets from Azure Key Vault using VM Managed Identity
# and write .env without printing secret values to stdout.

VAULT_NAME="${AZURE_KEY_VAULT_NAME:?Set AZURE_KEY_VAULT_NAME}"
ENV_OUT="${1:-/opt/restora/.env}"
TEMPLATE="${2:-/opt/restora/.env.azure.example}"

az login --identity --allow-no-subscriptions >/dev/null

DJANGO_SECRET_KEY="$(az keyvault secret show --vault-name "${VAULT_NAME}" --name "DJANGO-SECRET-KEY" --query value -o tsv)"
POSTGRES_PASSWORD="$(az keyvault secret show --vault-name "${VAULT_NAME}" --name "POSTGRES-PASSWORD" --query value -o tsv)"
REDIS_KEY="$(az keyvault secret show --vault-name "${VAULT_NAME}" --name "REDIS-KEY" --query value -o tsv)"
SMTP_PASSWORD="$(az keyvault secret show --vault-name "${VAULT_NAME}" --name "SMTP-PASSWORD" --query value -o tsv)"

umask 077
cp "${TEMPLATE}" "${ENV_OUT}"
sed -i "s|<azure-key-vault:DJANGO-SECRET-KEY>|${DJANGO_SECRET_KEY}|g" "${ENV_OUT}"
sed -i "s|<azure-key-vault:POSTGRES-PASSWORD>|${POSTGRES_PASSWORD}|g" "${ENV_OUT}"
sed -i "s|<azure-key-vault:REDIS-KEY>|${REDIS_KEY}|g" "${ENV_OUT}"
sed -i "s|<azure-key-vault:SMTP-PASSWORD>|${SMTP_PASSWORD}|g" "${ENV_OUT}"
chmod 600 "${ENV_OUT}"

echo "Azure Key Vault secrets written to ${ENV_OUT} (mode 600)."
