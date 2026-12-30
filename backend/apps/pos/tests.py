from decimal import Decimal
from unittest.mock import patch
from django.core.cache import cache
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from apps.access_control.models import BranchAccessAssignment
from apps.accounts.models import User
from apps.accounts.throttles import LoginRateThrottle
from apps.events.models import OutboxEvent
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
from apps.pos.models import (
    Coupon,
    CustomizationGroup,
    CustomizationOption,
    Discount,
    MenuCategory,
    MenuItem,
    MenuItemAddon,
    MenuItemVariant,
    Order,
    TaxComponent,
    TaxProfile,
)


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
class Phase8PosAndOrderTests(APITestCase):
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
        self.rest_b = Restaurant.objects.create(organization=self.org_b, name="Beta Bites", slug="beta-bites")
        self.branch_a1 = Branch.objects.create(
            organization=self.org_a, restaurant=self.rest_a, name="Alpha Main", code="A1"
        )
        self.branch_a2 = Branch.objects.create(
            organization=self.org_a, restaurant=self.rest_a, name="Alpha North", code="A2"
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

        self.cashier_a1 = User.objects.create_user(
            email="cashier@alpha.com",
            password="StrongPassword!123",
            full_name="Cashier A1",
            access_level=User.AccessLevel.BRANCH_USER,
            organization=self.org_a,
        )
        OrganizationMembership.objects.create(user=self.cashier_a1, organization=self.org_a, is_owner=False)
        BranchAccessAssignment.objects.create(
            user=self.cashier_a1, organization=self.org_a, branch=self.branch_a1
        )

        # GST 5% (CGST 2.5% + SGST 2.5%)
        self.gst_profile = TaxProfile.objects.create(
            organization=self.org_a, name="Indian GST 5%", is_inclusive=False, is_default=True
        )
        TaxComponent.objects.create(profile=self.gst_profile, name="CGST", rate_percent=Decimal("2.500"))
        TaxComponent.objects.create(profile=self.gst_profile, name="SGST", rate_percent=Decimal("2.500"))

        self.cat = MenuCategory.objects.create(
            organization=self.org_a, restaurant=self.rest_a, name="Pizzas"
        )
        self.pizza = MenuItem.objects.create(
            organization=self.org_a,
            restaurant=self.rest_a,
            category=self.cat,
            name="Paneer Pizza",
            base_price=Decimal("400.00"),
            tax_profile=self.gst_profile,
        )
        self.var_large = MenuItemVariant.objects.create(
            menu_item=self.pizza, name="Large", price_delta=Decimal("100.00")
        )
        self.grp_crust = CustomizationGroup.objects.create(
            menu_item=self.pizza, name="Crust", is_required=True, max_selections=1
        )
        self.opt_thin = CustomizationOption.objects.create(
            group=self.grp_crust, name="Thin Crust", price_delta=Decimal("0.00")
        )
        self.addon_dip = MenuItemAddon.objects.create(
            menu_item=self.pizza, name="Garlic Dip", price=Decimal("50.00")
        )
        self.out_of_stock = MenuItem.objects.create(
            organization=self.org_a,
            restaurant=self.rest_a,
            category=self.cat,
            name="Sold Out Pasta",
            base_price=Decimal("250.00"),
            is_available=False,
        )

    def _auth(self, email: str):
        resp = self.client.post(
            "/api/v1/auth/login/",
            {"email": email, "password": "StrongPassword!123"},
            format="json",
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['access']}")

    def test_order_creation_gst_snapshot_and_out_of_stock_rejection(self):
        self._auth("cashier@alpha.com")

        # Out-of-stock item rejected
        bad = self.client.post(
            f"/api/v1/pos/orders/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {"items": [{"menu_item_id": str(self.out_of_stock.id), "quantity": 1}]},
            format="json",
        )
        self.assertEqual(bad.status_code, status.HTTP_400_BAD_REQUEST)

        # Valid order: 2x (400 + 100 Large + 50 Dip) = 1100.00 subtotal + 5% GST (27.50 CGST + 27.50 SGST = 55.00) = 1155.00
        resp = self.client.post(
            f"/api/v1/pos/orders/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {
                "idempotency_key": "pos-ord-001",
                "order_type": "dine_in",
                "table_reference": "T-04",
                "items": [
                    {
                        "menu_item_id": str(self.pizza.id),
                        "variant_id": str(self.var_large.id),
                        "customization_option_ids": [str(self.opt_thin.id)],
                        "addons": [{"addon_id": str(self.addon_dip.id), "quantity": 1}],
                        "quantity": 2,
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data["subtotal"], "1100.00")
        self.assertEqual(resp.data["tax_total"], "55.00")
        self.assertEqual(resp.data["total_amount"], "1155.00")
        self.assertEqual(len(resp.data["tax_lines"]), 2)

        # Idempotent replay returns same order
        replay = self.client.post(
            f"/api/v1/pos/orders/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {
                "idempotency_key": "pos-ord-001",
                "items": [{"menu_item_id": str(self.pizza.id), "quantity": 1}],
            },
            format="json",
        )
        self.assertEqual(replay.status_code, status.HTTP_200_OK)
        self.assertEqual(replay.data["id"], resp.data["id"])

        # Menu price change does not affect historical order snapshot
        self.pizza.base_price = Decimal("999.00")
        self.pizza.save(update_fields=["base_price"])
        fetched = self.client.get(f"/api/v1/pos/orders/{resp.data['id']}/")
        self.assertEqual(fetched.data["total_amount"], "1155.00")
        self.assertTrue(OutboxEvent.objects.filter(event_type="pos.order_created").exists())

    def test_split_payment_idempotency_and_refund_workflow(self):
        self._auth("owner@alpha.com")

        # Create order of 1000.00 (tax-exempt item)
        tea = MenuItem.objects.create(
            organization=self.org_a,
            restaurant=self.rest_a,
            name="Special Thali",
            base_price=Decimal("500.00"),
            is_tax_exempt=True,
        )
        ord_resp = self.client.post(
            f"/api/v1/pos/orders/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {"items": [{"menu_item_id": str(tea.id), "quantity": 2}]},
            format="json",
        )
        order_id = ord_resp.data["id"]
        self.assertEqual(ord_resp.data["total_amount"], "1000.00")

        # Split payment: Cash 400 (tendered 500 -> change 100) + UPI 600 = 1000
        pay_resp = self.client.post(
            f"/api/v1/orders/{order_id}/payments/",
            {
                "idempotency_key": "pay-split-1",
                "payments": [
                    {"method": "cash", "amount": "400.00", "tendered_amount": "500.00"},
                    {"method": "upi", "amount": "600.00", "external_reference": "UPI-9988"},
                ],
            },
            format="json",
        )
        self.assertEqual(pay_resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(pay_resp.data["payment_status"], "paid")
        self.assertEqual(pay_resp.data["paid_amount"], "1000.00")
        self.assertEqual(pay_resp.data["payments"][1]["change_amount"], "100.00")

        # Receipt generated
        rcpt = self.client.get(f"/api/v1/orders/{order_id}/receipt/")
        self.assertEqual(rcpt.status_code, status.HTTP_200_OK)
        self.assertEqual(rcpt.data["snapshot"]["paid_amount"], "1000.00")

        # Partial refund 300.00 succeeds; excessive refund 800.00 rejected
        r1 = self.client.post(
            f"/api/v1/orders/{order_id}/refunds/",
            {"amount": "300.00", "reason": "Cold item"},
            format="json",
        )
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED)

        excess = self.client.post(
            f"/api/v1/orders/{order_id}/refunds/",
            {"amount": "800.00", "reason": "Over-refund attempt"},
            format="json",
        )
        self.assertEqual(excess.status_code, status.HTTP_400_BAD_REQUEST)

        # Phase 7 workspace overview reflects the real POS order & refund
        ws = self.client.get(f"/api/v1/workspace/overview/?organization={self.org_a.id}&range=today")
        self.assertEqual(ws.status_code, status.HTTP_200_OK)
        self.assertEqual(ws.data["kpis"]["gross_revenue"], 1000.0)
        self.assertEqual(ws.data["kpis"]["net_revenue"], 700.0)

    def test_cross_branch_and_unauthorized_refund_rejected(self):
        self._auth("owner@alpha.com")
        tea = MenuItem.objects.create(
            organization=self.org_a,
            restaurant=self.rest_a,
            name="Chai",
            base_price=Decimal("100.00"),
            is_tax_exempt=True,
        )
        ord_a2 = self.client.post(
            f"/api/v1/pos/orders/?organization={self.org_a.id}&branch={self.branch_a2.id}",
            {"items": [{"menu_item_id": str(tea.id), "quantity": 1}]},
            format="json",
        )
        order_a2_id = ord_a2.data["id"]

        # Cashier assigned only to branch_a1 cannot access branch_a2 order
        self._auth("cashier@alpha.com")
        forbidden_get = self.client.get(f"/api/v1/pos/orders/{order_a2_id}/")
        self.assertEqual(forbidden_get.status_code, status.HTTP_403_FORBIDDEN)

        # Cashier cannot approve/process refunds
        ord_a1 = self.client.post(
            f"/api/v1/pos/orders/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {"items": [{"menu_item_id": str(tea.id), "quantity": 1}]},
            format="json",
        )
        self.client.post(
            f"/api/v1/orders/{ord_a1.data['id']}/payments/",
            {"method": "cash", "amount": "100.00"},
            format="json",
        )
        unauth_refund = self.client.post(
            f"/api/v1/orders/{ord_a1.data['id']}/refunds/",
            {"amount": "50.00", "reason": "Unauthorized"},
            format="json",
        )
        self.assertEqual(unauth_refund.status_code, status.HTTP_403_FORBIDDEN)
