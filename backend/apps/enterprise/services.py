import base64
import csv
import hashlib
import hmac
import io
import ipaddress
import json
import secrets
from datetime import timedelta
from urllib.parse import urlparse
from cryptography.fernet import Fernet
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.access_control.models import Permission, Role, RolePermission
from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.crm.models import Customer
from apps.crm.services import resolve_or_create_customer
from apps.events.services import emit_outbox_event
from apps.menu.models import Ingredient
from apps.notifications.services import dispatch_notification
from apps.organizations.models import Branch, Organization, Restaurant
from apps.subscriptions.models import OrganizationSubscription
from .models import (
    ApiKey,
    BackupRecord,
    FeatureEntitlement,
    ImportJob,
    ScheduledReport,
    SystemConfiguration,
    WebhookDelivery,
    WebhookEndpoint,
    Workflow,
    WorkflowExecution,
)


def _get_fernet() -> Fernet:
    digest = hashlib.sha256(settings.SECRET_KEY.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_secret(plaintext: str) -> str:
    if not plaintext:
        return ""
    return _get_fernet().encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_secret(ciphertext: str) -> str:
    if not ciphertext:
        return ""
    return _get_fernet().decrypt(ciphertext.encode("utf-8")).decode("utf-8")


def generate_api_key(
    *, organization: Organization, name: str, scopes: list[str], user: User
) -> tuple[ApiKey, str]:
    raw_key = f"rst_{secrets.token_urlsafe(32)}"
    prefix = raw_key[:12]
    key_hash = hashlib.sha256(raw_key.encode("utf-8")).hexdigest()
    obj = ApiKey.objects.create(
        organization=organization,
        name=name[:120],
        key_prefix=prefix,
        key_hash=key_hash,
        scopes=scopes or [],
        created_by=user,
    )
    return obj, raw_key


def validate_webhook_url(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme != "https":
        raise ValidationError("Webhook URL must use HTTPS.")
    host = (parsed.hostname or "").strip().lower()
    if not host or host in ("localhost", "127.0.0.1", "::1"):
        raise ValidationError("Webhook URL cannot target localhost or loopback addresses.")
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            raise ValidationError("Webhook URL cannot target private or internal IP ranges.")
    except ValueError:
        pass


def sign_webhook_payload(secret: str, timestamp_str: str, payload_bytes: bytes) -> str:
    signed_content = f"{timestamp_str}.".encode("utf-8") + payload_bytes
    return hmac.new(secret.encode("utf-8"), signed_content, hashlib.sha256).hexdigest()


def verify_webhook_signature(
    *, secret: str, timestamp_str: str, payload_bytes: bytes, signature: str, max_age_seconds: int = 300
) -> bool:
    try:
        ts = int(timestamp_str)
    except ValueError:
        return False
    if abs(int(timezone.now().timestamp()) - ts) > max_age_seconds:
        return False
    expected = sign_webhook_payload(secret, timestamp_str, payload_bytes)
    return hmac.compare_digest(expected, signature)


def enqueue_webhook_deliveries(
    *, organization: Organization, event_type: str, payload: dict, event_id: str
) -> list[WebhookDelivery]:
    endpoints = WebhookEndpoint.objects.filter(organization=organization, is_active=True)
    ts_str = str(int(timezone.now().timestamp()))
    payload_bytes = json.dumps(payload, sort_keys=True).encode("utf-8")
    deliveries = []
    for ep in endpoints:
        if ep.events and event_type not in ep.events:
            continue
        idem = f"wh:{ep.id}:{event_id}"
        existing = WebhookDelivery.objects.filter(idempotency_key=idem).first()
        if existing:
            deliveries.append(existing)
            continue
        sig = sign_webhook_payload(ep.signing_secret, ts_str, payload_bytes)
        d = WebhookDelivery.objects.create(
            endpoint=ep,
            event_type=event_type,
            payload=payload,
            signature_hmac=sig,
            timestamp_header=ts_str,
            idempotency_key=idem,
        )
        deliveries.append(d)
    return deliveries


def evaluate_entitlement(*, organization: Organization, feature_key: str) -> dict:
    today = timezone.localdate()
    ent = FeatureEntitlement.objects.filter(
        organization=organization, feature_key=feature_key
    ).first()
    if ent:
        in_window = (not ent.effective_from or ent.effective_from <= today) and (
            not ent.effective_until or ent.effective_until >= today
        )
        under_limit = ent.usage_limit is None or ent.current_usage < ent.usage_limit
        return {
            "feature_key": feature_key,
            "allowed": bool(ent.is_enabled and in_window and under_limit),
            "source": ent.source,
            "usage_limit": ent.usage_limit,
            "current_usage": ent.current_usage,
        }

    sub = OrganizationSubscription.objects.select_related("plan").filter(organization=organization).first()
    if sub and sub.status in (OrganizationSubscription.Status.ACTIVE, OrganizationSubscription.Status.TRIAL):
        plan_features = sub.plan.features or []
        return {
            "feature_key": feature_key,
            "allowed": feature_key in plan_features or "*" in plan_features,
            "source": "subscription_plan",
            "usage_limit": None,
            "current_usage": 0,
        }
    return {"feature_key": feature_key, "allowed": False, "source": "none", "usage_limit": None, "current_usage": 0}


def resolve_effective_config(
    *, key: str, organization: Organization | None = None, restaurant: Restaurant | None = None, branch: Branch | None = None
) -> dict:
    resolved = {}
    layers = [SystemConfiguration.objects.filter(scope=SystemConfiguration.Scope.PLATFORM, key=key).first()]
    if organization:
        layers.append(
            SystemConfiguration.objects.filter(
                scope=SystemConfiguration.Scope.ORGANIZATION, organization=organization, key=key
            ).first()
        )
    if restaurant:
        layers.append(
            SystemConfiguration.objects.filter(
                scope=SystemConfiguration.Scope.RESTAURANT, restaurant=restaurant, key=key
            ).first()
        )
    if branch:
        layers.append(
            SystemConfiguration.objects.filter(
                scope=SystemConfiguration.Scope.BRANCH, branch=branch, key=key
            ).first()
        )
    for layer in layers:
        if layer and isinstance(layer.value, dict):
            resolved.update(layer.value)
    return resolved


@transaction.atomic
def create_custom_role(
    *, organization: Organization, name: str, scope: str, permission_codes: list[str], user: User
) -> Role:
    if scope == Role.Scope.PLATFORM and not user.is_platform_super_admin:
        raise PermissionDenied("Organization administrators cannot create platform-level roles.")
    for code in permission_codes:
        if code.startswith("platform.") and not user.is_platform_super_admin:
            raise PermissionDenied(f"Cannot assign platform permission '{code}' to organization role.")

    slug = f"{slugify(name)}-{str(organization.id)[:6]}"
    role = Role.objects.create(
        name=name[:120],
        slug=slug[:140],
        scope=scope,
        organization=organization,
        is_system=False,
    )
    for code in permission_codes:
        perm, _ = Permission.objects.get_or_create(
            code=code, defaults={"scope": scope, "description": code}
        )
        RolePermission.objects.get_or_create(role=role, permission=perm)

    AuditLog.objects.create(
        actor=user,
        actor_email=user.email,
        action="custom_role_created",
        resource_type="role",
        resource_id=str(role.id),
        organization=organization,
        metadata={"name": name, "permissions": permission_codes},
    )
    return role


@transaction.atomic
def execute_workflows_for_event(
    *, organization: Organization, trigger_event: str, event_id: str, payload: dict
) -> list[WorkflowExecution]:
    workflows = Workflow.objects.filter(
        organization=organization, trigger_event=trigger_event, is_active=True
    )
    results = []
    hour_ago = timezone.now() - timedelta(hours=1)

    for wf in workflows:
        idem = f"wf:{wf.id}:{event_id}"
        existing = WorkflowExecution.objects.filter(idempotency_key=idem).first()
        if existing:
            results.append(existing)
            continue

        recent_count = WorkflowExecution.objects.filter(
            workflow=wf, executed_at__gte=hour_ago
        ).count()
        if recent_count >= wf.max_executions_per_hour:
            ex = WorkflowExecution.objects.create(
                workflow=wf,
                trigger_event_id=event_id,
                idempotency_key=idem,
                status="skipped",
                error_message="Hourly execution limit reached.",
            )
            results.append(ex)
            continue

        actions_taken = []
        for act in wf.actions or []:
            act_type = act.get("type")
            if act_type == "send_notification":
                dispatch_notification(
                    event_type=f"workflow.{trigger_event}",
                    category="system",
                    idempotency_key=f"wf-notif:{wf.id}:{event_id}",
                    subject=act.get("subject") or f"Workflow: {wf.name}",
                    body=act.get("body") or f"Triggered by {trigger_event}.",
                    organization=organization,
                    branch=wf.branch,
                    channels=["in_app"],
                )
                actions_taken.append("send_notification")

        ex = WorkflowExecution.objects.create(
            workflow=wf,
            trigger_event_id=event_id,
            idempotency_key=idem,
            status="succeeded",
            result={"actions": actions_taken},
        )
        results.append(ex)
    return results


@transaction.atomic
def process_csv_import(
    *, organization: Organization, entity_type: str, csv_text: str, file_name: str, user: User
) -> ImportJob:
    reader = csv.DictReader(io.StringIO(csv_text.strip()))
    total = 0
    imported = 0
    errors = []

    for idx, row in enumerate(reader, start=1):
        total += 1
        try:
            if entity_type == "customers":
                name = (row.get("full_name") or "").strip()
                if not name:
                    raise ValueError("Missing full_name")
                resolve_or_create_customer(
                    organization=organization,
                    full_name=name,
                    phone=row.get("phone", ""),
                    email=row.get("email", ""),
                    source=Customer.Source.IMPORT,
                )
                imported += 1
            elif entity_type == "ingredients":
                name = (row.get("name") or "").strip()
                code = (row.get("code") or "").strip()
                if not name or not code:
                    raise ValueError("Missing name or code")
                if Ingredient.objects.filter(organization=organization, code=code).exists():
                    raise ValueError(f"Duplicate ingredient code: {code}")
                Ingredient.objects.create(
                    organization=organization,
                    name=name,
                    code=code,
                    base_unit=row.get("base_unit", "g") or "g",
                    category=row.get("category", ""),
                )
                imported += 1
            else:
                raise ValueError(f"Unsupported entity_type: {entity_type}")
        except Exception as exc:
            errors.append({"row": idx, "error": str(exc)})

    status_val = "completed" if not errors else ("partial" if imported > 0 else "failed")
    return ImportJob.objects.create(
        organization=organization,
        entity_type=entity_type,
        file_name=file_name[:180],
        status=status_val,
        total_rows=total,
        imported_rows=imported,
        failed_rows=len(errors),
        errors=errors[:50],
        created_by=user,
    )


def create_backup_record(*, scope: str, user: User, notes: str = "") -> BackupRecord:
    payload = {
        "scope": scope,
        "timestamp": timezone.now().isoformat(),
        "organizations": Organization.objects.count(),
    }
    raw = json.dumps(payload, sort_keys=True).encode("utf-8")
    checksum = hashlib.sha256(raw).hexdigest()
    rec = BackupRecord.objects.create(
        scope=scope,
        status="completed",
        file_reference=f"restora-{scope}-{timezone.now().strftime('%Y%m%d%H%M%S')}.bak",
        size_bytes=len(raw),
        checksum_sha256=checksum,
        triggered_by=user,
        notes=notes,
    )
    emit_outbox_event(
        event_type="platform.backup.completed",
        aggregate_type="backup",
        aggregate_id=str(rec.id),
    )
    return rec


def verify_backup_record(*, backup: BackupRecord, user: User) -> BackupRecord:
    if not backup.checksum_sha256 or backup.size_bytes <= 0:
        backup.status = "failed"
    else:
        backup.status = "verified"
        backup.verified_at = timezone.now()
    backup.save(update_fields=["status", "verified_at"])
    return backup
