from datetime import timedelta
from unittest.mock import patch
from django.contrib.auth.tokens import default_token_generator
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import LoginAttempt, User, UserSession
from apps.accounts.throttles import LoginRateThrottle
from apps.audit.models import AuditLog
from apps.events.models import OutboxEvent
from apps.organizations.models import Organization
from apps.subscriptions.models import SubscriptionPlan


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
class RestoraAuthAndPlatformAdminTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.throttle_patcher = patch.object(LoginRateThrottle, "allow_request", return_value=True)
        self.throttle_patcher.start()
        self.addCleanup(self.throttle_patcher.stop)
        self.super_admin = User.objects.create_superuser(
            email="super@restora.io",
            password="StrongPassword!123",
            full_name="Platform Owner",
        )
        self.org = Organization.objects.create(
            name="Bistro Group",
            slug="bistro-group",
            status=Organization.Status.ACTIVE,
            contact_email="owner@bistro.com",
        )
        self.org_admin = User.objects.create_user(
            email="orgadmin@bistro.com",
            password="StrongPassword!123",
            full_name="Org Admin",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
            organization=self.org,
        )
        self.branch_user = User.objects.create_user(
            email="staff@bistro.com",
            password="StrongPassword!123",
            full_name="Branch Staff",
            access_level=User.AccessLevel.BRANCH_USER,
            organization=self.org,
        )
        self.plan = SubscriptionPlan.objects.create(
            name="Growth",
            code="growth",
            monthly_price="149.00",
            annual_price="1490.00",
            max_restaurants=3,
            max_branches=10,
            max_users=50,
        )

    def _login(self, email: str, password: str):
        return self.client.post(
            "/api/v1/auth/login/",
            {"email": email, "password": password, "remember_me": False},
            format="json",
        )

    def test_login_success_and_session_tracking(self):
        resp = self._login("super@restora.io", "StrongPassword!123")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn("access", resp.data)
        self.assertIn("refresh", resp.data)
        self.assertEqual(resp.data["user"]["access_level"], User.AccessLevel.PLATFORM_SUPER_ADMIN)
        self.assertEqual(UserSession.objects.filter(user=self.super_admin, is_active=True).count(), 1)

    def test_bruteforce_lockout_after_five_failures(self):
        for _ in range(5):
            resp = self._login("orgadmin@bistro.com", "WrongPassword!999")
            self.assertEqual(resp.status_code, status.HTTP_401_UNAUTHORIZED)

        locked_resp = self._login("orgadmin@bistro.com", "StrongPassword!123")
        self.assertEqual(locked_resp.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.org_admin.refresh_from_db()
        self.assertTrue(self.org_admin.is_locked)
        self.assertEqual(LoginAttempt.objects.filter(email="orgadmin@bistro.com", success=False).count(), 5)

    def test_platform_admin_permissions_enforced(self):
        # Unauthenticated
        resp = self.client.get("/api/v1/platform-admin/overview/")
        self.assertEqual(resp.status_code, status.HTTP_401_UNAUTHORIZED)

        # Organization Admin forbidden
        org_login = self._login("orgadmin@bistro.com", "StrongPassword!123")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {org_login.data['access']}")
        resp = self.client.get("/api/v1/platform-admin/overview/")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

        # Branch User forbidden
        branch_login = self._login("staff@bistro.com", "StrongPassword!123")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {branch_login.data['access']}")
        resp = self.client.get("/api/v1/platform-admin/organizations/")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

        # Platform Super Admin allowed
        super_login = self._login("super@restora.io", "StrongPassword!123")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {super_login.data['access']}")
        resp = self.client.get("/api/v1/platform-admin/overview/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["metrics"]["total_organizations"], 1)

    def test_session_revocation_invalidates_access_token(self):
        org_login = self._login("orgadmin@bistro.com", "StrongPassword!123")
        org_token = org_login.data["access"]
        session = UserSession.objects.get(user=self.org_admin, is_active=True)

        # Super admin revokes org admin session
        super_login = self._login("super@restora.io", "StrongPassword!123")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {super_login.data['access']}")
        revoke_resp = self.client.post(f"/api/v1/platform-admin/security/sessions/{session.id}/revoke/")
        self.assertEqual(revoke_resp.status_code, status.HTTP_200_OK)

        # Org admin token is now rejected
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {org_token}")
        me_resp = self.client.get("/api/v1/auth/me/")
        self.assertEqual(me_resp.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_organization_lifecycle_creates_audit_and_outbox(self):
        super_login = self._login("super@restora.io", "StrongPassword!123")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {super_login.data['access']}")

        create_resp = self.client.post(
            "/api/v1/platform-admin/organizations/",
            {
                "name": "Velvet Fork Hospitality",
                "contact_email": "ops@velvetfork.com",
                "country": "Canada",
                "status": "trial",
            },
            format="json",
        )
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)
        org_id = create_resp.data["id"]

        suspend_resp = self.client.post(f"/api/v1/platform-admin/organizations/{org_id}/suspend/")
        self.assertEqual(suspend_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(suspend_resp.data["status"], "suspended")

        self.assertTrue(AuditLog.objects.filter(action="organization_created", resource_id=org_id).exists())
        self.assertTrue(AuditLog.objects.filter(action="organization_suspended", resource_id=org_id).exists())
        self.assertTrue(OutboxEvent.objects.filter(aggregate_id=org_id).exists())

    def test_password_reset_flow_and_session_invalidation(self):
        self._login("orgadmin@bistro.com", "StrongPassword!123")
        self.org_admin.refresh_from_db()
        uid = urlsafe_base64_encode(force_bytes(self.org_admin.pk))
        token = default_token_generator.make_token(self.org_admin)

        confirm_resp = self.client.post(
            "/api/v1/auth/password-reset/confirm/",
            {"uid": uid, "token": token, "new_password": "NewStrongPassword!456"},
            format="json",
        )
        self.assertEqual(confirm_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(UserSession.objects.filter(user=self.org_admin, is_active=True).count(), 0)

        new_login = self._login("orgadmin@bistro.com", "NewStrongPassword!456")
        self.assertEqual(new_login.status_code, status.HTTP_200_OK)

    def test_live_operations_never_exposes_secrets(self):
        super_login = self._login("super@restora.io", "StrongPassword!123")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {super_login.data['access']}")
        resp = self.client.get("/api/v1/platform-admin/live-operations/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        body = str(resp.data).lower()
        self.assertNotIn("password", body)
        self.assertNotIn("secret", body)
        self.assertIn("postgresql", resp.data["services"])
        self.assertIn("mongodb", resp.data["services"])
        self.assertIn("redis", resp.data["services"])
        self.assertIn("celery", resp.data["services"])

    def test_phase4_organization_archive_and_delete_blocked(self):
        super_login = self._login("super@restora.io", "StrongPassword!123")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {super_login.data['access']}")

        del_resp = self.client.delete(f"/api/v1/platform/organizations/{self.org.id}/")
        self.assertEqual(del_resp.status_code, status.HTTP_405_METHOD_NOT_ALLOWED)

        arch_resp = self.client.post(f"/api/v1/platform/organizations/{self.org.id}/archive/")
        self.assertEqual(arch_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(arch_resp.data["status"], "archived")

    def test_phase4_last_super_admin_protected_and_audit_immutable(self):
        from apps.access_control.models import Role as RbacRole
        from apps.platform_admin.models import PlatformAdminAssignment

        super_role = RbacRole.objects.create(
            name="Platform Super Admin", slug="platform-super-admin", scope="platform", is_system=True
        )
        assignment = PlatformAdminAssignment.objects.create(user=self.super_admin, role=super_role)

        super_login = self._login("super@restora.io", "StrongPassword!123")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {super_login.data['access']}")

        # Cannot suspend self / last super admin
        susp_resp = self.client.post(f"/api/v1/platform/administrators/{assignment.id}/suspend/")
        self.assertEqual(susp_resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Audit logs are append-only
        log = AuditLog.objects.first()
        if log:
            del_audit = self.client.delete(f"/api/v1/platform/audit-logs/{log.id}/")
            self.assertEqual(del_audit.status_code, status.HTTP_405_METHOD_NOT_ALLOWED)

    def test_phase4_maintenance_mode_and_announcements(self):
        super_login = self._login("super@restora.io", "StrongPassword!123")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {super_login.data['access']}")

        # Create & publish announcement
        ann_resp = self.client.post(
            "/api/v1/platform/announcements/",
            {"title": "Planned Upgrade", "message": "Brief maintenance window.", "audience": "all_organizations"},
            format="json",
        )
        self.assertEqual(ann_resp.status_code, status.HTTP_201_CREATED)
        pub_resp = self.client.post(f"/api/v1/platform/announcements/{ann_resp.data['id']}/publish/")
        self.assertEqual(pub_resp.data["status"], "published")

        # Enable maintenance mode
        maint_resp = self.client.post(
            "/api/v1/platform/maintenance/",
            {"enabled": True, "message": "Scheduled maintenance"},
            format="json",
        )
        self.assertEqual(maint_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(maint_resp.data["enabled"])

        # Non-exempt route returns 503
        blocked_resp = self.client.get("/api/v1/organizations/")
        self.assertEqual(blocked_resp.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)

        # Disable maintenance mode
        self.client.post("/api/v1/platform/maintenance/", {"enabled": False}, format="json")
