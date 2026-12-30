import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, GlassCard, StatusBadge, TextInput, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { financeApi } from "@/services/financeApi";
import { FinanceSubNav } from "./FinanceShell";

export const FinanceExpensesPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [catName, setCatName] = useState("");
  const [catCode, setCatCode] = useState("");
  const [catId, setCatId] = useState("");
  const [amount, setAmount] = useState("");
  const [payee, setPayee] = useState("");

  const catQuery = useQuery({ queryKey: ["fin-exp-cats", orgId], queryFn: () => financeApi.listExpenseCategories(orgId), enabled: Boolean(orgId) });
  const expQuery = useQuery({ queryKey: ["fin-exps", orgId, activeBranchId], queryFn: () => financeApi.listExpenses(orgId, activeBranchId), enabled: Boolean(orgId) });

  const createCatMut = useMutation({
    mutationFn: () => financeApi.createExpenseCategory(orgId!, { name: catName, code: catCode }),
    onSuccess: () => {
      setCatName("");
      setCatCode("");
      qc.invalidateQueries({ queryKey: ["fin-exp-cats"] });
      pushToast({ title: "Expense category added", tone: "success" });
    },
  });

  const createExpMut = useMutation({
    mutationFn: () => financeApi.createExpense(orgId!, { category: catId, amount, payee_name: payee, branch: activeBranchId || undefined }),
    onSuccess: () => {
      setAmount("");
      setPayee("");
      qc.invalidateQueries({ queryKey: ["fin-exps"] });
      pushToast({ title: "Expense draft recorded", tone: "success" });
    },
  });

  const actionMut = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) => financeApi.actionExpense(orgId!, id, action),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fin-exps"] });
      pushToast({ title: "Expense updated", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Action failed", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Expense Tracking</h1>
      <FinanceSubNav />
      <GlassCard className="p-5 grid gap-3 sm:grid-cols-3">
        <TextInput placeholder="New Category Name" value={catName} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCatName(e.target.value)} />
        <TextInput placeholder="Code (e.g. RENT)" value={catCode} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCatCode(e.target.value)} />
        <Button disabled={!catName || !catCode} onClick={() => createCatMut.mutate()}>Add Category</Button>
      </GlassCard>

      <GlassCard className="p-5 grid gap-3 sm:grid-cols-4">
        <select value={catId} onChange={(e) => setCatId(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
          <option value="">Category</option>
          {(catQuery.data || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <TextInput placeholder="Amount (₹)" value={amount} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAmount(e.target.value)} />
        <TextInput placeholder="Payee / Vendor" value={payee} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPayee(e.target.value)} />
        <Button disabled={!catId || !amount} onClick={() => createExpMut.mutate()}>Record Expense</Button>
      </GlassCard>

      <GlassCard className="p-5 space-y-2.5">
        {(expQuery.data || []).map((e: any) => (
          <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-mono font-semibold">{e.expense_number}</span>
              <span className="ml-2">{e.category_name} · ₹{e.total_amount}</span>
              <p className="text-xs text-[var(--text-secondary)]">{e.payee_name || "—"} · {e.expense_date}</p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge label={e.status} />
              {e.status === "draft" && <Button size="sm" onClick={() => actionMut.mutate({ id: e.id, action: "approve" })}>Approve</Button>}
              {e.status === "approved" && <Button size="sm" onClick={() => actionMut.mutate({ id: e.id, action: "pay" })}>Mark Paid</Button>}
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const FinanceCashPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [openingBal, setOpeningBal] = useState("1000");
  const [countedMap, setCountedMap] = useState<Record<string, string>>({});

  const query = useQuery({ queryKey: ["fin-cash", orgId, activeBranchId], queryFn: () => financeApi.listCashSessions(orgId, activeBranchId), enabled: Boolean(orgId) });

  const openMut = useMutation({
    mutationFn: () => financeApi.openCashSession(orgId!, { opening_balance: openingBal, branch: activeBranchId || undefined }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fin-cash"] });
      pushToast({ title: "Cash session opened", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Failed to open session", tone: "error" }),
  });

  const closeMut = useMutation({
    mutationFn: ({ id, actual }: { id: string; actual: string }) =>
      financeApi.actionCashSession(orgId!, id, "close", { actual_counted_balance: actual }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fin-cash"] });
      pushToast({ title: "Cash session closed", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Cash Register & Drawer Sessions</h1>
      <FinanceSubNav />
      <GlassCard className="p-5 flex gap-3 items-center">
        <TextInput placeholder="Opening Cash (₹)" value={openingBal} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setOpeningBal(e.target.value)} />
        <Button onClick={() => openMut.mutate()}>Open Cash Session</Button>
      </GlassCard>

      <GlassCard className="p-5 space-y-3">
        {(query.data || []).map((s: any) => (
          <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-mono font-semibold">{s.session_number}</span>
              <span className="ml-2 text-xs text-[var(--text-secondary)]">
                Expected: ₹{s.expected_closing_balance} {s.status === "closed" ? `· Actual: ₹${s.actual_counted_balance} · Variance: ₹${s.variance_amount}` : ""}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge tone={s.status === "open" ? "success" : "info"} label={s.status} />
              {s.status === "open" && (
                <>
                  <TextInput
                    placeholder="Counted ₹"
                    value={countedMap[s.id] || ""}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCountedMap({ ...countedMap, [s.id]: e.target.value })}
                  />
                  <Button size="sm" onClick={() => closeMut.mutate({ id: s.id, actual: countedMap[s.id] || s.expected_closing_balance })}>
                    Close
                  </Button>
                </>
              )}
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const FinanceReconciliationPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const query = useQuery({ queryKey: ["fin-rec", orgId, activeBranchId], queryFn: () => financeApi.listReconciliations(orgId, activeBranchId), enabled: Boolean(orgId) });
  const recMut = useMutation({
    mutationFn: ({ id, expected }: { id: string; expected: string }) =>
      financeApi.reconcilePayment(orgId!, id, { settled_amount: expected, gateway_fee: "0.00", status: "matched" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fin-rec"] });
      pushToast({ title: "Payment reconciled", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Payment Reconciliation</h1>
      <FinanceSubNav />
      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((r: any) => (
          <div key={r.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-mono font-semibold">{r.transaction_id}</span>
              <span className="ml-2 text-xs text-[var(--text-secondary)]">{r.order_number} · {r.method.toUpperCase()} · ₹{r.expected_amount}</span>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge tone={r.status === "matched" ? "success" : "warning"} label={r.status} />
              {r.status === "unmatched" && (
                <Button size="sm" onClick={() => recMut.mutate({ id: r.id, expected: r.expected_amount })}>Mark Matched</Button>
              )}
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const FinanceRefundsPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({ queryKey: ["fin-refunds", orgId, activeBranchId], queryFn: () => financeApi.listRefunds(orgId, activeBranchId), enabled: Boolean(orgId) });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Refund Records</h1>
      <FinanceSubNav />
      <GlassCard className="p-5 space-y-2">
        {(query.data || []).map((r: any) => (
          <div key={r.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <span>{r.refund_number} · {r.order_number} ({r.reason})</span>
            <span className="font-mono font-semibold">₹{r.amount}</span>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};
