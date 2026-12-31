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


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    EMAIL_HOST="smtp.gmail.com",
    EMAIL_PORT=587,
    EMAIL_USE_TLS=True,
    EMAIL_HOST_USER="restora-test@gmail.com",
    EMAIL_HOST_PASSWORD="super-secret-app-password",
    DEFAULT_FROM_EMAIL="Restora <restora-test@gmail.com>",
    FRONTEND_URL="https://app.restora.example.com",
    RUNNING_TESTS=True,
)
class GmailSmtpEmailIntegrationTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(
            name="Gmail Test Org", slug="gmail-test-org", organization_code="GTO", status="active"
        )
        self.org_admin = User.objects.create_user(
            email="orgadmin@gmailtest.com",
            password="StrongPassword!123",
            full_name="Org Admin",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
            organization=self.org,
            is_active=True,
        )
        self.platform_admin = User.objects.create_superuser(
            email="platform@restora.app",
            password="StrongPassword!123",
            full_name="Platform Admin",
        )

    def test_html_plain_text_branding_and_duplicate_prevention(self):
        mail.outbox.clear()
        ev, dup1 = dispatch_notification(
            event_type="order_confirmation",
            category="orders",
            idempotency_key="order-confirm-unique-1",
            subject="Order #1001 Confirmed",
            body="Your order <script>alert(1)</script> is confirmed.",
            organization=self.org,
            recipient_email="guest@example.com",
            channels=["email"],
            context={"organization_name": "Bistro Alpha"},
        )
        self.assertFalse(dup1)
        self.assertEqual(len(mail.outbox), 1)
        msg = mail.outbox[0]
        self.assertIn("Restora — Run Your Restaurant Smarter.", msg.body)
        self.assertEqual(len(msg.alternatives), 1)
        html_alt = msg.alternatives[0][0]
        self.assertIn("Restora — Run Your Restaurant Smarter.", html_alt)
        self.assertNotIn("<script>alert(1)</script>", html_alt)

        # Duplicate idempotency key & Celery task retry guard
        _, dup2 = dispatch_notification(
            event_type="order_confirmation",
            category="orders",
            idempotency_key="order-confirm-unique-1",
            subject="Order #1001 Confirmed",
            body="Duplicate",
            organization=self.org,
            recipient_email="guest@example.com",
            channels=["email"],
        )
        self.assertTrue(dup2)
        from apps.notifications.tasks import deliver_notification_task

        deliv = ev.deliveries.get(channel="email")
        res = deliver_notification_task(str(deliv.id))
        self.assertEqual(res["status"], "skipped_already_terminal")
        self.assertEqual(len(mail.outbox), 1)

    def test_smtp_auth_failure_timeout_retry_and_header_injection(self):
        import smtplib
        from apps.notifications.services import process_delivery

        # Invalid credentials -> permanent failure (no retries)
        with patch(
            "apps.notifications.providers.EmailMultiAlternatives.send",
            side_effect=smtplib.SMTPAuthenticationError(535, b"Bad credentials"),
        ):
            ev, _ = dispatch_notification(
                event_type="system_alert",
                category="system",
                idempotency_key="auth-fail-1",
                subject="Test",
                body="Body",
                recipient_email="user@example.com",
                channels=["email"],
            )
            deliv = ev.deliveries.get(channel="email")
            self.assertEqual(deliv.status, NotificationDelivery.Status.PERMANENTLY_FAILED)

        # Timeout -> transient retry_scheduled -> recovery on retry
        with patch(
            "apps.notifications.providers.EmailMultiAlternatives.send",
            side_effect=TimeoutError("SMTP timed out"),
        ):
            ev2, _ = dispatch_notification(
                event_type="system_alert",
                category="system",
                idempotency_key="timeout-retry-1",
                subject="Test Timeout",
                body="Body",
                recipient_email="user@example.com",
                channels=["email"],
            )
            deliv2 = ev2.deliveries.get(channel="email")
            self.assertEqual(deliv2.status, NotificationDelivery.Status.RETRY_SCHEDULED)

        process_delivery(deliv2)
        deliv2.refresh_from_db()
        self.assertEqual(deliv2.status, NotificationDelivery.Status.SENT)

        # Header injection -> permanent failure
        ev3, _ = dispatch_notification(
            event_type="system_alert",
            category="system",
            idempotency_key="header-inj-1",
            subject="Bad\r\nBcc: evil@attacker.com",
            body="Body",
            recipient_email="user@example.com",
            channels=["email"],
        )
        self.assertEqual(
            ev3.deliveries.get(channel="email").status,
            NotificationDelivery.Status.PERMANENTLY_FAILED,
        )

    def test_password_reset_dispatches_email_and_admin_endpoints_redact_secrets(self):
        mail.outbox.clear()
        anon = APIClient()
        resp = anon.post(
            "/api/v1/auth/forgot-password/",
            {"email": "orgadmin@gmailtest.com"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertNotIn("token", resp.data)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("https://app.restora.example.com/reset-password?token=", mail.outbox[0].body)

        # Unauthorized org admin gets 403 on email admin endpoints
        org_client = APIClient()
        org_client.force_authenticate(user=self.org_admin)
        self.assertEqual(org_client.get("/api/v1/notifications/email/status/").status_code, 403)
        self.assertEqual(org_client.post("/api/v1/notifications/email/test/").status_code, 403)

        # Platform super admin sees sanitized SMTP status (never password) and can send test email
        admin_client = APIClient()
        admin_client.force_authenticate(user=self.platform_admin)
        status_resp = admin_client.get("/api/v1/notifications/email/status/")
        self.assertEqual(status_resp.status_code, 200)
        self.assertTrue(status_resp.data["smtp"]["password_configured"])
        self.assertNotIn("super-secret-app-password", str(status_resp.data))

        test_resp = admin_client.post(
            "/api/v1/notifications/email/test/",
            {"recipient_email": "verify@example.com"},
            format="json",
        )
        self.assertEqual(test_resp.status_code, 200)
        self.assertEqual(test_resp.data["status"], NotificationDelivery.Status.SENT)
