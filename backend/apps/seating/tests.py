from datetime import timedelta
from unittest.mock import patch
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.access_control.models import BranchAccessAssignment
from apps.accounts.models import User
from apps.accounts.throttles import LoginRateThrottle
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
from apps.seating.models import (
    DiningSession,
    Reservation,
    ReservationNotificationLog,
    RestaurantTable,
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
class Phase9SeatingAndReservationsTests(APITestCase):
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

        self.t1 = RestaurantTable.objects.create(
            organization=self.org_a,
            restaurant=self.rest_a,
            branch=self.branch_a1,
            table_number="T-01",
            capacity=2,
        )
        self.t2 = RestaurantTable.objects.create(
            organization=self.org_a,
            restaurant=self.rest_a,
            branch=self.branch_a1,
            table_number="T-02",
            capacity=4,
        )
        self.t3 = RestaurantTable.objects.create(
            organization=self.org_a,
            restaurant=self.rest_a,
            branch=self.branch_a1,
            table_number="T-03",
            capacity=4,
        )
        self.tb1 = RestaurantTable.objects.create(
            organization=self.org_b,
            restaurant=self.rest_b,
            branch=self.branch_b1,
            table_number="B-01",
            capacity=4,
        )

    def _auth(self, email: str):
        resp = self.client.post(
            "/api/v1/auth/login/",
            {"email": email, "password": "StrongPassword!123"},
            format="json",
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['access']}")

    def test_walkin_seating_transfer_close_cleaning_and_deactivation_guard(self):
        self._auth("owner@alpha.com")

        # Cannot seat 4 guests at 2-seat table T-01
        too_big = self.client.post(
            f"/api/v1/dining-sessions/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {"table_ids": [str(self.t1.id)], "guest_count": 4, "customer_name": "Walk-in"},
            format="json",
        )
        self.assertEqual(too_big.status_code, status.HTTP_400_BAD_REQUEST)

        # Seat 2 guests at T-01
        seat_resp = self.client.post(
            f"/api/v1/dining-sessions/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {"table_ids": [str(self.t1.id)], "guest_count": 2, "customer_name": "Walk-in Party"},
            format="json",
        )
        self.assertEqual(seat_resp.status_code, status.HTTP_201_CREATED)
        session_id = seat_resp.data["id"]

        self.t1.refresh_from_db()
        self.assertEqual(self.t1.status, RestaurantTable.Status.SEATED)

        # Cannot deactivate table with active session
        deact_fail = self.client.post(f"/api/v1/tables/{self.t1.id}/deactivate/")
        self.assertEqual(deact_fail.status_code, status.HTTP_400_BAD_REQUEST)

        # Cannot seat another party at T-01
        double_seat = self.client.post(
            f"/api/v1/dining-sessions/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {"table_ids": [str(self.t1.id)], "guest_count": 2},
            format="json",
        )
        self.assertEqual(double_seat.status_code, status.HTTP_400_BAD_REQUEST)

        # Atomic transfer from T-01 to T-02
        xfer = self.client.post(
            "/api/v1/tables/transfer/",
            {"session_id": session_id, "target_table_ids": [str(self.t2.id)], "reason": "Window seat"},
            format="json",
        )
        self.assertEqual(xfer.status_code, status.HTTP_200_OK)
        self.t1.refresh_from_db()
        self.t2.refresh_from_db()
        self.assertEqual(self.t1.status, RestaurantTable.Status.CLEANING)
        self.assertEqual(self.t2.status, RestaurantTable.Status.SEATED)

        # Close session -> T-02 moves to cleaning
        close_resp = self.client.post(f"/api/v1/dining-sessions/{session_id}/close/")
        self.assertEqual(close_resp.status_code, status.HTTP_200_OK)
        self.t2.refresh_from_db()
        self.assertEqual(self.t2.status, RestaurantTable.Status.CLEANING)

    def test_reservation_conflict_prevention_and_seating_conversion(self):
        self._auth("owner@alpha.com")
        start = (timezone.now() + timedelta(hours=3)).replace(microsecond=0)

        r1 = self.client.post(
            f"/api/v1/reservations/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {
                "customer_name": "Priya Sharma",
                "customer_phone": "+919876543210",
                "party_size": 4,
                "start_at": start.isoformat(),
                "duration_minutes": 90,
                "table_ids": [str(self.t2.id)],
            },
            format="json",
        )
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED)
        resv_id = r1.data["id"]
        self.assertTrue(ReservationNotificationLog.objects.filter(reservation_id=resv_id).exists())

        # Overlapping reservation for T-02 rejected
        overlap = self.client.post(
            f"/api/v1/reservations/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {
                "customer_name": "Overlap Guest",
                "customer_phone": "+919999999999",
                "party_size": 2,
                "start_at": (start + timedelta(minutes=30)).isoformat(),
                "duration_minutes": 60,
                "table_ids": [str(self.t2.id)],
            },
            format="json",
        )
        self.assertEqual(overlap.status_code, status.HTTP_400_BAD_REQUEST)

        # Confirm & Seat reservation
        self.client.post(f"/api/v1/reservations/{resv_id}/confirm/")
        seat = self.client.post(f"/api/v1/reservations/{resv_id}/seat/")
        self.assertEqual(seat.status_code, status.HTTP_201_CREATED)
        self.assertEqual(str(seat.data["reservation"]), resv_id)

    def test_table_merge_split_floor_plan_and_cross_tenant_isolation(self):
        self._auth("owner@alpha.com")

        # Merge T-01 (2) + T-03 (4) = 6 capacity
        merge = self.client.post(
            f"/api/v1/tables/merge/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {"table_ids": [str(self.t1.id), str(self.t3.id)], "name": "Party Table"},
            format="json",
        )
        self.assertEqual(merge.status_code, status.HTTP_201_CREATED)
        self.assertEqual(merge.data["combined_capacity"], 6)

        # Floor plan creation & coordinate update
        fp = self.client.post(
            f"/api/v1/floor-plans/?organization={self.org_a.id}&branch={self.branch_a1.id}",
            {"name": "Main Hall"},
            format="json",
        )
        self.assertEqual(fp.status_code, status.HTTP_201_CREATED)
        fp_patch = self.client.patch(
            f"/api/v1/floor-plans/{fp.data['id']}/",
            {"tables": [{"id": str(self.t1.id), "pos_x": 120, "pos_y": 160, "width": 100, "height": 100}]},
            format="json",
        )
        self.assertEqual(fp_patch.status_code, status.HTTP_200_OK)
        self.t1.refresh_from_db()
        self.assertEqual(self.t1.pos_x, 120)

        # Cross-org table access rejected
        forbidden = self.client.get(f"/api/v1/tables/{self.tb1.id}/")
        self.assertEqual(forbidden.status_code, status.HTTP_403_FORBIDDEN)
