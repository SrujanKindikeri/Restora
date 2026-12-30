from decimal import Decimal
from unittest.mock import patch
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.analytics.models import ReconciliationRecord
from apps.analytics.projection_services import (
    build_menu_analytics,
    build_sales_analytics,
)
from apps.analytics.reconciliation_services import (
    rebuild_organization_projections,
    run_reconciliation,
)
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
from apps.pos.models import MenuCategory, MenuItem
from apps.pos.services import create_pos_order


class _FakeMongoCollection:
    def __init__(self):
        self.docs = {}

    def create_index(self, *args, **kwargs):
        pass

    def update_one(self, filt, update, upsert=False):
        doc_id = filt["_id"]
        self.docs[doc_id] = {**self.docs.get(doc_id, {}), **update["$set"], "_id": doc_id}

    def find_one(self, filt):
        return self.docs.get(filt["_id"])


class _FakeMongoDb(dict):
    def __getitem__(self, name):
        if name not in self:
            self[name] = _FakeMongoCollection()
        return super().__getitem__(name)


class AnalyticsPhase18Tests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = User.objects.create_user(
            email="an_owner@restora.test",
            password="StrongPassword!123",
            full_name="Analytics Owner",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
        )
        self.org = Organization.objects.create(
            name="Restora Analytics",
            slug="restora-analytics",
            organization_code="AN1",
            owner=self.owner,
            status="active",
        )
        OrganizationMembership.objects.create(
            organization=self.org, user=self.owner, is_owner=True, status="active"
        )
        self.restaurant = Restaurant.objects.create(
            organization=self.org, name="Analytics Bistro", slug="analytics-bistro"
        )
        self.branch = Branch.objects.create(
            organization=self.org, restaurant=self.restaurant, name="Main", code="ANM", timezone="UTC"
        )
        self.cat = MenuCategory.objects.create(
            organization=self.org, restaurant=self.restaurant, name="Mains"
        )
        self.item = MenuItem.objects.create(
            organization=self.org,
            restaurant=self.restaurant,
            category=self.cat,
            name="Signature Bowl",
            base_price=Decimal("300.00"),
        )

    def test_mongo_outage_fallback_and_reconciliation_discrepancy_rebuild(self):
        create_pos_order(
            org=self.org,
            restaurant=self.restaurant,
            branch=self.branch,
            user=self.owner,
            data={"items": [{"menu_item_id": str(self.item.id), "quantity": 2}], "place_immediately": True},
        )

        # 1. MongoDB unavailable -> falls back to PostgreSQL cleanly
        with patch("apps.analytics.projection_services.get_mongo_database", return_value=None), patch(
            "apps.analytics.reconciliation_services.get_mongo_database", return_value=None
        ):
            sales = build_sales_analytics(org=self.org)
            self.assertEqual(sales["projection_source"], "postgresql_fallback")
            self.assertEqual(sales["net_sales"], "600.00")
            rec = run_reconciliation(org=self.org, user=self.owner)
            self.assertEqual(rec.status, ReconciliationRecord.Status.MONGO_UNAVAILABLE)

        # 2. Fake MongoDB with deliberate discrepancy -> detected -> rebuild -> matched
        cache.clear()
        fake_db = _FakeMongoDb()
        with patch("apps.analytics.projection_services.get_mongo_database", return_value=fake_db), patch(
            "apps.analytics.reconciliation_services.get_mongo_database", return_value=fake_db
        ):
            sales = build_sales_analytics(org=self.org)
            self.assertEqual(sales["projection_source"], "mongodb")

            # Introduce deliberate discrepancy in MongoDB projection
            for doc in fake_db["sales_analytics"].docs.values():
                doc["order_count"] = 99
                doc["net_sales"] = "9999.00"

            disc_rec = run_reconciliation(org=self.org, user=self.owner)
            self.assertEqual(disc_rec.status, ReconciliationRecord.Status.DISCREPANCY)
            self.assertEqual(len(disc_rec.discrepancies), 2)

            rebuild_organization_projections(org=self.org)
            matched_rec = run_reconciliation(org=self.org, user=self.owner)
            self.assertEqual(matched_rec.status, ReconciliationRecord.Status.MATCHED)

    def test_menu_analytics_and_cross_tenant_isolation(self):
        create_pos_order(
            org=self.org,
            restaurant=self.restaurant,
            branch=self.branch,
            user=self.owner,
            data={"items": [{"menu_item_id": str(self.item.id), "quantity": 3}], "place_immediately": True},
        )
        menu_an = build_menu_analytics(org=self.org)
        self.assertEqual(menu_an["top_products"][0]["product_name"], "Signature Bowl")
        self.assertEqual(menu_an["top_products"][0]["quantity_sold"], 3)

        # Ordinary org admin cannot access platform analytics
        client = APIClient()
        client.force_authenticate(user=self.owner)
        self.assertEqual(client.get("/api/v1/analytics/platform/usage/").status_code, 403)

        # Cross-tenant isolation
        outsider = User.objects.create_user(
            email="outsider_an@restora.test",
            password="StrongPassword!123",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
        )
        other_org = Organization.objects.create(
            name="Other Analytics Org", slug="other-an-org", organization_code="OAO", owner=outsider, status="active"
        )
        OrganizationMembership.objects.create(
            organization=other_org, user=outsider, is_owner=True, status="active"
        )
        out_client = APIClient()
        out_client.force_authenticate(user=outsider)
        self.assertEqual(
            out_client.get(f"/api/v1/analytics/workspace/sales/?organization={self.org.id}").status_code,
            403,
        )
