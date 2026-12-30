import uuid
from decimal import Decimal, ROUND_HALF_UP
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.events.services import emit_outbox_event
from apps.organizations.models import Branch, Organization, Restaurant
from apps.organizations.services import invalidate_organization_cache, record_organization_activity
from .models import (
    Coupon,
    CustomizationGroup,
    CustomizationOption,
    Discount,
    MenuItem,
    MenuItemAddon,
    MenuItemVariant,
    Order,
    OrderDiscount,
    OrderItem,
    OrderItemAddon,
    OrderItemCustomization,
    OrderStatusHistory,
    OrderTaxLine,
    Payment,
    Receipt,
    Refund,
    TaxProfile,
)

TWO_PLACES = Decimal("0.01")


def q2(value: Decimal) -> Decimal:
    return value.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


VALID_TRANSITIONS: dict[str, set[str]] = {
    Order.Status.DRAFT: {Order.Status.PLACED, Order.Status.CANCELLED},
    Order.Status.PLACED: {Order.Status.CONFIRMED, Order.Status.CANCELLED},
    Order.Status.CONFIRMED: {Order.Status.PREPARING, Order.Status.CANCELLED},
    Order.Status.PREPARING: {Order.Status.READY, Order.Status.CANCELLED},
    Order.Status.READY: {Order.Status.COMPLETED, Order.Status.CANCELLED},
    Order.Status.COMPLETED: set(),
    Order.Status.CANCELLED: set(),
}


def _resolve_tax_profile(item: MenuItem, branch: Branch, org: Organization) -> TaxProfile | None:
    if item.is_tax_exempt:
        return None
    if item.tax_profile and item.tax_profile.is_active:
        return item.tax_profile
    branch_default = TaxProfile.objects.filter(
        organization=org, branch=branch, is_default=True, is_active=True
    ).first()
    if branch_default:
        return branch_default
    return TaxProfile.objects.filter(
        organization=org, branch__isnull=True, is_default=True, is_active=True
    ).first()


