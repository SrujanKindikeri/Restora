from decimal import Decimal
from unittest.mock import patch
from django.core.cache import cache
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from apps.access_control.models import BranchAccessAssignment
from apps.accounts.models import User
from apps.accounts.throttles import LoginRateThrottle
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
from apps.workspace.models import OperationalNotification, RestaurantOrder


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
class Phase7WorkspaceTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.throttle_patcher = patch.object(LoginRateThrottle, "allow_request", return_value=True)
        self.throttle_patcher.start()
        self.addCleanup(self.throttle_patcher.stop)

        self.org_a = Organization.objects.create(
            name="Org Alpha", slug="org-alpha", status=Organization.Status.ACTIVE, contact_email="a@alpha.com"
        )
        self.org_b = Organization.objects.create(
            name="Org Beta", slug="org-beta", status=Organization.Status.ACTIVE, contact_email="b@beta.com"
        )
        self.rest_a = Restaurant.objects.create(organization=self.org_a, name="Alpha Grill", slug="alpha-grill")
        self.rest_b = Restaurant.objects.create(organization=self.org_b, name="Beta Cafe", slug="beta-cafe")
        self.branch_a1 = Branch.objects.create(
            organization=self.org_a, restaurant=self.rest_a, name="Alpha Main", code="A1"
        )
        self.branch_a2 = Branch.objects.create(
            organization=self.org_a, restaurant=self.rest_a, name="Alpha West", code="A2"
        )
        self.branch_b1 = Branch.objects.create(
            organization=self.org_b, restaurant=self.rest_b, name="Beta Main", code="B1"
        )

        self.owner_a = User.objects.create_user(
            email="owner@alpha.com",
            password="StrongPassword!123",
            full_name="Owner Alpha",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
            organization=self.org_a,
        )
        OrganizationMembership.objects.create(user=self.owner_a, organization=self.org_a, is_owner=True)

        self.mgr_a1 = User.objects.create_user(
            email="mgra1@alpha.com",
            password="StrongPassword!123",
            full_name="Manager A1",
            access_level=User.AccessLevel.BRANCH_USER,
            organization=self.org_a,
        )
        OrganizationMembership.objects.create(user=self.mgr_a1, organization=self.org_a, is_owner=False)
        BranchAccessAssignment.objects.create(
            user=self.mgr_a1, organization=self.org_a, branch=self.branch_a1
        )

        # Real order records
        RestaurantOrder.objects.create(
            organization=self.org_a,
            restaurant=self.rest_a,
            branch=self.branch_a1,
            order_number="ORD-1001",
            status=RestaurantOrder.Status.COMPLETED,
            gross_amount=Decimal("100.00"),
            discount_amount=Decimal("10.00"),
            tax_amount=Decimal("9.00"),
            net_amount=Decimal("81.00"),
            payment_method="card",
        )
        RestaurantOrder.objects.create(
            organization=self.org_a,
            restaurant=self.rest_a,
            branch=self.branch_a2,
            order_number="ORD-1002",
            status=RestaurantOrder.Status.PENDING,
            gross_amount=Decimal("50.00"),
            discount_amount=Decimal("0.00"),
            tax_amount=Decimal("5.00"),
            net_amount=Decimal("45.00"),
            payment_method="cash",
        )
        RestaurantOrder.objects.create(
            organization=self.org_b,
            restaurant=self.rest_b,
            branch=self.branch_b1,
            order_number="ORD-B001",
            status=RestaurantOrder.Status.COMPLETED,
            gross_amount=Decimal("999.00"),
            net_amount=Decimal("900.00"),
        )

    def _auth_as(self, email: str):
        resp = self.client.post(
            "/api/v1/auth/login/",
            {"email": email, "password": "StrongPassword!123"},
            format="json",
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['access']}")

    def test_anonymous_rejected(self):
        resp = self.client.get("/api/v1/workspace/overview/")
        self.assertEqual(resp.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_owner_sees_accurate_aggregated_sales_and_isolated_from_org_b(self):
        self._auth_as("owner@alpha.com")

        resp = self.client.get(f"/api/v1/workspace/overview/?organization={self.org_a.id}&range=today")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["kpis"]["todays_orders"], 2)
        self.assertEqual(resp.data["kpis"]["gross_revenue"], 150.0)
        self.assertEqual(resp.data["kpis"]["net_revenue"], 126.0)
        self.assertEqual(resp.data["kpis"]["average_order_value"], 75.0)
        self.assertEqual(resp.data["kpis"]["pending_orders"], 1)

        # Cannot query Org B workspace
        org_b_resp = self.client.get(f"/api/v1/workspace/overview/?organization={self.org_b.id}")
        self.assertEqual(org_b_resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_branch_manager_sees_only_assigned_branch_metrics(self):
        self._auth_as("mgra1@alpha.com")

        resp = self.client.get(f"/api/v1/workspace/overview/?organization={self.org_a.id}&range=today")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["kpis"]["todays_orders"], 1)
        self.assertEqual(resp.data["kpis"]["gross_revenue"], 100.0)

        # Cannot query unassigned branch A2
        unassigned = self.client.get(
            f"/api/v1/workspace/overview/?organization={self.org_a.id}&branch={self.branch_a2.id}"
        )
        self.assertEqual(unassigned.status_code, status.HTTP_403_FORBIDDEN)

        # Cannot update unassigned branch settings
        patch_resp = self.client.patch(
            "/api/v1/workspace/settings/branches/",
            {"id": str(self.branch_a2.id), "name": "Hacked Branch"},
            format="json",
        )
        self.assertEqual(patch_resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_notifications_mark_read_persisted(self):
        notif = OperationalNotification.objects.create(
            organization=self.org_a,
            branch=self.branch_a1,
            category=OperationalNotification.Category.ORDERS,
            title="New order received",
            message="Order ORD-1001 placed.",
        )
        self._auth_as("owner@alpha.com")

        read_resp = self.client.post(f"/api/v1/workspace/notifications/{notif.id}/read/")
        self.assertEqual(read_resp.status_code, status.HTTP_200_OK)
        notif.refresh_from_db()
        self.assertTrue(notif.is_read)
