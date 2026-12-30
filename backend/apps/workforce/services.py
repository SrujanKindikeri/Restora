from datetime import date, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.access_control.models import BranchAccessAssignment
from apps.accounts.models import User
from apps.events.services import emit_outbox_event
from apps.organizations.models import Branch
from apps.organizations.services import record_organization_activity
from apps.workspace.models import OperationalNotification
from .models import (
    AttendanceCorrection,
    AttendanceRecord,
    Employee,
    EmployeeBranchAssignment,
    EmployeeEmploymentHistory,
    LeaveBalance,
    LeaveBalanceTransaction,
    LeaveRequest,
    LeaveType,
    Shift,
    ShiftAssignment,
    ShiftSwapRequest,
)


def _branch_local_date(branch: Branch, dt=None) -> date:
    tz_name = branch.timezone or "UTC"
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        tz = ZoneInfo("UTC")
    return (dt or timezone.now()).astimezone(tz).date()


@transaction.atomic
def link_employee_to_user(*, employee: Employee, user: User, actor: User) -> Employee:
    if Employee.objects.filter(organization=employee.organization, user=user).exclude(id=employee.id).exists():
        raise ValidationError("This user account is already linked to another employee in this organization.")
    prev = {"user_id": str(employee.user_id) if employee.user_id else None}
    employee.user = user
    employee.save(update_fields=["user", "updated_at"])
    EmployeeEmploymentHistory.objects.create(
        employee=employee,
        change_type="account_linked",
        previous_value=prev,
        new_value={"user_id": str(user.id)},
        changed_by=actor,
    )
    return employee


@transaction.atomic
def assign_employee_to_branch(
    *,
    employee: Employee,
    branch: Branch,
    start_date: date,
    actor: User,
    is_primary: bool = False,
    department=None,
    position=None,
    role=None,
) -> EmployeeBranchAssignment:
    if employee.organization_id != branch.organization_id:
        raise ValidationError("Employee and branch must belong to the same organization.")

    if is_primary:
        EmployeeBranchAssignment.objects.filter(employee=employee, is_primary=True).update(
            is_primary=False
        )
        employee.primary_branch = branch
        employee.save(update_fields=["primary_branch", "updated_at"])

    assignment = EmployeeBranchAssignment.objects.create(
        organization=employee.organization,
        employee=employee,
        branch=branch,
        department=department or employee.department,
        position=position or employee.position,
        role=role,
        is_primary=is_primary,
        start_date=start_date,
        assigned_by=actor,
    )
    if employee.user_id:
        BranchAccessAssignment.objects.get_or_create(
            user=employee.user, organization=employee.organization, branch=branch
        )
    EmployeeEmploymentHistory.objects.create(
        employee=employee,
        change_type="branch_assigned",
        new_value={"branch_id": str(branch.id), "branch_name": branch.name, "is_primary": is_primary},
        changed_by=actor,
    )
    record_organization_activity(
        organization=employee.organization,
        actor=actor,
        event_type="workforce_branch_assigned",
        resource_type="employee",
        resource_id=str(employee.id),
        description=f"Assigned {employee.full_name} to branch {branch.name}",
    )
    return assignment


@transaction.atomic
def check_in_employee(
    *, employee: Employee, branch: Branch, actor: User, method: str = "self", shift: Shift | None = None
) -> AttendanceRecord:
    if employee.organization_id != branch.organization_id:
        raise ValidationError("Employee and branch belong to different organizations.")
    if AttendanceRecord.objects.filter(employee=employee, check_out_at__isnull=True).exists():
        raise ValidationError("Employee already has an active check-in without check-out.")

    now = timezone.now()
    att_date = _branch_local_date(branch, now)
    status = AttendanceRecord.Status.PRESENT
    if shift and now > shift.start_at + timedelta(minutes=15):
        status = AttendanceRecord.Status.LATE

    rec = AttendanceRecord.objects.create(
        organization=employee.organization,
        branch=branch,
        employee=employee,
        shift=shift,
        attendance_date=att_date,
        check_in_at=now,
        status=status,
        check_in_method=method,
        created_by=actor,
    )
    record_organization_activity(
        organization=employee.organization,
        actor=actor,
        event_type="workforce_check_in",
        resource_type="attendance",
        resource_id=str(rec.id),
        description=f"{employee.full_name} checked in at {branch.name}",
    )
    return rec


