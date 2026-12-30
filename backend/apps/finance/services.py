import uuid
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.events.services import emit_outbox_event
from apps.organizations.models import Branch, Organization
from apps.pos.models import Payment, Refund
from .models import (
    CashMovement,
    CashSession,
    ChartOfAccount,
    CustomerReceivable,
    Expense,
    FinancialAuditLog,
    FinancialPeriod,
    JournalEntry,
    JournalEntryLine,
    PaymentReconciliation,
    ReceivablePayment,
    SupplierInvoice,
    SupplierInvoicePayment,
)

Q2 = Decimal("0.01")


def q2(v: Decimal) -> Decimal:
    return Decimal(str(v)).quantize(Q2, rounding=ROUND_HALF_UP)


DEFAULT_COA = [
    ("1000", "Cash on Hand", ChartOfAccount.AccountType.ASSET, "cash"),
    ("1010", "Bank & Card Settlements", ChartOfAccount.AccountType.ASSET, "bank"),
    ("1100", "Accounts Receivable", ChartOfAccount.AccountType.ASSET, "receivable"),
    ("2000", "Accounts Payable", ChartOfAccount.AccountType.LIABILITY, "payable"),
    ("2100", "Tax Payable", ChartOfAccount.AccountType.LIABILITY, "tax"),
    ("3000", "Owner Equity", ChartOfAccount.AccountType.EQUITY, "equity"),
    ("4000", "Restaurant Sales Revenue", ChartOfAccount.AccountType.INCOME, "sales"),
    ("5000", "Cost of Goods Sold", ChartOfAccount.AccountType.EXPENSE, "cogs"),
    ("5100", "Payroll Expense", ChartOfAccount.AccountType.EXPENSE, "payroll"),
    ("5200", "Operating Expenses", ChartOfAccount.AccountType.EXPENSE, "operating"),
]


def ensure_default_chart_of_accounts(org: Organization) -> dict[str, ChartOfAccount]:
    accounts = {}
    for code, name, acc_type, subtype in DEFAULT_COA:
        acc, _ = ChartOfAccount.objects.get_or_create(
            organization=org,
            code=code,
            defaults={"name": name, "account_type": acc_type, "subtype": subtype, "is_system": True},
        )
        accounts[code] = acc
    return accounts


def assert_period_open(org: Organization, entry_date: date) -> FinancialPeriod | None:
    closed = FinancialPeriod.objects.filter(
        organization=org,
        status=FinancialPeriod.Status.CLOSED,
        start_date__lte=entry_date,
        end_date__gte=entry_date,
    ).first()
    if closed:
        raise ValidationError(
            f"Financial period '{closed.name}' ({closed.start_date} to {closed.end_date}) is closed."
        )
    return FinancialPeriod.objects.filter(
        organization=org,
        status=FinancialPeriod.Status.OPEN,
        start_date__lte=entry_date,
        end_date__gte=entry_date,
    ).first()


def record_financial_audit(
    *,
    org: Organization,
    actor: User | None,
    action: str,
    resource_type: str,
    resource_id: str,
    branch: Branch | None = None,
    previous_values: dict | None = None,
    new_values: dict | None = None,
    reason: str = "",
):
    FinancialAuditLog.objects.create(
        organization=org,
        branch=branch,
        actor=actor,
        action=action,
        resource_type=resource_type,
        resource_id=str(resource_id),
        previous_values=previous_values or {},
        new_values=new_values or {},
        reason=reason[:255],
    )


