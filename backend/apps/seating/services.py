import uuid
from datetime import timedelta
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.events.services import emit_outbox_event
from apps.organizations.models import Branch, Organization, Restaurant
from apps.organizations.services import record_organization_activity
from apps.workspace.models import OperationalNotification
from .models import (
    DiningSession,
    DiningSessionTableAssignment,
    Reservation,
    ReservationNotificationLog,
    ReservationTableAssignment,
    RestaurantTable,
    TableCombination,
    TableStatusHistory,
    TableTransferHistory,
)

UNASSIGNABLE_STATUSES = {
    RestaurantTable.Status.SEATED,
    RestaurantTable.Status.OCCUPIED,
    RestaurantTable.Status.CLEANING,
    RestaurantTable.Status.BLOCKED,
    RestaurantTable.Status.OUT_OF_SERVICE,
}

ACTIVE_RESERVATION_STATUSES = {
    Reservation.Status.PENDING,
    Reservation.Status.CONFIRMED,
    Reservation.Status.SEATED,
}


def _set_table_status(table: RestaurantTable, new_status: str, user: User | None, reason: str = ""):
    old_status = table.status
    if old_status == new_status:
        return
    table.status = new_status
    table.save(update_fields=["status", "updated_at"])
    TableStatusHistory.objects.create(
        table=table, from_status=old_status, to_status=new_status, changed_by=user, reason=reason[:255]
    )


def dispatch_reservation_notification(
    *,
    reservation: Reservation,
    event_type: str,
    title: str,
    message: str,
    channel: str = ReservationNotificationLog.Channel.IN_APP,
) -> ReservationNotificationLog:
    idem_key = f"resv:{reservation.id}:{event_type}:{channel}"
    existing = ReservationNotificationLog.objects.filter(idempotency_key=idem_key).first()
    if existing:
        return existing

    if channel == ReservationNotificationLog.Channel.SMS:
        return ReservationNotificationLog.objects.create(
            organization=reservation.organization,
            reservation=reservation,
            event_type=event_type,
            channel=channel,
            idempotency_key=idem_key,
            status=ReservationNotificationLog.Status.SKIPPED,
            error_message="No SMS provider configured.",
        )

    OperationalNotification.objects.create(
        organization=reservation.organization,
        branch=reservation.branch,
        category=OperationalNotification.Category.RESERVATIONS,
        priority=OperationalNotification.Priority.MEDIUM,
        title=title,
        message=message,
        resource_type="reservation",
        resource_id=str(reservation.id),
    )
    return ReservationNotificationLog.objects.create(
        organization=reservation.organization,
        reservation=reservation,
        event_type=event_type,
        channel=channel,
        idempotency_key=idem_key,
        status=ReservationNotificationLog.Status.SENT,
    )


def _check_reservation_conflicts(
    *, branch: Branch, tables: list[RestaurantTable], start_at, end_at, exclude_resv_id=None
):
    for t in tables:
        if t.status == RestaurantTable.Status.OUT_OF_SERVICE or not t.is_active:
            raise ValidationError(f"Table '{t.table_number}' is out of service or inactive.")

    table_ids = [t.id for t in tables]
    conflicts = Reservation.objects.filter(
        branch=branch,
        status__in=ACTIVE_RESERVATION_STATUSES,
        table_assignments__table_id__in=table_ids,
        start_at__lt=end_at,
        end_at__gt=start_at,
    )
    if exclude_resv_id:
        conflicts = conflicts.exclude(id=exclude_resv_id)
    if conflicts.exists():
        raise ValidationError("Selected table(s) already have an overlapping reservation.")


