# Restora POS & Order Management (Phase 8)

## 1. Architecture & Financial Integrity
- **PostgreSQL Authoritative Store (`apps.pos`):** `MenuCategory`, `MenuItem`, `MenuItemVariant`, `CustomizationGroup`, `CustomizationOption`, `MenuItemAddon`, `TaxProfile`, `TaxComponent`, `Discount`, `Coupon`, `Order`, `OrderItem`, `OrderTaxLine`, `OrderDiscount`, `OrderStatusHistory`, `Payment`, `Refund`, and `Receipt`.
- **Immutable Order Snapshots:** `OrderItem`, `OrderItemCustomization`, `OrderItemAddon`, and `Receipt.snapshot` freeze product names, variants, and prices at order creation.
- **Decimal Arithmetic:** All monetary calculations use `Decimal` with `ROUND_HALF_UP` quantization (`0.01`). Frontend totals are never trusted.
- **Concurrency & Idempotency:** Order creation and payment collection support `idempotency_key` and row-level locking (`select_for_update()`).

## 2. Tax Engine & Discounts
- Supports item-level `TaxProfile` or branch/organization defaults, tax-inclusive & tax-exclusive modes, and multi-component taxes (e.g., Indian GST `CGST` + `SGST` + `IGST`).
- Supports percentage/fixed discounts, coupon codes with usage limits, minimum order thresholds, and max discount caps.

## 3. Payments, Refunds & Outbox Events
- Single and split payments (`cash`, `upi`, `card`, `bank_transfer`) with cash change calculation and overpayment protection.
- Full and partial refunds preserve original `Payment` records, enforce `amount <= paid_amount - refunded_amount`, and require refund approval permissions.
- Order creation, status transitions, payments, and refunds emit `OutboxEvent` records for asynchronous MongoDB/Celery processing and invalidate Phase 7 workspace caches.
