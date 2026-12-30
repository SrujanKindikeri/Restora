import logging
from celery import shared_task
from django.utils import timezone
from .models import OutboxEvent
from .mongo_client import get_mongo_database

logger = logging.getLogger(__name__)


@shared_task(bind=True, max_retries=3)
def publish_pending_outbox_events(self, batch_size: int = 100) -> dict:
    """Publish pending PostgreSQL outbox events into MongoDB."""
    pending = list(
        OutboxEvent.objects.filter(
            status__in=[OutboxEvent.Status.PENDING, OutboxEvent.Status.FAILED],
            attempts__lt=5,
        )[:batch_size]
    )
    if not pending:
        return {"published": 0, "failed": 0}

    db = get_mongo_database()
    if db is None:
        return {"published": 0, "failed": len(pending), "reason": "mongo_unavailable"}

    published_count = 0
    failed_count = 0

    for event in pending:
        try:
            db["platform_events"].update_one(
                {"_id": str(event.id)},
                {
                    "$set": {
                        "event_type": event.event_type,
                        "aggregate_type": event.aggregate_type,
                        "aggregate_id": event.aggregate_id,
                        "organization_id": str(event.organization_id) if event.organization_id else None,
                        "payload": event.payload,
                        "created_at": event.created_at.isoformat(),
                        "published_at": timezone.now().isoformat(),
                    }
                },
                upsert=True,
            )
            event.status = OutboxEvent.Status.PUBLISHED
            event.published_at = timezone.now()
            event.attempts += 1
            event.last_error = ""
            event.save(update_fields=["status", "published_at", "attempts", "last_error"])
            published_count += 1
        except Exception as exc:
            event.status = OutboxEvent.Status.FAILED
            event.attempts += 1
            event.last_error = str(exc)[:500]
            event.save(update_fields=["status", "attempts", "last_error"])
            failed_count += 1
            logger.warning("Failed publishing outbox event %s: %s", event.id, exc)

    return {"published": published_count, "failed": failed_count}
