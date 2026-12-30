# Restora Platform Super Admin Command Center

## 1. Architecture & Isolation
- **Route:** `/platform-admin/*` (API mounted at `/api/v1/platform/` and `/api/v1/platform-admin/`).
- **Authorization:** Every endpoint enforces `HasPlatformPermission("platform.*")` backed by PostgreSQL (`PlatformAdminAssignment`, `Role`, `Permission`). Organization and branch roles never inherit platform permissions.
- **Last Super Admin Guard:** Suspending the last active `platform_super_admin` is blocked server-side.

## 2. Platform Permission Matrix
- `platform.dashboard.view`: Overview KPIs, growth trends, and support tickets
- `platform.organizations.view` / `platform.organizations.manage`: View, create, edit, activate, suspend, and archive organizations
- `platform.restaurants.manage` / `platform.branches.manage`: Manage and activate/suspend individual restaurants and branches
- `platform.users.manage`: Inspect users, suspend/activate accounts, revoke sessions
- `platform.administrators.manage`: Manage platform administrator assignments
- `platform.roles.manage`: Create/update custom platform roles (system roles protected)
- `platform.subscriptions.manage`: Plans, trials, renewals, cancellations, billing records
- `platform.analytics.view`: Aggregated analytics & MongoDB projections
- `platform.monitoring.view`: Live infrastructure health & outbox job retry
- `platform.security.view` / `platform.security.manage`: Security center, alert review, session revocation, login activity
- `platform.audit.view` / `platform.audit.export`: Immutable audit log viewing & CSV export
- `platform.feature_flags.manage`, `platform.announcements.manage`, `platform.configuration.manage`, `platform.maintenance.manage`, `platform.notifications.manage`

## 3. Maintenance Mode & Audit Logging
- **Maintenance Mode (`MaintenanceModeMiddleware`):** Enforced server-side with `503 Service Unavailable` for tenant/public endpoints while exempting `/api/v1/auth/`, `/api/v1/platform/`, `/api/v1/platform-admin/`, and health checks.
- **Immutable Audit Logs (`AuditLog`):** Read-only API (`ReadOnlyModelViewSet`); `DELETE`/`PATCH` return `405 Method Not Allowed`. Every sensitive operation records actor, action, resource, IP, correlation ID, and severity.