@transaction.atomic
def create_pos_order(
    *,
    org: Organization,
    restaurant: Restaurant,
    branch: Branch,
    user: User,
    data: dict,
    ip_address: str | None = None,
) -> tuple[Order, bool]:
    """Create a POS order atomically with immutable snapshots, taxes, and discounts."""
    idem_key = (data.get("idempotency_key") or "").strip() or None
    if idem_key:
        existing = Order.objects.filter(organization=org, idempotency_key=idem_key).first()
        if existing:
            return existing, True

    items_payload = data.get("items") or []
    if not items_payload:
        raise ValidationError("Order must contain at least one item.")

    order_number = f"ORD-{timezone.now().strftime('%y%m%d')}-{uuid.uuid4().hex[:5].upper()}"
    initial_status = (
        Order.Status.PLACED if data.get("place_immediately", True) else Order.Status.DRAFT
    )

    resolved_customer = None
    if data.get("customer_id"):
        from apps.crm.models import Customer

        resolved_customer = Customer.objects.filter(
            id=data["customer_id"], organization=org
        ).first()
    elif (data.get("customer_phone") or "").strip():
        from apps.crm.models import Customer
        from apps.crm.services import resolve_or_create_customer

        resolved_customer, _ = resolve_or_create_customer(
            organization=org,
            full_name=data.get("customer_name") or "Guest Customer",
            phone=data["customer_phone"],
            source=Customer.Source.POS,
            preferred_branch=branch,
        )

    order = Order.objects.create(
        organization=org,
        restaurant=restaurant,
        branch=branch,
        order_number=order_number,
        idempotency_key=idem_key,
        order_type=data.get("order_type", Order.OrderType.DINE_IN),
        status=initial_status,
        table_reference=data.get("table_reference", ""),
        guest_count=int(data.get("guest_count", 1) or 1),
        customer=resolved_customer,
        customer_name=data.get("customer_name", "") or (resolved_customer.full_name if resolved_customer else ""),
        customer_phone=data.get("customer_phone", "") or (resolved_customer.phone if resolved_customer else ""),
        delivery_address=data.get("delivery_address", ""),
        delivery_charge=q2(Decimal(str(data.get("delivery_charge", "0.00") or "0.00"))),
        service_charge=q2(Decimal(str(data.get("service_charge", "0.00") or "0.00"))),
        notes=data.get("notes", ""),
        created_by=user,
    )

    subtotal = Decimal("0.00")
    item_discount_total = Decimal("0.00")
    tax_buckets: dict[tuple[str, Decimal, bool], dict] = {}
    exclusive_tax_total = Decimal("0.00")

    for entry in items_payload:
        qty = int(entry.get("quantity", 0))
        if qty <= 0:
            raise ValidationError("Item quantity must be greater than zero.")

        menu_item = MenuItem.objects.filter(
            id=entry.get("menu_item_id"), restaurant=restaurant
        ).first()
        if not menu_item:
            raise ValidationError("Invalid menu item for this restaurant.")

        from apps.menu.services import resolve_effective_item_price_and_availability

        unit_price, effective_available = resolve_effective_item_price_and_availability(
            menu_item, branch=branch
        )
        if not effective_available:
            raise ValidationError(f"'{menu_item.name}' is currently out of stock.")

        variant_name = ""
        variant_id = entry.get("variant_id")
        if variant_id:
            variant = MenuItemVariant.objects.filter(
                id=variant_id, menu_item=menu_item, is_available=True
            ).first()
            if not variant:
                raise ValidationError(f"Invalid or unavailable variant for '{menu_item.name}'.")
            unit_price += variant.price_delta
            variant_name = variant.name

        # Validate required customization groups
        selected_option_ids = [str(oid) for oid in entry.get("customization_option_ids", [])]
        selected_options = list(
            CustomizationOption.objects.filter(
                id__in=selected_option_ids,
                group__menu_item=menu_item,
                is_available=True,
            ).select_related("group")
        )
        if len(selected_options) != len(set(selected_option_ids)):
            raise ValidationError("One or more customization options are invalid.")

        for grp in CustomizationGroup.objects.filter(menu_item=menu_item):
            grp_count = sum(1 for opt in selected_options if opt.group_id == grp.id)
            if grp.is_required and grp_count == 0:
                raise ValidationError(f"Selection required for '{grp.name}'.")
            if grp_count > grp.max_selections:
                raise ValidationError(
                    f"Too many selections for '{grp.name}' (max {grp.max_selections})."
                )

        custom_delta = sum((opt.price_delta for opt in selected_options), Decimal("0.00"))
        unit_price += custom_delta

        # Validate addons
        addons_payload = entry.get("addons", [])
        addon_records = []
        addons_unit_total = Decimal("0.00")
        for ad in addons_payload:
            ad_qty = int(ad.get("quantity", 1))
            if ad_qty <= 0:
                continue
            addon = MenuItemAddon.objects.filter(
                id=ad.get("addon_id"), menu_item=menu_item, is_available=True
            ).first()
            if not addon:
                raise ValidationError("Invalid or unavailable add-on.")
            addons_unit_total += addon.price * ad_qty
            addon_records.append((addon, ad_qty))

        raw_line_total = q2((unit_price + addons_unit_total) * qty)
        line_discount = q2(Decimal(str(entry.get("discount_amount", "0.00") or "0.00")))
        if line_discount < Decimal("0.00") or line_discount > raw_line_total:
            raise ValidationError("Invalid item-level discount amount.")

        taxable_line = raw_line_total - line_discount
        line_tax_total = Decimal("0.00")
        profile = _resolve_tax_profile(menu_item, branch, org)
        if profile:
            components = list(profile.components.all())
            total_rate = sum((c.rate_percent for c in components), Decimal("0.00"))
            for comp in components:
                if profile.is_inclusive and total_rate > 0:
                    # Extract inclusive tax from taxable_line
                    base_ex = taxable_line / (Decimal("1.00") + total_rate / Decimal("100.00"))
                    comp_tax = q2(base_ex * (comp.rate_percent / Decimal("100.00")))
                else:
                    comp_tax = q2(taxable_line * (comp.rate_percent / Decimal("100.00")))
                    exclusive_tax_total += comp_tax
                line_tax_total += comp_tax
                bkey = (comp.name, comp.rate_percent, profile.is_inclusive)
                if bkey not in tax_buckets:
                    tax_buckets[bkey] = {"taxable": Decimal("0.00"), "tax": Decimal("0.00")}
                tax_buckets[bkey]["taxable"] += taxable_line
                tax_buckets[bkey]["tax"] += comp_tax

        order_item = OrderItem.objects.create(
            order=order,
            menu_item=menu_item,
            product_name_snapshot=menu_item.name,
            variant_name_snapshot=variant_name,
            unit_price=q2(unit_price),
            quantity=qty,
            discount_amount=line_discount,
            tax_amount=line_tax_total,
            line_total=raw_line_total,
            special_instructions=entry.get("special_instructions", ""),
        )
        for opt in selected_options:
            OrderItemCustomization.objects.create(
                order_item=order_item, name_snapshot=opt.name, price_delta=opt.price_delta
            )
        for addon, ad_qty in addon_records:
            OrderItemAddon.objects.create(
                order_item=order_item,
                name_snapshot=addon.name,
                price=addon.price,
                quantity=ad_qty,
            )

        subtotal += raw_line_total
        item_discount_total += line_discount

    # Order-level discount / coupon
    order_discount_amount = Decimal("0.00")
    eligible_after_item_disc = max(Decimal("0.00"), subtotal - item_discount_total)
    coupon_code = (data.get("coupon_code") or "").strip().upper()
    discount_id = data.get("discount_id")

    applied_discount_obj = None
    applied_coupon_obj = None

    if coupon_code:
        coupon = Coupon.objects.select_for_update().select_related("discount").filter(
            organization=org, code=coupon_code, is_active=True
        ).first()
        if not coupon or not coupon.discount.is_active:
            raise ValidationError("Invalid or inactive coupon code.")
        if coupon.max_uses is not None and coupon.used_count >= coupon.max_uses:
            raise ValidationError("Coupon usage limit reached.")
        from apps.crm.loyalty_services import validate_coupon_crm_eligibility

        validate_coupon_crm_eligibility(coupon=coupon, branch=branch, customer=resolved_customer)
        applied_coupon_obj = coupon
        applied_discount_obj = coupon.discount
    elif discount_id:
        applied_discount_obj = Discount.objects.filter(
            id=discount_id, organization=org, is_active=True
        ).first()
        if not applied_discount_obj:
            raise ValidationError("Invalid or inactive discount.")

    if applied_discount_obj:
        now = timezone.now()
        if applied_discount_obj.starts_at and applied_discount_obj.starts_at > now:
            raise ValidationError("Discount is not yet active.")
        if applied_discount_obj.expires_at and applied_discount_obj.expires_at < now:
            raise ValidationError("Discount has expired.")
        if eligible_after_item_disc < applied_discount_obj.min_order_amount:
            raise ValidationError("Order does not meet minimum amount for this discount.")

        if applied_discount_obj.discount_type == Discount.Type.PERCENTAGE:
            calc = q2(eligible_after_item_disc * (applied_discount_obj.value / Decimal("100.00")))
        else:
            calc = q2(applied_discount_obj.value)

        if applied_discount_obj.max_discount_amount is not None:
            calc = min(calc, applied_discount_obj.max_discount_amount)
        order_discount_amount = min(calc, eligible_after_item_disc)

        OrderDiscount.objects.create(
            order=order,
            discount=applied_discount_obj,
            coupon=applied_coupon_obj,
            name_snapshot=applied_discount_obj.name,
            amount=order_discount_amount,
            applied_by=user,
        )
        if applied_coupon_obj:
            applied_coupon_obj.used_count += 1
            applied_coupon_obj.save(update_fields=["used_count"])
            from apps.crm.models import CouponRedemption

            CouponRedemption.objects.get_or_create(
                coupon=applied_coupon_obj,
                order=order,
                defaults={
                    "organization": org,
                    "customer": resolved_customer,
                    "discount_amount": order_discount_amount,
                },
            )

    total_discount = q2(item_discount_total + order_discount_amount)
    for (comp_name, rate_pct, is_inc), vals in tax_buckets.items():
        OrderTaxLine.objects.create(
            order=order,
            component_name=comp_name,
            rate_percent=rate_pct,
            is_inclusive=is_inc,
            taxable_amount=q2(vals["taxable"]),
            tax_amount=q2(vals["tax"]),
        )

    all_tax_sum = sum((v["tax"] for v in tax_buckets.values()), Decimal("0.00"))
    final_total = max(
        Decimal("0.00"),
        q2(
            subtotal
            - total_discount
            + exclusive_tax_total
            + order.delivery_charge
            + order.service_charge
        ),
    )

    order.subtotal = q2(subtotal)
    order.discount_total = total_discount
    order.tax_total = q2(all_tax_sum)
    order.total_amount = final_total
    order.save(
        update_fields=[
            "subtotal",
            "discount_total",
            "tax_total",
            "total_amount",
            "updated_at",
        ]
    )

    OrderStatusHistory.objects.create(
        order=order, from_status="", to_status=order.status, changed_by=user, reason="Order created"
    )
    emit_outbox_event(
        event_type="pos.order_created",
        aggregate_type="order",
        aggregate_id=str(order.id),
        organization_id=org.id,
        payload={
            "branch_id": str(branch.id),
            "order_number": order.order_number,
            "total_amount": str(order.total_amount),
        },
    )
    record_organization_activity(
        organization=org,
        actor=user,
        event_type="pos_order_created",
        resource_type="order",
        resource_id=str(order.id),
        description=f"Created POS order {order.order_number} ({order.total_amount})",
        ip_address=ip_address,
    )
    invalidate_organization_cache(str(org.id))
    if order.status == Order.Status.PLACED:
        from apps.kitchen.services import generate_kitchen_tickets_for_order
        from apps.inventory.consumption_services import consume_inventory_for_order
        from apps.notifications.services import dispatch_notification

        generate_kitchen_tickets_for_order(order)
        consume_inventory_for_order(order=order, trigger_event="order_placed", user=user)
        dispatch_notification(
            event_type="pos.order_placed",
            category="orders",
            idempotency_key=f"notif:order_placed:{order.id}",
            subject=f"New Order {order.order_number}",
            body=f"Order {order.order_number} placed for ₹{order.total_amount}.",
            organization=org,
            branch=branch,
            channels=["in_app"],
            context={"order_number": order.order_number, "total_amount": str(order.total_amount)},
        )
    return order, False


