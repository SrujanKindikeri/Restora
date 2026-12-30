import json
from django.test import TestCase
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.enterprise.models import (
    ApiKey,
    BackupRecord,
    FeatureEntitlement,
    Integration,
    SystemConfiguration,
    WebhookEndpoint,
    Workflow,
)
from apps.enterprise.services import (
    create_backup_record,
    create_custom_role,
    decrypt_secret,
    encrypt_secret,
    enqueue_webhook_deliveries,
    evaluate_entitlement,
    execute_workflows_for_event,
    process_csv_import,
    resolve_effective_config,
    sign_webhook_payload,
    validate_webhook_url,
    verify_backup_record,
    verify_webhook_signature,
)
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
from apps.workspace.models import OperationalNotification


class EnterprisePhase19Tests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="ent_owner@restora.test",
            password="StrongPassword!123",
            full_name="Ent Owner",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
        )
        self.super_admin = User.objects.create_user(
            email="ent_super@restora.test",
            password="StrongPassword!123",
            full_name="Super Admin",
            access_level=User.AccessLevel.PLATFORM_SUPER_ADMIN,
        )
        self.org = Organization.objects.create(
            name="Restora Enterprise",
            slug="restora-enterprise",
            organization_code="ENT1",
            owner=self.owner,
            status="active",
        )
        OrganizationMembership.objects.create(
            organization=self.org, user=self.owner, is_owner=True, status="active"
        )
        self.restaurant = Restaurant.objects.create(
            organization=self.org, name="Ent Bistro", slug="ent-bistro"
        )
        self.branch = Branch.objects.create(
            organization=self.org, restaurant=self.restaurant, name="Main", code="ENTM", timezone="UTC"
        )

    def test_custom_role_blocks_platform_permissions(self):
        with self.assertRaises(PermissionDenied):
            create_custom_role(
                organization=self.org,
                name="Fake Super",
                scope="organization",
                permission_codes=["platform.organizations.manage"],
                user=self.owner,
            )
        role = create_custom_role(
            organization=self.org,
            name="Shift Lead",
            scope="branch",
            permission_codes=["branch.orders.view", "inventory.view"],
            user=self.owner,
        )
        self.assertEqual(role.role_permissions.count(), 2)

    def test_ssrf_webhook_hmac_verification_and_encrypted_secrets(self):
        with self.assertRaises(ValidationError):
            validate_webhook_url("http://example.com/hook")
        with self.assertRaises(ValidationError):
            validate_webhook_url("https://127.0.0.1/hook")
        with self.assertRaises(ValidationError):
            validate_webhook_url("https://10.0.0.5/hook")

        validate_webhook_url("https://hooks.example.com/restora")

        ep = WebhookEndpoint.objects.create(
            organization=self.org,
            url="https://hooks.example.com/restora",
            events=["order.created"],
            signing_secret="whsec_test123",
            created_by=self.owner,
        )
        d1 = enqueue_webhook_deliveries(
            organization=self.org,
            event_type="order.created",
            payload={"order_id": "123"},
            event_id="evt-1",
        )
        # Idempotent retry
        d2 = enqueue_webhook_deliveries(
            organization=self.org,
            event_type="order.created",
            payload={"order_id": "123"},
            event_id="evt-1",
        )
        self.assertEqual(d1[0].id, d2[0].id)

        payload_bytes = json.dumps({"order_id": "123"}, sort_keys=True).encode("utf-8")
        self.assertTrue(
            verify_webhook_signature(
                secret="whsec_test123",
                timestamp_str=d1[0].timestamp_header,
                payload_bytes=payload_bytes,
                signature=d1[0].signature_hmac,
            )
        )

        cipher = encrypt_secret("sk_live_secret_token")
        self.assertNotIn("sk_live_secret_token", cipher)
        self.assertEqual(decrypt_secret(cipher), "sk_live_secret_token")

        client = APIClient()
        client.force_authenticate(user=self.owner)
        resp = client.post(
            f"/api/v1/enterprise/integrations/?organization={self.org.id}",
            {"name": "Razorpay", "category": "payment", "provider_key": "razorpay", "secret": "rzp_secret"},
            format="json",
        )
        self.assertEqual(resp.status_code, 201)
        self.assertNotIn("rzp_secret", str(resp.data))
        self.assertTrue(resp.data["has_secret"])

    def test_workflow_idempotency_csv_import_and_hierarchy(self):
        wf = Workflow.objects.create(
            organization=self.org,
            branch=self.branch,
            name="Low Stock Alert Workflow",
            trigger_event="inventory.low_stock",
            actions=[{"type": "send_notification", "subject": "Workflow Alert", "body": "Restock needed"}],
            created_by=self.owner,
        )
        ex1 = execute_workflows_for_event(
            organization=self.org, trigger_event="inventory.low_stock", event_id="ev-99", payload={}
        )
        ex2 = execute_workflows_for_event(
            organization=self.org, trigger_event="inventory.low_stock", event_id="ev-99", payload={}
        )
        self.assertEqual(ex1[0].id, ex2[0].id)
        self.assertEqual(
            OperationalNotification.objects.filter(
                organization=self.org, resource_type="workflow.inventory.low_stock"
            ).count(),
            1,
        )

        # CSV import with valid + invalid row
        csv_text = "full_name,phone,email\nVikram Rao,+919800000001,vikram@test.com\n,+919800000002,bad@test.com\n"
        job = process_csv_import(
            organization=self.org,
            entity_type="customers",
            csv_text=csv_text,
            file_name="cust.csv",
            user=self.owner,
        )
        self.assertEqual(job.status, "partial")
        self.assertEqual(job.imported_rows, 1)
        self.assertEqual(job.failed_rows, 1)

        # Config hierarchy & Entitlements
        SystemConfiguration.objects.create(
            scope=SystemConfiguration.Scope.PLATFORM, key="pos_limits", value={"max_discount": 20, "currency": "INR"}
        )
        SystemConfiguration.objects.create(
            scope=SystemConfiguration.Scope.ORGANIZATION, organization=self.org, key="pos_limits", value={"max_discount": 15}
        )
        eff = resolve_effective_config(key="pos_limits", organization=self.org)
        self.assertEqual(eff["max_discount"], 15)
        self.assertEqual(eff["currency"], "INR")

        FeatureEntitlement.objects.create(
            organization=self.org, feature_key="webhooks", is_enabled=True, usage_limit=5, current_usage=2
        )
        self.assertTrue(evaluate_entitlement(organization=self.org, feature_key="webhooks")["allowed"])

    def test_backup_verification_and_platform_admin_only_restriction(self):
        client = APIClient()
        client.force_authenticate(user=self.owner)
        # Org admin cannot trigger platform backups
        self.assertEqual(client.post("/api/v1/enterprise/backups/").status_code, 403)

        admin_client = APIClient()
        admin_client.force_authenticate(user=self.super_admin)
        b_resp = admin_client.post("/api/v1/enterprise/backups/", {"scope": "postgresql"}, format="json")
        self.assertEqual(b_resp.status_code, 201)
        v_resp = admin_client.post(f"/api/v1/enterprise/backups/{b_resp.data['id']}/verify/")
        self.assertEqual(v_resp.status_code, 200)
        self.assertEqual(v_resp.data["status"], "verified")
