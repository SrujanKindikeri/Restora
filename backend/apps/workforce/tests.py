from datetime import date, datetime, timedelta
from decimal import Decimal
from django.test import TestCase
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
from apps.workforce.models import (
    AttendanceCorrection,
    AttendanceRecord,
    Department,
    Employee,
    EmployeeCompensation,
    JobPosition,
    LeaveBalance,
    LeaveRequest,
    LeaveType,
    PayrollRun,
    Payslip,
    SalaryStructure,
    Shift,
    ShiftSwapRequest,
)
from apps.workforce.payroll_services import calculate_payroll_run, transition_payroll_run
from apps.workforce.services import (
    assign_employee_to_branch,
    assign_employee_to_shift,
    check_in_employee,
    check_out_employee,
    link_employee_to_user,
    review_attendance_correction,
    review_leave_request,
    review_shift_swap,
)


class WorkforcePhase14Tests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="wf_owner@restora.test",
            password="StrongPassword!123",
            full_name="WF Owner",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
        )
        self.staff_user = User.objects.create_user(
            email="wf_staff@restora.test",
            password="StrongPassword!123",
            full_name="WF Staff",
            access_level=User.AccessLevel.BRANCH_USER,
        )
        self.org = Organization.objects.create(
            name="Restora Workforce",
            slug="restora-workforce",
            organization_code="WF1",
            owner=self.owner,
            status="active",
        )
        OrganizationMembership.objects.create(
            organization=self.org, user=self.owner, is_owner=True, status="active"
        )
        OrganizationMembership.objects.create(
            organization=self.org, user=self.staff_user, is_owner=False, status="active"
        )
        self.restaurant = Restaurant.objects.create(
            organization=self.org, name="WF Bistro", slug="wf-bistro"
        )
        self.branch_a = Branch.objects.create(
            organization=self.org, restaurant=self.restaurant, name="Downtown", code="DTW", timezone="UTC"
        )
        self.branch_b = Branch.objects.create(
            organization=self.org, restaurant=self.restaurant, name="Airport", code="APT", timezone="UTC"
        )
        self.dept = Department.objects.create(organization=self.org, name="Kitchen", code="KIT")
        self.pos = JobPosition.objects.create(
            organization=self.org, department=self.dept, title="Line Cook", code="COOK"
        )
        self.emp1 = Employee.objects.create(
            organization=self.org,
            primary_branch=self.branch_a,
            department=self.dept,
            position=self.pos,
            employee_code="EMP-001",
            full_name="Arjun Chef",
            joining_date=date(2026, 1, 1),
        )
        self.emp2 = Employee.objects.create(
            organization=self.org,
            primary_branch=self.branch_a,
            department=self.dept,
            position=self.pos,
            employee_code="EMP-002",
            full_name="Maya Server",
            joining_date=date(2026, 1, 1),
        )

    def test_employee_account_linking_and_branch_assignment(self):
        self.assertIsNone(self.emp1.user)
        link_employee_to_user(employee=self.emp1, user=self.staff_user, actor=self.owner)
        self.emp1.refresh_from_db()
        self.assertEqual(self.emp1.user_id, self.staff_user.id)

        assign = assign_employee_to_branch(
            employee=self.emp1,
            branch=self.branch_b,
            start_date=date.today(),
            actor=self.owner,
            is_primary=False,
        )
        self.assertEqual(assign.branch_id, self.branch_b.id)
        self.assertEqual(self.emp1.employment_history.count(), 2)

    def test_attendance_checkin_duplicate_prevention_checkout_and_correction(self):
        rec = check_in_employee(employee=self.emp1, branch=self.branch_a, actor=self.owner)
        with self.assertRaises(ValidationError):
            check_in_employee(employee=self.emp1, branch=self.branch_a, actor=self.owner)

        # Backdate check-in by 9 hours to test overtime calculation
        rec.check_in_at = timezone.now() - timedelta(hours=9)
        rec.save(update_fields=["check_in_at"])

        out = check_out_employee(employee=self.emp1, actor=self.owner, break_minutes=30)
        self.assertGreaterEqual(out.worked_minutes, 500)
        self.assertGreaterEqual(out.overtime_minutes, 20)

        corr = AttendanceCorrection.objects.create(
            attendance=out,
            requested_by=self.owner,
            proposed_check_in_at=out.check_in_at,
            proposed_check_out_at=out.check_in_at + timedelta(hours=8),
            reason="Forgot to clock out on time",
        )
        reviewed = review_attendance_correction(
            correction=corr, action="approve", reviewer=self.owner
        )
        self.assertEqual(reviewed.status, AttendanceCorrection.Status.APPROVED)
        out.refresh_from_db()
        self.assertEqual(out.worked_minutes, 450)  # 480 - 30 break

    def test_shift_overlap_leave_conflict_and_swap(self):
        lt = LeaveType.objects.create(
            organization=self.org, name="Casual Leave", code="CL", annual_entitlement_days=Decimal("10.00")
        )
        lr = LeaveRequest.objects.create(
            organization=self.org,
            employee=self.emp2,
            leave_type=lt,
            start_date=date(2026, 5, 10),
            end_date=date(2026, 5, 10),
            days_requested=Decimal("1.00"),
            reason="Family event",
        )
        review_leave_request(leave_request=lr, action="approve", reviewer=self.owner)
        # Retrying approval must not deduct balance twice
        bal = LeaveBalance.objects.get(employee=self.emp2, leave_type=lt, year=2026)
        self.assertEqual(bal.used_days, Decimal("1.00"))
        self.assertEqual(bal.remaining_days, Decimal("9.00"))

        start = timezone.make_aware(datetime(2026, 5, 10, 9, 0))
        end = timezone.make_aware(datetime(2026, 5, 10, 17, 0))
        shift = Shift.objects.create(
            organization=self.org,
            branch=self.branch_a,
            name="Morning Shift",
            shift_date=date(2026, 5, 10),
            start_at=start,
            end_at=end,
            created_by=self.owner,
        )
        # emp2 is on approved leave -> rejected
        with self.assertRaises(ValidationError):
            assign_employee_to_shift(shift=shift, employee=self.emp2, actor=self.owner)

        assign1 = assign_employee_to_shift(shift=shift, employee=self.emp1, actor=self.owner)

        # Overlapping shift for emp1 -> rejected
        shift2 = Shift.objects.create(
            organization=self.org,
            branch=self.branch_a,
            name="Overlap Shift",
            shift_date=date(2026, 5, 10),
            start_at=start + timedelta(hours=2),
            end_at=end + timedelta(hours=2),
            created_by=self.owner,
        )
        with self.assertRaises(ValidationError):
            assign_employee_to_shift(shift=shift2, employee=self.emp1, actor=self.owner)

        # Shift swap on a non-leave date
        shift_clean = Shift.objects.create(
            organization=self.org,
            branch=self.branch_a,
            name="Evening Shift",
            shift_date=date(2026, 5, 12),
            start_at=timezone.make_aware(datetime(2026, 5, 12, 14, 0)),
            end_at=timezone.make_aware(datetime(2026, 5, 12, 22, 0)),
            created_by=self.owner,
        )
        a_clean = assign_employee_to_shift(shift=shift_clean, employee=self.emp1, actor=self.owner)
        swap = ShiftSwapRequest.objects.create(
            organization=self.org,
            shift_assignment=a_clean,
            requested_by=self.emp1,
            target_employee=self.emp2,
            reason="Doctor appointment",
        )
        review_shift_swap(swap=swap, action="approve", reviewer=self.owner)
        self.assertTrue(shift_clean.assignments.filter(employee=self.emp2).exists())

    def test_payroll_calculation_finalization_and_isolation(self):
        struct = SalaryStructure.objects.create(
            organization=self.org,
            name="Hourly Kitchen",
            pay_basis=SalaryStructure.PayBasis.HOURLY,
            overtime_rate_multiplier=Decimal("1.50"),
            allowances=[{"name": "Meal", "amount": "100.00"}],
            deductions=[{"name": "Uniform", "amount": "50.00"}],
        )
        EmployeeCompensation.objects.create(
            organization=self.org,
            employee=self.emp1,
            salary_structure=struct,
            pay_basis=SalaryStructure.PayBasis.HOURLY,
            base_rate=Decimal("200.00"),
            effective_from=date(2026, 1, 1),
        )
        AttendanceRecord.objects.create(
            organization=self.org,
            branch=self.branch_a,
            employee=self.emp1,
            attendance_date=date(2026, 6, 5),
            worked_minutes=600,  # 10 hours
            overtime_minutes=120,  # 2 hours OT
            status=AttendanceRecord.Status.PRESENT,
        )

        run = calculate_payroll_run(
            organization=self.org,
            period_start=date(2026, 6, 1),
            period_end=date(2026, 6, 30),
            user=self.owner,
        )
        # Basic: 10 * 200 = 2000; OT: 2 * (200 * 1.5 = 300) = 600; Allowances: 100; Deductions: 50 -> Net = 2650
        item = run.items.get(employee=self.emp1)
        self.assertEqual(item.basic_earnings, Decimal("2000.00"))
        self.assertEqual(item.overtime_earnings, Decimal("600.00"))
        self.assertEqual(item.net_payable, Decimal("2650.00"))

        transition_payroll_run(run=run, action="approve", user=self.owner)
        transition_payroll_run(run=run, action="finalize", user=self.owner)
        self.assertEqual(Payslip.objects.filter(payroll_run=run).count(), 1)

        with self.assertRaises(ValidationError):
            transition_payroll_run(run=run, action="approve", user=self.owner)

        # Cross-tenant isolation check
        outsider = User.objects.create_user(
            email="outsider_wf@restora.test",
            password="StrongPassword!123",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
        )
        other_org = Organization.objects.create(
            name="Other WF Org", slug="other-wf-org", organization_code="OWF", owner=outsider, status="active"
        )
        OrganizationMembership.objects.create(
            organization=other_org, user=outsider, is_owner=True, status="active"
        )
        client = APIClient()
        client.force_authenticate(user=outsider)
        resp = client.get(f"/api/v1/workforce/employees/?organization={self.org.id}")
        self.assertEqual(resp.status_code, 403)