@transaction.atomic
def transition_order_status(
    *, order: Order, new_status: str, user: User, reason: str = ""
) -> Order:
    locked_order = Order.objects.select_for_update().get(id=order.id)
    allowed = VALID_TRANSITIONS.get(locked_order.status, set())
    if new_status not in allowed:
        raise ValidationError(
            f"Invalid status transition from '{locked_order.status}' to '{new_status}'."
        )
    old_status = locked_order.status
    locked_order.status = new_status
    if new_status == Order.Status.CANCELLED:
        locked_order.cancellation_reason = reason[:255]
    locked_order.save(update_fields=["status", "cancellation_reason", "updated_at"])

    OrderStatusHistory.objects.create(
        order=locked_order,
        from_status=old_status,
        to_status=new_status,
        changed_by=user,
        reason=reason[:255],
    )
    emit_outbox_event(
        event_type="pos.order_status_changed",
        aggregate_type="order",
        aggregate_id=str(locked_order.id),
        organization_id=locked_order.organization_id,
        payload={"from": old_status, "to": new_status},
    )
    if new_status == Order.Status.PLACED:
        from apps.kitchen.services import generate_kitchen_tickets_for_order
        from apps.inventory.consumption_services import consume_inventory_for_order

        generate_kitchen_tickets_for_order(locked_order)
        consume_inventory_for_order(order=locked_order, trigger_event="order_placed", user=user)
    elif new_status == Order.Status.CANCELLED:
        from apps.kitchen.services import cancel_kitchen_tickets_for_order
        from apps.inventory.consumption_services import reverse_consumption_for_order
        from apps.crm.loyalty_services import reverse_loyalty_points_for_order

        cancel_kitchen_tickets_for_order(locked_order, user=user, reason=reason)
        reverse_consumption_for_order(order=locked_order, user=user, reason=reason)
        reverse_loyalty_points_for_order(order=locked_order, user=user, reason=reason)
    invalidate_organization_cache(str(locked_order.organization_id))
    return locked_order


