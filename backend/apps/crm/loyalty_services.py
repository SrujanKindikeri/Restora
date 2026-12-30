import uuid
from datetime import timedelta
from decimal import Decimal, ROUND_FLOOR
from django.db import transaction
from django.db.models import Count, Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.events.services import emit_outbox_event
from apps.organizations.models import Organization
from apps.pos.models import Coupon, Order
from .models import (
    CampaignDelivery,
    CouponRedemption,
    CouponRule,
    Customer,
    CustomerConsent,
    CustomerLoyaltyAccount,
    LoyaltyProgram,
    LoyaltyReward,
    LoyaltyTier,
    LoyaltyTransaction,
    MarketingCampaign,
    RewardRedemption,
)


def get_or_create_loyalty_program(org: Organization) -> LoyaltyProgram:
    prog, _ = LoyaltyProgram.objects.get_or_create(organization=org)
    return prog


def get_or_create_loyalty_account(customer: Customer) -> CustomerLoyaltyAccount:
    prog = get_or_create_loyalty_program(customer.organization)
    acct, _ = CustomerLoyaltyAccount.objects.get_or_create(
        customer=customer,
        defaults={"organization": customer.organization, "program": prog},
    )
    return acct


def _evaluate_customer_tier(account: CustomerLoyaltyAccount) -> None:
    orders = Order.objects.filter(
        organization=account.organization,
        customer=account.customer,
        payment_status=Order.PaymentStatus.PAID,
    ).exclude(status=Order.Status.CANCELLED)
    aggs = orders.aggregate(spend=Sum("paid_amount"), visits=Count("id"))
    spend = aggs["spend"] or Decimal("0.00")
    visits = aggs["visits"] or 0

    best_tier = (
        LoyaltyTier.objects.filter(
            program=account.program, min_spend__lte=spend, min_visits__lte=visits
        )
        .order_by("-min_spend", "-min_visits")
        .first()
    )
    if best_tier and account.tier_id != best_tier.id:
        account.tier = best_tier
        account.save(update_fields=["tier", "updated_at"])


@transaction.atomic
def post_loyalty_transaction(
    *,
    account: CustomerLoyaltyAccount,
    transaction_type: str,
    points_delta: int,
    reason: str = "",
    branch=None,
    order: Order | None = None,
    idempotency_key: str | None = None,
    user: User | None = None,
    expires_at=None,
) -> tuple[LoyaltyTransaction, bool]:
    if idempotency_key:
        existing = LoyaltyTransaction.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            return existing, True

    locked = CustomerLoyaltyAccount.objects.select_for_update().get(id=account.id)
    new_balance = locked.points_balance + points_delta
    if new_balance < 0 and transaction_type == LoyaltyTransaction.TransactionType.REDEEMED:
        raise ValidationError(
            f"Insufficient loyalty points (available: {locked.points_balance}, requested: {abs(points_delta)})."
        )
    new_balance = max(0, new_balance)

    if points_delta > 0:
        locked.lifetime_points_earned += points_delta
    elif transaction_type == LoyaltyTransaction.TransactionType.REDEEMED:
        locked.lifetime_points_redeemed += abs(points_delta)

    locked.points_balance = new_balance
    locked.save(
        update_fields=[
            "points_balance",
            "lifetime_points_earned",
            "lifetime_points_redeemed",
            "updated_at",
        ]
    )

    tx = LoyaltyTransaction.objects.create(
        organization=locked.organization,
        customer=locked.customer,
        account=locked,
        branch=branch,
        order=order,
        transaction_type=transaction_type,
        points_delta=points_delta,
        balance_after=new_balance,
        expires_at=expires_at,
        reason=reason[:255],
        idempotency_key=idempotency_key,
        created_by=user,
    )
    emit_outbox_event(
        event_type=f"crm.loyalty.{transaction_type}",
        aggregate_type="loyalty_transaction",
        aggregate_id=str(tx.id),
        organization_id=locked.organization_id,
        payload={"customer_id": str(locked.customer_id), "points_delta": points_delta},
    )
    return tx, False