@transaction.atomic
def create_and_post_journal_entry(
    *,
    organization: Organization,
    entry_date: date,
    description: str,
    lines_data: list[dict],
    user: User | None = None,
    branch: Branch | None = None,
    source_type: str = "",
    source_id: str = "",
    idempotency_key: str | None = None,
    post_immediately: bool = True,
) -> tuple[JournalEntry, bool]:
    if idempotency_key:
        existing = JournalEntry.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            return existing, True

    if not lines_data or len(lines_data) < 2:
        raise ValidationError("Journal entry must have at least two lines.")

    period = assert_period_open(organization, entry_date)

    total_debit = Decimal("0.00")
    total_credit = Decimal("0.00")
    validated_lines = []
    for line in lines_data:
        acc = line.get("account")
        if not acc:
            acc = ChartOfAccount.objects.filter(
                id=line.get("account_id"), organization=organization
            ).first()
        if not acc or acc.organization_id != organization.id:
            raise ValidationError("Invalid chart of account in journal line.")
        dr = q2(Decimal(str(line.get("debit_amount", "0.00") or "0.00")))
        cr = q2(Decimal(str(line.get("credit_amount", "0.00") or "0.00")))
        if dr < Decimal("0.00") or cr < Decimal("0.00") or (dr == 0 and cr == 0):
            raise ValidationError("Journal line must have a positive debit or credit.")
        total_debit += dr
        total_credit += cr
        validated_lines.append((acc, dr, cr, line.get("description", "")[:255]))

    if q2(total_debit) != q2(total_credit):
        raise ValidationError(
            f"Unbalanced journal entry: Debits ({total_debit}) must equal Credits ({total_credit})."
        )

    entry = JournalEntry.objects.create(
        organization=organization,
        branch=branch,
        period=period,
        entry_number=f"JE-{entry_date.strftime('%y%m%d')}-{uuid.uuid4().hex[:5].upper()}",
        entry_date=entry_date,
        status=JournalEntry.Status.POSTED if post_immediately else JournalEntry.Status.DRAFT,
        source_type=source_type,
        source_id=str(source_id) if source_id else "",
        idempotency_key=idempotency_key,
        description=description[:255],
        created_by=user,
        posted_by=user if post_immediately else None,
        posted_at=timezone.now() if post_immediately else None,
    )
    for acc, dr, cr, desc in validated_lines:
        JournalEntryLine.objects.create(
            journal_entry=entry,
            account=acc,
            debit_amount=dr,
            credit_amount=cr,
            description=desc,
        )

    if post_immediately:
        record_financial_audit(
            org=organization,
            branch=branch,
            actor=user,
            action="journal_posted",
            resource_type="journal_entry",
            resource_id=str(entry.id),
            new_values={"entry_number": entry.entry_number, "total": str(total_debit)},
        )
        emit_outbox_event(
            event_type="finance.journal.posted",
            aggregate_type="journal_entry",
            aggregate_id=str(entry.id),
            organization_id=organization.id,
        )
    return entry, False


@transaction.atomic
def reverse_journal_entry(
    *, entry: JournalEntry, user: User, reason: str = "Reversal"
) -> JournalEntry:
    locked = JournalEntry.objects.select_for_update().get(id=entry.id)
    if locked.status != JournalEntry.Status.POSTED:
        raise ValidationError("Only posted journal entries can be reversed.")

    rev_lines = [
        {
            "account": line.account,
            "debit_amount": line.credit_amount,
            "credit_amount": line.debit_amount,
            "description": f"Reversal of {locked.entry_number}",
        }
        for line in locked.lines.select_related("account")
    ]
    rev_entry, _ = create_and_post_journal_entry(
        organization=locked.organization,
        branch=locked.branch,
        entry_date=timezone.localdate(),
        description=f"Reversal of {locked.entry_number}: {reason}",
        lines_data=rev_lines,
        user=user,
        source_type="journal_reversal",
        source_id=str(locked.id),
        idempotency_key=f"je-rev:{locked.id}",
    )
    rev_entry.reversed_of = locked
    rev_entry.save(update_fields=["reversed_of"])
    locked.status = JournalEntry.Status.REVERSED
    locked.save(update_fields=["status"])
    record_financial_audit(
        org=locked.organization,
        branch=locked.branch,
        actor=user,
        action="journal_reversed",
        resource_type="journal_entry",
        resource_id=str(locked.id),
        reason=reason,
    )
    return rev_entry


@transaction.atomic
def post_pos_payment_journal(*, payment: Payment, user: User | None = None) -> JournalEntry | None:
    if payment.status != Payment.Status.SUCCEEDED:
        return None
    coa = ensure_default_chart_of_accounts(payment.organization)
    debit_acc = coa["1000"] if payment.method == Payment.Method.CASH else coa["1010"]
    je, _ = create_and_post_journal_entry(
        organization=payment.organization,
        branch=payment.order.branch,
        entry_date=payment.created_at.date() if payment.created_at else timezone.localdate(),
        description=f"POS Payment {payment.transaction_id} ({payment.order.order_number})",
        lines_data=[
            {"account": debit_acc, "debit_amount": payment.amount, "credit_amount": "0.00"},
            {"account": coa["4000"], "debit_amount": "0.00", "credit_amount": payment.amount},
        ],
        user=user,
        source_type="pos_payment",
        source_id=str(payment.id),
        idempotency_key=f"pos-pmt:{payment.id}",
    )
    PaymentReconciliation.objects.get_or_create(
        payment=payment,
        defaults={
            "organization": payment.organization,
            "branch": payment.order.branch,
            "expected_amount": payment.amount,
            "settled_amount": payment.amount if payment.method == Payment.Method.CASH else Decimal("0.00"),
            "status": PaymentReconciliation.Status.MATCHED
            if payment.method == Payment.Method.CASH
            else PaymentReconciliation.Status.UNMATCHED,
        },
    )
    return je