def _generate_receipt_snapshot(order: Order) -> Receipt:
    snapshot = {
        "order_number": order.order_number,
        "order_type": order.order_type,
        "restaurant_name": order.restaurant.name,
        "branch_name": order.branch.name,
        "branch_address": order.branch.address,
        "created_at": order.created_at.isoformat(),
        "items": [
            {
                "name": it.product_name_snapshot,
                "variant": it.variant_name_snapshot,
                "qty": it.quantity,
                "unit_price": str(it.unit_price),
                "line_total": str(it.line_total),
            }
            for it in order.items.all()
        ],
        "subtotal": str(order.subtotal),
        "discount_total": str(order.discount_total),
        "tax_lines": [
            {
                "name": tl.component_name,
                "rate": str(tl.rate_percent),
                "amount": str(tl.tax_amount),
                "inclusive": tl.is_inclusive,
            }
            for tl in order.tax_lines.all()
        ],
        "tax_total": str(order.tax_total),
        "total_amount": str(order.total_amount),
        "paid_amount": str(order.paid_amount),
        "refunded_amount": str(order.refunded_amount),
        "balance_due": str(order.balance_due),
        "payments": [
            {
                "method": p.method,
                "amount": str(p.amount),
                "transaction_id": p.transaction_id,
            }
            for p in order.payments.filter(status=Payment.Status.SUCCEEDED)
        ],
    }
    receipt, _ = Receipt.objects.update_or_create(
        order=order,
        defaults={
            "receipt_number": f"RCPT-{order.order_number}",
            "snapshot": snapshot,
        },
    )
    return receipt


