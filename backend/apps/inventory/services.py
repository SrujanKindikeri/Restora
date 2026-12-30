import uuid
from decimal import Decimal, ROUND_HALF_UP
from datetime import timedelta
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.events.services import emit_outbox_event
from apps.menu.models import Ingredient
from apps.menu.services import convert_quantity as base_convert_quantity
from apps.organizations.models import Branch, Organization
from apps.workspace.models import OperationalNotification
from .models import (
    InventoryAlert,
    InventoryBalance,
    InventoryBatch,
    InventoryCostLayer,
    InventoryItemProfile,
    InventoryLocation,
    InventorySettings,
    InventoryValuationSnapshot,
    StockMovement,
)

Q4 = Decimal("0.0001")
Q2 = Decimal("0.01")


def q4(val: Decimal) -> Decimal:
    return Decimal(str(val)).quantize(Q4, rounding=ROUND_HALF_UP)


def q2(val: Decimal) -> Decimal:
    return Decimal(str(val)).quantize(Q2, rounding=ROUND_HALF_UP)


def get_inventory_settings(org: Organization) -> InventorySettings:
    settings_obj, _ = InventorySettings.objects.get_or_create(organization=org)
    return settings_obj


def get_stock_unit(ingredient: Ingredient) -> str:
    profile = getattr(ingredient, "inventory_profile", None)
    return profile.stock_unit if profile and profile.stock_unit else ingredient.base_unit


def convert_inventory_quantity(
    ingredient: Ingredient, quantity: Decimal, from_unit: str, to_unit: str
) -> Decimal:
    qty = Decimal(str(quantity))
    if from_unit == to_unit:
        return q4(qty)
    profile = getattr(ingredient, "inventory_profile", None)
    if (
        profile
        and profile.custom_purchase_to_stock_factor
        and from_unit == profile.purchase_unit
        and to_unit == get_stock_unit(ingredient)
    ):
        return q4(qty * profile.custom_purchase_to_stock_factor)
    if (
        profile
        and profile.custom_purchase_to_stock_factor
        and from_unit == get_stock_unit(ingredient)
        and to_unit == profile.purchase_unit
    ):
        return q4(qty / profile.custom_purchase_to_stock_factor)
    return q4(base_convert_quantity(qty, from_unit, to_unit))


def get_effective_costing_method(org: Organization, ingredient: Ingredient) -> str:
    profile = getattr(ingredient, "inventory_profile", None)
    if profile and profile.costing_method in (
        InventorySettings.CostingMethod.WAC,
        InventorySettings.CostingMethod.FIFO,
    ):
        return profile.costing_method
    return get_inventory_settings(org).default_costing_method


def _consume_fifo_layers(
    *, location: InventoryLocation, ingredient: Ingredient, qty_out: Decimal, batch: InventoryBatch | None = None
) -> Decimal:
    """Consume FIFO cost layers and return total cost of the outflow."""
    remaining = q4(qty_out)
    total_cost = Decimal("0.00")
    qs = InventoryCostLayer.objects.select_for_update().filter(
        location=location, ingredient=ingredient, remaining_quantity__gt=Decimal("0.0000")
    )
    if batch:
        qs = qs.filter(batch=batch)
    for layer in qs.order_by("received_at"):
        if remaining <= Decimal("0.0000"):
            break
        take = min(layer.remaining_quantity, remaining)
        layer.remaining_quantity = q4(layer.remaining_quantity - take)
        layer.save(update_fields=["remaining_quantity"])
        total_cost += take * layer.unit_cost
        remaining = q4(remaining - take)
    return q2(total_cost)


def _select_fefo_batches(
    *, location: InventoryLocation, ingredient: Ingredient, qty_needed: Decimal
) -> list[tuple[InventoryBatch, Decimal]]:
    """Select active non-expired batches in FEFO order (FIFO fallback for no-expiry)."""
    today = timezone.localdate()
    batches = list(
        InventoryBatch.objects.select_for_update()
        .filter(
            location=location,
            ingredient=ingredient,
            remaining_quantity__gt=Decimal("0.0000"),
            status__in=[InventoryBatch.Status.ACTIVE, InventoryBatch.Status.EXPIRING_SOON],
        )
        .exclude(expiry_date__lt=today)
        .order_by("expiry_date", "created_at")
    )
    allocations: list[tuple[InventoryBatch, Decimal]] = []
    remaining = q4(qty_needed)
    for b in batches:
        if remaining <= Decimal("0.0000"):
            break
        take = min(b.remaining_quantity, remaining)
        allocations.append((b, take))
        remaining = q4(remaining - take)
    return allocations


