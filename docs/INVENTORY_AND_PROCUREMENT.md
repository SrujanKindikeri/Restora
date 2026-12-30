# Phase 12 — Inventory & Procurement Architecture

## Overview
Phase 12 delivers a multi-tenant, PostgreSQL-backed Inventory & Procurement Management System integrated with Phase 11 (`apps.menu` Ingredients & Recipes), Phase 8 (`apps.pos` Orders), Phase 10 (`apps.kitchen` KDS), Phase 5 (`apps.organizations` & `apps.access_control`), and `apps.events` / `apps.workspace` notifications.

## Core Design Principles
- **Single Ingredient Catalog**: Extends `menu.Ingredient` via `InventoryItemProfile` without duplicating ingredients or units.
- **Immutable Ledger**: Every stock change creates a `StockMovement` row and atomically updates `InventoryBalance` using `select_for_update()` row-level locks. Historical movements cannot be edited; corrections use `reverse_stock_movement()`.
- **Multi-Location Hierarchy**: Stock is isolated per `Organization -> Restaurant -> Branch -> InventoryLocation -> Ingredient` (plus optional `InventoryBatch` for FEFO expiry tracking).
- **Costing & Valuation**: Supports both Weighted Average Cost (`wac`) and `fifo` (`InventoryCostLayer`) with `Decimal` arithmetic and `InventoryValuationSnapshot`.
- **Procurement**: Suppliers, Purchase Orders (`draft -> submitted -> approved -> sent -> partially_received -> fully_received`), and atomic Goods Received Notes (`GoodsReceivedNote`) that only add accepted quantities to stock while recording rejected/damaged counts and supplier price history.
- **POS & KDS Recipe Deduction**: Controlled by `InventorySettings.consumption_trigger` (`kitchen_start` default, `kitchen_ready`, or `order_placed`) with `idempotency_key = "consume:{order_item.id}"` so retries never double-deduct. Order cancellations reverse consumption when `auto_reverse_on_cancel` is enabled; refunds do not auto-restore stock.
- **Alerts & Celery**: Deduplicated `InventoryAlert` + `OperationalNotification` entries for low stock, out of stock, expiring soon, and expired batches, plus hourly expiry checks and daily valuation snapshots in `apps.inventory.tasks`.

## Migrations & Verification
```bash
cd backend
python manage.py migrate
python manage.py test apps.inventory apps.menu apps.kitchen apps.pos
```