@transaction.atomic
def award_loyalty_points_for_order(
    *, order: Order, user: User | None = None
) -> LoyaltyTransaction | None:
    if not order.customer_id:
        return None
    if order.status == Order.Status.CANCELLED or order.payment_status != Order.PaymentStatus.PAID:
        return None

    prog = get_or_create_loyalty_program(order.organization)
    if not prog.is_active or prog.currency_unit_amount <= Decimal("0.00"):
        return None

    idem_key = f"earn:order:{order.id}"
    existing = LoyaltyTransaction.objects.filter(idempotency_key=idem_key).first()
    if existing:
        return existing

    eligible = order.subtotal
    if prog.exclude_discounts:
        eligible -= order.discount_total
    if not prog.exclude_taxes:
        eligible += order.tax_total
    if not prog.exclude_delivery:
        eligible += order.delivery_charge
    eligible = max(Decimal("0.00"), eligible)

    account = get_or_create_loyalty_account(order.customer)
    _evaluate_customer_tier(account)
    account.refresh_from_db()

    multiplier = account.tier.earn_multiplier if account.tier else Decimal("1.00")
    raw_points = (eligible / prog.currency_unit_amount) * Decimal(prog.points_per_unit) * multiplier
    points = int(raw_points.to_integral_value(rounding=ROUND_FLOOR))
    if points <= 0:
        return None

    exp_at = (
        timezone.now() + timedelta(days=prog.points_expiry_days)
        if prog.points_expiry_days
        else None
    )
    tx, _ = post_loyalty_transaction(
        account=account,
        transaction_type=LoyaltyTransaction.TransactionType.EARNED,
        points_delta=points,
        reason=f"Earned on order {order.order_number}",
        branch=order.branch,
        order=order,
        idempotency_key=idem_key,
        user=user,
        expires_at=exp_at,
    )
    return tx


@transaction.atomic
def reverse_loyalty_points_for_order(
    *,
    order: Order,
    refund_amount: Decimal | None = None,
    user: User | None = None,
    reason: str = "Order refunded/cancelled",
) -> LoyaltyTransaction | None:
    if not order.customer_id:
        return None
    prog = get_or_create_loyalty_program(order.organization)
    if not prog.reverse_on_refund:
        return None

    earned_tx = LoyaltyTransaction.objects.filter(
        order=order, transaction_type=LoyaltyTransaction.TransactionType.EARNED
    ).first()
    if not earned_tx or earned_tx.points_delta <= 0:
        return None

    already_reversed = abs(
        LoyaltyTransaction.objects.filter(
            order=order, transaction_type=LoyaltyTransaction.TransactionType.REFUND_REVERSAL
        ).aggregate(total=Sum("points_delta"))["total"]
        or 0
    )
    remaining_to_reverse = earned_tx.points_delta - already_reversed
    if remaining_to_reverse <= 0:
        return None

    if refund_amount is not None and prog.proportional_refund_reversal and order.paid_amount > Decimal("0.00"):
        ratio = min(Decimal("1.00"), refund_amount / order.paid_amount)
        rev_pts = min(
            remaining_to_reverse,
            int((Decimal(earned_tx.points_delta) * ratio).to_integral_value(rounding=ROUND_FLOOR)),
        )
    else:
        rev_pts = remaining_to_reverse

    if rev_pts <= 0:
        return None

    account = get_or_create_loyalty_account(order.customer)
    idem = f"rev:order:{order.id}:{already_reversed + rev_pts}"
    tx, _ = post_loyalty_transaction(
        account=account,
        transaction_type=LoyaltyTransaction.TransactionType.REFUND_REVERSAL,
        points_delta=-rev_pts,
        reason=f"{reason} ({order.order_number})",
        branch=order.branch,
        order=order,
        idempotency_key=idem,
        user=user,
    )
    return tx


@transaction.atomic
def claim_loyalty_reward(
    *, customer: Customer, reward: LoyaltyReward, user: User | None = None
) -> RewardRedemption:
    if not reward.is_active or reward.organization_id != customer.organization_id:
        raise ValidationError("Reward is inactive or unavailable.")
    account = get_or_create_loyalty_account(customer)
    post_loyalty_transaction(
        account=account,
        transaction_type=LoyaltyTransaction.TransactionType.REDEEMED,
        points_delta=-reward.points_cost,
        reason=f"Claimed reward: {reward.name}",
        user=user,
    )
    redemption = RewardRedemption.objects.create(
        organization=customer.organization,
        customer=customer,
        reward=reward,
        redemption_code=f"RWD-{uuid.uuid4().hex[:8].upper()}",
        expires_at=timezone.now() + timedelta(days=reward.valid_days),
    )
    emit_outbox_event(
        event_type="crm.reward.claimed",
        aggregate_type="reward_redemption",
        aggregate_id=str(redemption.id),
        organization_id=customer.organization_id,
        payload={"customer_id": str(customer.id), "reward_id": str(reward.id)},
    )
    return redemption