@transaction.atomic
def post_stock_movement(
    *,
    organization: Organization,
    branch: Branch,
    location: InventoryLocation,
    ingredient: Ingredient,
    movement_type: str,
    quantity: Decimal,
    unit: str,
    user: User | None = None,
    unit_cost: Decimal | None = None,
    batch: InventoryBatch | None = None,
    source_type: str = "",
    source_id: str = "",
    idempotency_key: str | None = None,
    reversal_of: StockMovement | None = None,
    reason: str = "",
    notes: str = "",
) -> tuple[StockMovement, bool]:
    """Atomically append an immutable StockMovement and update InventoryBalance + CostLayers."""
    if idempotency_key:
        existing = StockMovement.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            return existing, True

    if location.branch_id != branch.id or branch.organization_id != organization.id:
        raise ValidationError("Location, branch, and organization hierarchy mismatch.")
    if ingredient.organization_id != organization.id:
        raise ValidationError("Ingredient does not belong to this organization.")

    stock_unit = get_stock_unit(ingredient)
    delta_stock = convert_inventory_quantity(ingredient, quantity, unit, stock_unit)
    if delta_stock == Decimal("0.0000"):
        raise ValidationError("Stock movement quantity cannot be zero.")

    balance, _ = InventoryBalance.objects.select_for_update().get_or_create(
        location=location,
        ingredient=ingredient,
        defaults={
            "organization": organization,
            "restaurant": branch.restaurant,
            "branch": branch,
        },
    )

    settings_obj = get_inventory_settings(organization)
    previous_balance = balance.on_hand_quantity
    resulting_balance = q4(previous_balance + delta_stock)

    if resulting_balance < Decimal("0.0000") and not settings_obj.allow_negative_stock:
        raise ValidationError(
            f"Insufficient stock for {ingredient.name} at {location.name} "
            f"(available: {previous_balance} {stock_unit}, requested change: {delta_stock} {stock_unit})."
        )

    if batch is not None:
        locked_batch = InventoryBatch.objects.select_for_update().get(id=batch.id)
        if locked_batch.status in (
            InventoryBatch.Status.EXPIRED,
            InventoryBatch.Status.QUARANTINED,
            InventoryBatch.Status.DISPOSED,
        ) and delta_stock < Decimal("0.0000") and movement_type != StockMovement.MovementType.WASTAGE:
            raise ValidationError(
                f"Cannot consume from {locked_batch.status} batch {locked_batch.batch_number}."
            )
        new_batch_qty = q4(locked_batch.remaining_quantity + delta_stock)
        if new_batch_qty < Decimal("0.0000") and not settings_obj.allow_negative_stock:
            raise ValidationError(f"Insufficient quantity in batch {locked_batch.batch_number}.")
        locked_batch.remaining_quantity = max(Decimal("0.0000"), new_batch_qty)
        if locked_batch.remaining_quantity == Decimal("0.0000"):
            locked_batch.status = InventoryBatch.Status.DEPLETED
        locked_batch.save(update_fields=["remaining_quantity", "status"])

    costing_method = get_effective_costing_method(organization, ingredient)

    if delta_stock > Decimal("0.0000"):
        eff_unit_cost = q4(
            unit_cost
            if unit_cost is not None
            else (balance.average_unit_cost or ingredient.cost_per_base_unit or Decimal("0.0000"))
        )
        movement_value = q2(delta_stock * eff_unit_cost)
        if resulting_balance > Decimal("0.0000"):
            new_total_val = q2(max(Decimal("0.00"), balance.total_value) + movement_value)
            balance.average_unit_cost = q4(new_total_val / resulting_balance)
            balance.total_value = new_total_val
        else:
            balance.average_unit_cost = eff_unit_cost
            balance.total_value = Decimal("0.00")
    else:
        qty_out = abs(delta_stock)
        if costing_method == InventorySettings.CostingMethod.FIFO:
            fifo_cost = _consume_fifo_layers(
                location=location, ingredient=ingredient, qty_out=qty_out, batch=batch
            )
            eff_unit_cost = q4(fifo_cost / qty_out) if qty_out > 0 else balance.average_unit_cost
            movement_value = fifo_cost if fifo_cost > Decimal("0.00") else q2(qty_out * balance.average_unit_cost)
        else:
            eff_unit_cost = q4(
                unit_cost
                if unit_cost is not None
                else (balance.average_unit_cost or ingredient.cost_per_base_unit or Decimal("0.0000"))
            )
            movement_value = q2(qty_out * eff_unit_cost)
        balance.total_value = max(Decimal("0.00"), q2(balance.total_value - movement_value))
        if resulting_balance > Decimal("0.0000") and costing_method == InventorySettings.CostingMethod.FIFO:
            balance.average_unit_cost = q4(balance.total_value / resulting_balance)

    balance.on_hand_quantity = resulting_balance
    balance.save(update_fields=["on_hand_quantity", "average_unit_cost", "total_value", "updated_at"])

    movement = StockMovement.objects.create(
        organization=organization,
        restaurant=branch.restaurant,
        branch=branch,
        location=location,
        ingredient=ingredient,
        batch=batch,
        movement_type=movement_type,
        input_quantity=q4(quantity),
        input_unit=unit,
        quantity_delta=delta_stock,
        previous_balance=previous_balance,
        resulting_balance=resulting_balance,
        unit_cost=eff_unit_cost,
        total_value=movement_value,
        source_type=source_type,
        source_id=str(source_id) if source_id else "",
        idempotency_key=idempotency_key,
        reversal_of=reversal_of,
        reason=reason[:255],
        notes=notes,
        created_by=user,
    )

    if delta_stock > Decimal("0.0000"):
        InventoryCostLayer.objects.create(
            organization=organization,
            branch=branch,
            location=location,
            ingredient=ingredient,
            batch=batch,
            source_movement=movement,
            original_quantity=delta_stock,
            remaining_quantity=delta_stock,
            unit_cost=eff_unit_cost,
        )

    evaluate_alerts_for_balance(balance)

    emit_outbox_event(
        event_type="inventory.stock.moved",
        aggregate_type="stock_movement",
        aggregate_id=str(movement.id),
        organization_id=organization.id,
        payload={
            "branch_id": str(branch.id),
            "location_id": str(location.id),
            "ingredient_id": str(ingredient.id),
            "movement_type": movement_type,
            "quantity_delta": str(delta_stock),
            "resulting_balance": str(resulting_balance),
        },
    )
    return movement, False


