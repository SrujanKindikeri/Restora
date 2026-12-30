import uuid
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.organizations.models import Branch, Organization
from .models import (
    AttendanceRecord,
    Employee,
    EmployeeCompensation,
    PayrollItem,
    PayrollRun,
    Payslip,
    SalaryStructure,
)

Q2 = Decimal("0.01")


def q2(v: Decimal) -> Decimal:
    return Decimal(str(v)).quantize(Q2, rounding=ROUND_HALF_UP)


@transaction.atomic
def calculate_payroll_run(
    *,
    organization: Organization,
    period_start: date,
    period_end: date,
    user: User,
    branch: Branch | None = None,
) -> PayrollRun:
    if period_end < period_start:
        raise ValidationError("Payroll period end cannot precede start date.")

    run = PayrollRun.objects.create(
        organization=organization,
        branch=branch,
        run_number=f"PAY-{period_end.strftime('%y%m')}-{uuid.uuid4().hex[:5].upper()}",
        period_start=period_start,
        period_end=period_end,
        status=PayrollRun.Status.CALCULATED,
        created_by=user,
    )

    emp_qs = Employee.objects.filter(
        organization=organization, status=Employee.Status.ACTIVE
    )
    if branch:
        emp_qs = emp_qs.filter(primary_branch=branch)

    tot_gross = Decimal("0.00")
    tot_ded = Decimal("0.00")
    tot_net = Decimal("0.00")

    for emp in emp_qs:
        comp = (
            EmployeeCompensation.objects.filter(
                employee=emp,
                is_active=True,
                effective_from__lte=period_end,
            )
            .select_related("salary_structure")
            .order_by("-effective_from")
            .first()
        )
        if not comp:
            continue

        att_qs = AttendanceRecord.objects.filter(
            employee=emp,
            attendance_date__gte=period_start,
            attendance_date__lte=period_end,
        ).exclude(status=AttendanceRecord.Status.ABSENT)
        att_agg = att_qs.aggregate(
            w_mins=Sum("worked_minutes"), ot_mins=Sum("overtime_minutes")
        )
        worked_hours = q2(Decimal(att_agg["w_mins"] or 0) / Decimal("60"))
        ot_hours = q2(Decimal(att_agg["ot_mins"] or 0) / Decimal("60"))

        if comp.pay_basis == SalaryStructure.PayBasis.HOURLY:
            basic_earnings = q2(worked_hours * comp.base_rate)
            ot_rate = comp.hourly_overtime_rate or q2(
                comp.base_rate
                * (
                    comp.salary_structure.overtime_rate_multiplier
                    if comp.salary_structure
                    else Decimal("1.50")
                )
            )
        elif comp.pay_basis == SalaryStructure.PayBasis.DAILY:
            days_worked = att_qs.values("attendance_date").distinct().count()
            basic_earnings = q2(Decimal(days_worked) * comp.base_rate)
            ot_rate = comp.hourly_overtime_rate or Decimal("0.00")
        else:
            # Monthly / Fixed / Contract
            basic_earnings = q2(comp.base_rate)
            ot_rate = comp.hourly_overtime_rate or Decimal("0.00")

        ot_earnings = q2(ot_hours * ot_rate)

        allowances_total = Decimal("0.00")
        deductions_total = Decimal("0.00")
        if comp.salary_structure:
            for alw in comp.salary_structure.allowances or []:
                allowances_total += q2(Decimal(str(alw.get("amount", "0.00"))))
            for ded in comp.salary_structure.deductions or []:
                deductions_total += q2(Decimal(str(ded.get("amount", "0.00"))))

        gross = q2(basic_earnings + ot_earnings + allowances_total)
        net = max(Decimal("0.00"), q2(gross - deductions_total))

        PayrollItem.objects.create(
            payroll_run=run,
            employee=emp,
            compensation=comp,
            worked_hours=worked_hours,
            overtime_hours=ot_hours,
            basic_earnings=basic_earnings,
            overtime_earnings=ot_earnings,
            allowances_total=q2(allowances_total),
            gross_earnings=gross,
            deductions_total=q2(deductions_total),
            net_payable=net,
            breakdown={
                "pay_basis": comp.pay_basis,
                "base_rate": str(comp.base_rate),
                "worked_hours": str(worked_hours),
                "overtime_hours": str(ot_hours),
            },
        )
        tot_gross += gross
        tot_ded += deductions_total
        tot_net += net

    run.total_gross = q2(tot_gross)
    run.total_deductions = q2(tot_ded)
    run.total_net = q2(tot_net)
    run.save(update_fields=["total_gross", "total_deductions", "total_net"])
    return run


@transaction.atomic
def transition_payroll_run(
    *, run: PayrollRun, action: str, user: User, payment_reference: str = ""
) -> PayrollRun:
    locked = PayrollRun.objects.select_for_update().get(id=run.id)

    if locked.status in (PayrollRun.Status.FINALIZED, PayrollRun.Status.PAID) and action != "pay":
        raise ValidationError("Finalized or paid payroll runs cannot be modified.")

    if action == "approve":
        if locked.status != PayrollRun.Status.CALCULATED:
            raise ValidationError("Payroll run must be calculated before approval.")
        locked.status = PayrollRun.Status.APPROVED
        locked.approved_by = user
    elif action == "finalize":
        if locked.status != PayrollRun.Status.APPROVED:
            raise ValidationError("Payroll run must be approved before finalization.")
        locked.status = PayrollRun.Status.FINALIZED
        locked.finalized_at = timezone.now()
        for item in locked.items.select_related("employee"):
            Payslip.objects.get_or_create(
                payroll_item=item,
                defaults={
                    "organization": locked.organization,
                    "payroll_run": locked,
                    "employee": item.employee,
                    "payslip_number": f"SLP-{locked.run_number[-6:]}-{item.employee.employee_code}",
                    "snapshot": {
                        "employee_name": item.employee.full_name,
                        "employee_code": item.employee.employee_code,
                        "period_start": locked.period_start.isoformat(),
                        "period_end": locked.period_end.isoformat(),
                        "basic_earnings": str(item.basic_earnings),
                        "overtime_earnings": str(item.overtime_earnings),
                        "allowances_total": str(item.allowances_total),
                        "gross_earnings": str(item.gross_earnings),
                        "deductions_total": str(item.deductions_total),
                        "net_payable": str(item.net_payable),
                    },
                },
            )
    elif action == "pay":
        if locked.status != PayrollRun.Status.FINALIZED:
            raise ValidationError("Payroll run must be finalized before marking paid.")
        locked.status = PayrollRun.Status.PAID
        locked.paid_at = timezone.now()
        locked.payment_reference = payment_reference[:120]
    elif action == "cancel":
        locked.status = PayrollRun.Status.CANCELLED
    else:
        raise ValidationError("Unsupported payroll action.")

    locked.save()
    return locked