def validate_coupon_crm_eligibility(
    *, coupon: Coupon, branch, customer: Customer | None
) -> None:
    rule = getattr(coupon, "crm_rule", None)
    if not rule:
        return
    if rule.allowed_branches.exists() and not rule.allowed_branches.filter(id=branch.id).exists():
        raise ValidationError("Coupon is not valid at this branch.")
    if rule.per_customer_limit is not None:
        if not customer:
            raise ValidationError("Customer identification is required for this coupon.")
        used = CouponRedemption.objects.filter(coupon=coupon, customer=customer).count()
        if used >= rule.per_customer_limit:
            raise ValidationError("Per-customer coupon usage limit reached.")
    if rule.new_customers_only:
        if not customer:
            raise ValidationError("Customer identification is required for new-customer coupons.")
        if Order.objects.filter(customer=customer).exclude(status=Order.Status.CANCELLED).exists():
            raise ValidationError("This coupon is valid for new customers only.")
    if rule.allowed_segments.exists():
        if not customer:
            raise ValidationError("Customer identification is required for segment-restricted coupons.")
        if not customer.segment_memberships.filter(segment__in=rule.allowed_segments.all()).exists():
            raise ValidationError("Customer does not belong to an eligible segment for this coupon.")
    if rule.allowed_tiers.exists():
        acct = getattr(customer, "loyalty_account", None) if customer else None
        if not acct or not acct.tier_id or not rule.allowed_tiers.filter(id=acct.tier_id).exists():
            raise ValidationError("Customer loyalty tier is not eligible for this coupon.")


@transaction.atomic
def dispatch_marketing_campaign(
    *, campaign: MarketingCampaign, user: User | None = None
) -> dict:
    if campaign.status not in (
        MarketingCampaign.Status.DRAFT,
        MarketingCampaign.Status.SCHEDULED,
        MarketingCampaign.Status.RUNNING,
    ):
        raise ValidationError("Campaign is not in a dispatchable state.")

    if campaign.target_segment:
        customers = list(
            Customer.objects.filter(
                segment_memberships__segment=campaign.target_segment,
                status=Customer.Status.ACTIVE,
            )
        )
    else:
        customers = list(
            Customer.objects.filter(organization=campaign.organization, status=Customer.Status.ACTIVE)
        )

    channels = campaign.channels or ["in_app"]
    now = timezone.now()
    cap_cutoff = now - timedelta(hours=campaign.frequency_cap_hours)
    stats = {"sent": 0, "skipped_no_consent": 0, "skipped_frequency_cap": 0}

    for cust in customers:
        for ch in channels:
            dedupe = f"camp:{campaign.id}:{cust.id}:{ch}"
            if CampaignDelivery.objects.filter(dedupe_key=dedupe).exists():
                continue

            has_consent = CustomerConsent.objects.filter(
                customer=cust,
                channel=ch,
                purpose=CustomerConsent.Purpose.MARKETING,
                is_granted=True,
            ).exists()
            if not has_consent:
                CampaignDelivery.objects.create(
                    campaign=campaign,
                    customer=cust,
                    channel=ch,
                    status=CampaignDelivery.Status.SKIPPED_NO_CONSENT,
                    dedupe_key=dedupe,
                )
                stats["skipped_no_consent"] += 1
                continue

            recent_send = CampaignDelivery.objects.filter(
                customer=cust,
                channel=ch,
                status=CampaignDelivery.Status.SENT,
                sent_at__gte=cap_cutoff,
            ).exists()
            if recent_send:
                CampaignDelivery.objects.create(
                    campaign=campaign,
                    customer=cust,
                    channel=ch,
                    status=CampaignDelivery.Status.SKIPPED_FREQUENCY_CAP,
                    dedupe_key=dedupe,
                )
                stats["skipped_frequency_cap"] += 1
                continue

            CampaignDelivery.objects.create(
                campaign=campaign,
                customer=cust,
                channel=ch,
                status=CampaignDelivery.Status.SENT,
                dedupe_key=dedupe,
                sent_at=now,
            )
            stats["sent"] += 1

    campaign.status = MarketingCampaign.Status.COMPLETED
    campaign.save(update_fields=["status", "updated_at"])
    emit_outbox_event(
        event_type="crm.campaign.dispatched",
        aggregate_type="marketing_campaign",
        aggregate_id=str(campaign.id),
        organization_id=campaign.organization_id,
        payload=stats,
    )
    return stats