@transaction.atomic
def reverse_stock_movement(
    *, movement: StockMovement, user: User | None = None, reason: str = "Reversal"
) -> StockMovement:
    idem = f"reversal:{movement.id}"
    existing = StockMovement.objects.filter(idempotency_key=idem).first()
    if existing:
        return existing
    rev, _ = post_stock_movement(
        organization=movement.organization,
        branch=movement.branch,
        location=movement.location,
        ingredient=movement.ingredient,
        movement_type=StockMovement.MovementType.REVERSAL,
        quantity=-movement.quantity_delta,
        unit=get_stock_unit(movement.ingredient),
        user=user,
        unit_cost=movement.unit_cost,
        batch=movement.batch,
        source_type="stock_movement_reversal",
        source_id=str(movement.id),
        idempotency_key=idem,
        reversal_of=movement,
        reason=reason,
    )
    return rev


def evaluate_alerts_for_balance(balance: InventoryBalance) -> None:
    """Create or resolve deduplicated low-stock / out-of-stock alerts for a balance."""
    profile = getattr(balance.ingredient, "inventory_profile", None)
    threshold = profile.min_stock_threshold if profile else Decimal("0.0000")
    reorder_qty = profile.reorder_quantity if profile else Decimal("0.0000")
    qty = balance.on_hand_quantity

    low_key = f"low:{balance.location_id}:{balance.ingredient_id}"
    oos_key = f"oos:{balance.location_id}:{balance.ingredient_id}"

    if qty <= Decimal("0.0000"):
        InventoryAlert.objects.filter(
            dedupe_key=low_key, status__in=[InventoryAlert.Status.ACTIVE, InventoryAlert.Status.ACKNOWLEDGED]
        ).update(status=InventoryAlert.Status.RESOLVED, resolved_at=timezone.now())

        alert, created = InventoryAlert.objects.get_or_create(
            dedupe_key=oos_key,
            status__in=[InventoryAlert.Status.ACTIVE, InventoryAlert.Status.ACKNOWLEDGED],
            defaults={
                "organization": balance.organization,
                "branch": balance.branch,
                "location": balance.location,
                "ingredient": balance.ingredient,
                "alert_type": InventoryAlert.AlertType.OUT_OF_STOCK,
                "current_quantity": qty,
                "threshold_quantity": threshold,
                "suggested_reorder_quantity": reorder_qty or threshold,
                "message": f"{balance.ingredient.name} is out of stock at {balance.location.name}.",
            },
        )
        if created:
            OperationalNotification.objects.create(
                organization=balance.organization,
                branch=balance.branch,
                category=OperationalNotification.Category.INVENTORY,
                priority=OperationalNotification.Priority.URGENT,
                title=f"Out of Stock: {balance.ingredient.name}",
                message=alert.message,
                resource_type="inventory_alert",
                resource_id=str(alert.id),
            )
    elif threshold > Decimal("0.0000") and qty <= threshold:
        InventoryAlert.objects.filter(
            dedupe_key=oos_key, status__in=[InventoryAlert.Status.ACTIVE, InventoryAlert.Status.ACKNOWLEDGED]
        ).update(status=InventoryAlert.Status.RESOLVED, resolved_at=timezone.now())

        alert, created = InventoryAlert.objects.get_or_create(
            dedupe_key=low_key,
            status__in=[InventoryAlert.Status.ACTIVE, InventoryAlert.Status.ACKNOWLEDGED],
            defaults={
                "organization": balance.organization,
                "branch": balance.branch,
                "location": balance.location,
                "ingredient": balance.ingredient,
                "alert_type": InventoryAlert.AlertType.LOW_STOCK,
                "current_quantity": qty,
                "threshold_quantity": threshold,
                "suggested_reorder_quantity": reorder_qty or max(Decimal("0.0000"), threshold - qty),
                "message": f"{balance.ingredient.name} is low at {balance.location.name} ({qty} <= {threshold}).",
            },
        )
        if created:
            OperationalNotification.objects.create(
                organization=balance.organization,
                branch=balance.branch,
                category=OperationalNotification.Category.INVENTORY,
                priority=OperationalNotification.Priority.HIGH,
                title=f"Low Stock: {balance.ingredient.name}",
                message=alert.message,
                resource_type="inventory_alert",
                resource_id=str(alert.id),
            )
    else:
        now = timezone.now()
        InventoryAlert.objects.filter(
            dedupe_key__in=[low_key, oos_key],
            status__in=[InventoryAlert.Status.ACTIVE, InventoryAlert.Status.ACKNOWLEDGED],
        ).update(status=InventoryAlert.Status.RESOLVED, resolved_at=now)


