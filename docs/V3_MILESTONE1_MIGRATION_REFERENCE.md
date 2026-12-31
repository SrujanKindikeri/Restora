# Restora V3 — Milestone 1 Migration Reference

## Scope
Milestone 1 implements the Node.js + Express + TypeScript + MongoDB Atlas (`restora_db`) backend alongside the existing Django backend (without modifying or deleting Django or PostgreSQL).

## Django-to-Node.js / MongoDB Mapping

| Django App / Feature | Node.js Module (`backend-node/src/modules/`) | MongoDB Collection(s) | Key Invariants Preserved |
|---|---|---|---|
| `apps.accounts` (`User`, `UserSession`, `PasswordResetToken`, `LoginAttempt`, `SecurityEvent`) | `auth/` | `users`, `refresh_sessions`, `password_reset_tokens`, `login_attempts`, `security_events` | Argon2id password hashing; email lowercased unique index; SHA-256 hashed refresh tokens with `family_id` rotation & reuse revocation; `HttpOnly` refresh cookie + in-memory `access` JWT |
| `apps.organizations` (`Organization`, `OrganizationMembership`, `Restaurant`, `Branch`) | `organizations/` | `organizations`, `organization_memberships`, `restaurants`, `branches` | Unique `slug` & `organization_code`; server-side tenant isolation (`orgId` verified against membership or Platform Super Admin); idempotent onboarding |
| `apps.access_control` (`Permission`, `Role`, `UserRoleAssignment`, `BranchAccessAssignment`) | `access-control/` | `roles`, `user_role_assignments`, `branch_access_assignments` | `resolveUserAccess()` computes `platform_permissions` and per-org `permissions` + `branch_ids`; platform permissions strictly isolated from org roles |
| `apps.audit` (`AuditLog`) | `audit/` | `audit_logs` | Immutable audit trail for auth, role changes, org lifecycle, and platform admin actions |
| `apps.platform_admin` (`PlatformAdminAssignment`, `FeatureFlag`, `PlatformAnnouncement`, `SupportTicket`, `SystemSetting`) | `platform-admin/` | `platform_admin_assignments`, `feature_flags`, `platform_announcements`, `support_tickets`, `system_settings` | Strict `requirePlatformSuperAdmin` + `platform.*` permission checks; HTTP 403 for org/branch users; overview KPIs, org/user lifecycle, roles/permissions, audit logs |

## Frontend Contract Compatibility
- `VITE_API_BASE_URL` (default `/api/v1`, proxied by Vite `server.proxy["/api"]` to `http://localhost:8000`)
- Auth response formats match `frontend/src/types/api.ts` (`LoginResponse`, `AuthUser`, `PaginatedResponse<T>`, `{ detail: string }` errors).
