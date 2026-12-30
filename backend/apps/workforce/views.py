from datetime import date, timedelta
from decimal import Decimal
from django.db.models import Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.access_control.services import user_has_org_permission
from apps.accounts.models import User
from apps.organizations.models import Branch, OrganizationActivity
from apps.organizations.serializers import OrganizationActivitySerializer
from apps.workspace.views import _resolve_workspace_scope
from .models import (
    AttendanceCorrection,
    AttendanceRecord,
    Department,
    Employee,
    EmployeeBranchAssignment,
    EmployeeCompensation,
    JobPosition,
    LeaveBalance,
    LeaveRequest,
    LeaveType,
    PayrollRun,
    Payslip,
    PerformanceReview,
    SalaryStructure,
    Shift,
    ShiftAssignment,
    ShiftSwapRequest,
)
from .payroll_services import calculate_payroll_run, transition_payroll_run
from .serializers import (
    AttendanceCorrectionSerializer,
    AttendanceRecordSerializer,
    DepartmentSerializer,
    EmployeeBranchAssignmentSerializer,
    EmployeeCompensationSerializer,
    EmployeeHistorySerializer,
    EmployeeSerializer,
    JobPositionSerializer,
    LeaveBalanceSerializer,
    LeaveRequestSerializer,
    LeaveTypeSerializer,
    PayrollRunSerializer,
    PayslipSerializer,
    PerformanceReviewSerializer,
    SalaryStructureSerializer,
    ShiftSerializer,
    ShiftSwapRequestSerializer,
)
from .services import (
    assign_employee_to_branch,
    assign_employee_to_shift,
    check_in_employee,
    check_out_employee,
    publish_shift,
    review_attendance_correction,
    review_leave_request,
    review_shift_swap,
)


def _require_perm(user, org, perm_code: str):
    if not (
        user_has_org_permission(user, str(org.id), perm_code)
        or user_has_org_permission(user, str(org.id), "organization.users.manage")
    ):
        raise PermissionDenied(f"Missing required workforce permission: {perm_code}")


def _resolve_branch(request, org, allowed_branch_ids) -> Branch:
    bid = request.query_params.get("branch") or request.data.get("branch")
    qs = Branch.objects.filter(organization=org)
    if allowed_branch_ids is not None:
        qs = qs.filter(id__in=allowed_branch_ids)
    branch = qs.filter(id=bid).first() if bid else qs.first()
    if not branch:
        raise ValidationError("A valid authorized branch is required.")
    return branch


class WorkforceDashboardView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "workforce.view")

        emp_qs = Employee.objects.filter(organization=org).exclude(status=Employee.Status.ARCHIVED)
        att_qs = AttendanceRecord.objects.filter(organization=org, attendance_date=timezone.localdate())
        shift_qs = Shift.objects.filter(
            organization=org,
            shift_date__gte=timezone.localdate(),
            shift_date__lte=timezone.localdate() + timedelta(days=7),
        ).exclude(status=Shift.Status.CANCELLED)
        leave_qs = LeaveRequest.objects.filter(organization=org, status=LeaveRequest.Status.SUBMITTED)

        if branch_id:
            emp_qs = emp_qs.filter(primary_branch_id=branch_id)
            att_qs = att_qs.filter(branch_id=branch_id)
            shift_qs = shift_qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            emp_qs = emp_qs.filter(primary_branch_id__in=allowed_branch_ids)
            att_qs = att_qs.filter(branch_id__in=allowed_branch_ids)
            shift_qs = shift_qs.filter(branch_id__in=allowed_branch_ids)

        data = {
            "total_employees": emp_qs.count(),
            "active_employees": emp_qs.filter(status=Employee.Status.ACTIVE).count(),
            "on_leave_employees": emp_qs.filter(status=Employee.Status.ON_LEAVE).count(),
            "present_today": att_qs.filter(
                status__in=[AttendanceRecord.Status.PRESENT, AttendanceRecord.Status.LATE]
            ).count(),
            "late_today": att_qs.filter(status=AttendanceRecord.Status.LATE).count(),
            "currently_checked_in": att_qs.filter(check_out_at__isnull=True).count(),
            "upcoming_shifts_7d": shift_qs.count(),
            "pending_leave_requests": leave_qs.count(),
            "pending_shift_swaps": ShiftSwapRequest.objects.filter(
                organization=org, status=ShiftSwapRequest.Status.PENDING
            ).count(),
        }

        if user_has_org_permission(request.user, str(org.id), "payroll.view"):
            latest_run = PayrollRun.objects.filter(organization=org).first()
            data["latest_payroll_run"] = (
                {
                    "run_number": latest_run.run_number,
                    "status": latest_run.status,
                    "total_net": str(latest_run.total_net),
                }
                if latest_run
                else None
            )
        return Response(data)


