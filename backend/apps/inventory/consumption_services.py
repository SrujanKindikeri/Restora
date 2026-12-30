from decimal import Decimal
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.menu.models import Recipe
from apps.pos.models import Order, OrderItem
from .models import (
    InventoryConsumption,
    InventoryConsumptionItem,
    InventoryLocation,
    StockMovement,
)
from .services import (
    _select_fefo_batches,
    convert_inventory_quantity,
    get_inventory_settings,
    get_stock_unit,
    post_stock_movement,
    q2,
    q4,
    reverse_stock_movement,
)


def _resolve_recipe_for_order_item(order: Order, order_item: OrderItem) -> Recipe | None:
    if not order_item.menu_item_id:
        return None
    if getattr(order_item, "variant_name_snapshot", ""):
        variant_recipe = (
            Recipe.objects.filter(
                organization=order.organization,
                menu_item_id=order_item.menu_item_id,
                variant__name=order_item.variant_name_snapshot,
                is_active=True,
            )
            .prefetch_related("ingredients__ingredient")
            .first()
        )
        if variant_recipe:
            return variant_recipe
    return (
        Recipe.objects.filter(
            organization=order.organization,
            menu_item_id=order_item.menu_item_id,
            variant__isnull=True,
            is_active=True,
        )
        .prefetch_related("ingredients__ingredient")
        .first()
    )


def _resolve_branch_location(order: Order, ingredient) -> InventoryLocation | None:
    profile = getattr(ingredient, "inventory_profile", None)
    if profile and profile.default_location and profile.default_location.branch_id == order.branch_id:
        return profile.default_location
    return (
        InventoryLocation.objects.filter(branch=order.branch, is_active=True, is_default=True).first()
        or InventoryLocation.objects.filter(branch=order.branch, is_active=True).first()
    )


@transaction.atomic
def consume_inventory_for_order_item(
    *,
    order: Order,
    order_item: OrderItem,
    trigger_event: str,
    user: User | None = None,
    kitchen_ticket_item=None,
) -> InventoryConsumption | None:
    settings_obj = get_inventory_settings(order.organization)
    if settings_obj.consumption_trigger != trigger_event:
        return None

    idem_key = f"consume:{order_item.id}"
    existing = InventoryConsumption.objects.filter(idempotency_key=idem_key).first()
    if existing:
        return existing

    recipe = _resolve_recipe_for_order_item(order, order_item)
    if not recipe:
        return None

    yield_qty = recipe.yield_quantity if recipe.yield_quantity > Decimal("0.00") else Decimal("1.00")
    scale = Decimal(str(order_item.quantity)) / yield_qty

    snapshot_lines = []
    consumption = InventoryConsumption.objects.create(
        organization=order.organization,
        branch=order.branch,
        order=order,
        order_item=order_item,
        kitchen_ticket_item=kitchen_ticket_item,
        recipe=recipe,
        recipe_version_number=recipe.current_version,
        trigger_event=trigger_event,
        idempotency_key=idem_key,
    )

    total_cost = Decimal("0.00")
    had_shortage = False

    for ri in recipe.ingredients.select_related("ingredient"):
        ing = ri.ingredient
        location = _resolve_branch_location(order, ing)
        if not location:
            had_shortage = True
            continue

        req_qty = q4(ri.quantity * scale)
        stock_unit = get_stock_unit(ing)
        req_stock_qty = convert_inventory_quantity(ing, req_qty, ri.unit, stock_unit)

        batch_allocations = _select_fefo_batches(
            location=location, ingredient=ing, qty_needed=req_stock_qty
        )
        allocated_sum = sum((qty for _, qty in batch_allocations), Decimal("0.0000"))

        def _deduct(qty_to_deduct: Decimal, unit_code: str, batch_obj=None, suffix: str = ""):
            nonlocal total_cost, had_shortage
            try:
                mv, _ = post_stock_movement(
                    organization=order.organization,
                    branch=order.branch,
                    location=location,
                    ingredient=ing,
                    movement_type=StockMovement.MovementType.RECIPE_CONSUMPTION,
                    quantity=-qty_to_deduct,
                    unit=unit_code,
                    user=user,
                    batch=batch_obj,
                    source_type="order_item",
                    source_id=str(order_item.id),
                    idempotency_key=f"consume:{order_item.id}:{ing.id}:{suffix}",
                    reason=f"Order {order.order_number} ({recipe.name} v{recipe.current_version})",
                )
                InventoryConsumptionItem.objects.create(
                    consumption=consumption,
                    ingredient=ing,
                    location=location,
                    batch=batch_obj,
                    quantity_consumed=qty_to_deduct,
                    unit=unit_code,
                    unit_cost=mv.unit_cost,
                    total_cost=mv.total_value,
                    movement=mv,
                )
                total_cost = q2(total_cost + mv.total_value)
                snapshot_lines.append(
                    {
                        "ingredient_id": str(ing.id),
                        "ingredient_name": ing.name,
                        "quantity": str(qty_to_deduct),
                        "unit": unit_code,
                        "batch_id": str(batch_obj.id) if batch_obj else None,
                    }
                )
            except ValidationError:
                had_shortage = True

        if batch_allocations:
            for idx, (b, b_qty) in enumerate(batch_allocations):
                _deduct(b_qty, stock_unit, batch_obj=b, suffix=f"b{idx}")
            remainder = q4(req_stock_qty - allocated_sum)
            if remainder > Decimal("0.0000"):
                _deduct(remainder, stock_unit, batch_obj=None, suffix="rem")
        else:
            _deduct(req_stock_qty, stock_unit, batch_obj=None, suffix="nobatch")

    consumption.total_cost = q2(total_cost)
    consumption.status = (
        InventoryConsumption.Status.PARTIAL_SHORTAGE
        if had_shortage
        else InventoryConsumption.Status.CONSUMED
    )
    consumption.consumption_snapshot = {
        "recipe_name": recipe.name,
        "recipe_version": recipe.current_version,
        "order_quantity": order_item.quantity,
        "lines": snapshot_lines,
    }
    consumption.save(update_fields=["total_cost", "status", "consumption_snapshot"])
    return consumption


@transaction.atomic
def consume_inventory_for_order(
    *, order: Order, trigger_event: str, user: User | None = None
) -> list[InventoryConsumption]:
    results = []
    for item in order.items.all():
        res = consume_inventory_for_order_item(
            order=order, order_item=item, trigger_event=trigger_event, user=user
        )
        if res:
            results.append(res)
    return results


@transaction.atomic
def reverse_consumption_for_order(
    *, order: Order, user: User | None = None, reason: str = "Order cancelled"
) -> int:
    settings_obj = get_inventory_settings(order.organization)
    if not settings_obj.auto_reverse_on_cancel:
        return 0

    reversed_count = 0
    consumptions = InventoryConsumption.objects.select_for_update().filter(
        order=order
    ).exclude(status=InventoryConsumption.Status.REVERSED)
    for c in consumptions:
        for c_item in c.items.select_related("movement"):
            if c_item.movement:
                reverse_stock_movement(
                    movement=c_item.movement,
                    user=user,
                    reason=f"{reason} ({order.order_number})",
                )
        c.status = InventoryConsumption.Status.REVERSED
        c.reversed_at = timezone.now()
        c.save(update_fields=["status", "reversed_at"])
        reversed_count += 1
    return reversed_count
