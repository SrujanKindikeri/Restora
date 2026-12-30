# Phase 19 — Advanced Platform Features Architecture

## Overview
Phase 19 extends Restora with enterprise SaaS capabilities (`apps.enterprise`) built directly on `apps.access_control`, `apps.subscriptions`, `apps.notifications`, `apps.analytics`, and `apps.audit`.

## Key Capabilities
- **Custom Roles**: `create_custom_role` extends `access_control.Role` and `RolePermission`, strictly blocking `platform.*` permissions for organization administrators.
- **Workflows & Scheduled Reports**: `execute_workflows_for_event` enforces `idempotency_key` and `max_executions_per_hour`, routing actions through `apps.notifications`. `run_due_scheduled_reports` runs hourly via Celery Beat.
- **Integrations, API Keys & Webhooks**: Secrets are encrypted with Fernet (`encrypt_secret`) and never returned in API responses; API keys store only `key_prefix` + SHA-256 `key_hash`. Webhooks enforce HTTPS, SSRF private-IP blocking (`validate_webhook_url`), HMAC-SHA256 signing, and timestamp replay protection.
- **Entitlements, Config Hierarchy & Backups**: `evaluate_entitlement` layers `FeatureEntitlement` overrides over `OrganizationSubscription.plan.features`. `resolve_effective_config` resolves `Platform -> Organization -> Restaurant -> Branch`. `BackupRecord` tracks SHA-256 checksums, RPO/RTO, and verification status.

## Migrations & Verification
```bash
cd backend
python manage.py migrate
python manage.py test apps.enterprise apps.analytics apps.notifications apps.finance apps.workforce apps.crm apps.inventory apps.menu apps.kitchen
```
