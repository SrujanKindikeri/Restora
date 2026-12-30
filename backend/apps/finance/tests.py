from datetime import date, timedelta
from decimal import Decimal
from django.test import TestCase
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.finance.models import (
    CashMovement,
    CashSession,
    CustomerReceivable,
    Expense,
    ExpenseCategory,
    FinancialAuditLog,
    FinancialPeriod,
    JournalEntry,
    PaymentReconciliation,
    SupplierInvoice,
)
from apps.finance.reporting_services import (
    build_branch_financial_summary,
    build_profit_and_loss,
    build_sales_report,
    build_tax_report,
)
from apps.finance.services import (
    close_cash_session,
    create_and_post_journal_entry,
    ensure_default_chart_of_accounts,
    open_cash_session,
    reconcile_payment,
    record_cash_movement,
    record_receivable_payment,
    record_supplier_invoice_payment,
    reverse_journal_entry,
    transition_expense,
)
from apps.inventory.models import Supplier
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
from apps.pos.models import MenuCategory, MenuItem, TaxComponent, TaxProfile
from apps.pos.services import create_pos_order, process_order_refund, record_order_payments
from apps.workforce.models import PayrollRun


class FinancePhase15Tests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="fin_owner@restora.test",
            password="StrongPassword!123",
            full_name="Finance Owner",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
        )
        self.org = Organization.objects.create(
            name="Restora Finance Group",
            slug="restora-finance-group",
            organization_code="FIN1",
            owner=self.owner,
            status="active",
        )
        OrganizationMembership.objects.create(
            organization=self.org, user=self.owner, is_owner=True, status="active"
        )
        self.restaurant = Restaurant.objects.create(
            organization=self.org, name="Finance Bistro", slug="finance-bistro"
        )
        self.branch = Branch.objects.create(
            organization=self.org, restaurant=self.restaurant, name="Main", code="FINM", timezone="UTC"
        )
        self.coa = ensure_default_chart_of_accounts(self.org)

    def test_journal_balance_reversal_and_closed_period_enforcement(self):
        # Unbalanced journal entry rejected
        with self.assertRaises(ValidationError):
            create_and_post_journal_entry(
                organization=self.org,
                entry_date=date.today(),
                description="Bad entry",
                lines_data=[
                    {"account": self.coa["1000"], "debit_amount": "100.00", "credit_amount": "0.00"},
                    {"account": self.coa["4000"], "debit_amount": "0.00", "credit_amount": "90.00"},
                ],
                user=self.owner,
            )

        je, _ = create_and_post_journal_entry(
            organization=self.org,
            entry_date=date.today(),
            description="Capital injection",
            lines_data=[
                {"account": self.coa["1010"], "debit_amount": "5000.00", "credit_amount": "0.00"},
                {"account": self.coa["3000"], "debit_amount": "0.00", "credit_amount": "5000.00"},
            ],
            user=self.owner,
        )
        rev = reverse_journal_entry(entry=je, user=self.owner, reason="Correction")
        je.refresh_from_db()
        self.assertEqual(je.status, JournalEntry.Status.REVERSED)
        self.assertEqual(rev.reversed_of_id, je.id)

        # Closed period blocks backdated posting
        FinancialPeriod.objects.create(
            organization=self.org,
            name="Jan 2026",
            start_date=date(2026, 1, 1),
            end_date=date(2026, 1, 31),
            status=FinancialPeriod.Status.CLOSED,
        )
        with self.assertRaises(ValidationError):
            create_and_post_journal_entry(
                organization=self.org,
                entry_date=date(2026, 1, 15),
                description="Backdated entry",
                lines_data=[
                    {"account": self.coa["1000"], "debit_amount": "100.00", "credit_amount": "0.00"},
                    {"account": self.coa["4000"], "debit_amount": "0.00", "credit_amount": "100.00"},
                ],
                user=self.owner,
            )

    def test_expense_approval_payment_and_cash_session_reconciliation(self):
        cat = ExpenseCategory.objects.create(
            organization=self.org, name="Electricity", code="ELEC", account=self.coa["5200"]
        )
        exp = Expense.objects.create(
            organization=self.org,
            branch=self.branch,
            category=cat,
            expense_number="EXP-001",
            expense_date=date.today(),
            amount=Decimal("1200.00"),
            tax_amount=Decimal("0.00"),
            total_amount=Decimal("1200.00"),
            created_by=self.owner,
        )
        # Cannot pay unapproved expense
        with self.assertRaises(ValidationError):
            transition_expense(expense=exp, action="pay", user=self.owner)

        transition_expense(expense=exp, action="approve", user=self.owner)
        exp.refresh_from_db()
        self.assertEqual(exp.status, Expense.Status.APPROVED)
        transition_expense(expense=exp, action="pay", user=self.owner)
        exp.refresh_from_db()
        self.assertEqual(exp.status, Expense.Status.PAID)

        # Cash session open -> deposit -> withdrawal -> close with variance
        sess = open_cash_session(
            organization=self.org, branch=self.branch, opening_balance=Decimal("1000.00"), user=self.owner
        )
        record_cash_movement(
            session=sess,
            movement_type=CashMovement.MovementType.DEPOSIT,
            direction=CashMovement.Direction.IN,
            amount=Decimal("500.00"),
            user=self.owner,
        )
        record_cash_movement(
            session=sess,
            movement_type=CashMovement.MovementType.WITHDRAWAL,
            direction=CashMovement.Direction.OUT,
            amount=Decimal("200.00"),
            user=self.owner,
        )
        closed = close_cash_session(
            session=sess,
            actual_counted_balance=Decimal("1280.00"),
            user=self.owner,
            variance_notes="₹20 short",
        )
        self.assertEqual(closed.expected_closing_balance, Decimal("1300.00"))
        self.assertEqual(closed.variance_amount, Decimal("-20.00"))

    def test_pos_sales_tax_reconciliation_pnl_and_ap_ar(self):
        tax_prof = TaxProfile.objects.create(
            organization=self.org, branch=self.branch, name="GST 5%", is_default=True
        )
        TaxComponent.objects.create(profile=tax_prof, name="CGST", rate_percent=Decimal("2.500"))
        TaxComponent.objects.create(profile=tax_prof, name="SGST", rate_percent=Decimal("2.500"))

        cat = MenuCategory.objects.create(
            organization=self.org, restaurant=self.restaurant, name="Bowls"
        )
        item = MenuItem.objects.create(
            organization=self.org,
            restaurant=self.restaurant,
            category=cat,
            name="Buddha Bowl",
            base_price=Decimal("400.00"),
            tax_profile=tax_prof,
        )
        order, _ = create_pos_order(
            org=self.org,
            restaurant=self.restaurant,
            branch=self.branch,
            user=self.owner,
            data={"items": [{"menu_item_id": str(item.id), "quantity": 2}], "place_immediately": True},
        )
        # Subtotal 800, Tax 40 (CGST 20 + SGST 20), Total 840
        _, pmts = record_order_payments(
            order=order,
            payments_data=[{"method": "upi", "amount": "840.00"}],
            user=self.owner,
        )
        rec = PaymentReconciliation.objects.get(payment=pmts[0])
        self.assertEqual(rec.status, PaymentReconciliation.Status.UNMATCHED)
        reconcile_payment(
            reconciliation=rec,
            settled_amount=Decimal("830.00"),
            gateway_fee=Decimal("10.00"),
            status=PaymentReconciliation.Status.MATCHED,
            user=self.owner,
            external_ref="UTR-123",
        )
        rec.refresh_from_db()
        self.assertEqual(rec.variance_amount, Decimal("0.00"))

        # Refund 200 -> creates refund journal and updates sales report
        process_order_refund(order=order, amount=Decimal("200.00"), reason="Partial", user=self.owner)

        sales = build_sales_report(org=self.org)
        self.assertEqual(sales["gross_sales"], "800.00")
        self.assertEqual(sales["taxes_collected"], "40.00")
        self.assertEqual(sales["refunds"], "200.00")
        self.assertEqual(sales["net_sales"], "600.00")

        tax_rep = build_tax_report(org=self.org)
        self.assertEqual(tax_rep["total_tax_collected"], "40.00")
        self.assertEqual(len(tax_rep["components"]), 2)

        # Approved payroll included in P&L
        PayrollRun.objects.create(
            organization=self.org,
            branch=self.branch,
            run_number="PAY-FIN-1",
            period_start=date.today() - timedelta(days=10),
            period_end=date.today(),
            status=PayrollRun.Status.FINALIZED,
            total_net=Decimal("150.00"),
            created_by=self.owner,
        )
        pnl = build_profit_and_loss(org=self.org)
        self.assertEqual(pnl["payroll_expenses"], "150.00")
        self.assertEqual(pnl["net_profit"], "450.00")

        # AP & AR partial payments
        sup = Supplier.objects.create(organization=self.org, name="Fresh Produce", code="SUP-FP")
        inv = SupplierInvoice.objects.create(
            organization=self.org,
            branch=self.branch,
            supplier=sup,
            invoice_number="INV-99",
            invoice_date=date.today(),
            due_date=date.today() + timedelta(days=15),
            subtotal_amount=Decimal("500.00"),
            total_amount=Decimal("500.00"),
        )
        record_supplier_invoice_payment(
            invoice=inv,
            amount=Decimal("200.00"),
            payment_method="bank_transfer",
            payment_reference="NEFT-1",
            payment_date=date.today(),
            user=self.owner,
        )
        inv.refresh_from_db()
        self.assertEqual(inv.outstanding_balance, Decimal("300.00"))
        self.assertEqual(inv.status, SupplierInvoice.Status.PARTIALLY_PAID)

        ar = CustomerReceivable.objects.create(
            organization=self.org,
            branch=self.branch,
            invoice_number="AR-1",
            due_date=date.today() + timedelta(days=7),
            total_amount=Decimal("300.00"),
            authorized_by=self.owner,
        )
        record_receivable_payment(
            receivable=ar,
            amount=Decimal("100.00"),
            payment_method="upi",
            payment_reference="UPI-1",
            payment_date=date.today(),
            user=self.owner,
        )
        ar.refresh_from_db()
        self.assertEqual(ar.outstanding_balance, Decimal("200.00"))

        summaries = build_branch_financial_summary(org=self.org)
        self.assertEqual(summaries[0]["outstanding_payables"], "300.00")
        self.assertEqual(summaries[0]["outstanding_receivables"], "200.00")

        # Cross-tenant isolation & CSV export
        outsider = User.objects.create_user(
            email="outsider_fin@restora.test",
            password="StrongPassword!123",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
        )
        other_org = Organization.objects.create(
            name="Other Fin Org", slug="other-fin-org", organization_code="OFO", owner=outsider, status="active"
        )
        OrganizationMembership.objects.create(
            organization=other_org, user=outsider, is_owner=True, status="active"
        )
        client = APIClient()
        client.force_authenticate(user=outsider)
        self.assertEqual(client.get(f"/api/v1/finance/dashboard/?organization={self.org.id}").status_code, 403)

        owner_client = APIClient()
        owner_client.force_authenticate(user=self.owner)
        exp_resp = owner_client.get(f"/api/v1/finance/export/pnl/?organization={self.org.id}")
        self.assertEqual(exp_resp.status_code, 200, getattr(exp_resp, "content", ""))
        self.assertIn(b"net_profit,450.00", exp_resp.content)
