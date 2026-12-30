from apps.accounts.models import User
from apps.organizations.models import Branch, OrganizationMembership
from .models import BranchAccessAssignment, Permission, Role, RolePermission, UserRoleAssignment

DEFAULT_PLATFORM_PERMISSIONS = [
    "platform.dashboard.view",
    "platform.organizations.view",
    "platform.organizations.manage",
    "platform.restaurants.manage",
    "platform.branches.manage",
    "platform.users.manage",
    "platform.administrators.manage",
    "platform.roles.manage",
    "platform.subscriptions.manage",
    "platform.analytics.view",
    "platform.monitoring.view",
    "platform.audit.view",
    "platform.audit.export",
    "platform.security.view",
    "platform.security.manage",
    "platform.feature_flags.manage",
    "platform.announcements.manage",
    "platform.configuration.manage",
    "platform.maintenance.manage",
    "platform.notifications.manage",
    "platform.settings.manage",
]

DEFAULT_ORG_ADMIN_PERMISSIONS = [
    "organization.dashboard.view",
    "organization.branches.manage",
    "organization.users.manage",
    "organization.settings.manage",
    "branch.orders.view",
    "branch.orders.create",
    "branch.inventory.view",
    "branch.inventory.manage",
    "inventory.view",
    "inventory.manage_ingredients",
    "inventory.manage_locations",
    "inventory.view_movements",
    "inventory.create_adjustment",
    "inventory.approve_adjustment",
    "inventory.manage_suppliers",
    "inventory.create_purchase_order",
    "inventory.approve_purchase_order",
    "inventory.receive_goods",
    "inventory.manage_transfers",
    "inventory.approve_transfers",
    "inventory.record_wastage",
    "inventory.approve_wastage",
    "inventory.view_valuation",
    "inventory.manage_settings",
    "crm.view_customers",
    "crm.create_customer",
    "crm.update_customer",
    "crm.merge_customers",
    "crm.view_customer_history",
    "crm.view_customer_preferences",
    "crm.manage_segments",
    "crm.manage_loyalty",
    "crm.manage_rewards",
    "crm.manage_coupons",
    "crm.manage_offers",
    "crm.view_feedback",
    "crm.manage_feedback",
    "crm.manage_complaints",
    "crm.manage_campaigns",
    "crm.approve_campaigns",
    "crm.view_campaign_analytics",
    "crm.manage_marketing_consent",
    "crm.export_customer_data",
    "workforce.view",
    "employees.view",
    "employees.create",
    "employees.update",
    "employees.deactivate",
    "employees.manage_assignments",
    "attendance.view",
    "attendance.check_in",
    "attendance.check_out",
    "attendance.correct",
    "attendance.approve",
    "shifts.view",
    "shifts.manage",
    "shifts.publish",
    "shifts.approve_swaps",
    "leave.view",
    "leave.request",
    "leave.approve",
    "payroll.view",
    "payroll.manage_structures",
    "payroll.calculate",
    "payroll.approve",
    "payroll.finalize",
    "payroll.view_payslips",
    "performance.view",
    "performance.manage",
    "employee_activity.view",
    "finance.view",
    "finance.view_sales",
    "finance.create_expense",
    "finance.approve_expense",
    "finance.manage_cash",
    "finance.reconcile_payments",
    "finance.view_tax",
    "finance.view_pnl",
    "finance.manage_payables",
    "finance.manage_receivables",
    "finance.manage_journal",
    "finance.close_periods",
    "finance.export",
    "finance.view_audit",
    "branch.reports.view",
]

DEFAULT_BRANCH_USER_PERMISSIONS = [
    "branch.orders.view",
    "branch.orders.create",
    "branch.inventory.view",
    "inventory.view",
    "inventory.view_movements",
    "inventory.create_adjustment",
    "inventory.receive_goods",
    "inventory.record_wastage",
    "crm.view_customers",
    "crm.create_customer",
    "crm.view_customer_history",
    "crm.view_feedback",
    "crm.manage_complaints",
    "workforce.view",
    "attendance.view",
    "attendance.check_in",
    "attendance.check_out",
    "attendance.correct",
    "shifts.view",
    "leave.view",
    "leave.request",
    "payroll.view_payslips",
    "performance.view",
    "finance.view",
    "finance.view_sales",
    "finance.create_expense",
    "finance.manage_cash",
    "branch.reports.view",
]


