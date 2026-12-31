from celery import shared_task
from django.utils import timezone
from .models import NotificationDelivery
from .services import process_delivery


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def deliver_notification_task(self, delivery_id: str) -> dict:
    """Asynchronously deliver a single NotificationDelivery with idempotency guard."""
    delivery = (
        NotificationDelivery.objects.filter(id=delivery_id)
        .select_related("event", "organization", "branch", "recipient_user")
        .first()
    )
    if not delivery:
        return {"status": "not_found"}
    if delivery.status in (
        NotificationDelivery.Status.SENT,
        NotificationDelivery.Status.DELIVERED,
        NotificationDelivery.Status.READ,
        NotificationDelivery.Status.PERMANENTLY_FAILED,
    ):
        return {"status": "skipped_already_terminal", "delivery_status": delivery.status}

    result = process_delivery(delivery)
    return {"delivery_id": str(result.id), "status": result.status}


@shared_task
def retry_failed_notifications() -> dict:
    now = timezone.now()
    due = NotificationDelivery.objects.filter(
        status=NotificationDelivery.Status.RETRY_SCHEDULED,
        next_retry_at__lte=now,
    ).select_related("event", "organization", "branch", "recipient_user")[:100]
    processed = 0
    for d in due:
        process_delivery(d)
        processed += 1
    return {"retried_deliveries": processed}
