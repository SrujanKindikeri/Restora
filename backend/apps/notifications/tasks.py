from celery import shared_task
from django.utils import timezone
from .models import NotificationDelivery
from .services import process_delivery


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
