#!/usr/bin/env bash
set -euo pipefail

# Fetch production secrets from AWS Secrets Manager using EC2 IAM Instance Profile
# and write .env without printing secret values to stdout.

SECRET_ID="${AWS_SECRET_ID:-restora/production}"
AWS_REGION="${AWS_REGION:-us-east-1}"
ENV_OUT="${1:-/opt/restora/.env}"
TEMPLATE="${2:-/opt/restora/.env.aws.example}"

SECRET_JSON="$(aws secretsmanager get-secret-value --region "${AWS_REGION}" --secret-id "${SECRET_ID}" --query SecretString --output text)"

umask 077
python3 - <<'PY' "${SECRET_JSON}" "${TEMPLATE}" "${ENV_OUT}"
import json, sys
secrets = json.loads(sys.argv[1])
with open(sys.argv[2], "r", encoding="utf-8") as f:
    content = f.read()
replacements = {
    "<aws-secrets-manager:DJANGO_SECRET_KEY>": secrets["DJANGO_SECRET_KEY"],
    "<aws-secrets-manager:POSTGRES_PASSWORD>": secrets["POSTGRES_PASSWORD"],
    "<aws-secrets-manager:REDIS_AUTH_TOKEN>": secrets["REDIS_AUTH_TOKEN"],
    "<aws-secrets-manager:SES_SMTP_USER>": secrets["SES_SMTP_USER"],
    "<aws-secrets-manager:SES_SMTP_PASSWORD>": secrets["SES_SMTP_PASSWORD"],
}
for k, v in replacements.items():
    content = content.replace(k, v)
with open(sys.argv[3], "w", encoding="utf-8") as f:
    f.write(content)
PY
chmod 600 "${ENV_OUT}"

echo "AWS Secrets Manager values written to ${ENV_OUT} (mode 600)."
