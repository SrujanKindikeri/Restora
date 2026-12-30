import uuid
from datetime import timedelta
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.events.services import emit_outbox_event
from apps.pos.models import Order
from apps.workspace.models import OperationalNotification
from .models import (
    KitchenOperationalAlert,
    KitchenPriorityHistory,
    KitchenStation,
    KitchenTicket,
    KitchenTicketItem,
    KitchenTicketStatusHistory,
    MenuItemStationAssignment,
)


def _resolve_station_for_item(order_item, branch) -> tuple[KitchenStation | None, int]:
    if order_item.menu_item_id:
        assignment = (
            MenuItemStationAssignment.objects.select_related("station")
            .filter(menu_item_id=order_item.menu_item_id, station__branch=branch, station__is_active=True)
            .first()
        )
        if assignment:
            return assignment.station, assignment.prep_time_minutes

    default_station = (
        KitchenStation.objects.filter(branch=branch, is_active=True, is_default=True).first()
        or KitchenStation.objects.filter(branch=branch, is_active=True).first()
    )
    if default_station:
        return default_station, default_station.default_prep_minutes
    return None, 12


@transaction.atomic
def generate_kitchen_tickets_for_order(order: Order) -> list[KitchenTicket]:
    """Idempotently generate station-grouped kitchen tickets for a placed POS order."""
    if order.status in (Order.Status.DRAFT, Order.Status.CANCELLED):
        return []

    grouped: dict[uuid.UUID, dict] = {}
    missing_items: list[str] = []

    for item in order.items.select_related("menu_item").prefetch_related("customizations", "addons"):
        station, prep_mins = _resolve_station_for_item(item, order.branch)
        if not station:
            missing_items.append(item.product_name_snapshot)
            continue
        if station.id not in grouped:
            grouped[station.id] = {"station": station, "items": [], "max_prep": prep_mins}
        grouped[station.id]["items"].append((item, prep_mins))
        grouped[station.id]["max_prep"] = max(grouped[station.id]["max_prep"], prep_mins)

    if missing_items:
        KitchenOperationalAlert.objects.create(
            organization=order.organization,
            branch=order.branch,
            alert_type=KitchenOperationalAlert.AlertType.MISSING_ROUTING,
            message=f"Order {order.order_number}: No active kitchen station for {', '.join(missing_items)}",
        )

    created_tickets: list[KitchenTicket] = []
    for station_id, bundle in grouped.items():
        station: KitchenStation = bundle["station"]
        idem_key = f"kds:{order.id}:{station_id}"
        ticket = KitchenTicket.objects.filter(idempotency_key=idem_key).first()
        if not ticket:
            ticket = KitchenTicket.objects.create(
                organization=order.organization,
                restaurant=order.restaurant,
                branch=order.branch,
                order=order,
                station=station,
                ticket_number=f"KDS-{order.order_number[-5:]}-{station.code[:4].upper()}-{uuid.uuid4().hex[:3].upper()}",
                idempotency_key=idem_key,
                target_prep_minutes=bundle["max_prep"],
            )
            KitchenTicketStatusHistory.objects.create(
                ticket=ticket, from_status="", to_status=KitchenTicket.Status.NEW, reason="Auto-generated from POS order"
            )
            emit_outbox_event(
                event_type="kitchen.ticket.created",
                aggregate_type="kitchen_ticket",
                aggregate_id=str(ticket.id),
                organization_id=order.organization_id,
                payload={"station_id": str(station.id), "order_number": order.order_number},
            )

        for order_item, prep_mins in bundle["items"]:
            if not KitchenTicketItem.objects.filter(ticket=ticket, order_item=order_item).exists():
                KitchenTicketItem.objects.create(
                    ticket=ticket,
                    order_item=order_item,
                    item_name_snapshot=order_item.product_name_snapshot,
                    variant_snapshot=order_item.variant_name_snapshot,
                    quantity=order_item.quantity,
                    customizations_snapshot=[
                        c.name_snapshot for c in order_item.customizations.all()
                    ],
                    addons_snapshot=[
                        f"{a.quantity}x {a.name_snapshot}" for a in order_item.addons.all()
                    ],
                    special_instructions=order_item.special_instructions,
                    target_prep_minutes=prep_mins,
                )
        created_tickets.append(ticket)

    return created_tickets


