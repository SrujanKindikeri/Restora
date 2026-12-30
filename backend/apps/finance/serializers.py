from rest_framework import serializers
from apps.pos.models import Refund
from .models import (
    CashMovement,
    CashSession,
    ChartOfAccount,
    CustomerReceivable,
    Expense,
    ExpenseCategory,
    FinancialAuditLog,
    FinancialPeriod,
    JournalEntry,
    JournalEntryLine,
    PaymentReconciliation,
    ReceivablePayment,
    SupplierInvoice,
    SupplierInvoicePayment,
)


class ChartOfAccountSerializer(serializers.ModelSerializer):
    class Meta:
        model = ChartOfAccount
        fields = "__all__"
        read_only_fields = ["id", "organization", "created_at"]


class FinancialPeriodSerializer(serializers.ModelSerializer):
    class Meta:
        model = FinancialPeriod
        fields = "__all__"
        read_only_fields = ["id", "organization", "closed_by", "closed_at", "reopened_by", "reopened_at", "created_at"]


class JournalEntryLineSerializer(serializers.ModelSerializer):
    account_code = serializers.CharField(source="account.code", read_only=True)
    account_name = serializers.CharField(source="account.name", read_only=True)

    class Meta:
        model = JournalEntryLine
        fields = "__all__"


class JournalEntrySerializer(serializers.ModelSerializer):
    lines = JournalEntryLineSerializer(many=True, read_only=True)

    class Meta:
        model = JournalEntry
        fields = "__all__"


class ExpenseCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = ExpenseCategory
        fields = "__all__"
        read_only_fields = ["id", "organization"]


class ExpenseSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)

    class Meta:
        model = Expense
        fields = "__all__"
        read_only_fields = ["id", "organization", "expense_number", "created_by", "approved_by", "paid_at", "created_at"]


class CashMovementSerializer(serializers.ModelSerializer):
    class Meta:
        model = CashMovement
        fields = "__all__"


class CashSessionSerializer(serializers.ModelSerializer):
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    movements = CashMovementSerializer(many=True, read_only=True)

    class Meta:
        model = CashSession
        fields = "__all__"


class PaymentReconciliationSerializer(serializers.ModelSerializer):
    transaction_id = serializers.CharField(source="payment.transaction_id", read_only=True)
    method = serializers.CharField(source="payment.method", read_only=True)
    order_number = serializers.CharField(source="payment.order.order_number", read_only=True)

    class Meta:
        model = PaymentReconciliation
        fields = "__all__"


class FinanceRefundSerializer(serializers.ModelSerializer):
    order_number = serializers.CharField(source="order.order_number", read_only=True)
    branch_name = serializers.CharField(source="order.branch.name", read_only=True)

    class Meta:
        model = Refund
        fields = ["id", "refund_number", "order_number", "branch_name", "amount", "reason", "status", "created_at"]


class SupplierInvoicePaymentSerializer(serializers.ModelSerializer):
    class Meta:
        model = SupplierInvoicePayment
        fields = "__all__"


class SupplierInvoiceSerializer(serializers.ModelSerializer):
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    outstanding_balance = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    payments = SupplierInvoicePaymentSerializer(many=True, read_only=True)

    class Meta:
        model = SupplierInvoice
        fields = "__all__"


class ReceivablePaymentSerializer(serializers.ModelSerializer):
    class Meta:
        model = ReceivablePayment
        fields = "__all__"


class CustomerReceivableSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source="customer.full_name", read_only=True, default="Customer")
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    outstanding_balance = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    payments = ReceivablePaymentSerializer(many=True, read_only=True)

    class Meta:
        model = CustomerReceivable
        fields = "__all__"


class FinancialAuditLogSerializer(serializers.ModelSerializer):
    actor_email = serializers.EmailField(source="actor.email", read_only=True, default="system")

    class Meta:
        model = FinancialAuditLog
        fields = "__all__"
