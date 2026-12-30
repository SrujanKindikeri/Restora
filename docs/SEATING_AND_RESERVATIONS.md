# Restora Table & Reservation Management (Phase 9)

## 1. Models (`apps.seating`)
- `DiningArea`, `FloorPlan`, `RestaurantTable` (coordinates `pos_x`, `pos_y`, `width`, `height`, `rotation`, `shape`, `status`), `TableCombination` (non-destructive merge/split), `Reservation`, `ReservationTableAssignment`, `DiningSession`, `DiningSessionTableAssignment`, `TableStatusHistory`, `TableTransferHistory`, and `ReservationNotificationLog`.
- `pos.Order.dining_session` links POS orders directly to active dining sessions.

## 2. Concurrency & Business Rules
- All seating, transfer, merge, and reservation operations use `transaction.atomic()` with `select_for_update()`.
- Overlapping reservations for the same table and time window are rejected.
- Closing a dining session moves assigned tables into `cleaning` status before becoming `available` again.
- Reservation notifications reuse `workspace.OperationalNotification` with idempotency keys in `ReservationNotificationLog`.
