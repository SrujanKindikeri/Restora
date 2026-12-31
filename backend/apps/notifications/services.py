import re
from datetime import timedelta
from django.db import transaction
from django.utils import timezone
from django.utils.html import escape
from rest_framework.exceptions import PermissionDenied

from apps.accounts.models import User
from apps.events.services import emit_outbox_event
from apps.organizations.models import Branch, Organization
from apps.workspace.models import OperationalNotification
from .models import (
    NotificationAnnouncement,
    NotificationAttempt,
    NotificationDelivery,
    NotificationEvent,
    NotificationPreference,
    NotificationTemplate,
)
from .providers import PermanentProviderError, TransientProviderError, send_email, send_in_app, send_sms


def render_safe_template(template_str: str, context: dict) -> str:
    def _repl(match):
        key = match.group(1).strip()
        val = context.get(key, "")
        return escape(str(val))

    return re.sub(r"\{\{\s*([a-zA-Z0-9_]+)\s*\}\}", _repl, template_str)


def is_channel_allowed(
    *, user: User | None, organization: Organization | None, category: str, channel: str
) -> bool:
    if category == "security":
        return True
    if not organization:
        return True
    pref = None
    if user:
        pref = NotificationPreference.objects.filter(
            organization=organization, user=user, category=category
        ).first()
    if not pref:
        pref = NotificationPreference.objects.filter(
            organization=organization, user__isnull=True, category=category
        ).first()
    if not pref:
        return channel in ("in_app", "email")
    if pref.is_security_mandatory:
        return True
    if channel == "in_app":
        return pref.in_app_enabled
    if channel == "email":
        return pref.email_enabled
    if channel == "sms":
        return pref.sms_enabled
    return False


def _resolve_template(
    *, organization: Organization | None, event_type: str, channel: str, default_subject: str, default_body: str, context: dict
) -> tuple[str, str]:
    tmpl = None
    if organization:
        tmpl = NotificationTemplate.objects.filter(
            organization=organization, event_type=event_type, channel=channel, is_active=True
        ).first()
    if not tmpl:
        tmpl = NotificationTemplate.objects.filter(
            organization__isnull=True, event_type=event_type, channel=channel, is_active=True
        ).first()
    if tmpl:
        return (
            render_safe_template(tmpl.subject_template, context),
            render_safe_template(tmpl.body_template, context),
        )
    return (
        render_safe_template(default_subject, context),
        render_safe_template(default_body, context),
    )


def process_delivery(delivery: NotificationDelivery) -> NotificationDelivery:
    if delivery.status in (
        NotificationDelivery.Status.SENT,
        NotificationDelivery.Status.DELIVERED,
        NotificationDelivery.Status.READ,
        NotificationDelivery.Status.PERMANENTLY_FAILED,
    ):
        return delivery

    delivery.status = NotificationDelivery.Status.PROCESSING
    delivery.save(update_fields=["status"])
    attempt_no = delivery.retry_count + 1
    try:
        if delivery.channel == "in_app":
            msg_id = send_in_app(delivery)
            delivery.status = NotificationDelivery.Status.DELIVERED
        elif delivery.channel == "email":
            msg_id = send_email(delivery)
            delivery.status = NotificationDelivery.Status.SENT
        elif delivery.channel == "sms":
            msg_id = send_sms(delivery)
            delivery.status = NotificationDelivery.Status.SENT
        else:
            raise PermanentProviderError(f"Unsupported channel: {delivery.channel}")

        delivery.provider_message_id = msg_id
        delivery.sent_at = timezone.now()
        delivery.error_message = ""
        delivery.save(update_fields=["status", "provider_message_id", "sent_at", "error_message"])
        NotificationAttempt.objects.create(
            delivery=delivery,
            attempt_number=attempt_no,
            status=delivery.status,
            provider_response=msg_id,
        )
    except PermanentProviderError as exc:
        delivery.status = NotificationDelivery.Status.PERMANENTLY_FAILED
        delivery.error_message = str(exc)[:255]
        delivery.save(update_fields=["status", "error_message"])
        NotificationAttempt.objects.create(
            delivery=delivery,
            attempt_number=attempt_no,
            status=delivery.status,
            error_message=str(exc)[:255],
        )
    except TransientProviderError as exc:
        delivery.retry_count += 1
        delivery.error_message = str(exc)[:255]
        if delivery.retry_count >= delivery.max_retries:
            delivery.status = NotificationDelivery.Status.PERMANENTLY_FAILED
            delivery.next_retry_at = None
        else:
            delivery.status = NotificationDelivery.Status.RETRY_SCHEDULED
            backoff = 60 * (2 ** (delivery.retry_count - 1))
            delivery.next_retry_at = timezone.now() + timedelta(seconds=backoff)
        delivery.save(update_fields=["retry_count", "status", "next_retry_at", "error_message"])
        NotificationAttempt.objects.create(
            delivery=delivery,
            attempt_number=attempt_no,
            status=delivery.status,
            error_message=str(exc)[:255],
        )
    return delivery


