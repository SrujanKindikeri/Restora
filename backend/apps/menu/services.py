from decimal import Decimal, ROUND_HALF_UP
from zoneinfo import ZoneInfo
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.events.services import emit_outbox_event
from apps.organizations.models import Branch
from apps.pos.models import MenuItem
from .models import (
    BranchProductOverride,
    MenuSchedule,
    ProductAvailabilityHistory,
    ProductPriceHistory,
    Recipe,
    RecipeVersion,
)

UNIT_CONVERSIONS: dict[tuple[str, str], Decimal] = {
    ("kg", "g"): Decimal("1000"),
    ("g", "kg"): Decimal("0.001"),
    ("l", "ml"): Decimal("1000"),
    ("ml", "l"): Decimal("0.001"),
}


def convert_quantity(quantity: Decimal, from_unit: str, to_unit: str) -> Decimal:
    if from_unit == to_unit:
        return quantity
    factor = UNIT_CONVERSIONS.get((from_unit, to_unit))
    if factor is None:
        raise ValidationError(f"Incompatible unit conversion from '{from_unit}' to '{to_unit}'.")
    return quantity * factor


def is_schedule_active_now(schedule: MenuSchedule, branch: Branch | None = None, at_dt=None) -> bool:
    if not schedule.is_active:
        return False

    tz_name = (branch.timezone if branch else None) or "UTC"
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        tz = ZoneInfo("UTC")

    local_dt = (at_dt or timezone.now()).astimezone(tz)
    local_date = local_dt.date()
    local_time = local_dt.time()

    if schedule.start_date and local_date < schedule.start_date:
        return False
    if schedule.end_date and local_date > schedule.end_date:
        return False

    if schedule.days_of_week and local_dt.weekday() not in schedule.days_of_week:
        # Handle overnight spillover from previous day
        if schedule.start_time > schedule.end_time:
            prev_day = (local_dt.weekday() - 1) % 7
            if not (prev_day in schedule.days_of_week and local_time <= schedule.end_time):
                return False
        else:
            return False

    if schedule.start_time <= schedule.end_time:
        return schedule.start_time <= local_time <= schedule.end_time
    # Overnight window (e.g., 18:00 to 02:00)
    return local_time >= schedule.start_time or local_time <= schedule.end_time


def resolve_effective_item_price_and_availability(
    menu_item: MenuItem, branch: Branch | None = None, at_dt=None
) -> tuple[Decimal, bool]:
    """Resolve branch-level override price/availability and active schedule windows."""
    price = menu_item.base_price
    available = menu_item.is_available

    if branch:
        override = BranchProductOverride.objects.filter(
            branch=branch, menu_item=menu_item
        ).first()
        if override:
            if override.price_override is not None:
                price = override.price_override
            if override.is_available is not None:
                available = override.is_available

        if available:
            schedules = list(
                MenuSchedule.objects.filter(menu_item=menu_item, is_active=True).filter(
                    branch__isnull=True
                )
            ) + list(MenuSchedule.objects.filter(menu_item=menu_item, branch=branch, is_active=True))
            if schedules:
                available = any(
                    is_schedule_active_now(s, branch=branch, at_dt=at_dt) for s in schedules
                )

    return price, available