@transaction.atomic
def record_order_payments(
    *,
    order: Order,
    payments_data: list[dict],
    user: User,
    idempotency_key: str | None = None,
) -> tuple[Order, list[Payment]]:
    """Atomically record single or split payments with concurrency locking and idempotency."""
    locked_order = Order.objects.select_for_update().get(id=order.id)
    if locked_order.status == Order.Status.CANCELLED:
        raise ValidationError("Cannot collect payment for a cancelled order.")

    idem = (idempotency_key or "").strip() or None
    if idem:
        existing_payments = list(
            Payment.objects.filter(order=locked_order, idempotency_key=idem)
        )
        if existing_payments:
            return locked_order, existing_payments

    if not payments_data:
        raise ValidationError("At least one payment entry is required.")

    created_payments: list[Payment] = []
    running_paid = locked_order.paid_amount

    for entry in payments_data:
        method = entry.get("method")
        if method not in Payment.Method.values:
            raise ValidationError(f"Unsupported payment method '{method}'.")

        amount = q2(Decimal(str(entry.get("amount", "0.00"))))
        if amount <= Decimal("0.00"):
            raise ValidationError("Payment amount must be greater than zero.")

        remaining = locked_order.total_amount - running_paid
        if amount > remaining:
            raise ValidationError(
                f"Payment amount ({amount}) exceeds remaining balance due ({remaining})."
            )

        tendered = entry.get("tendered_amount")
        tendered_dec = q2(Decimal(str(tendered))) if tendered is not None else amount
        if method == Payment.Method.CASH and tendered_dec < amount:
            raise ValidationError("Cash tendered amount cannot be less than payment amount.")
        change_amt = max(Decimal("0.00"), q2(tendered_dec - amount)) if method == Payment.Method.CASH else Decimal("0.00")

        pmt = Payment.objects.create(
            organization=locked_order.organization,
            order=locked_order,
            transaction_id=f"TXN-{uuid.uuid4().hex[:12].upper()}",
            idempotency_key=idem,
            method=method,
            amount=amount,
            tendered_amount=tendered_dec,
            change_amount=change_amt,
            status=Payment.Status.SUCCEEDED,
            external_reference=entry.get("external_reference", ""),
            recorded_by=user,
        )
        created_payments.append(pmt)
        running_paid += amount

    locked_order.paid_amount = q2(running_paid)
    if locked_order.paid_amount >= locked_order.total_amount:
        locked_order.payment_status = Order.PaymentStatus.PAID
        if locked_order.status == Order.Status.DRAFT:
            locked_order.status = Order.Status.PLACED
    elif locked_order.paid_amount > Decimal("0.00"):
        locked_order.payment_status = Order.PaymentStatus.PARTIAL

    locked_order.save(update_fields=["paid_amount", "payment_status", "status", "updated_at"])
    _generate_receipt_snapshot(locked_order)
    if locked_order.payment_status == Order.PaymentStatus.PAID:
        from apps.crm.loyalty_services import award_loyalty_points_for_order

        award_loyalty_points_for_order(order=locked_order, user=user)

    from apps.finance.services import post_pos_payment_journal

    for pmt in created_payments:
        post_pos_payment_journal(payment=pmt, user=user)

    emit_outbox_event(
        event_type="pos.payment_collected",
        aggregate_type="order",
        aggregate_id=str(locked_order.id),
        organization_id=locked_order.organization_id,
        payload={
            "paid_amount": str(locked_order.paid_amount),
            "payment_status": locked_order.payment_status,
        },
    )
    invalidate_organization_cache(str(locked_order.organization_id))
    return locked_order, created_payments