@transaction.atomic
def dispatch_notification(
    *,
    event_type: str,
    category: str,
    idempotency_key: str,
    subject: str,
    body: str,
    organization: Organization | None = None,
    branch: Branch | None = None,
    recipient_user: User | None = None,
    recipient_email: str = "",
    recipient_phone: str = "",
    channels: list[str] | None = None,
    context: dict | None = None,
    deliver_sync: bool = True,
) -> tuple[NotificationEvent, bool]:
    existing = NotificationEvent.objects.filter(idempotency_key=idempotency_key).first()
    if existing:
        return existing, True

    ctx = context or {}
    ev = NotificationEvent.objects.create(
        organization=organization,
        branch=branch,
        event_type=event_type,
        category=category,
        idempotency_key=idempotency_key,
        payload=ctx,
    )

    target_channels = channels or ["in_app"]
    eff_email = recipient_email or (recipient_user.email if recipient_user else "")

    for ch in target_channels:
        if not is_channel_allowed(
            user=recipient_user, organization=organization, category=category, channel=ch
        ):
            continue
        subj, rendered_body = _resolve_template(
            organization=organization,
            event_type=event_type,
            channel=ch,
            default_subject=subject,
            default_body=body,
            context=ctx,
        )
        delivery = NotificationDelivery.objects.create(
            event=ev,
            organization=organization,
            branch=branch,
            recipient_user=recipient_user,
            recipient_email=eff_email if ch == "email" else "",
            recipient_phone=recipient_phone if ch == "sms" else "",
            channel=ch,
            subject=subj,
            body=rendered_body,
        )
        if deliver_sync:
            process_delivery(delivery)
        else:
            def _enqueue(did: str = str(delivery.id)):
                try:
                    from .tasks import deliver_notification_task

                    deliver_notification_task.delay(did)
                except Exception:
                    NotificationDelivery.objects.filter(id=did, status=NotificationDelivery.Status.PENDING).update(
                        status=NotificationDelivery.Status.RETRY_SCHEDULED,
                        next_retry_at=timezone.now(),
                    )

            transaction.on_commit(_enqueue)

    emit_outbox_event(
        event_type="notifications.dispatched",
        aggregate_type="notification_event",
        aggregate_id=str(ev.id),
        organization_id=organization.id if organization else None,
        payload={"event_type": event_type, "channels": target_channels},
    )
    return ev, False


@transaction.atomic
def publish_announcement(
    *, announcement: NotificationAnnouncement, user: User
) -> NotificationAnnouncement:
    if announcement.scope == NotificationAnnouncement.Scope.PLATFORM and not user.is_platform_super_admin:
        raise PermissionDenied("Only platform administrators can publish platform-wide announcements.")

    announcement.status = NotificationAnnouncement.Status.PUBLISHED
    announcement.published_at = timezone.now()
    announcement.save(update_fields=["status", "published_at"])

    if announcement.scope == NotificationAnnouncement.Scope.PLATFORM:
        orgs = list(announcement.target_organizations.all()) or list(
            Organization.objects.filter(status="active")
        )
        for org in orgs:
            OperationalNotification.objects.get_or_create(
                organization=org,
                resource_type="platform_announcement",
                resource_id=f"{announcement.id}:{org.id}",
                defaults={
                    "category": OperationalNotification.Category.SYSTEM,
                    "priority": announcement.priority,
                    "title": announcement.title,
                    "message": announcement.message,
                },
            )
    elif announcement.organization:
        branches = list(announcement.target_branches.all())
        if branches:
            for br in branches:
                OperationalNotification.objects.get_or_create(
                    organization=announcement.organization,
                    branch=br,
                    resource_type="org_announcement",
                    resource_id=f"{announcement.id}:{br.id}",
                    defaults={
                        "category": OperationalNotification.Category.SYSTEM,
                        "priority": announcement.priority,
                        "title": announcement.title,
                        "message": announcement.message,
                    },
                )
        else:
            OperationalNotification.objects.get_or_create(
                organization=announcement.organization,
                resource_type="org_announcement",
                resource_id=str(announcement.id),
                defaults={
                    "category": OperationalNotification.Category.SYSTEM,
                    "priority": announcement.priority,
                    "title": announcement.title,
                    "message": announcement.message,
                },
            )
    return announcement