@transaction.atomic
def cancel_kitchen_tickets_for_order(order: Order, user: User | None = None, reason: str = ""):
    tickets = KitchenTicket.objects.select_for_update().filter(order=order).exclude(
        status=KitchenTicket.Status.COMPLETED
    )
    for ticket in tickets:
        old = ticket.status
        ticket.status = KitchenTicket.Status.CANCELLED
        ticket.save(update_fields=["status", "updated_at"])
        ticket.items.exclude(status=KitchenTicketItem.Status.SERVED).update(
            status=KitchenTicketItem.Status.CANCELLED
        )
        KitchenTicketStatusHistory.objects.create(
            ticket=ticket,
            from_status=old,
            to_status=KitchenTicket.Status.CANCELLED,
            changed_by=user,
            reason=reason or "Order cancelled",
        )


def _sync_ticket_status_from_items(ticket: KitchenTicket, user: User | None = None):
    items = list(ticket.items.exclude(status=KitchenTicketItem.Status.CANCELLED))
    if not items:
        return
    statuses = {i.status for i in items}
    old_status = ticket.status
    new_status = old_status
    now = timezone.now()

    if statuses <= {KitchenTicketItem.Status.READY, KitchenTicketItem.Status.SERVED}:
        new_status = KitchenTicket.Status.READY
        if not ticket.ready_at:
            ticket.ready_at = now
    elif KitchenTicketItem.Status.PREPARING in statuses or KitchenTicketItem.Status.READY in statuses:
        new_status = KitchenTicket.Status.PREPARING
        if not ticket.started_at:
            ticket.started_at = now
    elif KitchenTicketItem.Status.ACCEPTED in statuses:
        new_status = KitchenTicket.Status.ACCEPTED
        if not ticket.accepted_at:
            ticket.accepted_at = now

    if new_status != old_status:
        ticket.status = new_status
        ticket.save(update_fields=["status", "accepted_at", "started_at", "ready_at", "updated_at"])
        KitchenTicketStatusHistory.objects.create(
            ticket=ticket, from_status=old_status, to_status=new_status, changed_by=user
        )

    # Check full order readiness across all stations (without completing customer Order)
    if new_status == KitchenTicket.Status.READY:
        all_tickets = KitchenTicket.objects.filter(order=ticket.order).exclude(
            status=KitchenTicket.Status.CANCELLED
        )
        if all_tickets.exists() and all(
            t.status in (KitchenTicket.Status.READY, KitchenTicket.Status.COMPLETED)
            for t in all_tickets
        ):
            OperationalNotification.objects.get_or_create(
                organization=ticket.organization,
                branch=ticket.branch,
                resource_type="order_ready",
                resource_id=str(ticket.order_id),
                defaults={
                    "category": OperationalNotification.Category.ORDERS,
                    "priority": OperationalNotification.Priority.HIGH,
                    "title": f"Order {ticket.order.order_number} Ready for Serving",
                    "message": "All kitchen stations have completed preparation.",
                },
            )
            emit_outbox_event(
                event_type="kitchen.order_ready",
                aggregate_type="order",
                aggregate_id=str(ticket.order_id),
                organization_id=ticket.organization_id,
            )