class MySelfServiceView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        emp = Employee.objects.filter(organization=org, user=request.user).select_related(
            "department", "position", "primary_branch"
        ).first()
        if not emp:
            return Response({"linked": False, "employee": None})
        return Response(
            {
                "linked": True,
                "employee": EmployeeSerializer(emp).data,
                "upcoming_shifts": ShiftSerializer(
                    Shift.objects.filter(
                        assignments__employee=emp,
                        shift_date__gte=timezone.localdate(),
                    ).exclude(status=Shift.Status.CANCELLED)[:20],
                    many=True,
                ).data,
                "attendance_history": AttendanceRecordSerializer(
                    emp.attendance_records.all()[:20], many=True
                ).data,
                "leave_balances": LeaveBalanceSerializer(
                    emp.leave_balances.select_related("leave_type").filter(year=timezone.localdate().year),
                    many=True,
                ).data,
                "leave_requests": LeaveRequestSerializer(emp.leave_requests.all()[:20], many=True).data,
                "payslips": PayslipSerializer(emp.payslips.all()[:12], many=True).data,
                "performance_reviews": PerformanceReviewSerializer(
                    emp.performance_reviews.all()[:10], many=True
                ).data,
            }
        )


class DepartmentListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "workforce.view")
        return Response(DepartmentSerializer(Department.objects.filter(organization=org), many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "employees.create")
        ser = DepartmentSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        dept = ser.save(organization=org)
        return Response(DepartmentSerializer(dept).data, status=status.HTTP_201_CREATED)


class JobPositionListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "workforce.view")
        return Response(
            JobPositionSerializer(
                JobPosition.objects.filter(organization=org).select_related("department"), many=True
            ).data
        )

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "employees.create")
        ser = JobPositionSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        pos = ser.save(organization=org)
        return Response(JobPositionSerializer(pos).data, status=status.HTTP_201_CREATED)


class EmployeeListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "employees.view")
        qs = Employee.objects.filter(organization=org).select_related(
            "department", "position", "primary_branch", "user"
        )
        if branch_id:
            qs = qs.filter(primary_branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(primary_branch_id__in=allowed_branch_ids)
        return Response(EmployeeSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "employees.create")
        data = request.data.copy()
        if not data.get("joining_date"):
            data["joining_date"] = timezone.localdate().isoformat()
        ser = EmployeeSerializer(data=data)
        ser.is_valid(raise_exception=True)
        emp = ser.save(organization=org)
        if emp.primary_branch_id:
            assign_employee_to_branch(
                employee=emp,
                branch=emp.primary_branch,
                start_date=emp.joining_date,
                actor=request.user,
                is_primary=True,
            )
        return Response(EmployeeSerializer(emp).data, status=status.HTTP_201_CREATED)


class EmployeeDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, employee_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "employees.view")
        emp = Employee.objects.filter(id=employee_id, organization=org).first()
        if not emp:
            raise PermissionDenied("Employee not found.")
        return Response(
            {
                "employee": EmployeeSerializer(emp).data,
                "assignments": EmployeeBranchAssignmentSerializer(
                    emp.branch_assignments.select_related("branch"), many=True
                ).data,
                "history": EmployeeHistorySerializer(emp.employment_history.all()[:30], many=True).data,
            }
        )

    def patch(self, request, employee_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "employees.update")
        emp = Employee.objects.filter(id=employee_id, organization=org).first()
        if not emp:
            raise PermissionDenied("Employee not found.")
        ser = EmployeeSerializer(emp, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)


class EmployeeAssignmentListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "employees.view")
        qs = EmployeeBranchAssignment.objects.filter(organization=org).select_related(
            "employee", "branch"
        )
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        return Response(EmployeeBranchAssignmentSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "employees.manage_assignments")
        emp = Employee.objects.filter(id=request.data.get("employee"), organization=org).first()
        branch = _resolve_branch(request, org, allowed_branch_ids)
        if not emp:
            raise ValidationError("Valid employee is required.")
        assign = assign_employee_to_branch(
            employee=emp,
            branch=branch,
            start_date=request.data.get("start_date") or timezone.localdate(),
            actor=request.user,
            is_primary=bool(request.data.get("is_primary", False)),
        )
        return Response(EmployeeBranchAssignmentSerializer(assign).data, status=status.HTTP_201_CREATED)


class AttendanceListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "attendance.view")
        qs = AttendanceRecord.objects.filter(organization=org).select_related("employee", "branch")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(AttendanceRecordSerializer(qs[:150], many=True).data)


class AttendanceActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, action_name):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        emp_id = request.data.get("employee_id")
        if emp_id:
            emp = Employee.objects.filter(id=emp_id, organization=org).first()
        else:
            emp = Employee.objects.filter(user=request.user, organization=org).first()
        if not emp:
            raise ValidationError("Valid employee profile is required.")

        if action_name == "check-in":
            _require_perm(request.user, org, "attendance.check_in")
            branch = _resolve_branch(request, org, allowed_branch_ids)
            rec = check_in_employee(
                employee=emp,
                branch=branch,
                actor=request.user,
                method=request.data.get("method", "self"),
            )
            return Response(AttendanceRecordSerializer(rec).data, status=status.HTTP_201_CREATED)

        if action_name == "check-out":
            _require_perm(request.user, org, "attendance.check_out")
            rec = check_out_employee(
                employee=emp,
                actor=request.user,
                break_minutes=int(request.data.get("break_minutes", 0) or 0),
            )
            return Response(AttendanceRecordSerializer(rec).data)

        raise ValidationError("Unsupported attendance action.")


class AttendanceCorrectionListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "attendance.view")
        qs = AttendanceCorrection.objects.filter(attendance__organization=org)
        return Response(AttendanceCorrectionSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "attendance.correct")
        att = AttendanceRecord.objects.filter(
            id=request.data.get("attendance"), organization=org
        ).first()
        if not att:
            raise ValidationError("Attendance record not found.")
        corr = AttendanceCorrection.objects.create(
            attendance=att,
            requested_by=request.user,
            proposed_check_in_at=request.data.get("proposed_check_in_at") or None,
            proposed_check_out_at=request.data.get("proposed_check_out_at") or None,
            proposed_status=request.data.get("proposed_status", ""),
            reason=request.data["reason"],
        )
        return Response(AttendanceCorrectionSerializer(corr).data, status=status.HTTP_201_CREATED)


class AttendanceCorrectionReviewView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, correction_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "attendance.approve")
        corr = AttendanceCorrection.objects.filter(
            id=correction_id, attendance__organization=org
        ).first()
        if not corr:
            raise PermissionDenied("Correction not found.")
        updated = review_attendance_correction(
            correction=corr, action=action_name, reviewer=request.user
        )
        return Response(AttendanceCorrectionSerializer(updated).data)


class ShiftListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "shifts.view")
        qs = Shift.objects.filter(organization=org).select_related(
            "branch", "department"
        ).prefetch_related("assignments__employee")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(ShiftSerializer(qs[:100], many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "shifts.manage")
        branch = _resolve_branch(request, org, allowed_branch_ids)
        ser = ShiftSerializer(data={**request.data, "branch": str(branch.id)})
        ser.is_valid(raise_exception=True)
        shift = ser.save(organization=org, branch=branch, created_by=request.user)
        return Response(ShiftSerializer(shift).data, status=status.HTTP_201_CREATED)


class ShiftActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, shift_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        shift = Shift.objects.filter(id=shift_id, organization=org).first()
        if not shift:
            raise PermissionDenied("Shift not found.")
        if action_name == "assign":
            _require_perm(request.user, org, "shifts.manage")
            emp = Employee.objects.filter(
                id=request.data.get("employee_id"), organization=org
            ).first()
            if not emp:
                raise ValidationError("Valid employee is required.")
            assign_employee_to_shift(shift=shift, employee=emp, actor=request.user)
            return Response(ShiftSerializer(shift).data)
        if action_name == "publish":
            _require_perm(request.user, org, "shifts.publish")
            return Response(ShiftSerializer(publish_shift(shift=shift, actor=request.user)).data)
        raise ValidationError("Unsupported shift action.")


class ShiftSwapListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "shifts.view")
        return Response(
            ShiftSwapRequestSerializer(
                ShiftSwapRequest.objects.filter(organization=org).select_related(
                    "requested_by", "target_employee"
                ),
                many=True,
            ).data
        )

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "shifts.view")
        assign = ShiftAssignment.objects.filter(
            id=request.data.get("shift_assignment"), shift__organization=org
        ).first()
        target = Employee.objects.filter(
            id=request.data.get("target_employee"), organization=org
        ).first()
        if not assign or not target:
            raise ValidationError("Valid shift assignment and target employee are required.")
        swap = ShiftSwapRequest.objects.create(
            organization=org,
            shift_assignment=assign,
            requested_by=assign.employee,
            target_employee=target,
            reason=request.data.get("reason", ""),
        )
        return Response(ShiftSwapRequestSerializer(swap).data, status=status.HTTP_201_CREATED)


class ShiftSwapReviewView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, swap_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "shifts.approve_swaps")
        swap = ShiftSwapRequest.objects.filter(id=swap_id, organization=org).first()
        if not swap:
            raise PermissionDenied("Swap request not found.")
        return Response(
            ShiftSwapRequestSerializer(
                review_shift_swap(swap=swap, action=action_name, reviewer=request.user)
            ).data
        )


class LeaveTypeListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "leave.view")
        return Response(LeaveTypeSerializer(LeaveType.objects.filter(organization=org), many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "leave.approve")
        ser = LeaveTypeSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        lt = ser.save(organization=org)
        return Response(LeaveTypeSerializer(lt).data, status=status.HTTP_201_CREATED)


class LeaveBalanceListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "leave.view")
        qs = LeaveBalance.objects.filter(organization=org).select_related("leave_type", "employee")
        return Response(LeaveBalanceSerializer(qs, many=True).data)


class LeaveRequestListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "leave.view")
        qs = LeaveRequest.objects.filter(organization=org).select_related("employee", "leave_type")
        return Response(LeaveRequestSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "leave.request")
        emp_id = request.data.get("employee")
        emp = (
            Employee.objects.filter(id=emp_id, organization=org).first()
            if emp_id
            else Employee.objects.filter(user=request.user, organization=org).first()
        )
        lt = LeaveType.objects.filter(id=request.data.get("leave_type"), organization=org).first()
        if not emp or not lt:
            raise ValidationError("Valid employee and leave type are required.")
        ser = LeaveRequestSerializer(data={**request.data, "employee": str(emp.id)})
        ser.is_valid(raise_exception=True)
        lr = ser.save(organization=org, employee=emp, leave_type=lt)
        return Response(LeaveRequestSerializer(lr).data, status=status.HTTP_201_CREATED)


class LeaveRequestActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, leave_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        perm = "leave.approve" if action_name in ("approve", "reject") else "leave.request"
        _require_perm(request.user, org, perm)
        lr = LeaveRequest.objects.filter(id=leave_id, organization=org).first()
        if not lr:
            raise PermissionDenied("Leave request not found.")
        updated = review_leave_request(
            leave_request=lr,
            action=action_name,
            reviewer=request.user,
            notes=request.data.get("notes", ""),
        )
        return Response(LeaveRequestSerializer(updated).data)


class PayrollStructureView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "payroll.view")
        return Response(
            SalaryStructureSerializer(SalaryStructure.objects.filter(organization=org), many=True).data
        )

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "payroll.manage_structures")
        ser = SalaryStructureSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        st = ser.save(organization=org)
        return Response(SalaryStructureSerializer(st).data, status=status.HTTP_201_CREATED)