@transaction.atomic
def process_order_refund(
    *,
    order: Order,
    amount: Decimal,
    reason: str,
    user: User,
    payment_id: str | None = None,
) -> Refund:
    locked_order = Order.objects.select_for_update().get(id=order.id)
    amount = q2(amount)
    if amount <= Decimal("0.00"):
        raise ValidationError("Refund amount must be greater than zero.")

    refundable = locked_order.paid_amount - locked_order.refunded_amount
    if amount > refundable:
        raise ValidationError(
            f"Refund amount ({amount}) exceeds refundable balance ({refundable})."
        )

    payment_obj = None
    if payment_id:
        payment_obj = Payment.objects.filter(id=payment_id, order=locked_order).first()
        if not payment_obj:
            raise ValidationError("Referenced payment not found for this order.")

    refund = Refund.objects.create(
        organization=locked_order.organization,
        order=locked_order,
        payment=payment_obj,
        refund_number=f"RFD-{uuid.uuid4().hex[:10].upper()}",
        amount=amount,
        reason=reason[:255],
        status=Refund.Status.COMPLETED,
        requested_by=user,
        approved_by=user,
    )

    locked_order.refunded_amount = q2(locked_order.refunded_amount + amount)
    if locked_order.refunded_amount >= locked_order.paid_amount:
        locked_order.status = Order.Status.REFUNDED
        locked_order.payment_status = Order.PaymentStatus.REFUNDED
    else:
        locked_order.status = Order.Status.PARTIALLY_REFUNDED
        locked_order.payment_status = Order.PaymentStatus.PARTIALLY_REFUNDED

    locked_order.save(update_fields=["refunded_amount", "status", "payment_status", "updated_at"])
    _generate_receipt_snapshot(locked_order)
    from apps.crm.loyalty_services import reverse_loyalty_points_for_order

    reverse_loyalty_points_for_order(
        order=locked_order, refund_amount=amount, user=user, reason=reason
    )
    from apps.finance.services import post_pos_refund_journal
    from apps.notifications.services import dispatch_notification

    post_pos_refund_journal(refund=refund, user=user)
    dispatch_notification(
        event_type="pos.refund_completed",
        category="payments",
        idempotency_key=f"notif:refund:{refund.id}",
        subject=f"Refund {refund.refund_number} Processed",
        body=f"Refund of ₹{amount} processed for order {locked_order.order_number}.",
        organization=locked_order.organization,
        branch=locked_order.branch,
        channels=["in_app"],
        context={"refund_number": refund.refund_number, "amount": str(amount)},
    )

    OrderStatusHistory.objects.create(
        order=locked_order,
        from_status=locked_order.status,
        to_status=locked_order.status,
        changed_by=user,
        reason=f"Refund {refund.refund_number}: {reason}",
    )
    emit_outbox_event(
        event_type="pos.refund_completed",
        aggregate_type="refund",
        aggregate_id=str(refund.id),
        organization_id=locked_order.organization_id,
        payload={"order_id": str(locked_order.id), "amount": str(amount)},
    )
    record_organization_activity(
        organization=locked_order.organization,
        actor=user,
        event_type="pos_refund_processed",
        resource_type="refund",
        resource_id=str(refund.id),
        description=f"Refunded {amount} on {locked_order.order_number}",
    )
    invalidate_organization_cache(str(locked_order.organization_id))
    return refund