@transaction.atomic
def create_reservation(
    *,
    org: Organization,
    restaurant: Restaurant,
    branch: Branch,
    user: User,
    data: dict,
) -> Reservation:
    party_size = int(data.get("party_size", 0))
    if party_size <= 0:
        raise ValidationError("Party size must be greater than zero.")

    start_at = data["start_at"]
    duration = int(data.get("duration_minutes", 90))
    end_at = start_at + timedelta(minutes=duration)

    table_ids = data.get("table_ids", [])
    tables = list(
        RestaurantTable.objects.select_for_update().filter(
            id__in=table_ids, branch=branch, is_active=True
        )
    )
    if len(tables) != len(set(table_ids)):
        raise ValidationError("One or more selected tables are invalid for this branch.")

    if tables:
        total_cap = sum(t.capacity for t in tables)
        if party_size > total_cap:
            raise ValidationError(
                f"Party size ({party_size}) exceeds combined table capacity ({total_cap})."
            )
        _check_reservation_conflicts(
            branch=branch, tables=tables, start_at=start_at, end_at=end_at
        )

    resv = Reservation.objects.create(
        organization=org,
        restaurant=restaurant,
        branch=branch,
        reservation_number=f"RSV-{uuid.uuid4().hex[:6].upper()}",
        customer_name=data["customer_name"],
        customer_phone=data["customer_phone"],
        customer_email=data.get("customer_email", ""),
        party_size=party_size,
        start_at=start_at,
        end_at=end_at,
        duration_minutes=duration,
        source=data.get("source", Reservation.Source.PHONE),
        special_requests=data.get("special_requests", ""),
        internal_notes=data.get("internal_notes", ""),
        created_by=user,
    )
    for t in tables:
        ReservationTableAssignment.objects.create(reservation=resv, table=t)

    dispatch_reservation_notification(
        reservation=resv,
        event_type="reservation_created",
        title=f"New Reservation {resv.reservation_number}",
        message=f"{resv.customer_name} ({resv.party_size} guests) at {resv.start_at.isoformat()}",
    )
    emit_outbox_event(
        event_type="seating.reservation_created",
        aggregate_type="reservation",
        aggregate_id=str(resv.id),
        organization_id=org.id,
        payload={"branch_id": str(branch.id), "party_size": party_size},
    )
    return resv


@transaction.atomic
def start_dining_session(
    *,
    org: Organization,
    restaurant: Restaurant,
    branch: Branch,
    user: User,
    table_ids: list[str],
    guest_count: int,
    customer_name: str = "Walk-in Guest",
    customer_phone: str = "",
    reservation: Reservation | None = None,
    notes: str = "",
) -> DiningSession:
    if guest_count <= 0:
        raise ValidationError("Guest count must be greater than zero.")
    if not table_ids:
        raise ValidationError("At least one table must be selected.")

    tables = list(
        RestaurantTable.objects.select_for_update().filter(
            id__in=table_ids, branch=branch, is_active=True
        )
    )
    if len(tables) != len(set(table_ids)):
        raise ValidationError("Invalid table selection for this branch.")

    for t in tables:
        if t.status in UNASSIGNABLE_STATUSES:
            raise ValidationError(f"Table '{t.table_number}' is currently {t.status}.")
        if DiningSessionTableAssignment.objects.filter(table=t, is_active=True).exists():
            raise ValidationError(f"Table '{t.table_number}' already has an active dining session.")

    total_cap = sum(t.capacity for t in tables)
    if guest_count > total_cap:
        raise ValidationError(
            f"Guest count ({guest_count}) exceeds table capacity ({total_cap})."
        )

    session = DiningSession.objects.create(
        organization=org,
        restaurant=restaurant,
        branch=branch,
        reservation=reservation,
        customer_name=customer_name,
        customer_phone=customer_phone,
        guest_count=guest_count,
        status=DiningSession.Status.SEATED,
        responsible_user=user,
        notes=notes,
    )
    for t in tables:
        DiningSessionTableAssignment.objects.create(session=session, table=t, is_active=True)
        _set_table_status(t, RestaurantTable.Status.SEATED, user, f"Seated session {session.id}")

    if reservation:
        reservation.status = Reservation.Status.SEATED
        reservation.save(update_fields=["status", "updated_at"])

    record_organization_activity(
        organization=org,
        actor=user,
        event_type="dining_session_started",
        resource_type="dining_session",
        resource_id=str(session.id),
        description=f"Seated {guest_count} guests ({customer_name})",
    )
    return session


