import re
from decimal import Decimal, ROUND_HALF_UP
from datetime import timedelta
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.events.services import emit_outbox_event
from apps.organizations.models import Organization
from apps.pos.models import Order, OrderItem
from apps.seating.models import Reservation
from .models import (
    Customer,
    CustomerConsent,
    CustomerConsentHistory,
    CustomerLoyaltyAccount,
    CustomerPreference,
    CustomerProfileMerge,
    CustomerSegment,
    CustomerSegmentMembership,
    LoyaltyTransaction,
)


def normalize_phone(phone: str | None) -> str:
    if not phone:
        return ""
    cleaned = re.sub(r"[^\d+]", "", phone.strip())
    return cleaned


def normalize_email(email: str | None) -> str:
    return (email or "").strip().lower()


@transaction.atomic
def resolve_or_create_customer(
    *,
    organization: Organization,
    full_name: str,
    phone: str = "",
    email: str = "",
    source: str = Customer.Source.POS,
    preferred_branch=None,
) -> tuple[Customer, bool]:
    norm_phone = normalize_phone(phone)
    norm_email = normalize_email(email)

    if norm_phone:
        existing = Customer.objects.filter(
            organization=organization, phone=norm_phone
        ).exclude(status__in=[Customer.Status.MERGED, Customer.Status.ANONYMIZED]).first()
        if existing:
            return existing, False

    if norm_email:
        existing = Customer.objects.filter(
            organization=organization, email=norm_email
        ).exclude(status__in=[Customer.Status.MERGED, Customer.Status.ANONYMIZED]).first()
        if existing:
            return existing, False

    customer = Customer.objects.create(
        organization=organization,
        full_name=(full_name or "Guest Customer").strip()[:160],
        phone=norm_phone,
        email=norm_email,
        source=source,
        preferred_branch=preferred_branch,
    )
    CustomerPreference.objects.get_or_create(customer=customer)
    emit_outbox_event(
        event_type="crm.customer.created",
        aggregate_type="customer",
        aggregate_id=str(customer.id),
        organization_id=organization.id,
        payload={"source": source},
    )
    return customer, True


@transaction.atomic
def merge_customers(
    *, source_customer: Customer, target_customer: Customer, user: User
) -> CustomerProfileMerge:
    if source_customer.id == target_customer.id:
        raise ValidationError("Cannot merge a customer into itself.")
    if source_customer.organization_id != target_customer.organization_id:
        raise ValidationError("Cannot merge customers across organizations.")
    if source_customer.status in (Customer.Status.MERGED, Customer.Status.ANONYMIZED):
        raise ValidationError("Source customer is already merged or anonymized.")

    orders_moved = Order.objects.filter(customer=source_customer).update(customer=target_customer)
    source_customer.feedbacks.update(customer=target_customer)
    source_customer.complaints.update(customer=target_customer)
    source_customer.coupon_redemptions.update(customer=target_customer)
    source_customer.reward_redemptions.update(customer=target_customer)

    # Merge loyalty balance via ledger transfer if source has points
    src_acct = getattr(source_customer, "loyalty_account", None)
    if src_acct and src_acct.points_balance != 0:
        from .loyalty_services import get_or_create_loyalty_account, post_loyalty_transaction

        tgt_acct = get_or_create_loyalty_account(target_customer)
        pts = src_acct.points_balance
        post_loyalty_transaction(
            account=src_acct,
            transaction_type=LoyaltyTransaction.TransactionType.REVERSAL,
            points_delta=-pts,
            reason=f"Merged into customer {target_customer.id}",
            idempotency_key=f"merge-out:{source_customer.id}:{target_customer.id}",
            user=user,
        )
        post_loyalty_transaction(
            account=tgt_acct,
            transaction_type=LoyaltyTransaction.TransactionType.BONUS,
            points_delta=pts,
            reason=f"Merged from customer {source_customer.id}",
            idempotency_key=f"merge-in:{source_customer.id}:{target_customer.id}",
            user=user,
        )

    # Preserve tags
    merged_tags = list(dict.fromkeys([*(target_customer.tags or []), *(source_customer.tags or [])]))
    target_customer.tags = merged_tags
    if not target_customer.phone and source_customer.phone:
        target_customer.phone = source_customer.phone
    if not target_customer.email and source_customer.email:
        target_customer.email = source_customer.email
    target_customer.save()

    source_customer.status = Customer.Status.MERGED
    source_customer.merged_into = target_customer
    source_customer.phone = ""
    source_customer.email = ""
    source_customer.save()

    return CustomerProfileMerge.objects.create(
        organization=target_customer.organization,
        source_customer=source_customer,
        target_customer=target_customer,
        merged_by=user,
        summary={"orders_moved": orders_moved},
    )


