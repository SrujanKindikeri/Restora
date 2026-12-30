from decimal import Decimal
from unittest.mock import patch
from django.core import mail
from django.test import TestCase, override_settings
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.notifications.models import (
    NotificationAnnouncement,
    NotificationDelivery,
    NotificationPreference,
    NotificationTemplate,
)
from apps.notifications.providers import TransientProviderError
from apps.notifications.services import dispatch_notification, process_delivery, publish_announcement
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
from apps.pos.models import MenuCategory, MenuItem
from apps.pos.services import create_pos_order
from apps.workspace.models import OperationalNotification


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class NotificationsPhase17Tests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="notif_owner@restora.test",
            password="StrongPassword!123",
            full_name="Notif Owner",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
        )
        self.org = Organization.objects.create(
            name="Restora Notif Group",
            slug="restora-notif-group",
            organization_code="NTF1",
            owner=self.owner,
            status="active",
        )
        OrganizationMembership.objects.create(
            organization=self.org, user=self.owner, is_owner=True, status="active"
        )
        self.restaurant = Restaurant.objects.create(
            organization=self.org, name="Notif Bistro", slug="notif-bistro"
        )
        self.branch = Branch.objects.create(
            organization=self.org, restaurant=self.restaurant, name="Main", code="NTFM", timezone="UTC"
        )

    def test_idempotent_dispatch_template_html_escape_and_email_delivery(self):
        NotificationTemplate.objects.create(
            organization=self.org,
            name="Order Ready Email",
            event_type="order.ready",
            channel="email",
            subject_template="Order {{ order_number }} Ready",
            body_template="Hello {{ customer_name }}, order {{ order_number }} is ready!",
        )

        ev1, dup1 = dispatch_notification(
            event_type="order.ready",
            category="orders",
            idempotency_key="order-ready:101",
            subject="Fallback",
            body="Fallback",
            organization=self.org,
            branch=self.branch,
            recipient_user=self.owner,
            channels=["in_app", "email"],
            context={"order_number": "ORD-101", "customer_name": "<script>alert(1)</script>"},
        )
        self.assertFalse(dup1)
        ev2, dup2 = dispatch_notification(
            event_type="order.ready",
            category="orders",
            idempotency_key="order-ready:101",
            subject="Fallback",
            body="Fallback",
            organization=self.org,
            branch=self.branch,
            recipient_user=self.owner,
            channels=["in_app", "email"],
        )
        self.assertTrue(dup2)
        self.assertEqual(ev1.id, ev2.id)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("&lt;script&gt;", mail.outbox[0].body)
        self.assertEqual(
            OperationalNotification.objects.filter(
                organization=self.org, resource_type="order.ready"
            ).count(),
            1,
        )

    def test_retry_backoff_permanent_failure_and_sms_unconfigured(self):
        ev, _ = dispatch_notification(
            event_type="sms.alert",
            category="inventory",
            idempotency_key="sms-test-1",
            subject="Low Stock",
            body="Chicken low",
            organization=self.org,
            recipient_phone="+919876543210",
            channels=["sms"],
            deliver_sync=False,
        )
        # Enable SMS preference so delivery is created
        NotificationPreference.objects.create(
            organization=self.org, user=None, category="inventory", sms_enabled=True
        )
        ev2, _ = dispatch_notification(
            event_type="sms.alert",
            category="inventory",
            idempotency_key="sms-test-2",
            subject="Low Stock",
            body="Chicken low",
            organization=self.org,
            recipient_phone="+919876543210",
            channels=["sms"],
            deliver_sync=True,
        )
        sms_deliv = ev2.deliveries.first()
        self.assertEqual(sms_deliv.status, NotificationDelivery.Status.PERMANENTLY_FAILED)
        self.assertIn("No SMS provider", sms_deliv.error_message)

        # Transient email error triggers exponential backoff retry then permanently_failed after max_retries
        ev3, _ = dispatch_notification(
            event_type="email.retry",
            category="orders",
            idempotency_key="email-retry-1",
            subject="Test",
            body="Body",
            organization=self.org,
            recipient_email="user@test.com",
            channels=["email"],
            deliver_sync=False,
        )
        deliv = ev3.deliveries.first()
        with patch("apps.notifications.services.send_email", side_effect=TransientProviderError("SMTP timeout")):
            process_delivery(deliv)
            self.assertEqual(deliv.status, NotificationDelivery.Status.RETRY_SCHEDULED)
            self.assertIsNotNone(deliv.next_retry_at)
            process_delivery(deliv)
            process_delivery(deliv)
            self.assertEqual(deliv.status, NotificationDelivery.Status.PERMANENTLY_FAILED)

    def test_security_preference_cannot_be_disabled_and_pos_order_hook(self):
        client = APIClient()
        client.force_authenticate(user=self.owner)
        resp = client.post(
            f"/api/v1/notifications/preferences/?organization={self.org.id}",
            {"category": "security", "in_app_enabled": False, "email_enabled": False},
            format="json",
        )
        self.assertEqual(resp.status_code, 400)

        cat = MenuCategory.objects.create(organization=self.org, restaurant=self.restaurant, name="Sides")
        item = MenuItem.objects.create(
            organization=self.org, restaurant=self.restaurant, category=cat, name="Fries", base_price=Decimal("120.00")
        )
        create_pos_order(
            org=self.org,
            restaurant=self.restaurant,
            branch=self.branch,
            user=self.owner,
            data={"items": [{"menu_item_id": str(item.id), "quantity": 1}], "place_immediately": True},
        )
        self.assertTrue(
            OperationalNotification.objects.filter(
                organization=self.org, resource_type="pos.order_placed"
            ).exists()
        )

    def test_announcement_permissions_and_tenant_isolation(self):
        # Org admin cannot publish platform-wide announcement
        ann = NotificationAnnouncement.objects.create(
            scope=NotificationAnnouncement.Scope.PLATFORM,
            title="Platform Maintenance",
            message="Scheduled maintenance",
            created_by=self.owner,
        )
        client = APIClient()
        client.force_authenticate(user=self.owner)
        resp = client.post(f"/api/v1/notifications/announcements/{ann.id}/publish/")
        self.assertEqual(resp.status_code, 403)

        # Cross-tenant isolation on delivery history
        outsider = User.objects.create_user(
            email="outsider_notif@restora.test",
            password="StrongPassword!123",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
        )
        other_org = Organization.objects.create(
            name="Other Notif Org", slug="other-notif-org", organization_code="ONO", owner=outsider, status="active"
        )
        OrganizationMembership.objects.create(
            organization=other_org, user=outsider, is_owner=True, status="active"
        )
        out_client = APIClient()
        out_client.force_authenticate(user=outsider)
        self.assertEqual(
            out_client.get(f"/api/v1/notifications/history/?organization={self.org.id}").status_code,
            403,
        )
