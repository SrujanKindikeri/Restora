# Restora Restaurant Dashboard & Workspace

## 1. Unified Workspace (`/workspace`)
- Single role-aware shell ([WorkspaceShellLayout](file:///e:/Documents/Restora-Main/frontend/src/layouts/WorkspaceLayout.tsx)) for Organization Owners, Organization Administrators, Restaurant Managers, Branch Managers, and Restaurant Employees.
- Unfinished future modules (POS, Tables, Kitchen Display, Menu, Inventory, Customers, Reservations, Finance, Reports) are explicitly marked as **Soon** and disabled rather than faking functionality.

## 2. Context Selectors & Tenant Isolation
- Header provides **Organization**, **Restaurant**, and **Branch** selectors populated from `/api/v1/workspace/context/`.
- Switching organizations invalidates React Query caches (`queryClient.clear()`), and every backend endpoint (`/api/v1/workspace/*`) independently validates organization membership and branch assignments.

## 3. Real Aggregations & Caching
- KPI cards and sales/revenue charts aggregate real PostgreSQL `RestaurantOrder` records (`gross_amount`, `discount_amount`, `tax_amount`, `net_amount`, `average_order_value`, `pending_orders`, `cancelled_orders`) with empty states when no orders exist.
- Overview responses are cached under tenant-scoped Redis keys (`workspace:{org_id}:{rest_id}:{branch_id}:overview:{range}`).
