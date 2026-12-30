# Restora Kitchen Display System (Phase 10)

## 1. Station Routing & Idempotent Ticket Generation
- POS orders (`create_pos_order` / `transition_order_status`) automatically group `OrderItem`s by `MenuItemStationAssignment` (or branch default `KitchenStation`) and generate station-specific `KitchenTicket`s using `idempotency_key=f"kds:{order.id}:{station.id}"`.
- Missing station routing raises a `KitchenOperationalAlert(alert_type="missing_routing")` instead of silently dropping items.
- Cancelling a POS order automatically cancels all non-completed kitchen tickets and items.

## 2. Cooking Timers, Delay Alerts & Coordination
- Server timestamps (`started_at`, `paused_at`, `accumulated_pause_seconds`, `ready_at`) drive elapsed & remaining time calculations.
- `evaluate_delayed_tickets` (exposed via API and Celery `check_delayed_kitchen_tickets`) flags overdue tickets (`is_delayed=True`) and creates deduplicated `KitchenOperationalAlert` records.
- Ticket status derives from item statuses; when all stations for an order are ready, an idempotent `OperationalNotification` is dispatched to front-of-house without prematurely completing the customer's POS `Order`.
