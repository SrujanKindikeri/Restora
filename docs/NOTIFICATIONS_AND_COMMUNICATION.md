# Phase 17 — Notifications & Communication Architecture

## Overview
Phase 17 provides a centralized, event-driven notification and communication system (`apps.notifications`) integrated with `apps.workspace.OperationalNotification` (in-app), `apps.events.OutboxEvent` (PostgreSQL transactional outbox), Celery retries, and POS/Inventory/Workforce/Platform Admin events.

## Core Design Principles
- **Centralized Dispatch**: `dispatch_notification` creates idempotent `NotificationEvent` + `NotificationDelivery` records, evaluates `NotificationPreference` (enforcing that `security` notifications cannot be disabled), safe-renders `NotificationTemplate` variables with HTML escaping, and routes across `in_app`, `email`, and `sms` adapters.
- **Retry & Dead-Letter Handling**: Transient provider errors (`TransientProviderError`) schedule exponential backoff retries (`retry_scheduled`) up to `max_retries`, after which deliveries transition to `permanently_failed`. Unconfigured SMS providers fail cleanly with `permanently_failed` rather than faking delivery.
- **Platform vs. Organization Announcements**: Only Platform Super Admins can publish `scope="platform"` announcements or configure platform-wide notification providers.

## Migrations & Verification
```bash
cd backend
python manage.py migrate
python manage.py test apps.notifications apps.finance apps.workforce apps.crm apps.inventory apps.menu apps.kitchen
```
