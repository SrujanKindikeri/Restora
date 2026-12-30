import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, GlassCard, StatusBadge, TextInput, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { financeApi } from "@/services/financeApi";
import { FinanceSubNav } from "./FinanceShell";

export const FinancePayablesPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const query = useQuery({ queryKey: ["fin-ap", orgId, activeBranchId], queryFn: () => financeApi.listPayables(orgId, activeBranchId), enabled: Boolean(orgId) });
  const payMut = useMutation({
    mutationFn: ({ id, amount }: { id: string; amount: string }) =>
      financeApi.payPayable(orgId!, id, { amount, payment_method: "bank_transfer" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fin-ap"] });
      pushToast({ title: "Supplier payment recorded", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Accounts Payable (Supplier Invoices)</h1>
      <FinanceSubNav />
      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((inv: any) => (
          <div key={inv.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-mono font-semibold">{inv.invoice_number}</span>
              <span className="ml-2">{inv.supplier_name} · Total: ₹{inv.total_amount} · Due: ₹{inv.outstanding_balance}</span>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge label={inv.status} />
              {Number(inv.outstanding_balance) > 0 && (
                <Button size="sm" onClick={() => payMut.mutate({ id: inv.id, amount: inv.outstanding_balance })}>Pay Balance</Button>
              )}
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const FinanceReceivablesPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const query = useQuery({ queryKey: ["fin-ar", orgId, activeBranchId], queryFn: () => financeApi.listReceivables(orgId, activeBranchId), enabled: Boolean(orgId) });
  const payMut = useMutation({
    mutationFn: ({ id, amount }: { id: string; amount: string }) =>
      financeApi.payReceivable(orgId!, id, { amount, payment_method: "bank_transfer" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fin-ar"] });
      pushToast({ title: "Receivable payment collected", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Accounts Receivable</h1>
      <FinanceSubNav />
      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((r: any) => (
          <div key={r.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-mono font-semibold">{r.invoice_number}</span>
              <span className="ml-2">{r.customer_name} · Total: ₹{r.total_amount} · Due: ₹{r.outstanding_balance}</span>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge label={r.status} />
              {Number(r.outstanding_balance) > 0 && (
                <Button size="sm" onClick={() => payMut.mutate({ id: r.id, amount: r.outstanding_balance })}>Collect</Button>
              )}
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const FinanceAccountsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({ queryKey: ["fin-coa", orgId], queryFn: () => financeApi.listAccounts(orgId), enabled: Boolean(orgId) });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Chart of Accounts</h1>
      <FinanceSubNav />
      <GlassCard className="p-5 space-y-2">
        {(query.data || []).map((a: any) => (
          <div key={a.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <span><span className="font-mono font-semibold">{a.code}</span> · {a.name}</span>
            <StatusBadge label={a.account_type} />
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const FinanceJournalPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const query = useQuery({ queryKey: ["fin-je", orgId, activeBranchId], queryFn: () => financeApi.listJournal(orgId, activeBranchId), enabled: Boolean(orgId) });
  const revMut = useMutation({
    mutationFn: (id: string) => financeApi.reverseJournal(orgId!, id, "Manual reversal"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fin-je"] });
      pushToast({ title: "Journal entry reversed", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Double-Entry Journal Ledger</h1>
      <FinanceSubNav />
      <GlassCard className="p-5 space-y-3">
        {(query.data || []).map((je: any) => (
          <div key={je.id} className="rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5 space-y-1.5">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-mono font-semibold">{je.entry_number}</span>
                <span className="ml-2 text-xs text-[var(--text-secondary)]">{je.entry_date} · {je.description}</span>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge label={je.status} />
                {je.status === "posted" && (
                  <Button size="sm" variant="outline" onClick={() => revMut.mutate(je.id)}>Reverse</Button>
                )}
              </div>
            </div>
            {(je.lines || []).map((l: any) => (
              <div key={l.id} className="flex justify-between text-xs text-[var(--text-secondary)] pl-4">
                <span>{l.account_code} {l.account_name}</span>
                <span className="font-mono">DR ₹{l.debit_amount} | CR ₹{l.credit_amount}</span>
              </div>
            ))}
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const FinancePeriodsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 8) + "01");
  const [endDate, setEndDate] = useState(new Date().toISOString().slice(0, 10));

  const query = useQuery({ queryKey: ["fin-periods", orgId], queryFn: () => financeApi.listPeriods(orgId), enabled: Boolean(orgId) });
  const createMut = useMutation({
    mutationFn: () => financeApi.createPeriod(orgId!, { name, start_date: startDate, end_date: endDate }),
    onSuccess: () => {
      setName("");
      qc.invalidateQueries({ queryKey: ["fin-periods"] });
      pushToast({ title: "Financial period created", tone: "success" });
    },
  });
  const actionMut = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) => financeApi.actionPeriod(orgId!, id, action),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fin-periods"] });
      pushToast({ title: "Period status updated", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Financial Periods & Closing</h1>
      <FinanceSubNav />
      <GlassCard className="p-5 grid gap-3 sm:grid-cols-4">
        <TextInput placeholder="Period Name (e.g. Dec 2026)" value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} />
        <TextInput type="date" value={startDate} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setStartDate(e.target.value)} />
        <TextInput type="date" value={endDate} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEndDate(e.target.value)} />
        <Button disabled={!name} onClick={() => createMut.mutate()}>Create Period</Button>
      </GlassCard>

      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((p: any) => (
          <div key={p.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <span>{p.name} ({p.start_date} → {p.end_date})</span>
            <div className="flex items-center gap-2">
              <StatusBadge tone={p.status === "open" ? "success" : "warning"} label={p.status} />
              {p.status === "open" ? (
                <Button size="sm" variant="outline" onClick={() => actionMut.mutate({ id: p.id, action: "close" })}>Close Period</Button>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => actionMut.mutate({ id: p.id, action: "reopen" })}>Reopen</Button>
              )}
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const FinanceAuditPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({ queryKey: ["fin-audit", orgId], queryFn: () => financeApi.listAudit(orgId), enabled: Boolean(orgId) });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Financial Audit Trail</h1>
      <FinanceSubNav />
      <GlassCard className="p-5 space-y-2">
        {(query.data || []).map((log: any) => (
          <div key={log.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <span>{log.action} · {log.resource_type} ({log.actor_email})</span>
            <span className="text-xs text-[var(--text-secondary)]">{new Date(log.created_at).toLocaleString()}</span>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};
