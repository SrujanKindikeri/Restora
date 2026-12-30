from celery import shared_task
from apps.organizations.models import Organization
from .services import create_valuation_snapshot, evaluate_expiring_batches


@shared_task
def check_expiring_inventory_batches() -> dict:
    created = evaluate_expiring_batches()
    return {"expiry_alerts_created": created}


@shared_task
def snapshot_daily_inventory_valuation() -> dict:
    count = 0
    for org in Organization.objects.filter(status="active"):
        create_valuation_snapshot(org)
        count += 1
    return {"organizations_snapshotted": count}
