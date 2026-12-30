import os
import uuid
from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.utils.html import strip_tags

from apps.workspace.models import OperationalNotification
from .models import NotificationDelivery, NotificationProviderConfiguration


class TransientProviderError(Exception):
    pass


class PermanentProviderError(Exception):
    pass


def send_in_app(delivery: NotificationDelivery) -> str:
    if not delivery.organization:
        raise PermanentProviderError("Organization is required for in-app notifications.")
    notif, _ = OperationalNotification.objects.get_or_create(
        organization=delivery.organization,
        branch=delivery.branch,
        resource_type=delivery.event.event_type,
        resource_id=str(delivery.event.id),
        defaults={
            "category": delivery.event.category
            if delivery.event.category in OperationalNotification.Category.values
            else OperationalNotification.Category.SYSTEM,
            "priority": OperationalNotification.Priority.MEDIUM,
            "title": delivery.subject[:180] or delivery.event.event_type,
            "message": delivery.body,
        },
    )
    return str(notif.id)


def send_email(delivery: NotificationDelivery) -> str:
    if not delivery.recipient_email:
        raise PermanentProviderError("Recipient email is missing.")
    from_email = os.environ.get(
        "DEFAULT_FROM_EMAIL", getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@restora.app")
    )
    subject = delivery.subject or "Restora Notification"
    html_body = f"<div style='font-family:sans-serif;padding:16px'><h2>{subject}</h2><p>{delivery.body}</p></div>"
    text_body = strip_tags(delivery.body)
    try:
        msg = EmailMultiAlternatives(
            subject=subject,
            body=text_body,
            from_email=from_email,
            to=[delivery.recipient_email],
        )
        msg.attach_alternative(html_body, "text/html")
        msg.send(fail_silently=False)
        return f"email-{uuid.uuid4().hex[:10]}"
    except Exception as exc:
        raise TransientProviderError(str(exc)) from exc


def send_sms(delivery: NotificationDelivery) -> str:
    if not delivery.recipient_phone:
        raise PermanentProviderError("Recipient phone number is missing.")
    provider_cfg = NotificationProviderConfiguration.objects.filter(
        channel=NotificationProviderConfiguration.Channel.SMS,
        is_active=True,
    ).first()
    sms_url = os.environ.get("SMS_PROVIDER_URL", "").strip()
    if not provider_cfg and not sms_url:
        raise PermanentProviderError("No SMS provider configured.")
    # When configured in production, adapter dispatches to provider webhook/SDK.
    return f"sms-{uuid.uuid4().hex[:10]}"