@transaction.atomic
def post_pos_refund_journal(*, refund: Refund, user: User | None = None) -> JournalEntry:
    coa = ensure_default_chart_of_accounts(refund.organization)
    credit_acc = coa["1010"]
    je, _ = create_and_post_journal_entry(
        organization=refund.organization,
        branch=refund.order.branch,
        entry_date=timezone.localdate(),
        description=f"POS Refund {refund.refund_number} ({refund.order.order_number})",
        lines_data=[
            {"account": coa["4000"], "debit_amount": refund.amount, "credit_amount": "0.00"},
            {"account": credit_acc, "debit_amount": "0.00", "credit_amount": refund.amount},
        ],
        user=user,
        source_type="pos_refund",
        source_id=str(refund.id),
        idempotency_key=f"pos-rfd:{refund.id}",
    )
    return je


@transaction.atomic
def transition_expense(*, expense: Expense, action: str, user: User) -> Expense:
    locked = Expense.objects.select_for_update().select_related("category__account", "branch").get(
        id=expense.id
    )
    if action == "submit":
        if locked.status != Expense.Status.DRAFT:
            raise ValidationError("Only draft expenses can be submitted.")
        locked.status = Expense.Status.SUBMITTED
    elif action == "approve":
        if locked.status not in (Expense.Status.DRAFT, Expense.Status.SUBMITTED):
            raise ValidationError("Expense cannot be approved in current state.")
        locked.status = Expense.Status.APPROVED
        locked.approved_by = user
    elif action == "reject":
        if locked.status not in (Expense.Status.DRAFT, Expense.Status.SUBMITTED):
            raise ValidationError("Expense cannot be rejected in current state.")
        locked.status = Expense.Status.REJECTED
    elif action == "pay":
        if locked.status != Expense.Status.APPROVED:
            raise ValidationError("Expense must be approved before payment.")
        coa = ensure_default_chart_of_accounts(locked.organization)
        exp_acc = locked.category.account or coa["5200"]
        cash_or_bank = coa["1000"] if locked.payment_method == "cash" else coa["1010"]
        create_and_post_journal_entry(
            organization=locked.organization,
            branch=locked.branch,
            entry_date=timezone.localdate(),
            description=f"Expense Paid {locked.expense_number}",
            lines_data=[
                {"account": exp_acc, "debit_amount": locked.total_amount, "credit_amount": "0.00"},
                {"account": cash_or_bank, "debit_amount": "0.00", "credit_amount": locked.total_amount},
            ],
            user=user,
            source_type="expense_payment",
            source_id=str(locked.id),
            idempotency_key=f"exp-pay:{locked.id}",
        )
        locked.status = Expense.Status.PAID
        locked.paid_at = timezone.now()
    elif action == "cancel":
        if locked.status == Expense.Status.PAID:
            raise ValidationError("Cannot cancel a paid expense.")
        locked.status = Expense.Status.CANCELLED
    else:
        raise ValidationError("Unsupported expense action.")

    locked.save()
    record_financial_audit(
        org=locked.organization,
        branch=locked.branch,
        actor=user,
        action=f"expense_{action}",
        resource_type="expense",
        resource_id=str(locked.id),
        new_values={"status": locked.status},
    )
    return locked


@transaction.atomic
def open_cash_session(
    *, organization: Organization, branch: Branch, opening_balance: Decimal, user: User, cashier=None
) -> CashSession:
    if CashSession.objects.filter(branch=branch, status=CashSession.Status.OPEN).exists():
        raise ValidationError("An open cash session already exists for this branch.")
    ob = q2(opening_balance)
    session = CashSession.objects.create(
        organization=organization,
        branch=branch,
        cashier=cashier or user,
        session_number=f"CSH-{timezone.now().strftime('%y%m%d')}-{uuid.uuid4().hex[:4].upper()}",
        opening_balance=ob,
        expected_closing_balance=ob,
        opened_by=user,
    )
    return session


@transaction.atomic
def record_cash_movement(
    *,
    session: CashSession,
    movement_type: str,
    direction: str,
    amount: Decimal,
    user: User,
    reference: str = "",
    notes: str = "",
) -> CashMovement:
    locked = CashSession.objects.select_for_update().get(id=session.id)
    if locked.status != CashSession.Status.OPEN:
        raise ValidationError("Cannot record movement on a closed cash session.")
    amt = q2(amount)
    if amt <= Decimal("0.00"):
        raise ValidationError("Cash movement amount must be positive.")

    mv = CashMovement.objects.create(
        cash_session=locked,
        movement_type=movement_type,
        direction=direction,
        amount=amt,
        reference=reference[:120],
        notes=notes[:255],
        created_by=user,
    )
    if direction == CashMovement.Direction.IN:
        locked.expected_closing_balance = q2(locked.expected_closing_balance + amt)
    else:
        locked.expected_closing_balance = q2(locked.expected_closing_balance - amt)
    locked.save(update_fields=["expected_closing_balance"])
    return mv


