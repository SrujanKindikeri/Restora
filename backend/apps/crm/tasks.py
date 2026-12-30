from celery import shared_task
from django.utils import timezone
from .models import CustomerSegment, LoyaltyTransaction
from .loyalty_services import post_loyalty_transaction
from .services import refresh_segment_membership


@shared_task
def refresh_dynamic_customer_segments() -> dict:
    refreshed = 0
    for seg in CustomerSegment.objects.filter(is_dynamic=True, is_active=True):
        refresh_segment_membership(seg)
        refreshed += 1
    return {"segments_refreshed": refreshed}


@shared_task
def expire_loyalty_points() -> dict:
    now = timezone.now()
    expired_count = 0
    qs = LoyaltyTransaction.objects.filter(
        transaction_type=LoyaltyTransaction.TransactionType.EARNED,
        expires_at__lt=now,
        points_delta__gt=0,
    ).select_related("account")
    for tx in qs:
        idem = f"expire:{tx.id}"
        if LoyaltyTransaction.objects.filter(idempotency_key=idem).exists():
            continue
        deduct = min(tx.points_delta, tx.account.points_balance)
        if deduct > 0:
            post_loyalty_transaction(
                account=tx.account,
                transaction_type=LoyaltyTransaction.TransactionType.EXPIRED,
                points_delta=-deduct,
                reason=f"Expired points from {tx.created_at.date()}",
                idempotency_key=idem,
            )
            expired_count += 1
    return {"expired_transactions": expired_count}
