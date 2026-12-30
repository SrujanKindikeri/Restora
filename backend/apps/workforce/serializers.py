from rest_framework import serializers
from .models import (
    AttendanceCorrection,
    AttendanceRecord,
    Department,
    Employee,
    EmployeeAvailability,
    EmployeeBranchAssignment,
    EmployeeCompensation,
    EmployeeEmploymentHistory,
    JobPosition,
    LeaveBalance,
    LeaveRequest,
    LeaveType,
    PayrollItem,
    PayrollRun,
    Payslip,
    PerformanceReview,
    SalaryStructure,
    Shift,
    ShiftAssignment,
    ShiftSwapRequest,
    ShiftTemplate,
)


class DepartmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Department
        fields = "__all__"
        read_only_fields = ["id", "organization", "created_at"]


class JobPositionSerializer(serializers.ModelSerializer):
    department_name = serializers.CharField(source="department.name", read_only=True, default="")

    class Meta:
        model = JobPosition
        fields = "__all__"
        read_only_fields = ["id", "organization", "created_at"]


class EmployeeSerializer(serializers.ModelSerializer):
    department_name = serializers.CharField(source="department.name", read_only=True, default="")
    position_title = serializers.CharField(source="position.title", read_only=True, default="")
    primary_branch_name = serializers.CharField(
        source="primary_branch.name", read_only=True, default=""
    )
    linked_user_email = serializers.EmailField(source="user.email", read_only=True, default="")

    class Meta:
        model = Employee
        fields = [
            "id",
            "organization",
            "restaurant",
            "primary_branch",
            "primary_branch_name",
            "user",
            "linked_user_email",
            "employee_code",
            "full_name",
            "phone",
            "email",
            "date_of_birth",
            "address",
            "emergency_contact",
            "department",
            "department_name",
            "position",
            "position_title",
            "reporting_manager",
            "employment_type",
            "status",
            "joining_date",
            "probation_end_date",
            "termination_date",
            "contract_reference",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "organization", "created_at", "updated_at"]


class EmployeeBranchAssignmentSerializer(serializers.ModelSerializer):
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    employee_name = serializers.CharField(source="employee.full_name", read_only=True)

    class Meta:
        model = EmployeeBranchAssignment
        fields = "__all__"
        read_only_fields = ["id", "organization", "assigned_by", "created_at"]


class EmployeeHistorySerializer(serializers.ModelSerializer):
    class Meta:
        model = EmployeeEmploymentHistory
        fields = "__all__"


class ShiftTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = ShiftTemplate
        fields = "__all__"
        read_only_fields = ["id", "organization"]


class ShiftAssignmentSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source="employee.full_name", read_only=True)

    class Meta:
        model = ShiftAssignment
        fields = "__all__"


class ShiftSerializer(serializers.ModelSerializer):
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    department_name = serializers.CharField(source="department.name", read_only=True, default="")
    assignments = ShiftAssignmentSerializer(many=True, read_only=True)

    class Meta:
        model = Shift
        fields = "__all__"
        read_only_fields = ["id", "organization", "created_by", "created_at"]


class ShiftSwapRequestSerializer(serializers.ModelSerializer):
    requested_by_name = serializers.CharField(source="requested_by.full_name", read_only=True)
    target_employee_name = serializers.CharField(source="target_employee.full_name", read_only=True)

    class Meta:
        model = ShiftSwapRequest
        fields = "__all__"


class AttendanceRecordSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source="employee.full_name", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)

    class Meta:
        model = AttendanceRecord
        fields = "__all__"


class AttendanceCorrectionSerializer(serializers.ModelSerializer):
    class Meta:
        model = AttendanceCorrection
        fields = "__all__"


class LeaveTypeSerializer(serializers.ModelSerializer):
    class Meta:
        model = LeaveType
        fields = "__all__"
        read_only_fields = ["id", "organization"]


class LeaveBalanceSerializer(serializers.ModelSerializer):
    leave_type_name = serializers.CharField(source="leave_type.name", read_only=True)

    class Meta:
        model = LeaveBalance
        fields = "__all__"


class LeaveRequestSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source="employee.full_name", read_only=True)
    leave_type_name = serializers.CharField(source="leave_type.name", read_only=True)

    class Meta:
        model = LeaveRequest
        fields = "__all__"
        read_only_fields = ["id", "organization", "reviewed_by", "reviewed_at", "created_at"]


class SalaryStructureSerializer(serializers.ModelSerializer):
    class Meta:
        model = SalaryStructure
        fields = "__all__"
        read_only_fields = ["id", "organization", "created_at"]


class EmployeeCompensationSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source="employee.full_name", read_only=True)

    class Meta:
        model = EmployeeCompensation
        fields = "__all__"
        read_only_fields = ["id", "organization", "created_at"]


class PayrollItemSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source="employee.full_name", read_only=True)
    employee_code = serializers.CharField(source="employee.employee_code", read_only=True)

    class Meta:
        model = PayrollItem
        fields = "__all__"


class PayrollRunSerializer(serializers.ModelSerializer):
    items = PayrollItemSerializer(many=True, read_only=True)

    class Meta:
        model = PayrollRun
        fields = "__all__"


class PayslipSerializer(serializers.ModelSerializer):
    class Meta:
        model = Payslip
        fields = "__all__"


class PerformanceReviewSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source="employee.full_name", read_only=True)

    class Meta:
        model = PerformanceReview
        fields = "__all__"
        read_only_fields = ["id", "organization", "reviewer", "completed_at", "created_at"]