def evaluate_expiring_batches(branch: Branch | None = None) -> int:
    """Update batch expiry statuses and generate deduplicated expiry alerts."""
    today = timezone.localdate()
    qs = InventoryBatch.objects.filter(
        remaining_quantity__gt=Decimal("0.0000"),
        expiry_date__isnull=False,
        status__in=[InventoryBatch.Status.ACTIVE, InventoryBatch.Status.EXPIRING_SOON],
    ).select_related("organization", "branch", "location", "ingredient")
    if branch:
        qs = qs.filter(branch=branch)

    alerts_created = 0
    for b in qs:
        warn_days = get_inventory_settings(b.organization).expiry_warning_days
        if b.expiry_date < today:
            b.status = InventoryBatch.Status.EXPIRED
            b.save(update_fields=["status"])
            dedupe_key = f"expired:{b.id}"
            _, created = InventoryAlert.objects.get_or_create(
                dedupe_key=dedupe_key,
                status__in=[InventoryAlert.Status.ACTIVE, InventoryAlert.Status.ACKNOWLEDGED],
                defaults={
                    "organization": b.organization,
                    "branch": b.branch,
                    "location": b.location,
                    "ingredient": b.ingredient,
                    "batch": b,
                    "alert_type": InventoryAlert.AlertType.EXPIRED,
                    "current_quantity": b.remaining_quantity,
                    "message": f"Batch {b.batch_number} of {b.ingredient.name} expired on {b.expiry_date}.",
                },
            )
            if created:
                alerts_created += 1
        elif b.expiry_date <= today + timedelta(days=warn_days):
            if b.status != InventoryBatch.Status.EXPIRING_SOON:
                b.status = InventoryBatch.Status.EXPIRING_SOON
                b.save(update_fields=["status"])
            dedupe_key = f"expiring:{b.id}"
            _, created = InventoryAlert.objects.get_or_create(
                dedupe_key=dedupe_key,
                status__in=[InventoryAlert.Status.ACTIVE, InventoryAlert.Status.ACKNOWLEDGED],
                defaults={
                    "organization": b.organization,
                    "branch": b.branch,
                    "location": b.location,
                    "ingredient": b.ingredient,
                    "batch": b,
                    "alert_type": InventoryAlert.AlertType.EXPIRING_SOON,
                    "current_quantity": b.remaining_quantity,
                    "message": f"Batch {b.batch_number} of {b.ingredient.name} expires on {b.expiry_date}.",
                },
            )
            if created:
                alerts_created += 1
    return alerts_created


def create_valuation_snapshot(organization: Organization, branch: Branch | None = None) -> InventoryValuationSnapshot:
    qs = InventoryBalance.objects.filter(organization=organization).select_related("ingredient", "location")
    if branch:
        qs = qs.filter(branch=branch)
    total_val = Decimal("0.00")
    by_category: dict[str, str] = {}
    count = 0
    for bal in qs:
        count += 1
        total_val += bal.total_value
        cat = bal.ingredient.category or "Uncategorized"
        prev = Decimal(by_category.get(cat, "0.00"))
        by_category[cat] = str(q2(prev + bal.total_value))
    return InventoryValuationSnapshot.objects.create(
        organization=organization,
        branch=branch,
        snapshot_date=timezone.localdate(),
        costing_method=get_inventory_settings(organization).default_costing_method,
        total_value=q2(total_val),
        total_items=count,
        breakdown={"by_category": by_category},
    )