@transaction.atomic
def anonymize_customer(*, customer: Customer, user: User) -> Customer:
    customer.full_name = f"Anonymized Customer {str(customer.id)[:8]}"
    customer.phone = ""
    customer.email = ""
    customer.date_of_birth = None
    customer.notes = ""
    customer.tags = []
    customer.status = Customer.Status.ANONYMIZED
    customer.save()

    pref = getattr(customer, "preferences", None)
    if pref:
        pref.allergies = ""
        pref.dietary_preferences = []
        pref.special_occasions = []
        pref.save()

    for consent in customer.consents.filter(is_granted=True):
        update_customer_consent(
            customer=customer,
            channel=consent.channel,
            purpose=consent.purpose,
            is_granted=False,
            source="anonymization",
            user=user,
        )
    return customer


@transaction.atomic
def update_customer_consent(
    *,
    customer: Customer,
    channel: str,
    purpose: str,
    is_granted: bool,
    source: str = "staff",
    user: User | None = None,
) -> CustomerConsent:
    now = timezone.now()
    consent, _ = CustomerConsent.objects.get_or_create(
        customer=customer,
        channel=channel,
        purpose=purpose,
        defaults={"organization": customer.organization},
    )
    consent.is_granted = is_granted
    consent.source = source[:64]
    if is_granted:
        consent.granted_at = now
        consent.withdrawn_at = None
    else:
        consent.withdrawn_at = now
    consent.save()

    CustomerConsentHistory.objects.create(
        customer=customer,
        channel=channel,
        purpose=purpose,
        is_granted=is_granted,
        source=source[:64],
        changed_by=user,
    )
    emit_outbox_event(
        event_type="crm.consent.updated",
        aggregate_type="customer",
        aggregate_id=str(customer.id),
        organization_id=customer.organization_id,
        payload={"channel": channel, "purpose": purpose, "is_granted": is_granted},
    )
    return consent


def build_customer_360(customer: Customer, include_sensitive_preferences: bool = False) -> dict:
    orders_qs = Order.objects.filter(organization=customer.organization).filter(
        Q(customer=customer) | (Q(customer__isnull=True) & Q(customer_phone=customer.phone) if customer.phone else Q(pk__isnull=True))
    ).select_related("branch").order_by("-created_at")

    valid_orders = orders_qs.exclude(status=Order.Status.CANCELLED)
    completed_orders = valid_orders.filter(
        status__in=[Order.Status.COMPLETED, Order.Status.READY, Order.Status.PLACED, Order.Status.CONFIRMED, Order.Status.PREPARING]
    )

    aggs = completed_orders.aggregate(
        gross=Sum("subtotal"),
        discounts=Sum("discount_total"),
        total_paid=Sum("paid_amount"),
        refunds=Sum("refunded_amount"),
        count=Count("id"),
    )
    gross_spend = aggs["gross"] or Decimal("0.00")
    discounts = aggs["discounts"] or Decimal("0.00")
    refunds = aggs["refunds"] or Decimal("0.00")
    total_paid = aggs["total_paid"] or Decimal("0.00")
    net_spend = max(Decimal("0.00"), total_paid - refunds)
    order_count = aggs["count"] or 0
    aov = (net_spend / order_count).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if order_count > 0 else Decimal("0.00")

    top_items = list(
        OrderItem.objects.filter(order__in=completed_orders)
        .values("product_name_snapshot")
        .annotate(total_qty=Sum("quantity"))
        .order_by("-total_qty")[:5]
    )

    reservations = []
    if customer.phone:
        reservations = list(
            Reservation.objects.filter(
                organization=customer.organization, customer_phone=customer.phone
            )
            .order_by("-start_at")[:20]
            .values("id", "reservation_number", "start_at", "party_size", "status")
        )

    acct = getattr(customer, "loyalty_account", None)
    pref = getattr(customer, "preferences", None)
    pref_data = None
    if pref:
        pref_data = {
            "favorite_categories": pref.favorite_categories,
            "favorite_items": pref.favorite_items,
            "preferred_order_type": pref.preferred_order_type,
            "preferred_seating": pref.preferred_seating,
            "dietary_preferences": pref.dietary_preferences if include_sensitive_preferences else [],
            "allergies": pref.allergies if include_sensitive_preferences else "",
        }

    return {
        "customer_id": str(customer.id),
        "full_name": customer.full_name,
        "phone": customer.phone,
        "email": customer.email,
        "status": customer.status,
        "source": customer.source,
        "tags": customer.tags,
        "notes": customer.notes,
        "date_of_birth": customer.date_of_birth,
        "created_at": customer.created_at,
        "preferences": pref_data,
        "loyalty": {
            "points_balance": acct.points_balance if acct else 0,
            "lifetime_earned": acct.lifetime_points_earned if acct else 0,
            "lifetime_redeemed": acct.lifetime_points_redeemed if acct else 0,
            "tier": acct.tier.name if acct and acct.tier else None,
        },
        "analytics": {
            "completed_orders": order_count,
            "gross_spend": str(gross_spend),
            "discounts": str(discounts),
            "refunds": str(refunds),
            "net_spend": str(net_spend),
            "average_order_value": str(aov),
            "customer_lifetime_value": str(net_spend),
            "clv_formula": "total_paid_amount - total_refunded_amount",
            "top_items": top_items,
        },
        "orders": [
            {
                "id": str(o.id),
                "order_number": o.order_number,
                "branch_name": o.branch.name,
                "order_type": o.order_type,
                "status": o.status,
                "payment_status": o.payment_status,
                "total_amount": str(o.total_amount),
                "refunded_amount": str(o.refunded_amount),
                "created_at": o.created_at,
            }
            for o in orders_qs[:25]
        ],
        "reservations": reservations,
        "loyalty_transactions": list(
            customer.loyalty_transactions.values(
                "id", "transaction_type", "points_delta", "balance_after", "reason", "created_at"
            )[:25]
        ),
        "consents": list(
            customer.consents.values("channel", "purpose", "is_granted", "granted_at", "withdrawn_at")
        ),
        "feedbacks": list(
            customer.feedbacks.values("id", "overall_rating", "comment", "status", "created_at")[:15]
        ),
        "complaints": list(
            customer.complaints.values("id", "complaint_number", "category", "priority", "status", "created_at")[:15]
        ),
    }


