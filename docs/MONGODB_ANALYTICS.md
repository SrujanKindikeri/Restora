# Phase 18 — MongoDB Analytics & Intelligence Architecture

## Overview
Phase 18 implements derived analytics projections in MongoDB (`sales_analytics`, `platform_events`, `analytics_reconciliation`) backed by PostgreSQL's transactional outbox (`apps.events.OutboxEvent`) and authoritative PostgreSQL reconciliation (`apps.analytics.ReconciliationRecord`).

## Core Principles
- **PostgreSQL Authority**: PostgreSQL remains the authoritative source for all orders, payments, refunds, inventory, and finance records. MongoDB outages gracefully fall back to PostgreSQL (`projection_source: "postgresql_fallback"`).
- **Idempotent Outbox Ingestion**: `apps.events.tasks.publish_pending_outbox_events` upserts events into MongoDB `platform_events` by stable `_id`.
- **Reconciliation & Rebuild**: `run_reconciliation` compares PostgreSQL `Order` counts and `net_sales` against MongoDB `sales_analytics` and records `ReconciliationRecord` (`matched`, `discrepancy`, `mongo_unavailable`). `rebuild_organization_projections` safely rebuilds MongoDB projections from PostgreSQL without altering transactional data.

## Migrations & Verification
```bash
cd backend
python manage.py migrate
python manage.py test apps.analytics apps.notifications apps.finance apps.workforce apps.crm apps.inventory apps.menu apps.kitchen
```
