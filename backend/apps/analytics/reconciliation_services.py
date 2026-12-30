from datetime import date, timedelta
from decimal import Decimal
from django.utils import timezone

from apps.accounts.models import User
from apps.events.mongo_client import get_mongo_database
from apps.finance.reporting_services import build_sales_report, q2
from apps.organizations.models import Organization
from .models import ReconciliationRecord
from .projection_services import build_sales_analytics


def run_reconciliation(
    *,
    org: Organization,
    start_date: date | None = None,
    end_date: date | None = None,
    user: User | None = None,
) -> ReconciliationRecord:
    end = end_date or timezone.localdate()
    start = start_date or (end - timedelta(days=30))

    pg_sales = build_sales_report(org=org, start_date=start, end_date=end)
    pg_orders = int(pg_sales["order_count"])
    pg_net = q2(Decimal(pg_sales["net_sales"]))

    db = get_mongo_database()
    if db is None:
        return ReconciliationRecord.objects.create(
            organization=org,
            period_start=start,
            period_end=end,
            status=ReconciliationRecord.Status.MONGO_UNAVAILABLE,
            pg_order_count=pg_orders,
            pg_net_sales=pg_net,
            discrepancies=["MongoDB unavailable; PostgreSQL authoritative values preserved."],
            triggered_by=user,
        )

    doc_id = f"{org.id}:all:{start}:{end}"
    try:
        proj = db["sales_analytics"].find_one({"_id": doc_id})
    except Exception:
        proj = None

    if not proj:
        # Materialize and re-check
        build_sales_analytics(org=org, start_date=start, end_date=end)
        try:
            proj = db["sales_analytics"].find_one({"_id": doc_id})
        except Exception:
            proj = None

    if not proj:
        return ReconciliationRecord.objects.create(
            organization=org,
            period_start=start,
            period_end=end,
            status=ReconciliationRecord.Status.MONGO_UNAVAILABLE,
            pg_order_count=pg_orders,
            pg_net_sales=pg_net,
            discrepancies=["MongoDB projection unavailable."],
            triggered_by=user,
        )

    m_orders = int(proj.get("order_count", 0))
    m_net = q2(Decimal(str(proj.get("net_sales", "0.00"))))
    discrepancies = []
    if m_orders != pg_orders:
        discrepancies.append(f"Order count mismatch: PG={pg_orders}, Mongo={m_orders}")
    if m_net != pg_net:
        discrepancies.append(f"Net sales mismatch: PG={pg_net}, Mongo={m_net}")

    status = (
        ReconciliationRecord.Status.DISCREPANCY
        if discrepancies
        else ReconciliationRecord.Status.MATCHED
    )
    rec = ReconciliationRecord.objects.create(
        organization=org,
        period_start=start,
        period_end=end,
        status=status,
        pg_order_count=pg_orders,
        mongo_order_count=m_orders,
        pg_net_sales=pg_net,
        mongo_net_sales=m_net,
        discrepancies=discrepancies,
        triggered_by=user,
    )
    return rec


def rebuild_organization_projections(
    *, org: Organization, start_date: date | None = None, end_date: date | None = None
) -> dict:
    from django.core.cache import cache

    end = end_date or timezone.localdate()
    start = start_date or (end - timedelta(days=30))
    cache.delete(f"analytics:sales:{org.id}:all:{start}:{end}")
    return build_sales_analytics(org=org, start_date=start, end_date=end)
