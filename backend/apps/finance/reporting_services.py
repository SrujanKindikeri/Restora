from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from django.db.models import Count, Sum
from django.utils import timezone

from apps.inventory.models import InventoryConsumption, WastageRecord
from apps.organizations.models import Branch, Organization
from apps.pos.models import Order, OrderTaxLine, Payment, Refund
from apps.workforce.models import PayrollRun
from .models import CustomerReceivable, Expense, SupplierInvoice


def q2(v: Decimal) -> Decimal:
    return Decimal(str(v)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _date_bounds(start_date: date | None, end_date: date | None):
    today = timezone.localdate()
    end = end_date or today
    start = start_date or (end - timedelta(days=30))
    return start, end


def build_sales_report(
    *,
    org: Organization,
    branch_id: str | None = None,
    allowed_branch_ids: list[str] | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict:
    start, end = _date_bounds(start_date, end_date)
    orders_qs = Order.objects.filter(
        organization=org, created_at__date__gte=start, created_at__date__lte=end
    )
    if branch_id:
        orders_qs = orders_qs.filter(branch_id=branch_id)
    elif allowed_branch_ids is not None:
        orders_qs = orders_qs.filter(branch_id__in=allowed_branch_ids)

    cancelled_count = orders_qs.filter(status=Order.Status.CANCELLED).count()
    active_orders = orders_qs.exclude(status=Order.Status.CANCELLED)

    aggs = active_orders.aggregate(
        gross=Sum("subtotal"),
        discounts=Sum("discount_total"),
        taxes=Sum("tax_total"),
        paid=Sum("paid_amount"),
        refunds=Sum("refunded_amount"),
        count=Count("id"),
    )
    gross = aggs["gross"] or Decimal("0.00")
    discounts = aggs["discounts"] or Decimal("0.00")
    taxes = aggs["taxes"] or Decimal("0.00")
    paid = aggs["paid"] or Decimal("0.00")
    refunds = aggs["refunds"] or Decimal("0.00")
    net_sales = max(Decimal("0.00"), q2(gross - discounts - refunds))
    order_count = aggs["count"] or 0
    aov = q2(net_sales / order_count) if order_count > 0 else Decimal("0.00")

    payments_qs = Payment.objects.filter(
        organization=org,
        status=Payment.Status.SUCCEEDED,
        order__in=active_orders,
    )
    by_method = list(
        payments_qs.values("method").annotate(total=Sum("amount"), count=Count("id")).order_by("-total")
    )
    by_order_type = list(
        active_orders.values("order_type")
        .annotate(total=Sum("total_amount"), count=Count("id"))
        .order_by("-total")
    )

    return {
        "period": {"start": start.isoformat(), "end": end.isoformat()},
        "gross_sales": str(q2(gross)),
        "discounts": str(q2(discounts)),
        "taxes_collected": str(q2(taxes)),
        "refunds": str(q2(refunds)),
        "net_sales": str(net_sales),
        "collected_payments": str(q2(paid)),
        "order_count": order_count,
        "cancelled_orders": cancelled_count,
        "average_order_value": str(aov),
        "by_payment_method": [
            {"method": r["method"], "total": str(q2(r["total"] or 0)), "count": r["count"]}
            for r in by_method
        ],
        "by_order_type": [
            {"order_type": r["order_type"], "total": str(q2(r["total"] or 0)), "count": r["count"]}
            for r in by_order_type
        ],
    }


def build_tax_report(
    *,
    org: Organization,
    branch_id: str | None = None,
    allowed_branch_ids: list[str] | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict:
    start, end = _date_bounds(start_date, end_date)
    lines_qs = OrderTaxLine.objects.filter(
        order__organization=org,
        order__created_at__date__gte=start,
        order__created_at__date__lte=end,
    ).exclude(order__status=Order.Status.CANCELLED)
    if branch_id:
        lines_qs = lines_qs.filter(order__branch_id=branch_id)
    elif allowed_branch_ids is not None:
        lines_qs = lines_qs.filter(order__branch_id__in=allowed_branch_ids)

    grouped = list(
        lines_qs.values("component_name", "rate_percent")
        .annotate(taxable=Sum("taxable_amount"), tax=Sum("tax_amount"))
        .order_by("component_name", "rate_percent")
    )
    total_tax = sum((r["tax"] or Decimal("0.00") for r in grouped), Decimal("0.00"))
    return {
        "period": {"start": start.isoformat(), "end": end.isoformat()},
        "total_tax_collected": str(q2(total_tax)),
        "components": [
            {
                "component_name": r["component_name"],
                "rate_percent": str(r["rate_percent"]),
                "taxable_amount": str(q2(r["taxable"] or 0)),
                "tax_amount": str(q2(r["tax"] or 0)),
            }
            for r in grouped
        ],
    }


def build_profit_and_loss(
    *,
    org: Organization,
    branch_id: str | None = None,
    allowed_branch_ids: list[str] | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict:
    start, end = _date_bounds(start_date, end_date)
    sales = build_sales_report(
        org=org,
        branch_id=branch_id,
        allowed_branch_ids=allowed_branch_ids,
        start_date=start,
        end_date=end,
    )
    net_sales = Decimal(sales["net_sales"])

    # COGS from Phase 12 InventoryConsumption + WastageRecord
    cons_qs = InventoryConsumption.objects.filter(
        organization=org,
        created_at__date__gte=start,
        created_at__date__lte=end,
    ).exclude(status=InventoryConsumption.Status.REVERSED)
    waste_qs = WastageRecord.objects.filter(
        organization=org, created_at__date__gte=start, created_at__date__lte=end
    )
    exp_qs = Expense.objects.filter(
        organization=org,
        expense_date__gte=start,
        expense_date__lte=end,
        status__in=[Expense.Status.APPROVED, Expense.Status.PAID],
    )
    payroll_qs = PayrollRun.objects.filter(
        organization=org,
        period_end__gte=start,
        period_end__lte=end,
        status__in=[PayrollRun.Status.APPROVED, PayrollRun.Status.FINALIZED, PayrollRun.Status.PAID],
    )

    if branch_id:
        cons_qs = cons_qs.filter(branch_id=branch_id)
        waste_qs = waste_qs.filter(branch_id=branch_id)
        exp_qs = exp_qs.filter(branch_id=branch_id)
        payroll_qs = payroll_qs.filter(branch_id=branch_id)
    elif allowed_branch_ids is not None:
        cons_qs = cons_qs.filter(branch_id__in=allowed_branch_ids)
        waste_qs = waste_qs.filter(branch_id__in=allowed_branch_ids)
        exp_qs = exp_qs.filter(branch_id__in=allowed_branch_ids)

    cons_cost = cons_qs.aggregate(total=Sum("total_cost"))["total"] or Decimal("0.00")
    waste_cost = waste_qs.aggregate(total=Sum("estimated_cost"))["total"] or Decimal("0.00")
    cogs = q2(cons_cost + waste_cost)
    gross_profit = q2(net_sales - cogs)

    operating_expenses = q2(exp_qs.aggregate(total=Sum("total_amount"))["total"] or Decimal("0.00"))
    payroll_expenses = q2(payroll_qs.aggregate(total=Sum("total_net"))["total"] or Decimal("0.00"))
    net_profit = q2(gross_profit - operating_expenses - payroll_expenses)

    costing_warning = (
        "No inventory consumption records found for orders in this period; COGS may be incomplete."
        if sales["order_count"] > 0 and cons_cost == Decimal("0.00")
        else None
    )

    return {
        "period": {"start": start.isoformat(), "end": end.isoformat()},
        "gross_sales": sales["gross_sales"],
        "discounts": sales["discounts"],
        "refunds": sales["refunds"],
        "net_sales": str(net_sales),
        "cogs": str(cogs),
        "gross_profit": str(gross_profit),
        "operating_expenses": str(operating_expenses),
        "payroll_expenses": str(payroll_expenses),
        "net_profit": str(net_profit),
        "costing_warning": costing_warning,
    }


def build_branch_financial_summary(
    *,
    org: Organization,
    allowed_branch_ids: list[str] | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> list[dict]:
    start, end = _date_bounds(start_date, end_date)
    branches = Branch.objects.filter(organization=org)
    if allowed_branch_ids is not None:
        branches = branches.filter(id__in=allowed_branch_ids)

    summaries = []
    for br in branches:
        pnl = build_profit_and_loss(
            org=org, branch_id=str(br.id), start_date=start, end_date=end
        )
        ap_out = sum(
            (
                inv.outstanding_balance
                for inv in SupplierInvoice.objects.filter(
                    organization=org, branch=br
                ).exclude(status__in=[SupplierInvoice.Status.PAID, SupplierInvoice.Status.CANCELLED])
            ),
            Decimal("0.00"),
        )
        ar_out = sum(
            (
                rec.outstanding_balance
                for rec in CustomerReceivable.objects.filter(
                    organization=org, branch=br
                ).exclude(status__in=[CustomerReceivable.Status.PAID, CustomerReceivable.Status.WRITTEN_OFF])
            ),
            Decimal("0.00"),
        )
        summaries.append(
            {
                "branch_id": str(br.id),
                "branch_name": br.name,
                **pnl,
                "outstanding_payables": str(q2(ap_out)),
                "outstanding_receivables": str(q2(ar_out)),
            }
        )
    return summaries