def _match_rule(customer: Customer, metrics: dict, rule: dict) -> bool:
    field = rule.get("field")
    op = rule.get("op", "gte")
    val = rule.get("value")

    if field == "completed_orders":
        actual = metrics["orders"]
        target = int(val or 0)
    elif field == "net_spend":
        actual = metrics["net_spend"]
        target = Decimal(str(val or "0"))
    elif field == "loyalty_points":
        actual = metrics["points"]
        target = int(val or 0)
    elif field == "last_visit_days":
        actual = metrics["days_since_last"]
        if actual is None:
            return False
        target = int(val or 0)
    elif field == "tag":
        return str(val) in (customer.tags or [])
    elif field == "preferred_branch":
        return str(customer.preferred_branch_id) == str(val)
    else:
        return False

    if op == "gt":
        return actual > target
    if op == "gte":
        return actual >= target
    if op == "lt":
        return actual < target
    if op == "lte":
        return actual <= target
    if op == "eq":
        return actual == target
    return False


@transaction.atomic
def refresh_segment_membership(segment: CustomerSegment) -> int:
    if not segment.is_dynamic:
        return segment.memberships.count()

    customers = list(
        Customer.objects.filter(
            organization=segment.organization, status=Customer.Status.ACTIVE
        ).select_related("loyalty_account")
    )
    now = timezone.now()
    matched_ids = []

    for c in customers:
        orders = Order.objects.filter(organization=segment.organization, customer=c).exclude(
            status=Order.Status.CANCELLED
        )
        aggs = orders.aggregate(
            cnt=Count("id"), paid=Sum("paid_amount"), ref=Sum("refunded_amount")
        )
        last_order = orders.order_by("-created_at").values_list("created_at", flat=True).first()
        days_since = (now - last_order).days if last_order else None
        acct = getattr(c, "loyalty_account", None)
        metrics = {
            "orders": aggs["cnt"] or 0,
            "net_spend": max(Decimal("0.00"), (aggs["paid"] or Decimal("0.00")) - (aggs["ref"] or Decimal("0.00"))),
            "points": acct.points_balance if acct else 0,
            "days_since_last": days_since,
        }
        rules = segment.rules or []
        if not rules:
            is_match = True
        elif segment.logic_operator == CustomerSegment.LogicOp.OR:
            is_match = any(_match_rule(c, metrics, r) for r in rules)
        else:
            is_match = all(_match_rule(c, metrics, r) for r in rules)

        if is_match:
            matched_ids.append(c.id)

    CustomerSegmentMembership.objects.filter(segment=segment).exclude(customer_id__in=matched_ids).delete()
    existing_ids = set(
        CustomerSegmentMembership.objects.filter(segment=segment).values_list("customer_id", flat=True)
    )
    new_members = [
        CustomerSegmentMembership(segment=segment, customer_id=cid)
        for cid in matched_ids
        if cid not in existing_ids
    ]
    if new_members:
        CustomerSegmentMembership.objects.bulk_create(new_members)

    segment.member_count = len(matched_ids)
    segment.last_refreshed_at = now
    segment.save(update_fields=["member_count", "last_refreshed_at"])
    return segment.member_count
