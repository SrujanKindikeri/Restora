from datetime import datetime, time
from decimal import Decimal
from unittest.mock import patch
from zoneinfo import ZoneInfo
from django.core.cache import cache
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.accounts.throttles import LoginRateThrottle
from apps.menu.models import (
    Ingredient,
    MenuSchedule,
    ProductAvailabilityHistory,
    ProductPriceHistory,
    Recipe,
)
from apps.menu.services import convert_quantity, is_schedule_active_now
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
from apps.pos.models import MenuCategory, MenuItem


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
class Phase11MenuAndRecipeTests(APITestCase):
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
        self.rest_a = Restaurant.objects.create(organization=self.org_a, name="Alpha Spice", slug="alpha-spice")
        self.rest_b = Restaurant.objects.create(organization=self.org_b, name="Beta Spice", slug="beta-spice")
        self.branch_a1 = Branch.objects.create(
            organization=self.org_a, restaurant=self.rest_a, name="Alpha Main", code="A1", timezone="Asia/Kolkata"
        )
        self.branch_a2 = Branch.objects.create(
            organization=self.org_a, restaurant=self.rest_a, name="Alpha Airport", code="A2", timezone="Asia/Kolkata"
        )

        self.owner_a = User.objects.create_user(
            email="owner@alpha.com",
            password="StrongPassword!123",
            full_name="Owner Alpha",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
            organization=self.org_a,
        )
        OrganizationMembership.objects.create(user=self.owner_a, organization=self.org_a, is_owner=True)

        self.cat = MenuCategory.objects.create(
            organization=self.org_a, restaurant=self.rest_a, name="Burgers"
        )
        self.burger = MenuItem.objects.create(
            organization=self.org_a,
            restaurant=self.rest_a,
            category=self.cat,
            name="Chicken Burger",
            base_price=Decimal("250.00"),
            is_tax_exempt=True,
        )
        self.other_item = MenuItem.objects.create(
            organization=self.org_b,
            restaurant=self.rest_b,
            name="Beta Burger",
            base_price=Decimal("300.00"),
        )

    def _auth(self, email: str):
        resp = self.client.post(
            "/api/v1/auth/login/",
            {"email": email, "password": "StrongPassword!123"},
            format="json",
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['access']}")

    def test_branch_override_pricing_availability_and_pos_integration(self):
        self._auth("owner@alpha.com")

        # Create & publish Menu
        menu_resp = self.client.post(
            f"/api/v1/menus/?organization={self.org_a.id}",
            {"name": "Main Menu", "is_default": True},
            format="json",
        )
        self.assertEqual(menu_resp.status_code, status.HTTP_201_CREATED)
        pub = self.client.post(f"/api/v1/menus/{menu_resp.data['id']}/publish/")
        self.assertEqual(pub.data["status"], "published")

        # Set branch-specific price override for Airport branch (320.00 vs 250.00)
        price_resp = self.client.post(
            f"/api/v1/menu/products/{self.burger.id}/price/",
            {"price": "320.00", "branch": str(self.branch_a2.id), "reason": "Airport pricing"},
            format="json",
        )
        self.assertEqual(price_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(ProductPriceHistory.objects.filter(menu_item=self.burger, branch=self.branch_a2).exists())

        # POS order at Airport branch uses 320.00; Main branch still uses 250.00
        ord_a2 = self.client.post(
            f"/api/v1/pos/orders/?organization={self.org_a.id}&branch={self.branch_a2.id}",
            {"items": [{"menu_item_id": str(self.burger.id), "quantity": 1}]},
            format="json",
        )
        self.assertEqual(ord_a2.data["total_amount"], "320.00")

        ord_a1 = self.client.post(
            f"/api/v1/pos/orders/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {"items": [{"menu_item_id": str(self.burger.id), "quantity": 1}]},
            format="json",
        )
        self.assertEqual(ord_a1.data["total_amount"], "250.00")

        # Mark unavailable at Airport branch -> POS checkout rejected at Airport, allowed at Main
        self.client.post(
            f"/api/v1/menu/products/{self.burger.id}/availability/",
            {"is_available": False, "branch": str(self.branch_a2.id), "reason": "Out of buns"},
            format="json",
        )
        self.assertTrue(ProductAvailabilityHistory.objects.filter(menu_item=self.burger).exists())
        blocked = self.client.post(
            f"/api/v1/pos/orders/?organization={self.org_a.id}&branch={self.branch_a2.id}",
            {"items": [{"menu_item_id": str(self.burger.id), "quantity": 1}]},
            format="json",
        )
        self.assertEqual(blocked.status_code, status.HTTP_400_BAD_REQUEST)

    def test_recipe_unit_conversion_costing_and_versioning(self):
        self._auth("owner@alpha.com")

        # Incompatible unit conversion rejected
        from rest_framework.exceptions import ValidationError

        with self.assertRaises(ValidationError):
            convert_quantity(Decimal("100"), "g", "ml")

        # Ingredient: Chicken Patty (500.00 per kg) + Bun (15.00 per pcs)
        patty = self.client.post(
            f"/api/v1/menu/ingredients/?organization={self.org_a.id}",
            {"name": "Chicken Patty", "code": "PAT-01", "base_unit": "kg", "cost_per_base_unit": "500.0000"},
            format="json",
        )
        bun = self.client.post(
            f"/api/v1/menu/ingredients/?organization={self.org_a.id}",
            {"name": "Burger Bun", "code": "BUN-01", "base_unit": "pcs", "cost_per_base_unit": "15.0000"},
            format="json",
        )
        self.assertEqual(patty.status_code, 201)
        self.assertEqual(bun.status_code, 201)

        # Recipe uses 140 g patty (0.14 kg * 500 = 70.00) + 1 pcs bun (15.00) = 85.00 cost -> 34.0% of 250.00
        rec = self.client.post(
            f"/api/v1/recipes/?organization={self.org_a.id}",
            {
                "menu_item": str(self.burger.id),
                "name": "Classic Chicken Burger",
                "ingredients": [
                    {"ingredient": patty.data["id"], "quantity": "140", "unit": "g"},
                    {"ingredient": bun.data["id"], "quantity": "1", "unit": "pcs"},
                ],
            },
            format="json",
        )
        self.assertEqual(rec.status_code, 201)

        costing = self.client.get(f"/api/v1/recipes/{rec.data['id']}/costing/")
        self.assertEqual(costing.status_code, 200)
        self.assertTrue(costing.data["costing_complete"])
        self.assertEqual(costing.data["total_recipe_cost"], "85.00")
        self.assertEqual(costing.data["food_cost_percentage"], 34.0)

        # Create recipe version snapshot
        ver = self.client.post(
            f"/api/v1/recipes/{rec.data['id']}/versions/",
            {"notes": "Updated patty weight"},
            format="json",
        )
        self.assertEqual(ver.status_code, 201)
        self.assertEqual(ver.data["version_number"], 2)

    def test_overnight_schedule_and_cross_org_isolation(self):
        sched = MenuSchedule.objects.create(
            organization=self.org_a,
            menu_item=self.burger,
            branch=self.branch_a1,
            name="Late Night",
            days_of_week=[4, 5],  # Fri, Sat
            start_time=time(18, 0),
            end_time=time(2, 0),
        )
        tz = ZoneInfo("Asia/Kolkata")
        # Saturday 01:00 AM IST (from Friday 18:00 overnight shift) -> active!
        sat_1am = datetime(2026, 12, 26, 1, 0, tzinfo=tz)
        self.assertTrue(is_schedule_active_now(sched, branch=self.branch_a1, at_dt=sat_1am))

        # Cross-org product access rejected
        self._auth("owner@alpha.com")
        resp = self.client.get(f"/api/v1/menu/products/{self.other_item.id}/")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)
