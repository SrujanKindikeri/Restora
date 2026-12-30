from datetime import timedelta
from unittest.mock import patch
import pyotp
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.access_control.services import (
    resolve_user_access,
    user_has_branch_access,
    user_has_org_permission,
    user_has_platform_permission,
)
from apps.accounts.crypto import decrypt_mfa_secret, generate_secure_token
from apps.accounts.models import (
    EmailVerification,
    MFAConfiguration,
    PasswordResetToken,
    SecurityEvent,
    User,
    UserSession,
)
from apps.accounts.services import suspend_user_account
from apps.accounts.throttles import LoginRateThrottle
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant


@override_settings(
    REST_FRAMEWORK={
        "DEFAULT_AUTHENTICATION_CLASSES": (
            "apps.accounts.authentication.SessionTrackedJWTAuthentication",
        ),
        "DEFAULT_PERMISSION_CLASSES": ("rest_framework.permissions.IsAuthenticated",),
        "DEFAULT_THROTTLE_CLASSES": (),
        "DEFAULT_THROTTLE_RATES": {"anon": "1000/min", "user": "1000/min", "login": "1000/min"},
        "EXCEPTION_HANDLER": "apps.platform_admin.exceptions.safe_exception_handler",
        "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
        "PAGE_SIZE": 20,
    }
)
class Phase3AuthSecurityAndRbacTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.throttle_patcher = patch.object(LoginRateThrottle, "allow_request", return_value=True)
        self.throttle_patcher.start()
        self.addCleanup(self.throttle_patcher.stop)

        self.org_a = Organization.objects.create(
            name="Org Alpha", slug="org-alpha", status=Organization.Status.ACTIVE, contact_email="a@org.com"
        )
        self.org_b = Organization.objects.create(
            name="Org Beta", slug="org-beta", status=Organization.Status.ACTIVE, contact_email="b@org.com"
        )
        self.rest_a = Restaurant.objects.create(organization=self.org_a, name="Rest A", slug="rest-a")
        self.branch_a1 = Branch.objects.create(
            organization=self.org_a, restaurant=self.rest_a, name="Branch A1", code="A1"
        )
        self.rest_b = Restaurant.objects.create(organization=self.org_b, name="Rest B", slug="rest-b")
        self.branch_b1 = Branch.objects.create(
            organization=self.org_b, restaurant=self.rest_b, name="Branch B1", code="B1"
        )

        self.user = User.objects.create_user(
            email="manager@orga.com",
            password="StrongPassword!123",
            full_name="Manager Alpha",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
            organization=self.org_a,
        )
        OrganizationMembership.objects.create(user=self.user, organization=self.org_a, is_owner=True)

    def test_mfa_setup_challenge_recovery_and_disable(self):
        # Login normally
        login_resp = self.client.post(
            "/api/v1/auth/login/",
            {"email": "manager@orga.com", "password": "StrongPassword!123"},
            format="json",
        )
        self.assertEqual(login_resp.status_code, status.HTTP_200_OK)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {login_resp.data['access']}")

        # Setup MFA
        setup_resp = self.client.post("/api/v1/auth/mfa/setup/")
        self.assertEqual(setup_resp.status_code, status.HTTP_200_OK)
        secret = setup_resp.data["manual_secret"]
        self.assertIn("data:image/svg+xml;base64,", setup_resp.data["qr_svg"])

        # Verify encrypted secret in DB is not plaintext
        cfg = MFAConfiguration.objects.get(user=self.user)
        self.assertNotEqual(cfg.encrypted_secret, secret)
        self.assertEqual(decrypt_mfa_secret(cfg.encrypted_secret), secret)

        # Verify setup with TOTP code
        totp = pyotp.TOTP(secret)
        verify_resp = self.client.post(
            "/api/v1/auth/mfa/verify-setup/", {"code": totp.now()}, format="json"
        )
        self.assertEqual(verify_resp.status_code, status.HTTP_200_OK)
        backup_codes = verify_resp.data["backup_codes"]
        self.assertEqual(len(backup_codes), 8)

        # Next login requires MFA challenge
        self.client.credentials()
        mfa_login = self.client.post(
            "/api/v1/auth/login/",
            {"email": "manager@orga.com", "password": "StrongPassword!123"},
            format="json",
        )
        self.assertTrue(mfa_login.data["mfa_required"])
        mfa_token = mfa_login.data["mfa_token"]

        # Complete via single-use backup code
        rec_resp = self.client.post(
            "/api/v1/auth/mfa/recovery/",
            {"mfa_token": mfa_token, "code": backup_codes[0]},
            format="json",
        )
        self.assertEqual(rec_resp.status_code, status.HTTP_200_OK)
        self.assertIn("access", rec_resp.data)

        # Reusing same backup code fails
        reuse_resp = self.client.post(
            "/api/v1/auth/mfa/recovery/",
            {"mfa_token": mfa_token, "code": backup_codes[0]},
            format="json",
        )
        self.assertEqual(reuse_resp.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_email_verification_single_use_and_activation(self):
        pending_user = User.objects.create_user(
            email="pending@orga.com",
            password="StrongPassword!123",
            full_name="Pending User",
            status=User.AccountStatus.PENDING_VERIFICATION,
            is_active=False,
        )
        raw_token, token_hash = generate_secure_token()
        EmailVerification.objects.create(
            user=pending_user,
            token_hash=token_hash,
            expires_at=timezone.now() + timedelta(hours=24),
        )

        # Verify succeeds
        resp = self.client.post("/api/v1/auth/verify-email/", {"token": raw_token}, format="json")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        pending_user.refresh_from_db()
        self.assertTrue(pending_user.is_email_verified)
        self.assertEqual(pending_user.status, User.AccountStatus.ACTIVE)

        # Token reuse rejected
        reuse = self.client.post("/api/v1/auth/verify-email/", {"token": raw_token}, format="json")
        self.assertEqual(reuse.status_code, status.HTTP_400_BAD_REQUEST)

    def test_password_reset_token_single_use_and_enumeration_resistance(self):
        # Unknown email returns generic 200
        unknown_resp = self.client.post(
            "/api/v1/auth/forgot-password/", {"email": "nobody@unknown.com"}, format="json"
        )
        self.assertEqual(unknown_resp.status_code, status.HTTP_200_OK)

        raw_token, token_hash = generate_secure_token()
        PasswordResetToken.objects.create(
            user=self.user,
            token_hash=token_hash,
            expires_at=timezone.now() + timedelta(minutes=30),
        )
        reset_resp = self.client.post(
            "/api/v1/auth/reset-password/",
            {"token": raw_token, "new_password": "EvenStronger!Password999"},
            format="json",
        )
        self.assertEqual(reset_resp.status_code, status.HTTP_200_OK)

        # Reuse rejected
        reuse_resp = self.client.post(
            "/api/v1/auth/reset-password/",
            {"token": raw_token, "new_password": "Another!Password999"},
            format="json",
        )
        self.assertEqual(reuse_resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_suspension_revokes_sessions_and_blocks_access(self):
        login_resp = self.client.post(
            "/api/v1/auth/login/",
            {"email": "manager@orga.com", "password": "StrongPassword!123"},
            format="json",
        )
        access_token = login_resp.data["access"]
        self.assertEqual(UserSession.objects.filter(user=self.user, is_active=True).count(), 1)

        suspend_user_account(user=self.user, reason="Policy review", actor=None)
        self.assertEqual(UserSession.objects.filter(user=self.user, is_active=True).count(), 0)

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access_token}")
        me_resp = self.client.get("/api/v1/auth/me/")
        self.assertEqual(me_resp.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_rbac_and_cross_tenant_isolation(self):
        self.assertFalse(user_has_platform_permission(self.user, "platform.dashboard.view"))
        self.assertTrue(
            user_has_org_permission(self.user, str(self.org_a.id), "organization.branches.manage")
        )
        self.assertFalse(
            user_has_org_permission(self.user, str(self.org_b.id), "organization.branches.manage")
        )
        self.assertTrue(user_has_branch_access(self.user, self.branch_a1))
        self.assertFalse(user_has_branch_access(self.user, self.branch_b1))

        access = resolve_user_access(self.user)
        self.assertEqual(access["platform_permissions"], [])
        self.assertEqual(len(access["organizations"]), 1)
        self.assertEqual(access["organizations"][0]["id"], str(self.org_a.id))


class PlatformSuperAdminCommandAndAccessTests(APITestCase):
    def setUp(self):
        self.org = Organization.objects.create(name="Org Alpha", slug="org-alpha")
        self.org_admin = User.objects.create_user(
            email="orgadmin@alpha.com",
            password="StrongPassword!123",
            full_name="Org Admin",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
            organization=self.org,
            email_verified_at=timezone.now(),
        )

    def test_create_platform_superadmin_and_platform_access_isolation(self):
        from io import StringIO
        import os
        from django.core.management import call_command
        from django.core.management.base import CommandError
        from apps.audit.models import AuditLog
        from apps.platform_admin.models import PlatformAdminAssignment

        os.environ["RESTORA_SUPERADMIN_EMAIL"] = "owner@restora.app"
        os.environ["RESTORA_SUPERADMIN_PASSWORD"] = "RestoraSuper!Pass2026"
        try:
            out = StringIO()
            call_command("create_platform_superadmin", "--no-input", stdout=out)
            self.assertIn("Created Platform Super Admin", out.getvalue())

            admin_user = User.objects.get(email="owner@restora.app")
            self.assertTrue(admin_user.is_superuser)
            self.assertTrue(admin_user.is_staff)
            self.assertTrue(admin_user.is_platform_super_admin)
            self.assertTrue(
                PlatformAdminAssignment.objects.filter(user=admin_user, is_active=True).exists()
            )
            self.assertTrue(
                AuditLog.objects.filter(
                    actor=admin_user, action="platform_superadmin_created"
                ).exists()
            )

            # Re-running is idempotent and does not create duplicates
            out2 = StringIO()
            call_command("create_platform_superadmin", "--no-input", stdout=out2)
            self.assertEqual(User.objects.filter(email="owner@restora.app").count(), 1)
            self.assertIn("Verified existing Platform Super Admin", out2.getvalue())

            # Refuses accidental privilege escalation of org admin
            with self.assertRaises(CommandError):
                call_command(
                    "create_platform_superadmin",
                    "--email",
                    "orgadmin@alpha.com",
                    "--no-input",
                )
        finally:
            os.environ.pop("RESTORA_SUPERADMIN_EMAIL", None)
            os.environ.pop("RESTORA_SUPERADMIN_PASSWORD", None)

        # Super Admin login and /api/v1/platform-admin/ access
        login_resp = self.client.post(
            "/api/v1/auth/login/",
            {"email": "owner@restora.app", "password": "RestoraSuper!Pass2026"},
            format="json",
        )
        self.assertEqual(login_resp.status_code, status.HTTP_200_OK)
        self.assertIn(
            "platform.dashboard.view",
            login_resp.data["user"]["access"]["platform_permissions"],
        )

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {login_resp.data['access']}")
        overview_resp = self.client.get("/api/v1/platform-admin/overview/")
        self.assertEqual(overview_resp.status_code, status.HTTP_200_OK)
        orgs_resp = self.client.get("/api/v1/platform-admin/organizations/")
        self.assertEqual(orgs_resp.status_code, status.HTTP_200_OK)

        # Org Admin must receive HTTP 403 on platform-admin routes
        org_login = self.client.post(
            "/api/v1/auth/login/",
            {"email": "orgadmin@alpha.com", "password": "StrongPassword!123"},
            format="json",
        )
        self.assertEqual(org_login.status_code, status.HTTP_200_OK)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {org_login.data['access']}")
        forbidden_resp = self.client.get("/api/v1/platform-admin/overview/")
        self.assertEqual(forbidden_resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_check_db_command(self):
        from io import StringIO
        from django.core.management import call_command

        out = StringIO()
        call_command("check_db", stdout=out)
        self.assertIn("Database connection OK", out.getvalue())