def calculate_recipe_cost(recipe: Recipe) -> dict:
    """Calculate Decimal ingredient cost, cost per serving, and food cost % without fabricating missing costs."""
    lines = []
    total_cost = Decimal("0.00")
    costing_complete = True

    for ri in recipe.ingredients.select_related("ingredient").all():
        ing = ri.ingredient
        if ing.cost_per_base_unit is None:
            costing_complete = False
            lines.append(
                {
                    "ingredient": ing.name,
                    "quantity": str(ri.quantity),
                    "unit": ri.unit,
                    "cost": None,
                }
            )
            continue

        converted_qty = convert_quantity(ri.quantity, ri.unit, ing.base_unit)
        line_cost = (converted_qty * ing.cost_per_base_unit).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
        total_cost += line_cost
        lines.append(
            {
                "ingredient": ing.name,
                "quantity": str(ri.quantity),
                "unit": ri.unit,
                "cost": str(line_cost),
            }
        )

    selling_price = (
        recipe.menu_item.base_price + (recipe.variant.price_delta if recipe.variant else Decimal("0.00"))
    ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    yield_qty = recipe.yield_quantity if recipe.yield_quantity > 0 else Decimal("1.00")
    cost_per_serving = (total_cost / yield_qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    food_cost_pct = None
    if costing_complete and selling_price > Decimal("0.00"):
        food_cost_pct = float(
            ((cost_per_serving / selling_price) * Decimal("100.00")).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
        )

    return {
        "recipe_id": str(recipe.id),
        "recipe_name": recipe.name,
        "costing_complete": costing_complete,
        "total_recipe_cost": str(total_cost) if costing_complete else None,
        "cost_per_serving": str(cost_per_serving) if costing_complete else None,
        "selling_price": str(selling_price),
        "food_cost_percentage": food_cost_pct,
        "ingredients": lines,
    }


@transaction.atomic
def update_product_price(
    *,
    menu_item: MenuItem,
    new_price: Decimal,
    user: User,
    branch: Branch | None = None,
    reason: str = "",
):
    if new_price < Decimal("0.00"):
        raise ValidationError("Price cannot be negative.")

    if branch:
        override, _ = BranchProductOverride.objects.get_or_create(
            organization=menu_item.organization, branch=branch, menu_item=menu_item
        )
        old_price = override.price_override if override.price_override is not None else menu_item.base_price
        override.price_override = new_price
        override.updated_by = user
        override.save(update_fields=["price_override", "updated_by", "updated_at"])
    else:
        old_price = menu_item.base_price
        menu_item.base_price = new_price
        menu_item.save(update_fields=["base_price", "updated_at"])

    ProductPriceHistory.objects.create(
        organization=menu_item.organization,
        menu_item=menu_item,
        branch=branch,
        old_price=old_price,
        new_price=new_price,
        reason=reason[:255],
        changed_by=user,
    )
    emit_outbox_event(
        event_type="menu.price.changed",
        aggregate_type="menu_item",
        aggregate_id=str(menu_item.id),
        organization_id=menu_item.organization_id,
        payload={"new_price": str(new_price), "branch_id": str(branch.id) if branch else None},
    )


@transaction.atomic
def update_product_availability(
    *,
    menu_item: MenuItem,
    is_available: bool,
    user: User,
    branch: Branch | None = None,
    reason: str = "",
):
    if branch:
        override, _ = BranchProductOverride.objects.get_or_create(
            organization=menu_item.organization, branch=branch, menu_item=menu_item
        )
        override.is_available = is_available
        override.unavailable_reason = "" if is_available else reason[:255]
        override.updated_by = user
        override.save(update_fields=["is_available", "unavailable_reason", "updated_by", "updated_at"])
    else:
        menu_item.is_available = is_available
        menu_item.save(update_fields=["is_available", "updated_at"])

    ProductAvailabilityHistory.objects.create(
        organization=menu_item.organization,
        menu_item=menu_item,
        branch=branch,
        is_available=is_available,
        reason=reason[:255],
        changed_by=user,
    )
    emit_outbox_event(
        event_type="menu.availability.changed",
        aggregate_type="menu_item",
        aggregate_id=str(menu_item.id),
        organization_id=menu_item.organization_id,
        payload={"is_available": is_available, "branch_id": str(branch.id) if branch else None},
    )


def snapshot_recipe_version(recipe: Recipe, user: User, notes: str = "") -> RecipeVersion:
    next_ver = recipe.current_version + 1
    recipe.current_version = next_ver
    recipe.save(update_fields=["current_version", "updated_at"])
    snap = {
        "instructions": recipe.instructions,
        "ingredients": [
            {"name": ri.ingredient.name, "qty": str(ri.quantity), "unit": ri.unit}
            for ri in recipe.ingredients.select_related("ingredient").all()
        ],
    }
    return RecipeVersion.objects.create(
        recipe=recipe, version_number=next_ver, notes=notes[:255], snapshot=snap, created_by=user
    )