@transaction.atomic
def close_cash_session(
    *, session: CashSession, actual_counted_balance: Decimal, user: User, variance_notes: str = ""
) -> CashSession:
    locked = CashSession.objects.select_for_update().get(id=session.id)
    if locked.status != CashSession.Status.OPEN:
        raise ValidationError("Cash session is already closed.")
    actual = q2(actual_counted_balance)
    locked.actual_counted_balance = actual
    locked.variance_amount = q2(actual - locked.expected_closing_balance)
    locked.variance_notes = variance_notes[:255]
    locked.status = CashSession.Status.CLOSED
    locked.closed_by = user
    locked.closed_at = timezone.now()
    locked.save()
    record_financial_audit(
        org=locked.organization,
        branch=locked.branch,
        actor=user,
        action="cash_session_closed",
        resource_type="cash_session",
        resource_id=str(locked.id),
        new_values={
            "expected": str(locked.expected_closing_balance),
            "actual": str(actual),
            "variance": str(locked.variance_amount),
        },
        reason=variance_notes,
    )
    return locked


@transaction.atomic
def reconcile_payment(
    *,
    reconciliation: PaymentReconciliation,
    settled_amount: Decimal,
    gateway_fee: Decimal,
    status: str,
    user: User,
    external_ref: str = "",
    notes: str = "",
) -> PaymentReconciliation:
    locked = PaymentReconciliation.objects.select_for_update().get(id=reconciliation.id)
    s_amt = q2(settled_amount)
    g_fee = q2(gateway_fee)
    locked.settled_amount = s_amt
    locked.gateway_fee = g_fee
    locked.variance_amount = q2((s_amt + g_fee) - locked.expected_amount)
    locked.status = status
    locked.external_settlement_ref = external_ref[:120]
    locked.evidence_notes = notes[:255]
    locked.reconciled_by = user
    locked.reconciled_at = timezone.now()
    locked.save()
    record_financial_audit(
        org=locked.organization,
        branch=locked.branch,
        actor=user,
        action="payment_reconciled",
        resource_type="payment_reconciliation",
        resource_id=str(locked.id),
        new_values={"status": status, "variance": str(locked.variance_amount)},
    )
    return locked


@transaction.atomic
def record_supplier_invoice_payment(
    *,
    invoice: SupplierInvoice,
    amount: Decimal,
    payment_method: str,
    payment_reference: str,
    payment_date: date,
    user: User,
) -> SupplierInvoicePayment:
    locked = SupplierInvoice.objects.select_for_update().get(id=invoice.id)
    if locked.status in (SupplierInvoice.Status.CANCELLED, SupplierInvoice.Status.PAID):
        raise ValidationError("Invoice cannot accept payments in current status.")
    amt = q2(amount)
    if amt <= Decimal("0.00") or amt > locked.outstanding_balance:
        raise ValidationError("Payment amount must be positive and not exceed outstanding balance.")

    pmt = SupplierInvoicePayment.objects.create(
        invoice=locked,
        amount=amt,
        payment_method=payment_method,
        payment_reference=payment_reference[:120],
        payment_date=payment_date,
        recorded_by=user,
    )
    locked.paid_amount = q2(locked.paid_amount + amt)
    locked.status = (
        SupplierInvoice.Status.PAID
        if locked.paid_amount >= locked.total_amount
        else SupplierInvoice.Status.PARTIALLY_PAID
    )
    locked.save(update_fields=["paid_amount", "status"])
    return pmt


@transaction.atomic
def record_receivable_payment(
    *,
    receivable: CustomerReceivable,
    amount: Decimal,
    payment_method: str,
    payment_reference: str,
    payment_date: date,
    user: User,
) -> ReceivablePayment:
    locked = CustomerReceivable.objects.select_for_update().get(id=receivable.id)
    if locked.status in (CustomerReceivable.Status.PAID, CustomerReceivable.Status.WRITTEN_OFF):
        raise ValidationError("Receivable cannot accept payments in current status.")
    amt = q2(amount)
    if amt <= Decimal("0.00") or amt > locked.outstanding_balance:
        raise ValidationError("Payment amount must be positive and not exceed outstanding balance.")

    pmt = ReceivablePayment.objects.create(
        receivable=locked,
        amount=amt,
        payment_method=payment_method,
        payment_reference=payment_reference[:120],
        payment_date=payment_date,
        recorded_by=user,
    )
    locked.paid_amount = q2(locked.paid_amount + amt)
    locked.status = (
        CustomerReceivable.Status.PAID
        if locked.paid_amount >= locked.total_amount
        else CustomerReceivable.Status.PARTIALLY_PAID
    )
    locked.save(update_fields=["paid_amount", "status"])
    return pmt
