# Phase 13 — Customers & CRM Architecture

## Overview
Phase 13 delivers a privacy-conscious Customer Relationship Management (CRM), Loyalty, Coupons/Offers, Feedback/Complaints, and Marketing Campaign platform integrated with Phase 8 (`apps.pos`), Phase 9 (`apps.seating`), Phase 5 (`apps.organizations` & `apps.access_control`), and `apps.events`.

## Core Design Principles
- **Identity Resolution**: `resolve_or_create_customer` normalizes phone numbers and emails and prevents accidental duplicates without auto-merging by name. Authorized staff can merge profiles via `merge_customers`, preserving orders, loyalty points, feedback, and complaints, or anonymize profiles via `anonymize_customer`.
- **Immutable Loyalty Ledger**: Every point earn, redemption, expiry, adjustment, or refund reversal creates a `LoyaltyTransaction` and atomically updates `CustomerLoyaltyAccount` under `select_for_update()`. Duplicate order events are blocked via `idempotency_key = "earn:order:{order.id}"`.
- **Refund & Cancellation Reversals**: `award_loyalty_points_for_order` triggers only when an order reaches `PAID`. Refunds (`process_order_refund`) and cancellations (`transition_order_status(..., CANCELLED)`) reverse points according to `LoyaltyProgram` policy (`reverse_on_refund`, `proportional_refund_reversal`).
- **Coupon & Offer Integration**: `CouponRule` and `CouponRedemption` extend Phase 8 `pos.Coupon` directly inside `pos.services.create_pos_order` rather than duplicating the discount engine.
- **Marketing Consent & Safety**: `CustomerConsent` defaults to `is_granted=False` per channel and purpose, with an immutable `CustomerConsentHistory`. Campaign dispatch enforces consent, `frequency_cap_hours`, and `dedupe_key` deduplication.

## Migrations & Verification
```bash
cd backend
python manage.py migrate
python manage.py test apps.crm apps.inventory apps.menu apps.kitchen
```
