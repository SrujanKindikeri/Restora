from unittest.mock import patch
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from apps.access_control.models import BranchAccessAssignment
from apps.accounts.models import User
from apps.accounts.throttles import LoginRateThrottle
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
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
class Phase5MultiTenantIsolationTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.throttle_patcher = patch.object(LoginRateThrottle, "allow_request", return_value=True)
        self.throttle_patcher.start()
        self.addCleanup(self.throttle_patcher.stop)

        SubscriptionPlan.objects.create(
            name="Starter",
            code="starter",
            monthly_price="49.00",
            annual_price="490.00",
            max_restaurants=2,
            max_branches=5,
            max_users=25,
        )

        self.org_a = Organization.objects.create(
            name="Org Alpha", slug="org-alpha", status=Organization.Status.ACTIVE, contact_email="a@alpha.com"
        )
        self.org_b = Organization.objects.create(
            name="Org Beta", slug="org-beta", status=Organization.Status.ACTIVE, contact_email="b@beta.com"
        )
        self.rest_a = Restaurant.objects.create(organization=self.org_a, name="Alpha Grill", slug="alpha-grill")
        self.rest_b = Restaurant.objects.create(organization=self.org_b, name="Beta Bistro", slug="beta-bistro")
        self.branch_a1 = Branch.objects.create(
            organization=self.org_a, restaurant=self.rest_a, name="Alpha Main", code="A-01"
        )
        self.branch_a2 = Branch.objects.create(
            organization=self.org_a, restaurant=self.rest_a, name="Alpha East", code="A-02"
        )
        self.branch_b1 = Branch.objects.create(
            organization=self.org_b, restaurant=self.rest_b, name="Beta Main", code="B-01"
        )

        self.owner_a = User.objects.create_user(
            email="owner@alpha.com",
            password="StrongPassword!123",
            full_name="Owner Alpha",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
            organization=self.org_a,
        )
        OrganizationMembership.objects.create(user=self.owner_a, organization=self.org_a, is_owner=True)

        self.branch_mgr_a1 = User.objects.create_user(
            email="mgr1@alpha.com",
            password="StrongPassword!123",
            full_name="Manager A1",
            access_level=User.AccessLevel.BRANCH_USER,
            organization=self.org_a,
        )
        OrganizationMembership.objects.create(user=self.branch_mgr_a1, organization=self.org_a, is_owner=False)
        BranchAccessAssignment.objects.create(
            user=self.branch_mgr_a1, organization=self.org_a, branch=self.branch_a1
        )

    def _auth_as(self, email: str):
        resp = self.client.post(
            "/api/v1/auth/login/",
            {"email": email, "password": "StrongPassword!123"},
            format="json",
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['access']}")

    def test_cross_organization_isolation_enforced(self):
        self._auth_as("owner@alpha.com")

        # Cannot list Org B restaurants
        list_b = self.client.get(f"/api/v1/organizations/{self.org_b.id}/restaurants/")
        self.assertEqual(list_b.status_code, status.HTTP_403_FORBIDDEN)

        # Cannot retrieve Org B restaurant via Org A URL
        detail_b = self.client.get(
            f"/api/v1/organizations/{self.org_a.id}/restaurants/{self.rest_b.id}/"
        )
        self.assertEqual(detail_b.status_code, status.HTTP_403_FORBIDDEN)

        # Cannot update Org B branch
        patch_b = self.client.patch(
            f"/api/v1/organizations/{self.org_b.id}/branches/{self.branch_b1.id}/",
            {"name": "Hacked"},
            format="json",
        )
        self.assertEqual(patch_b.status_code, status.HTTP_403_FORBIDDEN)

    def test_branch_manager_restricted_to_assigned_branch(self):
        self._auth_as("mgr1@alpha.com")

        list_resp = self.client.get(f"/api/v1/organizations/{self.org_a.id}/branches/")
        self.assertEqual(list_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(list_resp.data), 1)
        self.assertEqual(list_resp.data[0]["id"], str(self.branch_a1.id))

        # Cannot access unassigned branch A2
        unassigned = self.client.get(
            f"/api/v1/organizations/{self.org_a.id}/branches/{self.branch_a2.id}/"
        )
        self.assertEqual(unassigned.status_code, status.HTTP_403_FORBIDDEN)

    def test_branch_organization_mismatch_rejected_at_model_level(self):
        with self.assertRaises(ValidationError):
            Branch.objects.create(
                organization=self.org_a,
                restaurant=self.rest_b,
                name="Cross Org Branch",
                code="X-01",
            )

    def test_transactional_idempotent_onboarding(self):
        user = User.objects.create_user(
            email="founder@neworg.com",
            password="StrongPassword!123",
            full_name="New Founder",
            access_level=User.AccessLevel.BRANCH_USER,
        )
        self._auth_as("founder@neworg.com")

        payload = {
            "idempotency_key": "onboard-req-001",
            "organization": {"name": "Cedar Dining Group", "contact_email": "ops@cedardining.com"},
            "restaurant": {"name": "Cedar Kitchen", "cuisine_type": "Mediterranean"},
            "branch": {"name": "Cedar Downtown", "code": "CD-01", "city": "Austin"},
        }
        r1 = self.client.post("/api/v1/organizations/onboarding/", payload, format="json")
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED)
        self.assertFalse(r1.data["idempotent_replay"])

        # Replay returns existing org without creating duplicate
        r2 = self.client.post("/api/v1/organizations/onboarding/", payload, format="json")
        self.assertEqual(r2.status_code, status.HTTP_200_OK)
        self.assertTrue(r2.data["idempotent_replay"])
        self.assertEqual(r1.data["organization"]["id"], r2.data["organization"]["id"])

    def test_multi_organization_membership_and_suspension_isolation(self):
        # Add owner_a to Org B as well
        OrganizationMembership.objects.create(user=self.owner_a, organization=self.org_b, is_owner=False)
        self._auth_as("owner@alpha.com")

        orgs_resp = self.client.get("/api/v1/organizations/")
        self.assertEqual(len(orgs_resp.data), 2)

        # Suspend Org A; Org B remains accessible
        self.org_a.status = Organization.Status.SUSPENDED
        self.org_a.save(update_fields=["status"])

        a_resp = self.client.get(f"/api/v1/organizations/{self.org_a.id}/dashboard/")
        self.assertEqual(a_resp.status_code, status.HTTP_403_FORBIDDEN)

        b_resp = self.client.get(f"/api/v1/organizations/{self.org_b.id}/dashboard/")
        self.assertEqual(b_resp.status_code, status.HTTP_200_OK)

    def test_invitation_acceptance_and_last_owner_protection(self):
        self._auth_as("owner@alpha.com")

        # Invite a user
        inv_resp = self.client.post(
            f"/api/v1/organizations/{self.org_a.id}/invitations/",
            {"email": "invitee@alpha.com", "role_slug": "branch-manager"},
            format="json",
        )
        self.assertEqual(inv_resp.status_code, status.HTTP_201_CREATED)
        raw_token = inv_resp.data["invitation_token"]

        # Cannot remove last owner
        owner_membership = OrganizationMembership.objects.get(user=self.owner_a, organization=self.org_a)
        rem_resp = self.client.post(
            f"/api/v1/organizations/{self.org_a.id}/members/{owner_membership.id}/remove/"
        )
        self.assertEqual(rem_resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Invitee accepts invitation
        User.objects.create_user(
            email="invitee@alpha.com", password="StrongPassword!123", full_name="Invitee User"
        )
        self._auth_as("invitee@alpha.com")
        acc_resp = self.client.post(
            f"/api/v1/organizations/{self.org_a.id}/invitations/accept/",
            {"token": raw_token},
            format="json",
        )
        self.assertEqual(acc_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(acc_resp.data["status"], "active")
