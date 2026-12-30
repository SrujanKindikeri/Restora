from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.accounts.throttles import LoginRateThrottle
from apps.kitchen.models import (
    KitchenOperationalAlert,
    KitchenStation,
    KitchenTicket,
    KitchenTicketItem,
    MenuItemStationAssignment,
)
from apps.kitchen.services import evaluate_delayed_tickets, generate_kitchen_tickets_for_order
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
from apps.pos.models import MenuItem
from apps.workspace.models import OperationalNotification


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
class Phase10KitchenDisplayTests(APITestCase):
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
        self.rest_b = Restaurant.objects.create(organization=self.org_b, name="Beta Grill", slug="beta-grill")
        self.branch_a1 = Branch.objects.create(
            organization=self.org_a, restaurant=self.rest_a, name="Alpha Main", code="A1"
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

        self.grill = KitchenStation.objects.create(
            organization=self.org_a, restaurant=self.rest_a, branch=self.branch_a1, name="Grill", code="GRL", default_prep_minutes=12
        )
        self.bar = KitchenStation.objects.create(
            organization=self.org_a, restaurant=self.rest_a, branch=self.branch_a1, name="Beverage", code="BEV", default_prep_minutes=5
        )
        self.burger = MenuItem.objects.create(
            organization=self.org_a, restaurant=self.rest_a, name="Chicken Burger", base_price=Decimal("250.00"), is_tax_exempt=True
        )
        self.coffee = MenuItem.objects.create(
            organization=self.org_a, restaurant=self.rest_a, name="Cold Coffee", base_price=Decimal("120.00"), is_tax_exempt=True
        )
        MenuItemStationAssignment.objects.create(
            organization=self.org_a, menu_item=self.burger, station=self.grill, prep_time_minutes=12
        )
        MenuItemStationAssignment.objects.create(
            organization=self.org_a, menu_item=self.coffee, station=self.bar, prep_time_minutes=5
        )

    def _auth(self, email: str):
        resp = self.client.post(
            "/api/v1/auth/login/",
            {"email": email, "password": "StrongPassword!123"},
            format="json",
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['access']}")

    def test_pos_order_routes_to_multiple_stations_idempotently_and_coordinates_readiness(self):
        self._auth("owner@alpha.com")

        ord_resp = self.client.post(
            f"/api/v1/pos/orders/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {
                "items": [
                    {"menu_item_id": str(self.burger.id), "quantity": 1},
                    {"menu_item_id": str(self.coffee.id), "quantity": 1},
                ]
            },
            format="json",
        )
        self.assertEqual(ord_resp.status_code, status.HTTP_201_CREATED)
        order_id = ord_resp.data["id"]

        # Two station tickets generated (Grill + Beverage)
        tickets = KitchenTicket.objects.filter(order_id=order_id)
        self.assertEqual(tickets.count(), 2)

        # Idempotency: calling generator again does not duplicate tickets
        generate_kitchen_tickets_for_order(tickets.first().order)
        self.assertEqual(KitchenTicket.objects.filter(order_id=order_id).count(), 2)

        grill_ticket = tickets.get(station=self.grill)
        bar_ticket = tickets.get(station=self.bar)
        burger_item = grill_ticket.items.first()
        coffee_item = bar_ticket.items.first()

        # Start & mark Beverage ready -> Order NOT fully ready yet
        self.client.post(f"/api/v1/kitchen/items/{coffee_item.id}/start/")
        self.client.post(f"/api/v1/kitchen/items/{coffee_item.id}/ready/")
        self.assertFalse(
            OperationalNotification.objects.filter(resource_type="order_ready", resource_id=order_id).exists()
        )

        # Start & mark Grill ready -> Full order ready notification dispatched!
        self.client.post(f"/api/v1/kitchen/items/{burger_item.id}/start/")
        self.client.post(f"/api/v1/kitchen/items/{burger_item.id}/ready/")
        self.assertTrue(
            OperationalNotification.objects.filter(resource_type="order_ready", resource_id=order_id).exists()
        )

    def test_delay_detection_priority_and_order_cancellation(self):
        self._auth("owner@alpha.com")

        ord_resp = self.client.post(
            f"/api/v1/pos/orders/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {"items": [{"menu_item_id": str(self.burger.id), "quantity": 1}]},
            format="json",
        )
        order_id = ord_resp.data["id"]
        ticket = KitchenTicket.objects.get(order_id=order_id)

        # Simulate overdue ticket (started 20 mins ago, target 12m)
        KitchenTicket.objects.filter(id=ticket.id).update(
            created_at=timezone.now() - timedelta(minutes=20)
        )
        flagged = evaluate_delayed_tickets(branch=self.branch_a1)
        self.assertEqual(flagged, 1)
        self.assertTrue(KitchenOperationalAlert.objects.filter(ticket=ticket, alert_type="delayed").exists())

        # Priority update
        prio = self.client.post(
            f"/api/v1/kitchen/tickets/{ticket.id}/priority/",
            {"priority": "urgent", "reason": "VIP guest waiting"},
            format="json",
        )
        self.assertEqual(prio.status_code, status.HTTP_200_OK)
        self.assertEqual(prio.data["priority"], "urgent")

        # Cancelling POS order cancels kitchen ticket
        self.client.post(f"/api/v1/orders/{order_id}/cancel/", {"reason": "Guest left"}, format="json")
        ticket.refresh_from_db()
        self.assertEqual(ticket.status, KitchenTicket.Status.CANCELLED)

    def test_cross_organization_kitchen_isolation(self):
        other_station = KitchenStation.objects.create(
            organization=self.org_b, restaurant=self.rest_b, branch=self.branch_b1, name="Beta Grill", code="BGRL"
        )
        self._auth("owner@alpha.com")
        resp = self.client.patch(
            f"/api/v1/kitchen/stations/{other_station.id}/",
            {"name": "Hacked Station"},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)
