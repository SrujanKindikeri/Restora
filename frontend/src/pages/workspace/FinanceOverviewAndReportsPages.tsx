import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, GlassCard, LoadingSkeleton, MetricCard, StatusBadge } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { financeApi } from "@/services/financeApi";
import { FinanceSubNav } from "./FinanceShell";

export const FinanceDashboardPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({
    queryKey: ["fin-dash", orgId, activeBranchId],
    queryFn: () => financeApi.getDashboard(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });
  const d = query.data;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Finance & Accounting</h1>
      <FinanceSubNav />
      {query.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : d ? (
        <>
          {d.costing_warning && <Alert tone="warning" title="Costing Notice">{d.costing_warning}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard label="Net Sales (30d)" value={`₹${d.net_sales}`} />
            <MetricCard label="Gross Profit" value={`₹${d.gross_profit}`} />
            <MetricCard label="Operating + Payroll" value={`₹${(Number(d.operating_expenses) + Number(d.payroll_expenses)).toFixed(2)}`} />
            <MetricCard label="Net Profit" value={`₹${d.net_profit}`} />
            <MetricCard label="Discounts" value={`₹${d.discounts}`} />
            <MetricCard label="Refunds" value={`₹${d.refunds}`} />
            <MetricCard label="Unmatched Payments" value={String(d.unmatched_reconciliations)} />
            <MetricCard label="Open Cash Sessions" value={String(d.open_cash_sessions)} />
          </div>
        </>
      ) : null}
    </div>
  );
};

export const FinanceSalesPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({
    queryKey: ["fin-sales", orgId, activeBranchId],
    queryFn: () => financeApi.getSalesReport(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });
  const d = query.data;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Sales & Revenue Report</h1>
      <FinanceSubNav />
      {d && (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard label="Gross Sales" value={`₹${d.gross_sales}`} />
            <MetricCard label="Net Sales" value={`₹${d.net_sales}`} />
            <MetricCard label="Collected Payments" value={`₹${d.collected_payments}`} />
            <MetricCard label="Orders / Cancelled" value={`${d.order_count} / ${d.cancelled_orders}`} />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <GlassCard className="p-5 space-y-2">
              <h2 className="text-base font-semibold">By Payment Method</h2>
              {d.by_payment_method.map((r: any) => (
                <div key={r.method} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
                  <span className="uppercase font-medium">{r.method} ({r.count})</span>
                  <span className="font-mono font-semibold">₹{r.total}</span>
                </div>
              ))}
            </GlassCard>
            <GlassCard className="p-5 space-y-2">
              <h2 className="text-base font-semibold">By Order Type</h2>
              {d.by_order_type.map((r: any) => (
                <div key={r.order_type} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
                  <span className="uppercase font-medium">{r.order_type} ({r.count})</span>
                  <span className="font-mono font-semibold">₹{r.total}</span>
                </div>
              ))}
            </GlassCard>
          </div>
        </div>
      )}
    </div>
  );
};

export const FinanceTaxPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({
    queryKey: ["fin-tax", orgId, activeBranchId],
    queryFn: () => financeApi.getTaxReport(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });
  const d = query.data;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Tax Summary (Historical Snapshots)</h1>
      <FinanceSubNav />
      {d && (
        <GlassCard className="p-5 space-y-3">
          <p className="text-sm font-semibold">Total Tax Collected: <span className="font-mono">₹{d.total_tax_collected}</span></p>
          {d.components.map((c: any, idx: number) => (
            <div key={idx} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
              <span>{c.component_name} ({c.rate_percent}%)</span>
              <span className="font-mono">Taxable ₹{c.taxable_amount} · Tax ₹{c.tax_amount}</span>
            </div>
          ))}
        </GlassCard>
      )}
    </div>
  );
};

export const FinanceProfitLossPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({
    queryKey: ["fin-pnl", orgId, activeBranchId],
    queryFn: () => financeApi.getProfitLoss(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });
  const d = query.data;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Profit & Loss Statement</h1>
      <FinanceSubNav />
      {d && (
        <GlassCard className="p-5 space-y-2.5 max-w-2xl">
          {d.costing_warning && <Alert tone="warning">{d.costing_warning}</Alert>}
          {[
            ["Gross Sales", d.gross_sales],
            ["Less: Discounts", `-${d.discounts}`],
            ["Less: Refunds", `-${d.refunds}`],
            ["Net Sales", d.net_sales],
            ["Less: Cost of Goods Sold (Inventory + Wastage)", `-${d.cogs}`],
            ["Gross Profit", d.gross_profit],
            ["Less: Operating Expenses", `-${d.operating_expenses}`],
            ["Less: Payroll Expenses", `-${d.payroll_expenses}`],
            ["Net Profit", d.net_profit],
          ].map(([label, val]) => (
            <div key={label} className="flex justify-between border-b border-black/5 py-2 text-sm dark:border-white/5">
              <span className="font-medium">{label}</span>
              <span className="font-mono font-semibold">₹{val}</span>
            </div>
          ))}
        </GlassCard>
      )}
    </div>
  );
};

export const FinanceBranchesPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({
    queryKey: ["fin-branches", orgId],
    queryFn: () => financeApi.getBranchSummaries(orgId),
    enabled: Boolean(orgId),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Branch Financial Summaries</h1>
      <FinanceSubNav />
      <GlassCard className="p-5 space-y-3">
        {(query.data || []).map((b: any) => (
          <div key={b.branch_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-semibold">{b.branch_name}</span>
              <p className="text-xs text-[var(--text-secondary)]">
                Net Sales: ₹{b.net_sales} · COGS: ₹{b.cogs} · Expenses: ₹{b.operating_expenses}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge label={`AP: ₹${b.outstanding_payables}`} />
              <StatusBadge tone="success" label={`Net Profit: ₹${b.net_profit}`} />
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};