@transaction.atomic
def close_dining_session(*, session: DiningSession, user: User) -> DiningSession:
    locked = DiningSession.objects.select_for_update().get(id=session.id)
    if locked.status == DiningSession.Status.COMPLETED:
        return locked

    locked.status = DiningSession.Status.COMPLETED
    locked.closed_at = timezone.now()
    locked.save(update_fields=["status", "closed_at"])

    assignments = DiningSessionTableAssignment.objects.select_related("table").filter(
        session=locked, is_active=True
    )
    for a in assignments:
        a.is_active = False
        a.released_at = timezone.now()
        a.save(update_fields=["is_active", "released_at"])
        # Tables move to cleaning before becoming available again
        _set_table_status(
            a.table, RestaurantTable.Status.CLEANING, user, "Session closed — cleaning required"
        )

    if locked.reservation_id:
        Reservation.objects.filter(id=locked.reservation_id).update(
            status=Reservation.Status.COMPLETED
        )

    emit_outbox_event(
        event_type="seating.session_closed",
        aggregate_type="dining_session",
        aggregate_id=str(locked.id),
        organization_id=locked.organization_id,
    )
    return locked


@transaction.atomic
def transfer_dining_session(
    *, session: DiningSession, target_table_ids: list[str], user: User, reason: str = ""
) -> DiningSession:
    locked = DiningSession.objects.select_for_update().get(id=session.id)
    if locked.status == DiningSession.Status.COMPLETED:
        raise ValidationError("Cannot transfer a completed dining session.")

    dest_tables = list(
        RestaurantTable.objects.select_for_update().filter(
            id__in=target_table_ids, branch=locked.branch, is_active=True
        )
    )
    if len(dest_tables) != len(set(target_table_ids)) or not dest_tables:
        raise ValidationError("Invalid destination table(s).")

    for t in dest_tables:
        if t.status in UNASSIGNABLE_STATUSES:
            raise ValidationError(f"Destination table '{t.table_number}' is currently {t.status}.")

    current_assignments = list(
        DiningSessionTableAssignment.objects.select_related("table").filter(
            session=locked, is_active=True
        )
    )
    from_table = current_assignments[0].table if current_assignments else None

    for a in current_assignments:
        a.is_active = False
        a.released_at = timezone.now()
        a.save(update_fields=["is_active", "released_at"])
        _set_table_status(a.table, RestaurantTable.Status.CLEANING, user, "Transferred out")

    for dt in dest_tables:
        DiningSessionTableAssignment.objects.create(session=locked, table=dt, is_active=True)
        _set_table_status(dt, RestaurantTable.Status.SEATED, user, f"Transferred in: {reason}")
        if from_table:
            TableTransferHistory.objects.create(
                session=locked,
                from_table=from_table,
                to_table=dt,
                reason=reason[:255],
                transferred_by=user,
            )

    return locked


@transaction.atomic
def merge_tables(*, branch: Branch, table_ids: list[str], name: str = "") -> TableCombination:
    if len(set(table_ids)) < 2:
        raise ValidationError("Select at least two tables to merge.")
    tables = list(
        RestaurantTable.objects.select_for_update().filter(
            id__in=table_ids, branch=branch, is_active=True
        )
    )
    if len(tables) != len(set(table_ids)):
        raise ValidationError("One or more tables do not belong to this branch.")
    for t in tables:
        if t.status in UNASSIGNABLE_STATUSES:
            raise ValidationError(f"Table '{t.table_number}' cannot be merged while {t.status}.")

    combined_cap = sum(t.capacity for t in tables)
    combo = TableCombination.objects.create(
        organization=branch.organization,
        branch=branch,
        name=name or " + ".join(t.table_number for t in tables),
        combined_capacity=combined_cap,
    )
    combo.tables.set(tables)
    return combo


@transaction.atomic
def split_table_combination(*, combination_id: str, branch: Branch) -> None:
    combo = TableCombination.objects.filter(
        id=combination_id, branch=branch, is_active=True
    ).first()
    if not combo:
        raise ValidationError("Table combination not found.")
    combo.is_active = False
    combo.save(update_fields=["is_active"])
