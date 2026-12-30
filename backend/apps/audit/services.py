from apps.events.services import emit_outbox_event
from .models import AuditLog


def record_audit_event(
    *,
    actor=None,
    actor_email: str = "",
    action: str,
    resource_type: str,
    resource_id: str = "",
    organization=None,
    severity: str = AuditLog.Severity.INFO,
    ip_address: str | None = None,
    metadata: dict | None = None,
) -> AuditLog:
    resolved_email = actor_email or (getattr(actor, "email", "") if actor else "")
    log = AuditLog.objects.create(
        actor=actor,
        actor_email=resolved_email,
        action=action,
        resource_type=resource_type,
        resource_id=str(resource_id),
        organization=organization,
        severity=severity,
        ip_address=ip_address,
        metadata=metadata or {},
    )
    emit_outbox_event(
        event_type=f"audit.{action}",
        aggregate_type=resource_type,
        aggregate_id=str(resource_id or log.id),
        organization_id=organization.id if organization else None,
        payload={
            "actor_email": resolved_email,
            "severity": severity,
            "metadata": metadata or {},
        },
    )
    return log
