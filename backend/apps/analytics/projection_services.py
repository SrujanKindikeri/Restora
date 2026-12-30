from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from django.core.cache import cache
from django.db.models import Avg, Count, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone

from apps.accounts.models import User
from apps.crm.models import CouponRedemption, Customer, CustomerFeedback, CustomerLoyaltyAccount
from apps.events.models import OutboxEvent
from apps.events.mongo_client import get_mongo_database
from apps.finance.reporting_services import build_branch_financial_summary, build_sales_report
from apps.inventory.models import (
    InventoryAlert,
    InventoryBalance,
    InventoryConsumption,
    InventoryConsumptionItem,
    WastageRecord,
)
from apps.menu.models import Recipe
from apps.menu.services import calculate_recipe_cost
from apps.organizations.models import Branch, Organization, Restaurant
from apps.pos.models import Order, OrderItem
from apps.subscriptions.models import OrganizationSubscription
from apps.workforce.models import AttendanceRecord, Employee, Shift


def q2(v: Decimal) -> Decimal:
    return Decimal(str(v)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _bounds(start_date: date | None, end_date: date | None):
    end = end_date or timezone.localdate()
    start = start_date or (end - timedelta(days=30))
    return start, end


def ensure_mongo_indexes(db) -> None:
    if db is None:
        return
    try:
        db["platform_events"].create_index([("organization_id", 1), ("created_at", -1)])
        db["sales_analytics"].create_index([("organization_id", 1), ("period_start", 1), ("period_end", 1)])
        db["analytics_reconciliation"].create_index([("organization_id", 1), ("created_at", -1)])
    except Exception:
        pass


def _write_mongo_projection(collection: str, doc_id: str, payload: dict) -> str:
    db = get_mongo_database()
    if db is None:
        return "postgresql_fallback"
    try:
        ensure_mongo_indexes(db)
        db[collection].update_one({"_id": doc_id}, {"$set": payload}, upsert=True)
        return "mongodb"
    except Exception:
        return "postgresql_fallback"


def build_sales_analytics(
    *,
    org: Organization,
    branch_id: str | None = None,
    allowed_branch_ids: list[str] | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict:
    start, end = _bounds(start_date, end_date)
    cache_key = f"analytics:sales:{org.id}:{branch_id or 'all'}:{start}:{end}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    report = build_sales_report(
        org=org,
        branch_id=branch_id,
        allowed_branch_ids=allowed_branch_ids,
        start_date=start,
        end_date=end,
    )

    orders_qs = Order.objects.filter(
        organization=org, created_at__date__gte=start, created_at__date__lte=end
    ).exclude(status=Order.Status.CANCELLED)
    if branch_id:
        orders_qs = orders_qs.filter(branch_id=branch_id)
    elif allowed_branch_ids is not None:
        orders_qs = orders_qs.filter(branch_id__in=allowed_branch_ids)

    daily_trend = list(
        orders_qs.annotate(day=TruncDate("created_at"))
        .values("day")
        .annotate(revenue=Sum("total_amount"), orders=Count("id"))
        .order_by("day")
    )
    report["daily_trend"] = [
        {"date": r["day"].isoformat(), "revenue": str(q2(r["revenue"] or 0)), "orders": r["orders"]}
        for r in daily_trend
        if r["day"]
    ]
    report["organization_id"] = str(org.id)
    report["branch_id"] = branch_id
    report["period_start"] = start.isoformat()
    report["period_end"] = end.isoformat()
    report["computed_at"] = timezone.now().isoformat()
    report["projection_source"] = _write_mongo_projection(
        "sales_analytics",
        f"{org.id}:{branch_id or 'all'}:{start}:{end}",
        report,
    )
    cache.set(cache_key, report, timeout=60)
    return report


def build_menu_analytics(
    *,
    org: Organization,
    branch_id: str | None = None,
    allowed_branch_ids: list[str] | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict:
    start, end = _bounds(start_date, end_date)
    items_qs = OrderItem.objects.filter(
        order__organization=org,
        order__created_at__date__gte=start,
        order__created_at__date__lte=end,
    ).exclude(order__status=Order.Status.CANCELLED)
    if branch_id:
        items_qs = items_qs.filter(order__branch_id=branch_id)
    elif allowed_branch_ids is not None:
        items_qs = items_qs.filter(order__branch_id__in=allowed_branch_ids)

    products = list(
        items_qs.values("menu_item_id", "product_name_snapshot")
        .annotate(quantity_sold=Sum("quantity"), revenue=Sum("line_total"))
        .order_by("-quantity_sold")[:25]
    )

    enriched = []
    for p in products:
        recipe_cost = None
        margin_pct = None
        if p["menu_item_id"]:
            rec = Recipe.objects.filter(
                organization=org, menu_item_id=p["menu_item_id"], variant__isnull=True, is_active=True
            ).first()
            if rec:
                cost_info = calculate_recipe_cost(rec)
                if cost_info.get("costing_complete") and cost_info.get("cost_per_serving"):
                    recipe_cost = cost_info["cost_per_serving"]
                    if cost_info.get("food_cost_percentage") is not None:
                        margin_pct = round(100.0 - float(cost_info["food_cost_percentage"]), 2)
        enriched.append(
            {
                "product_name": p["product_name_snapshot"],
                "quantity_sold": p["quantity_sold"] or 0,
                "revenue": str(q2(p["revenue"] or 0)),
                "recipe_cost_per_serving": recipe_cost,
                "gross_margin_percentage": margin_pct,
            }
        )

    return {
        "period": {"start": start.isoformat(), "end": end.isoformat()},
        "top_products": enriched,
        "computed_at": timezone.now().isoformat(),
    }


def build_customer_analytics(
    *, org: Organization, start_date: date | None = None, end_date: date | None = None
) -> dict:
    start, end = _bounds(start_date, end_date)
    active_custs = Customer.objects.filter(organization=org, status=Customer.Status.ACTIVE)
    new_custs = active_custs.filter(created_at__date__gte=start, created_at__date__lte=end).count()
    repeat_count = (
        Order.objects.filter(organization=org, customer__isnull=False)
        .exclude(status=Order.Status.CANCELLED)
        .values("customer")
        .annotate(cnt=Count("id"))
        .filter(cnt__gte=2)
        .count()
    )
    total = active_custs.count()
    return {
        "period": {"start": start.isoformat(), "end": end.isoformat()},
        "total_customers": total,
        "new_customers": new_custs,
        "returning_customers": repeat_count,
        "repeat_purchase_rate": round((repeat_count / total) * 100, 2) if total else 0.0,
        "coupon_redemptions": CouponRedemption.objects.filter(
            organization=org, redeemed_at__date__gte=start, redeemed_at__date__lte=end
        ).count(),
        "loyalty_points_outstanding": CustomerLoyaltyAccount.objects.filter(organization=org).aggregate(
            t=Sum("points_balance")
        )["t"]
        or 0,
        "computed_at": timezone.now().isoformat(),
    }


def build_inventory_analytics(
    *,
    org: Organization,
    branch_id: str | None = None,
    allowed_branch_ids: list[str] | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict:
    start, end = _bounds(start_date, end_date)
    bal_qs = InventoryBalance.objects.filter(organization=org)
    cons_qs = InventoryConsumption.objects.filter(
        organization=org, created_at__date__gte=start, created_at__date__lte=end
    ).exclude(status=InventoryConsumption.Status.REVERSED)
    waste_qs = WastageRecord.objects.filter(
        organization=org, created_at__date__gte=start, created_at__date__lte=end
    )
    alert_qs = InventoryAlert.objects.filter(organization=org, status=InventoryAlert.Status.ACTIVE)

    if branch_id:
        bal_qs = bal_qs.filter(branch_id=branch_id)
        cons_qs = cons_qs.filter(branch_id=branch_id)
        waste_qs = waste_qs.filter(branch_id=branch_id)
        alert_qs = alert_qs.filter(branch_id=branch_id)
    elif allowed_branch_ids is not None:
        bal_qs = bal_qs.filter(branch_id__in=allowed_branch_ids)
        cons_qs = cons_qs.filter(branch_id__in=allowed_branch_ids)
        waste_qs = waste_qs.filter(branch_id__in=allowed_branch_ids)
        alert_qs = alert_qs.filter(branch_id__in=allowed_branch_ids)

    top_consumed = list(
        InventoryConsumptionItem.objects.filter(consumption__in=cons_qs)
        .values("ingredient__name", "unit")
        .annotate(qty=Sum("quantity_consumed"), cost=Sum("total_cost"))
        .order_by("-cost")[:10]
    )

    return {
        "period": {"start": start.isoformat(), "end": end.isoformat()},
        "current_inventory_value": str(q2(bal_qs.aggregate(t=Sum("total_value"))["t"] or 0)),
        "consumption_cost": str(q2(cons_qs.aggregate(t=Sum("total_cost"))["t"] or 0)),
        "wastage_cost": str(q2(waste_qs.aggregate(t=Sum("estimated_cost"))["t"] or 0)),
        "active_alerts": alert_qs.count(),
        "top_consumed_ingredients": [
            {
                "ingredient_name": r["ingredient__name"],
                "quantity": str(r["qty"] or 0),
                "unit": r["unit"],
                "cost": str(q2(r["cost"] or 0)),
            }
            for r in top_consumed
        ],
        "computed_at": timezone.now().isoformat(),
    }


def build_employee_analytics(
    *,
    org: Organization,
    branch_id: str | None = None,
    allowed_branch_ids: list[str] | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict:
    start, end = _bounds(start_date, end_date)
    emp_qs = Employee.objects.filter(organization=org, status=Employee.Status.ACTIVE)
    att_qs = AttendanceRecord.objects.filter(
        organization=org, attendance_date__gte=start, attendance_date__lte=end
    )
    shift_qs = Shift.objects.filter(
        organization=org, shift_date__gte=start, shift_date__lte=end
    ).exclude(status=Shift.Status.CANCELLED)
    fb_qs = CustomerFeedback.objects.filter(
        organization=org, created_at__date__gte=start, created_at__date__lte=end
    )

    if branch_id:
        emp_qs = emp_qs.filter(primary_branch_id=branch_id)
        att_qs = att_qs.filter(branch_id=branch_id)
        shift_qs = shift_qs.filter(branch_id=branch_id)
        fb_qs = fb_qs.filter(branch_id=branch_id)
    elif allowed_branch_ids is not None:
        emp_qs = emp_qs.filter(primary_branch_id__in=allowed_branch_ids)
        att_qs = att_qs.filter(branch_id__in=allowed_branch_ids)
        shift_qs = shift_qs.filter(branch_id__in=allowed_branch_ids)
        fb_qs = fb_qs.filter(branch_id__in=allowed_branch_ids)

    att_aggs = att_qs.aggregate(w=Sum("worked_minutes"), ot=Sum("overtime_minutes"))
    total_att = att_qs.count()
    late_att = att_qs.filter(status=AttendanceRecord.Status.LATE).count()

    return {
        "period": {"start": start.isoformat(), "end": end.isoformat()},
        "active_employees": emp_qs.count(),
        "attendance_records": total_att,
        "late_arrivals": late_att,
        "total_worked_hours": round((att_aggs["w"] or 0) / 60.0, 2),
        "total_overtime_hours": round((att_aggs["ot"] or 0) / 60.0, 2),
        "scheduled_shifts": shift_qs.count(),
        "average_customer_rating": round(float(fb_qs.aggregate(a=Avg("overall_rating"))["a"] or 0), 2),
        "computed_at": timezone.now().isoformat(),
    }


def build_platform_usage_analytics() -> dict:
    sub_dist = list(
        OrganizationSubscription.objects.values("status").annotate(count=Count("id"))
    )
    outbox_stats = list(OutboxEvent.objects.values("status").annotate(count=Count("id")))
    return {
        "total_organizations": Organization.objects.count(),
        "active_restaurants": Restaurant.objects.count(),
        "active_branches": Branch.objects.count(),
        "total_users": User.objects.count(),
        "total_orders_platform": Order.objects.exclude(status=Order.Status.CANCELLED).count(),
        "subscription_distribution": sub_dist,
        "outbox_event_stats": outbox_stats,
        "computed_at": timezone.now().isoformat(),
    }