@transaction.atomic
def update_kitchen_item_status(
    *, item: KitchenTicketItem, action: str, user: User, notes: str = ""
) -> KitchenTicketItem:
    locked = KitchenTicketItem.objects.select_for_update().select_related("ticket").get(id=item.id)
    now = timezone.now()

    if action == "accept":
        locked.status = KitchenTicketItem.Status.ACCEPTED
    elif action == "start":
        if locked.status in (KitchenTicketItem.Status.READY, KitchenTicketItem.Status.SERVED, KitchenTicketItem.Status.CANCELLED):
            raise ValidationError(f"Cannot start item in '{locked.status}' state.")
        locked.status = KitchenTicketItem.Status.PREPARING
        if not locked.started_at:
            locked.started_at = now
        if locked.paused_at:
            locked.accumulated_pause_seconds += int((now - locked.paused_at).total_seconds())
            locked.paused_at = None
    elif action == "pause":
        if locked.status != KitchenTicketItem.Status.PREPARING:
            raise ValidationError("Only preparing items can be paused.")
        locked.paused_at = now
    elif action == "ready":
        if locked.status == KitchenTicketItem.Status.CANCELLED:
            raise ValidationError("Cannot mark a cancelled item ready.")
        locked.status = KitchenTicketItem.Status.READY
        if not locked.started_at:
            locked.started_at = now
        locked.ready_at = now
    elif action == "served":
        if locked.status != KitchenTicketItem.Status.READY:
            raise ValidationError("Item must be ready before marking served.")
        locked.status = KitchenTicketItem.Status.SERVED
        locked.served_at = now
    elif action == "cancel":
        locked.status = KitchenTicketItem.Status.CANCELLED
    else:
        raise ValidationError("Unsupported item action.")

    if notes:
        locked.notes = notes[:255]
    locked.save()
    _sync_ticket_status_from_items(locked.ticket, user=user)

    if action in ("start", "ready") and locked.order_item_id:
        from apps.inventory.consumption_services import consume_inventory_for_order_item

        trigger = "kitchen_start" if action == "start" else "kitchen_ready"
        consume_inventory_for_order_item(
            order=locked.ticket.order,
            order_item=locked.order_item,
            trigger_event=trigger,
            user=user,
            kitchen_ticket_item=locked,
        )

    return locked


@transaction.atomic
def set_ticket_priority(
    *, ticket: KitchenTicket, priority: str, user: User, reason: str = ""
) -> KitchenTicket:
    if priority not in KitchenTicket.Priority.values:
        raise ValidationError("Invalid priority.")
    locked = KitchenTicket.objects.select_for_update().get(id=ticket.id)
    old_p = locked.priority
    locked.priority = priority
    locked.priority_reason = reason[:255]
    locked.priority_changed_by = user
    locked.save(update_fields=["priority", "priority_reason", "priority_changed_by", "updated_at"])
    KitchenPriorityHistory.objects.create(
        ticket=locked, from_priority=old_p, to_priority=priority, changed_by=user, reason=reason[:255]
    )
    return locked


def evaluate_delayed_tickets(branch=None) -> int:
    now = timezone.now()
    qs = KitchenTicket.objects.filter(
        status__in=[
            KitchenTicket.Status.NEW,
            KitchenTicket.Status.ACCEPTED,
            KitchenTicket.Status.PREPARING,
        ],
        is_delayed=False,
    ).select_related("order", "station", "branch", "organization")
    if branch:
        qs = qs.filter(branch=branch)

    flagged = 0
    for ticket in qs:
        ref_time = ticket.started_at or ticket.created_at
        if now > ref_time + timedelta(minutes=ticket.target_prep_minutes):
            ticket.is_delayed = True
            ticket.save(update_fields=["is_delayed", "updated_at"])
            KitchenOperationalAlert.objects.get_or_create(
                organization=ticket.organization,
                branch=ticket.branch,
                ticket=ticket,
                alert_type=KitchenOperationalAlert.AlertType.DELAYED,
                defaults={
                    "station": ticket.station,
                    "message": f"Ticket {ticket.ticket_number} ({ticket.order.order_number}) exceeded {ticket.target_prep_minutes}m target.",
                },
            )
            flagged += 1
    return flagged
