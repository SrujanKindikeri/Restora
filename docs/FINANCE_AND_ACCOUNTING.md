# Phase 15 — Finance & Accounting Architecture

## Overview
Phase 15 provides a PostgreSQL-backed Finance & Accounting module integrated with Phase 8 (`apps.pos` Orders, Payments, Refunds, OrderTaxLine), Phase 12 (`apps.inventory` Suppliers, PurchaseOrders, GRNs, InventoryConsumption, WastageRecord), Phase 13 (`apps.crm` Customers), and Phase 14 (`apps.workforce` PayrollRuns).

## Core Accounting & Integrity
- **Double-Entry Journal**: `create_and_post_journal_entry` enforces `Total Debits == Total Credits` inside `transaction.atomic()`, checks `FinancialPeriod` open/closed status (`assert_period_open`), deduplicates via `idempotency_key`, and records `FinancialAuditLog`. Posted entries cannot be silently edited; corrections use `reverse_journal_entry`.
- **POS Integration**: `record_order_payments` automatically posts idempotent `pos_payment` journal entries and creates `PaymentReconciliation` records. `process_order_refund` posts idempotent `pos_refund` journal entries.
- **P&L & Tax**: `build_profit_and_loss` aggregates net sales, inventory COGS + wastage, approved/paid `Expense` records, and approved/finalized/paid `PayrollRun` totals. `build_tax_report` aggregates historical `pos.OrderTaxLine` snapshots.
- **Cash, AP & AR**: `CashSession` tracks opening balance, `CashMovement` inflows/outflows, expected closing balance, and actual counted variance. `SupplierInvoice` (AP) and `CustomerReceivable` (AR) support partial payments and outstanding balances.

## Migrations & Verification
```bash
cd backend
python manage.py migrate
python manage.py test apps.finance apps.workforce apps.crm apps.inventory apps.menu apps.kitchen
```
