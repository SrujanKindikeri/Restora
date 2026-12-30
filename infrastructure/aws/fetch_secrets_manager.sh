#!/usr/bin/env bash
set -euo pipefail

# Fetch production secrets from AWS Secrets Manager using EC2 IAM Instance Profile
# and write .env from the unified .env.example without printing secret values.

SECRET_ID="${AWS_SECRET_ID:-restora/production}"
AWS_REGION="${AWS_REGION:-us-east-1}"
ENV_OUT="${1:-/opt/restora/.env}"
TEMPLATE="${2:-/opt/restora/.env.example}"

SECRET_JSON="$(aws secretsmanager get-secret-value --region "${AWS_REGION}" --secret-id "${SECRET_ID}" --query SecretString --output text)"

umask 077
cp "${TEMPLATE}" "${ENV_OUT}"
python3 - <<'PY' "${SECRET_JSON}" "${ENV_OUT}"
import json, sys

secrets = json.loads(sys.argv[1])
env_path = sys.argv[2]

with open(env_path, "r", encoding="utf-8") as f:
    lines = f.read().splitlines()

overrides = {
    "DJANGO_DEBUG": "False",
    "POSTGRES_SSLMODE": "require",
}
for key in (
    "DJANGO_SECRET_KEY",
    "DJANGO_ALLOWED_HOSTS",
    "CORS_ALLOWED_ORIGINS",
    "CSRF_TRUSTED_ORIGINS",
    "POSTGRES_HOST",
    "POSTGRES_DB",
    "POSTGRES_USER",
    "POSTGRES_PASSWORD",
    "MONGODB_URI",
    "MONGODB_DB_NAME",
    "REDIS_URL",
    "CELERY_BROKER_URL",
    "CELERY_RESULT_BACKEND",
    "EMAIL_HOST",
    "EMAIL_HOST_USER",
    "EMAIL_HOST_PASSWORD",
    "VITE_API_BASE_URL",
):
    if key in secrets:
        overrides[key] = str(secrets[key])

seen = set()
out = []
for line in lines:
    if "=" in line and not line.lstrip().startswith("#"):
        k = line.split("=", 1)[0].strip()
        if k in overrides:
            out.append(f"{k}={overrides[k]}")
            seen.add(k)
            continue
    out.append(line)

for k, v in overrides.items():
    if k not in seen:
        out.append(f"{k}={v}")

with open(env_path, "w", encoding="utf-8") as f:
    f.write("\n".join(out) + "\n")
PY
chmod 600 "${ENV_OUT}"

echo "AWS Secrets Manager values written to ${ENV_OUT} (mode 600)."