class PayrollCompensationView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "payroll.view")
        return Response(
            EmployeeCompensationSerializer(
                EmployeeCompensation.objects.filter(organization=org).select_related("employee"),
                many=True,
            ).data
        )

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "payroll.manage_structures")
        emp = Employee.objects.filter(id=request.data.get("employee"), organization=org).first()
        if not emp:
            raise ValidationError("Valid employee is required.")
        EmployeeCompensation.objects.filter(employee=emp, is_active=True).update(
            is_active=False, effective_to=request.data.get("effective_from") or timezone.localdate()
        )
        ser = EmployeeCompensationSerializer(
            data={
                **request.data,
                "effective_from": request.data.get("effective_from") or timezone.localdate().isoformat(),
            }
        )
        ser.is_valid(raise_exception=True)
        comp = ser.save(organization=org)
        return Response(EmployeeCompensationSerializer(comp).data, status=status.HTTP_201_CREATED)


class PayrollRunListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "payroll.view")
        qs = PayrollRun.objects.filter(organization=org).prefetch_related("items__employee")
        return Response(PayrollRunSerializer(qs, many=True).data)

    def post(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "payroll.calculate")
        branch = _resolve_branch(request, org, allowed_branch_ids) if branch_id else None
        run = calculate_payroll_run(
            organization=org,
            period_start=date.fromisoformat(request.data["period_start"]),
            period_end=date.fromisoformat(request.data["period_end"]),
            user=request.user,
            branch=branch,
        )
        return Response(PayrollRunSerializer(run).data, status=status.HTTP_201_CREATED)


class PayrollRunActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, run_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        perm = "payroll.finalize" if action_name in ("finalize", "pay") else "payroll.approve"
        _require_perm(request.user, org, perm)
        run = PayrollRun.objects.filter(id=run_id, organization=org).first()
        if not run:
            raise PermissionDenied("Payroll run not found.")
        updated = transition_payroll_run(
            run=run,
            action=action_name,
            user=request.user,
            payment_reference=request.data.get("payment_reference", ""),
        )
        return Response(PayrollRunSerializer(updated).data)


class PayslipListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        if user_has_org_permission(request.user, str(org.id), "payroll.view"):
            qs = Payslip.objects.filter(organization=org)
        else:
            _require_perm(request.user, org, "payroll.view_payslips")
            qs = Payslip.objects.filter(organization=org, employee__user=request.user)
        return Response(PayslipSerializer(qs, many=True).data)


class PerformanceReviewListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "performance.view")
        return Response(
            PerformanceReviewSerializer(
                PerformanceReview.objects.filter(organization=org).select_related("employee"),
                many=True,
            ).data
        )

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "performance.manage")
        ser = PerformanceReviewSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        rev = ser.save(organization=org, reviewer=request.user)
        return Response(PerformanceReviewSerializer(rev).data, status=status.HTTP_201_CREATED)


class PerformanceReviewActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, review_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        rev = PerformanceReview.objects.filter(id=review_id, organization=org).first()
        if not rev:
            raise PermissionDenied("Performance review not found.")
        if action_name == "self-assess":
            rev.self_assessment = request.data.get("self_assessment", "")
            rev.status = PerformanceReview.Status.SELF_SUBMITTED
        elif action_name == "complete":
            _require_perm(request.user, org, "performance.manage")
            rev.manager_feedback = request.data.get("manager_feedback", "")
            rev.overall_rating = request.data.get("overall_rating") or rev.overall_rating
            rev.status = PerformanceReview.Status.COMPLETED
            rev.completed_at = timezone.now()
        else:
            raise ValidationError("Unsupported performance action.")
        rev.save()
        return Response(PerformanceReviewSerializer(rev).data)


class WorkforceActivityView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "employee_activity.view")
        qs = OrganizationActivity.objects.filter(organization=org).exclude(
            event_type__icontains="payroll"
        )[:100]
        return Response(OrganizationActivitySerializer(qs, many=True).data)