@transaction.atomic
def check_out_employee(
    *, employee: Employee, actor: User, break_minutes: int = 0
) -> AttendanceRecord:
    rec = (
        AttendanceRecord.objects.select_for_update()
        .filter(employee=employee, check_out_at__isnull=True)
        .order_by("-check_in_at")
        .first()
    )
    if not rec or not rec.check_in_at:
        raise ValidationError("No active check-in found for this employee.")

    now = timezone.now()
    if now < rec.check_in_at:
        raise ValidationError("Check-out time cannot be earlier than check-in time.")

    total_mins = max(0, int((now - rec.check_in_at).total_seconds() // 60) - int(break_minutes))
    overtime_mins = max(0, total_mins - 480)  # > 8 hours

    rec.check_out_at = now
    rec.break_minutes = int(break_minutes)
    rec.worked_minutes = total_mins
    rec.overtime_minutes = overtime_mins
    rec.save(
        update_fields=[
            "check_out_at",
            "break_minutes",
            "worked_minutes",
            "overtime_minutes",
            "updated_at",
        ]
    )
    return rec


@transaction.atomic
def review_attendance_correction(
    *, correction: AttendanceCorrection, action: str, reviewer: User
) -> AttendanceCorrection:
    locked = AttendanceCorrection.objects.select_for_update().select_related("attendance").get(
        id=correction.id
    )
    if locked.status != AttendanceCorrection.Status.PENDING:
        raise ValidationError("Correction has already been reviewed.")

    if action == "approve":
        att = locked.attendance
        if locked.proposed_check_in_at:
            att.check_in_at = locked.proposed_check_in_at
        if locked.proposed_check_out_at:
            att.check_out_at = locked.proposed_check_out_at
        if att.check_in_at and att.check_out_at:
            if att.check_out_at < att.check_in_at:
                raise ValidationError("Proposed check-out cannot precede check-in.")
            mins = max(0, int((att.check_out_at - att.check_in_at).total_seconds() // 60) - att.break_minutes)
            att.worked_minutes = mins
            att.overtime_minutes = max(0, mins - 480)
        if locked.proposed_status:
            att.status = locked.proposed_status
        att.approved_by = reviewer
        att.save()
        locked.status = AttendanceCorrection.Status.APPROVED
    elif action == "reject":
        locked.status = AttendanceCorrection.Status.REJECTED
    else:
        raise ValidationError("Unsupported correction action.")

    locked.reviewed_by = reviewer
    locked.reviewed_at = timezone.now()
    locked.save(update_fields=["status", "reviewed_by", "reviewed_at"])
    return locked


@transaction.atomic
def assign_employee_to_shift(*, shift: Shift, employee: Employee, actor: User) -> ShiftAssignment:
    if shift.organization_id != employee.organization_id:
        raise ValidationError("Shift and employee must belong to the same organization.")

    # Check approved leave conflict
    if LeaveRequest.objects.filter(
        employee=employee,
        status=LeaveRequest.Status.APPROVED,
        start_date__lte=shift.shift_date,
        end_date__gte=shift.shift_date,
    ).exists():
        raise ValidationError(f"{employee.full_name} has approved leave on {shift.shift_date}.")

    # Check overlapping shifts
    overlap = ShiftAssignment.objects.filter(
        employee=employee,
        shift__start_at__lt=shift.end_at,
        shift__end_at__gt=shift.start_at,
    ).exclude(status=ShiftAssignment.Status.CANCELLED)
    if overlap.exists():
        raise ValidationError(f"{employee.full_name} has an overlapping shift assignment.")

    assignment, _ = ShiftAssignment.objects.get_or_create(shift=shift, employee=employee)
    return assignment


@transaction.atomic
def publish_shift(*, shift: Shift, actor: User) -> Shift:
    shift.status = Shift.Status.PUBLISHED
    shift.save(update_fields=["status"])
    OperationalNotification.objects.create(
        organization=shift.organization,
        branch=shift.branch,
        category=OperationalNotification.Category.STAFF,
        priority=OperationalNotification.Priority.MEDIUM,
        title=f"Shift Published: {shift.name}",
        message=f"Shift on {shift.shift_date} ({shift.assignments.count()} assigned) is now published.",
        resource_type="shift",
        resource_id=str(shift.id),
    )
    emit_outbox_event(
        event_type="workforce.shift.published",
        aggregate_type="shift",
        aggregate_id=str(shift.id),
        organization_id=shift.organization_id,
    )
    return shift


@transaction.atomic
def review_shift_swap(*, swap: ShiftSwapRequest, action: str, reviewer: User) -> ShiftSwapRequest:
    locked = ShiftSwapRequest.objects.select_for_update().select_related(
        "shift_assignment__shift", "target_employee"
    ).get(id=swap.id)
    if locked.status != ShiftSwapRequest.Status.PENDING:
        raise ValidationError("Swap request has already been processed.")

    if action == "approve":
        shift = locked.shift_assignment.shift
        locked.shift_assignment.status = ShiftAssignment.Status.CANCELLED
        locked.shift_assignment.save(update_fields=["status"])
        assign_employee_to_shift(shift=shift, employee=locked.target_employee, actor=reviewer)
        locked.status = ShiftSwapRequest.Status.APPROVED
    elif action == "reject":
        locked.status = ShiftSwapRequest.Status.REJECTED
    else:
        raise ValidationError("Unsupported swap action.")

    locked.reviewed_by = reviewer
    locked.reviewed_at = timezone.now()
    locked.save(update_fields=["status", "reviewed_by", "reviewed_at"])
    return locked


def get_or_create_leave_balance(employee: Employee, leave_type: LeaveType, year: int) -> LeaveBalance:
    bal, _ = LeaveBalance.objects.get_or_create(
        employee=employee,
        leave_type=leave_type,
        year=year,
        defaults={
            "organization": employee.organization,
            "entitled_days": leave_type.annual_entitlement_days,
            "remaining_days": leave_type.annual_entitlement_days,
        },
    )
    return bal


@transaction.atomic
def review_leave_request(
    *, leave_request: LeaveRequest, action: str, reviewer: User, notes: str = ""
) -> LeaveRequest:
    locked = LeaveRequest.objects.select_for_update().select_related(
        "employee", "leave_type"
    ).get(id=leave_request.id)

    if action == "approve":
        if locked.status != LeaveRequest.Status.SUBMITTED:
            raise ValidationError("Only submitted leave requests can be approved.")
        bal = LeaveBalance.objects.select_for_update().filter(
            employee=locked.employee,
            leave_type=locked.leave_type,
            year=locked.start_date.year,
        ).first()
        if not bal:
            bal = get_or_create_leave_balance(
                locked.employee, locked.leave_type, locked.start_date.year
            )
            bal = LeaveBalance.objects.select_for_update().get(id=bal.id)

        if bal.remaining_days < locked.days_requested and locked.leave_type.is_paid:
            raise ValidationError(
                f"Insufficient leave balance ({bal.remaining_days} days remaining)."
            )

        idem = f"leave-approve:{locked.id}"
        if not LeaveBalanceTransaction.objects.filter(idempotency_key=idem).exists():
            bal.used_days += locked.days_requested
            bal.remaining_days = max(Decimal("0.00"), bal.remaining_days - locked.days_requested)
            bal.save(update_fields=["used_days", "remaining_days"])
            LeaveBalanceTransaction.objects.create(
                balance=bal,
                delta_days=-locked.days_requested,
                balance_after=bal.remaining_days,
                reason=f"Leave approved ({locked.start_date} to {locked.end_date})",
                idempotency_key=idem,
                created_by=reviewer,
            )
        locked.status = LeaveRequest.Status.APPROVED
    elif action == "reject":
        if locked.status != LeaveRequest.Status.SUBMITTED:
            raise ValidationError("Only submitted leave requests can be rejected.")
        locked.status = LeaveRequest.Status.REJECTED
    elif action == "cancel":
        if locked.status not in (LeaveRequest.Status.SUBMITTED, LeaveRequest.Status.DRAFT):
            raise ValidationError("Cannot cancel leave in current status.")
        locked.status = LeaveRequest.Status.CANCELLED
    else:
        raise ValidationError("Unsupported leave action.")

    locked.reviewed_by = reviewer
    locked.reviewed_at = timezone.now()
    locked.review_notes = notes[:255]
    locked.save(update_fields=["status", "reviewed_by", "reviewed_at", "review_notes"])
    return locked
