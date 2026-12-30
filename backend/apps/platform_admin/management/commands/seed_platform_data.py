import os
from django.core.management.base import BaseCommand
from apps.access_control.models import Permission, Role as RbacRole, RolePermission
from apps.access_control.services import (
    DEFAULT_BRANCH_USER_PERMISSIONS,
    DEFAULT_ORG_ADMIN_PERMISSIONS,
    DEFAULT_PLATFORM_PERMISSIONS,
)
from apps.accounts.models import Role, User
from apps.platform_admin.models import FeatureFlag, PlatformNotification, SystemSetting
from apps.subscriptions.models import SubscriptionPlan


class Command(BaseCommand):
    help = "Seed baseline platform configuration (plans, system roles, feature flags, settings, and optional super admin)."

    def handle(self, *args, **options):
        plans = [
            {
                "code": "starter",
                "name": "Starter",
                "monthly_price": "49.00",
                "annual_price": "490.00",
                "max_restaurants": 1,
                "max_branches": 2,
                "max_users": 15,
                "features": ["Core Platform", "Branch Access Control", "Email Support"],
            },
            {
                "code": "growth",
                "name": "Growth",
                "monthly_price": "149.00",
                "annual_price": "1490.00",
                "max_restaurants": 3,
                "max_branches": 10,
                "max_users": 75,
                "features": ["Multi-Branch", "Analytics Projections", "Priority Support"],
            },
            {
                "code": "enterprise",
                "name": "Enterprise",
                "monthly_price": "399.00",
                "annual_price": "3990.00",
                "max_restaurants": 25,
                "max_branches": 100,
                "max_users": 500,
                "features": ["Unlimited Audit Retention", "Dedicated SLA", "Custom Roles"],
            },
        ]
        for plan in plans:
            SubscriptionPlan.objects.update_or_create(code=plan["code"], defaults=plan)

        system_roles = [
            ("Platform Super Admin", "platform-super-admin", Role.Scope.PLATFORM, ["platform.*"]),
            ("Organization Admin", "organization-admin", Role.Scope.ORGANIZATION, ["org.*", "branch.*"]),
            ("Branch Manager", "branch-manager", Role.Scope.BRANCH, ["branch.read", "branch.operate"]),
        ]
        for name, slug, scope, perms in system_roles:
            Role.objects.update_or_create(
                slug=slug,
                defaults={"name": name, "scope": scope, "permissions": perms, "is_system": True},
            )

        # Seed granular RBAC permissions & system roles
        for code in DEFAULT_PLATFORM_PERMISSIONS:
            Permission.objects.get_or_create(
                code=code, defaults={"scope": Permission.Scope.PLATFORM, "description": code}
            )
        for code in DEFAULT_ORG_ADMIN_PERMISSIONS:
            Permission.objects.get_or_create(
                code=code, defaults={"scope": Permission.Scope.ORGANIZATION, "description": code}
            )
        for code in DEFAULT_BRANCH_USER_PERMISSIONS:
            Permission.objects.get_or_create(
                code=code, defaults={"scope": Permission.Scope.BRANCH, "description": code}
            )
        super_role, _ = RbacRole.objects.get_or_create(
            slug="platform-super-admin",
            defaults={"name": "Platform Super Admin", "scope": RbacRole.Scope.PLATFORM, "is_system": True},
        )
        for perm in Permission.objects.filter(scope=Permission.Scope.PLATFORM):
            RolePermission.objects.get_or_create(role=super_role, permission=perm)

        flags = [
            ("outbox_mongo_sync", "MongoDB Outbox Sync", "Stream domain events to MongoDB analytics.", True),
            ("strict_session_binding", "Strict Session Binding", "Bind JWT access tokens to active server sessions.", True),
            ("self_serve_trials", "Self-Serve Organization Trials", "Allow automated 14-day trial provisioning.", False),
        ]
        for key, name, desc, enabled in flags:
            FeatureFlag.objects.update_or_create(
                key=key, defaults={"name": name, "description": desc, "enabled": enabled}
            )

        settings_data = [
            ("default_trial_days", {"days": 14}, "Default trial duration for new organizations"),
            ("max_failed_login_attempts", {"count": 5, "lockout_minutes": 15}, "Brute-force lockout threshold"),
            ("maintenance_mode", {"enabled": False}, "Global platform maintenance toggle"),
        ]
        for key, val, desc in settings_data:
            SystemSetting.objects.update_or_create(
                key=key, defaults={"value": val, "description": desc}
            )

        PlatformNotification.objects.get_or_create(
            title="Restora Platform Initialized",
            defaults={
                "message": "Baseline subscription plans, security roles, and system settings are ready.",
                "category": PlatformNotification.Category.SYSTEM,
            },
        )

        admin_email = os.environ.get("RESTORA_SUPERADMIN_EMAIL")
        admin_password = os.environ.get("RESTORA_SUPERADMIN_PASSWORD")
        if admin_email and admin_password:
            if not User.objects.filter(email=admin_email.lower()).exists():
                User.objects.create_superuser(
                    email=admin_email,
                    password=admin_password,
                    full_name="Restora Platform Admin",
                )
                self.stdout.write(self.style.SUCCESS(f"Created super admin: {admin_email}"))

        self.stdout.write(self.style.SUCCESS("Seeded Restora platform baseline configuration."))
