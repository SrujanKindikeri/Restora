import logging
import os
import smtplib
import uuid
from pathlib import Path
from django.conf import settings
from django.core.mail import EmailMultiAlternatives, get_connection

from apps.workspace.models import OperationalNotification
from .email_templates import render_restora_email
from .models import NotificationDelivery, NotificationProviderConfiguration

logger = logging.getLogger(__name__)

MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024  # 10 MB
ALLOWED_ATTACHMENT_EXTENSIONS = {".pdf", ".csv", ".txt", ".png", ".jpg", ".jpeg"}


class TransientProviderError(Exception):
    pass


class PermanentProviderError(Exception):
    pass


def _sanitize_header(value: str, field_name: str = "header") -> str:
    cleaned = str(value or "").strip()
    if "\r" in cleaned or "\n" in cleaned:
        raise PermanentProviderError(f"Invalid newline character in {field_name}.")
    return cleaned


def _validate_attachments(attachments: list[dict] | None) -> list[tuple[str, bytes, str]]:
    validated = []
    for item in attachments or []:
        filename = _sanitize_header(item.get("filename", "attachment.txt"), "attachment filename")
        ext = Path(filename).suffix.lower()
        if ext not in ALLOWED_ATTACHMENT_EXTENSIONS:
            raise PermanentProviderError(f"Disallowed attachment type: {ext or 'none'}")
        content = item.get("content", b"")
        if isinstance(content, str):
            content = content.encode("utf-8")
        if len(content) > MAX_ATTACHMENT_BYTES:
            raise PermanentProviderError(f"Attachment '{filename}' exceeds 10 MB limit.")
        mimetype = item.get("mimetype") or "application/octet-stream"
        validated.append((filename, content, mimetype))
    return validated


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
    to_addr = _sanitize_header(delivery.recipient_email, "recipient_email")
    if not to_addr or "@" not in to_addr:
        raise PermanentProviderError("Recipient email is missing or invalid.")

    from_email = _sanitize_header(
        getattr(settings, "DEFAULT_FROM_EMAIL", "Restora <noreply@restora.app>"),
        "from_email",
    )
    subject = _sanitize_header(delivery.subject or "Restora Notification", "subject")

    payload = delivery.event.payload if delivery.event_id else {}
    cc_list = [_sanitize_header(addr, "cc") for addr in (payload.get("cc") or []) if addr]
    bcc_list = [_sanitize_header(addr, "bcc") for addr in (payload.get("bcc") or []) if addr]
    attachments = _validate_attachments(payload.get("attachments"))

    html_body, text_body = render_restora_email(
        event_type=delivery.event.event_type if delivery.event_id else "system",
        subject=subject,
        body=delivery.body,
        context=payload,
    )

    timeout = getattr(settings, "EMAIL_TIMEOUT", 20)
    try:
        connection = get_connection(timeout=timeout)
        msg = EmailMultiAlternatives(
            subject=subject,
            body=text_body,
            from_email=from_email,
            to=[to_addr],
            cc=cc_list or None,
            bcc=bcc_list or None,
            connection=connection,
        )
        msg.attach_alternative(html_body, "text/html")
        for filename, content, mimetype in attachments:
            msg.attach(filename, content, mimetype)
        msg.send(fail_silently=False)
        logger.info(
            "Email accepted by SMTP provider delivery=%s event_type=%s",
            delivery.id,
            delivery.event.event_type if delivery.event_id else "unknown",
        )
        return f"smtp-accepted-{uuid.uuid4().hex[:12]}"
    except (
        smtplib.SMTPAuthenticationError,
        smtplib.SMTPRecipientsRefused,
        smtplib.SMTPSenderRefused,
        smtplib.SMTPDataError,
    ) as exc:
        logger.warning(
            "Permanent email failure delivery=%s error_type=%s",
            delivery.id,
            type(exc).__name__,
        )
        raise PermanentProviderError(f"SMTP rejected message ({type(exc).__name__}).") from exc
    except Exception as exc:
        logger.warning(
            "Transient email failure delivery=%s error_type=%s",
            delivery.id,
            type(exc).__name__,
        )
        raise TransientProviderError(f"SMTP delivery deferred ({type(exc).__name__}).") from exc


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
    return f"sms-{uuid.uuid4().hex[:10]}"
