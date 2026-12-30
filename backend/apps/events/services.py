import logging
from django.db import transaction
from .models import OutboxEvent

logger = logging.getLogger(__name__)


def emit_outbox_event(
    *,
    event_type: str,
    aggregate_type: str,
    aggregate_id: str,
    payload: dict | None = None,
    organization_id=None,
) -> OutboxEvent:
    """Persist an event to the PostgreSQL transactional outbox.

    Because this writes to PostgreSQL in the current transaction, it is atomic
    with the domain mutation and never fails due to MongoDB unavailability.
    """
    event = OutboxEvent.objects.create(
        event_type=event_type,
        aggregate_type=aggregate_type,
        aggregate_id=str(aggregate_id),
        organization_id=organization_id,
        payload=payload or {},
    )

    def _enqueue():
        try:
            from .tasks import publish_pending_outbox_events

            publish_pending_outbox_events.delay()
        except Exception as exc:
            # Celery/Redis might be offline in local dev; outbox row remains safe in PostgreSQL
            logger.debug("Deferred outbox dispatch (broker unavailable): %s", exc)

    transaction.on_commit(_enqueue)
    return event