def resolve_user_access(user: User) -> dict:
    """Resolve platform permissions, organization memberships, and branch access server-side.

    Platform-level permissions are strictly isolated from organization/branch roles.
    """
    platform_permissions: set[str] = set()

    if user.is_platform_super_admin:
        platform_permissions.update(DEFAULT_PLATFORM_PERMISSIONS)
        assignment = getattr(user, "platform_admin_assignment", None)
        if assignment and assignment.is_active:
            perms = RolePermission.objects.filter(role=assignment.role).values_list(
                "permission__code", flat=True
            )
            platform_permissions.update(perms)

    # Organization memberships (supports multi-organization)
    memberships = list(
        OrganizationMembership.objects.filter(user=user).select_related("organization")
    )
    # Include legacy single-org FK if not yet in OrganizationMembership
    if user.organization and not any(m.organization_id == user.organization_id for m in memberships):
        memberships.append(
            OrganizationMembership(
                user=user,
                organization=user.organization,
                status=OrganizationMembership.Status.ACTIVE,
                is_owner=(user.access_level == User.AccessLevel.ORGANIZATION_ADMIN),
            )
        )

    org_entries = []
    for m in memberships:
        org = m.organization
        if m.status != OrganizationMembership.Status.ACTIVE or org.status == "suspended":
            continue

        org_perms: set[str] = set()
        if user.access_level == User.AccessLevel.ORGANIZATION_ADMIN or m.is_owner:
            org_perms.update(DEFAULT_ORG_ADMIN_PERMISSIONS)

        role_ids = UserRoleAssignment.objects.filter(user=user, organization=org).values_list(
            "role_id", flat=True
        )
        if role_ids:
            assigned_perms = RolePermission.objects.filter(role_id__in=role_ids).values_list(
                "permission__code", flat=True
            )
            org_perms.update(assigned_perms)

        branch_ids = list(
            BranchAccessAssignment.objects.filter(user=user, organization=org).values_list(
                "branch_id", flat=True
            )
        )
        legacy_branch_ids = list(
            user.assigned_branches.filter(organization=org).values_list("id", flat=True)
        )
        all_branch_ids = list({str(bid) for bid in [*branch_ids, *legacy_branch_ids]})
        if not org_perms and all_branch_ids:
            org_perms.update(DEFAULT_BRANCH_USER_PERMISSIONS)

        org_entries.append(
            {
                "id": str(org.id),
                "name": org.name,
                "slug": org.slug,
                "status": org.status,
                "is_owner": m.is_owner,
                "permissions": sorted(org_perms),
                "branch_ids": all_branch_ids,
            }
        )

    return {
        "platform_permissions": sorted(platform_permissions),
        "organizations": org_entries,
    }


def user_has_platform_permission(user: User, code: str) -> bool:
    if not user or not user.is_authenticated or not user.is_platform_super_admin:
        return False
    return code in resolve_user_access(user)["platform_permissions"]


def user_has_org_permission(user: User, organization_id: str, code: str) -> bool:
    if not user or not user.is_authenticated or user.status != User.AccountStatus.ACTIVE:
        return False
    if user.is_platform_super_admin:
        return True
    access = resolve_user_access(user)
    for org in access["organizations"]:
        if org["id"] == str(organization_id) and code in org["permissions"]:
            return True
    return False


def user_has_branch_access(user: User, branch: Branch) -> bool:
    if not user or not user.is_authenticated or user.status != User.AccountStatus.ACTIVE:
        return False
    if user.is_platform_super_admin:
        return True
    access = resolve_user_access(user)
    for org in access["organizations"]:
        if org["id"] == str(branch.organization_id):
            if "organization.branches.manage" in org["permissions"]:
                return True
            if str(branch.id) in org["branch_ids"]:
                return True
    return False
