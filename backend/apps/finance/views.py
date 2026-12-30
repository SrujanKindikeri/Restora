import csv
import uuid
from datetime import date
from decimal import Decimal
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.access_control.services import user_has_org_permission
from apps.inventory.models import GoodsReceivedNote, PurchaseOrder, Supplier
from apps.organizations.models import Branch
from apps.pos.models import Order, Payment, Refund
from apps.workspace.views import _resolve_workspace_scope
from .models import (
    CashSession,
    ChartOfAccount,
    CustomerReceivable,
    Expense,
    ExpenseCategory,
    FinancialAuditLog,
    FinancialPeriod,
    JournalEntry,
    PaymentReconciliation,
    SupplierInvoice,
)
from .reporting_services import (
    build_branch_financial_summary,
    build_profit_and_loss,
    build_sales_report,
    build_tax_report,
)
from .serializers import (
    CashSessionSerializer,
    ChartOfAccountSerializer,
    CustomerReceivableSerializer,
    ExpenseCategorySerializer,
    ExpenseSerializer,
    FinanceRefundSerializer,
    FinancialAuditLogSerializer,
    FinancialPeriodSerializer,
    JournalEntrySerializer,
    PaymentReconciliationSerializer,
    SupplierInvoiceSerializer,
)
from .services import (
    close_cash_session,
    create_and_post_journal_entry,
    ensure_default_chart_of_accounts,
    open_cash_session,
    q2,
    reconcile_payment,
    record_cash_movement,
    record_financial_audit,
    record_receivable_payment,
    record_supplier_invoice_payment,
    reverse_journal_entry,
    transition_expense,
)


def _require_perm(user, org, perm_code: str):
    if not (
        user_has_org_permission(user, str(org.id), perm_code)
        or user_has_org_permission(user, str(org.id), "organization.settings.manage")
    ):
        raise PermissionDenied(f"Missing required finance permission: {perm_code}")


def _resolve_branch(request, org, allowed_branch_ids) -> Branch:
    bid = request.query_params.get("branch") or request.data.get("branch")
    qs = Branch.objects.filter(organization=org)
    if allowed_branch_ids is not None:
        qs = qs.filter(id__in=allowed_branch_ids)
    branch = qs.filter(id=bid).first() if bid else qs.first()
    if not branch:
        raise ValidationError("A valid authorized branch is required.")
    return branch


def _parse_dates(request):
    s = request.query_params.get("start_date")
    e = request.query_params.get("end_date")
    return (date.fromisoformat(s) if s else None), (date.fromisoformat(e) if e else None)


class FinanceDashboardView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.view")
        start_d, end_d = _parse_dates(request)
        pnl = build_profit_and_loss(
            org=org, branch_id=branch_id, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
        )
        unmatched_recs = PaymentReconciliation.objects.filter(
            organization=org, status=PaymentReconciliation.Status.UNMATCHED
        ).count()
        open_cash = CashSession.objects.filter(organization=org, status=CashSession.Status.OPEN).count()
        return Response(
            {
                **pnl,
                "unmatched_reconciliations": unmatched_recs,
                "open_cash_sessions": open_cash,
            }
        )


class SalesReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.view_sales")
        start_d, end_d = _parse_dates(request)
        return Response(
            build_sales_report(
                org=org, branch_id=branch_id, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
            )
        )


class TaxReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.view_tax")
        start_d, end_d = _parse_dates(request)
        return Response(
            build_tax_report(
                org=org, branch_id=branch_id, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
            )
        )


class ProfitAndLossView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.view_pnl")
        start_d, end_d = _parse_dates(request)
        return Response(
            build_profit_and_loss(
                org=org, branch_id=branch_id, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
            )
        )


class BranchFinancialSummaryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.view")
        start_d, end_d = _parse_dates(request)
        return Response(
            build_branch_financial_summary(
                org=org, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
            )
        )


class ChartOfAccountListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.view")
        ensure_default_chart_of_accounts(org)
        return Response(
            ChartOfAccountSerializer(ChartOfAccount.objects.filter(organization=org), many=True).data
        )

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.manage_journal")
        ser = ChartOfAccountSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        acc = ser.save(organization=org)
        return Response(ChartOfAccountSerializer(acc).data, status=status.HTTP_201_CREATED)


class FinancialPeriodListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.view")
        return Response(
            FinancialPeriodSerializer(FinancialPeriod.objects.filter(organization=org), many=True).data
        )

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.close_periods")
        ser = FinancialPeriodSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        p = ser.save(organization=org)
        return Response(FinancialPeriodSerializer(p).data, status=status.HTTP_201_CREATED)


class FinancialPeriodActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, period_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.close_periods")
        period = FinancialPeriod.objects.filter(id=period_id, organization=org).first()
        if not period:
            raise PermissionDenied("Period not found.")
        if action_name == "close":
            period.status = FinancialPeriod.Status.CLOSED
            period.closed_by = request.user
            period.closed_at = timezone.now()
        elif action_name == "reopen":
            period.status = FinancialPeriod.Status.OPEN
            period.reopened_by = request.user
            period.reopened_at = timezone.now()
        else:
            raise ValidationError("Unsupported period action.")
        period.save()
        record_financial_audit(
            org=org,
            actor=request.user,
            action=f"period_{action_name}",
            resource_type="financial_period",
            resource_id=str(period.id),
            reason=request.data.get("reason", ""),
        )
        return Response(FinancialPeriodSerializer(period).data)


class JournalEntryListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.view")
        qs = JournalEntry.objects.filter(organization=org).prefetch_related("lines__account")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        return Response(JournalEntrySerializer(qs[:100], many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.manage_journal")
        branch = _resolve_branch(request, org, allowed_branch_ids) if request.data.get("branch") else None
        je, _ = create_and_post_journal_entry(
            organization=org,
            branch=branch,
            entry_date=date.fromisoformat(request.data.get("entry_date") or timezone.localdate().isoformat()),
            description=request.data["description"],
            lines_data=request.data.get("lines", []),
            user=request.user,
            idempotency_key=request.data.get("idempotency_key") or None,
            post_immediately=bool(request.data.get("post_immediately", True)),
        )
        return Response(JournalEntrySerializer(je).data, status=status.HTTP_201_CREATED)


class JournalEntryActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, entry_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.manage_journal")
        je = JournalEntry.objects.filter(id=entry_id, organization=org).first()
        if not je:
            raise PermissionDenied("Journal entry not found.")
        if action_name == "reverse":
            rev = reverse_journal_entry(
                entry=je, user=request.user, reason=request.data.get("reason", "Manual reversal")
            )
            return Response(JournalEntrySerializer(rev).data, status=status.HTTP_201_CREATED)
        raise ValidationError("Unsupported journal action.")


class ExpenseCategoryListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.view")
        return Response(
            ExpenseCategorySerializer(ExpenseCategory.objects.filter(organization=org), many=True).data
        )

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.create_expense")
        ser = ExpenseCategorySerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        cat = ser.save(organization=org)
        return Response(ExpenseCategorySerializer(cat).data, status=status.HTTP_201_CREATED)


class ExpenseListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.view")
        qs = Expense.objects.filter(organization=org).select_related("category", "branch")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(ExpenseSerializer(qs[:150], many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.create_expense")
        branch = _resolve_branch(request, org, allowed_branch_ids)
        cat = ExpenseCategory.objects.filter(id=request.data.get("category"), organization=org).first()
        if not cat:
            raise ValidationError("Valid expense category is required.")
        amt = q2(Decimal(str(request.data["amount"])))
        tax = q2(Decimal(str(request.data.get("tax_amount", "0.00") or "0.00")))
        exp = Expense.objects.create(
            organization=org,
            branch=branch,
            category=cat,
            expense_number=f"EXP-{timezone.now().strftime('%y%m%d')}-{uuid.uuid4().hex[:5].upper()}",
            expense_date=request.data.get("expense_date") or timezone.localdate(),
            amount=amt,
            tax_amount=tax,
            total_amount=q2(amt + tax),
            payment_method=request.data.get("payment_method", "bank_transfer"),
            payee_name=request.data.get("payee_name", ""),
            notes=request.data.get("notes", ""),
            created_by=request.user,
        )
        return Response(ExpenseSerializer(exp).data, status=status.HTTP_201_CREATED)


class ExpenseActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, expense_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        perm = "finance.approve_expense" if action_name in ("approve", "reject", "pay") else "finance.create_expense"
        _require_perm(request.user, org, perm)
        exp = Expense.objects.filter(id=expense_id, organization=org).first()
        if not exp:
            raise PermissionDenied("Expense not found.")
        return Response(ExpenseSerializer(transition_expense(expense=exp, action=action_name, user=request.user)).data)


class CashSessionListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.manage_cash")
        qs = CashSession.objects.filter(organization=org).select_related("branch").prefetch_related("movements")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(CashSessionSerializer(qs[:50], many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.manage_cash")
        branch = _resolve_branch(request, org, allowed_branch_ids)
        sess = open_cash_session(
            organization=org,
            branch=branch,
            opening_balance=Decimal(str(request.data.get("opening_balance", "0.00"))),
            user=request.user,
        )
        return Response(CashSessionSerializer(sess).data, status=status.HTTP_201_CREATED)


class CashSessionActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, session_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.manage_cash")
        sess = CashSession.objects.filter(id=session_id, organization=org).first()
        if not sess:
            raise PermissionDenied("Cash session not found.")
        if action_name == "movement":
            record_cash_movement(
                session=sess,
                movement_type=request.data["movement_type"],
                direction=request.data["direction"],
                amount=Decimal(str(request.data["amount"])),
                user=request.user,
                reference=request.data.get("reference", ""),
                notes=request.data.get("notes", ""),
            )
            sess.refresh_from_db()
            return Response(CashSessionSerializer(sess).data)
        if action_name == "close":
            closed = close_cash_session(
                session=sess,
                actual_counted_balance=Decimal(str(request.data["actual_counted_balance"])),
                user=request.user,
                variance_notes=request.data.get("variance_notes", ""),
            )
            return Response(CashSessionSerializer(closed).data)
        raise ValidationError("Unsupported cash session action.")


class PaymentReconciliationListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.reconcile_payments")
        qs = PaymentReconciliation.objects.filter(organization=org).select_related("payment__order")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(PaymentReconciliationSerializer(qs[:150], many=True).data)


class PaymentReconciliationActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, rec_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.reconcile_payments")
        rec = PaymentReconciliation.objects.filter(id=rec_id, organization=org).first()
        if not rec:
            raise PermissionDenied("Reconciliation record not found.")
        updated = reconcile_payment(
            reconciliation=rec,
            settled_amount=Decimal(str(request.data["settled_amount"])),
            gateway_fee=Decimal(str(request.data.get("gateway_fee", "0.00") or "0.00")),
            status=request.data.get("status", PaymentReconciliation.Status.MATCHED),
            user=request.user,
            external_ref=request.data.get("external_settlement_ref", ""),
            notes=request.data.get("evidence_notes", ""),
        )
        return Response(PaymentReconciliationSerializer(updated).data)


class FinanceRefundListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.view")
        qs = Refund.objects.filter(organization=org).select_related("order__branch")
        if branch_id:
            qs = qs.filter(order__branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(order__branch_id__in=allowed_branch_ids)
        return Response(FinanceRefundSerializer(qs[:100], many=True).data)


class SupplierInvoiceListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.manage_payables")
        qs = SupplierInvoice.objects.filter(organization=org).select_related("supplier", "branch").prefetch_related("payments")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(SupplierInvoiceSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.manage_payables")
        branch = _resolve_branch(request, org, allowed_branch_ids)
        sup = Supplier.objects.filter(id=request.data.get("supplier"), organization=org).first()
        if not sup:
            raise ValidationError("Valid supplier is required.")
        sub = q2(Decimal(str(request.data["subtotal_amount"])))
        tax = q2(Decimal(str(request.data.get("tax_amount", "0.00") or "0.00")))
        inv = SupplierInvoice.objects.create(
            organization=org,
            branch=branch,
            supplier=sup,
            purchase_order_id=request.data.get("purchase_order") or None,
            grn_id=request.data.get("grn") or None,
            invoice_number=request.data["invoice_number"],
            invoice_date=request.data.get("invoice_date") or timezone.localdate(),
            due_date=request.data.get("due_date") or timezone.localdate(),
            subtotal_amount=sub,
            tax_amount=tax,
            total_amount=q2(sub + tax),
            status=SupplierInvoice.Status.APPROVED,
            created_by=request.user,
            approved_by=request.user,
        )
        return Response(SupplierInvoiceSerializer(inv).data, status=status.HTTP_201_CREATED)


class SupplierInvoicePayView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, invoice_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.manage_payables")
        inv = SupplierInvoice.objects.filter(id=invoice_id, organization=org).first()
        if not inv:
            raise PermissionDenied("Supplier invoice not found.")
        record_supplier_invoice_payment(
            invoice=inv,
            amount=Decimal(str(request.data["amount"])),
            payment_method=request.data.get("payment_method", "bank_transfer"),
            payment_reference=request.data.get("payment_reference", ""),
            payment_date=date.fromisoformat(request.data.get("payment_date") or timezone.localdate().isoformat()),
            user=request.user,
        )
        inv.refresh_from_db()
        return Response(SupplierInvoiceSerializer(inv).data)


class ReceivableListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.manage_receivables")
        qs = CustomerReceivable.objects.filter(organization=org).select_related("customer", "branch").prefetch_related("payments")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(CustomerReceivableSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.manage_receivables")
        branch = _resolve_branch(request, org, allowed_branch_ids)
        rec = CustomerReceivable.objects.create(
            organization=org,
            branch=branch,
            customer_id=request.data.get("customer") or None,
            order_id=request.data.get("order") or None,
            invoice_number=f"AR-{timezone.now().strftime('%y%m%d')}-{uuid.uuid4().hex[:5].upper()}",
            due_date=request.data.get("due_date") or timezone.localdate(),
            total_amount=q2(Decimal(str(request.data["total_amount"]))),
            authorized_by=request.user,
            notes=request.data.get("notes", ""),
        )
        return Response(CustomerReceivableSerializer(rec).data, status=status.HTTP_201_CREATED)


class ReceivablePayView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, rec_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.manage_receivables")
        rec = CustomerReceivable.objects.filter(id=rec_id, organization=org).first()
        if not rec:
            raise PermissionDenied("Receivable not found.")
        record_receivable_payment(
            receivable=rec,
            amount=Decimal(str(request.data["amount"])),
            payment_method=request.data.get("payment_method", "bank_transfer"),
            payment_reference=request.data.get("payment_reference", ""),
            payment_date=date.fromisoformat(request.data.get("payment_date") or timezone.localdate().isoformat()),
            user=request.user,
        )
        rec.refresh_from_db()
        return Response(CustomerReceivableSerializer(rec).data)


class FinancialAuditListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.view_audit")
        qs = FinancialAuditLog.objects.filter(organization=org).select_related("actor")[:150]
        return Response(FinancialAuditLogSerializer(qs, many=True).data)


class FinanceExportCsvView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, report_type):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "finance.export")
        start_d, end_d = _parse_dates(request)

        resp = HttpResponse(content_type="text/csv")
        resp["Content-Disposition"] = f'attachment; filename="restora-{report_type}.csv"'
        writer = csv.writer(resp)

        if report_type == "pnl":
            data = build_profit_and_loss(
                org=org, branch_id=branch_id, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
            )
            writer.writerow(["Metric", "Amount"])
            for k in ["gross_sales", "discounts", "refunds", "net_sales", "cogs", "gross_profit", "operating_expenses", "payroll_expenses", "net_profit"]:
                writer.writerow([k, data[k]])
        elif report_type == "tax":
            data = build_tax_report(
                org=org, branch_id=branch_id, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
            )
            writer.writerow(["Component", "Rate %", "Taxable Amount", "Tax Amount"])
            for c in data["components"]:
                writer.writerow([c["component_name"], c["rate_percent"], c["taxable_amount"], c["tax_amount"]])
        else:
            data = build_sales_report(
                org=org, branch_id=branch_id, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
            )
            writer.writerow(["Metric", "Value"])
            for k in ["gross_sales", "discounts", "taxes_collected", "refunds", "net_sales", "collected_payments", "order_count", "cancelled_orders"]:
                writer.writerow([k, data[k]])

        record_financial_audit(
            org=org,
            actor=request.user,
            action="finance_export_csv",
            resource_type="report",
            resource_id=report_type,
        )
        return resp
