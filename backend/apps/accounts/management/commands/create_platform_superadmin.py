import getpass
import os
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.access_control.models import Permission, Role as RbacRole, RolePermission
from apps.access_control.services import DEFAULT_PLATFORM_PERMISSIONS
from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.audit.services import record_audit_event
from apps.organizations.models import OrganizationMembership
from apps.platform_admin.models import PlatformAdminAssignment


class Command(BaseCommand):
    help = "Safely create or verify a Restora Platform Super Admin with explicit platform RBAC assignment and audit logging."

    def add_arguments(self, parser):
        parser.add_argument("--email", type=str, help="Platform Super Admin email address")
        parser.add_argument("--full-name", type=str, default="Restora Platform Super Admin", help="Full name")
        parser.add_argument(
            "--no-input",
            action="store_true",
            help="Read RESTORA_SUPERADMIN_EMAIL and RESTORA_SUPERADMIN_PASSWORD from environment variables.",
        )
        parser.add_argument(
            "--promote-existing",
            action="store_true",
            help="Explicitly allow promoting an existing non-platform user (disabled by default to prevent accidental privilege escalation).",
        )

    def _ensure_platform_role(self) -> RbacRole:
        for code in DEFAULT_PLATFORM_PERMISSIONS:
            Permission.objects.get_or_create(
                code=code, defaults={"scope": Permission.Scope.PLATFORM, "description": code}
            )
        super_role, _ = RbacRole.objects.get_or_create(
            slug="platform-super-admin",
            defaults={"name": "Platform Super Admin", "scope": RbacRole.Scope.PLATFORM, "is_system": True},
        )
        for perm in Permission.objects.filter(scope=Permission.Scope.PLATFORM):
            RolePermission.objects.get_or_create(role=super_role, permission=perm)
        return super_role

    def _prompt_password(self) -> str:
        while True:
            pwd1 = getpass.getpass("Password (hidden): ")
            pwd2 = getpass.getpass("Password (again): ")
            if pwd1 != pwd2:
                self.stderr.write("Passwords do not match. Try again.")
                continue
            try:
                validate_password(pwd1)
            except ValidationError as exc:
                for msg in exc.messages:
                    self.stderr.write(msg)
                continue
            return pwd1

    @transaction.atomic
    def handle(self, *args, **options):
        no_input = options["no_input"]
        email = (options.get("email") or os.environ.get("RESTORA_SUPERADMIN_EMAIL") or "").strip().lower()
        if not email and not no_input:
            email = input("Platform Super Admin email: ").strip().lower()
        if not email or "@" not in email:
            raise CommandError("A valid email address is required.")

        full_name = (options.get("full_name") or "").strip()
        if not full_name and not no_input:
            full_name = input("Full name [Restora Platform Super Admin]: ").strip() or "Restora Platform Super Admin"
        if not full_name:
            full_name = "Restora Platform Super Admin"

        existing = User.objects.filter(email=email).first()
        super_role = self._ensure_platform_role()

        if existing:
            is_org_scoped = bool(
                existing.organization_id
                or OrganizationMembership.objects.filter(user=existing).exists()
                or existing.access_level != User.AccessLevel.PLATFORM_SUPER_ADMIN
            )
            if is_org_scoped and not options["promote_existing"]:
                raise CommandError(
                    f"Account '{email}' already exists with non-platform scope ({existing.access_level}). "
                    "Refusing automatic privilege escalation. Pass --promote-existing only if intentional."
                )

            existing.is_staff = True
            existing.is_superuser = True
            existing.is_active = True
            existing.status = User.AccountStatus.ACTIVE
            existing.access_level = User.AccessLevel.PLATFORM_SUPER_ADMIN
            if not existing.email_verified_at:
                existing.email_verified_at = timezone.now()
            existing.save(
                update_fields=[
                    "is_staff",
                    "is_superuser",
                    "is_active",
                    "status",
                    "access_level",
                    "email_verified_at",
                    "updated_at",
                ]
            )
            PlatformAdminAssignment.objects.update_or_create(
                user=existing,
                defaults={"role": super_role, "is_active": True},
            )
            record_audit_event(
                actor=existing,
                action="platform_superadmin_verified",
                resource_type="user",
                resource_id=str(existing.id),
                severity=AuditLog.Severity.INFO,
                metadata={"email": existing.email, "source": "create_platform_superadmin"},
            )
            self.stdout.write(
                self.style.SUCCESS(
                    f"Verified existing Platform Super Admin '{existing.email}' and ensured PlatformAdminAssignment."
                )
            )
            return

        if no_input:
            password = os.environ.get("RESTORA_SUPERADMIN_PASSWORD", "")
            if not password:
                raise CommandError("RESTORA_SUPERADMIN_PASSWORD must be set when using --no-input.")
            try:
                validate_password(password)
            except ValidationError as exc:
                raise CommandError("; ".join(exc.messages)) from exc
        else:
            password = self._prompt_password()

        user = User.objects.create_superuser(
            email=email,
            password=password,
            full_name=full_name,
        )
        PlatformAdminAssignment.objects.update_or_create(
            user=user,
            defaults={"role": super_role, "is_active": True, "assigned_by": user},
        )
        record_audit_event(
            actor=user,
            action="platform_superadmin_created",
            resource_type="user",
            resource_id=str(user.id),
            severity=AuditLog.Severity.INFO,
            metadata={"email": user.email, "source": "create_platform_superadmin"},
        )
        self.stdout.write(
            self.style.SUCCESS(
                f"Created Platform Super Admin '{user.email}' with active PlatformAdminAssignment."
            )
        )
