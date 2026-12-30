# Restora Multi-Tenant Architecture

## 1. Hierarchy
- **Platform Super Admin** (isolated `platform.*` boundary)
- **Organization** (`Organization`, `OrganizationSettings`, `OrganizationSubscription`)
  - **Organization Memberships & Invitations** (`OrganizationMembership`, `OrganizationInvitation`)
  - **Restaurants** (`Restaurant` scoped to `Organization`)
  - **Branches** (`Branch` scoped to `Restaurant` and `Organization`, validated at model level)
  - **Branch Access** (`BranchAccessAssignment`, `UserRoleAssignment`)

## 2. Backend Tenant Isolation
- Every organization endpoint resolves `get_authorized_organization(request.user, org_id)` and `get_authorized_branch_ids(request.user, org)`.
- Suspended or archived organizations are immediately blocked for non-platform users.
- Branch Managers can list and inspect only branches explicitly assigned to them via `BranchAccessAssignment` or `User.assigned_branches`.
- Cross-organization relationships (e.g., `Branch.organization != Branch.restaurant.organization`) are rejected at both model validation (`full_clean`) and API layers.

## 3. Tenant-Scoped Caching & Outbox Events
- Redis cache keys are strictly namespaced (`organization:{org_id}:dashboard`, `branch:{branch_id}:details`) and invalidated on mutations.
- Organization mutations emit `OrganizationActivity`, `AuditLog`, and `OutboxEvent` records inside PostgreSQL transactions.
