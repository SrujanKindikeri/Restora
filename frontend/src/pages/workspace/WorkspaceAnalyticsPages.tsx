import React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NavLink } from "react-router-dom";
import { Button, EmptyState, GlassCard, LoadingSkeleton, MetricCard, StatusBadge, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { analyticsApi } from "@/services/analyticsApi";

const ANALYTICS_TABS = [
  { to: "/workspace/analytics", label: "Overview", end: true },
  { to: "/workspace/analytics/sales", label: "Sales" },
  { to: "/workspace/analytics/menu", label: "Menu" },
  { to: "/workspace/analytics/customers", label: "Customers" },
  { to: "/workspace/analytics/inventory", label: "Inventory" },
  { to: "/workspace/analytics/employees", label: "Employees" },
  { to: "/workspace/analytics/branches", label: "Branches" },
  { to: "/workspace/analytics/trends", label: "Trends" },
];

export const WorkspaceAnalyticsSubNav: React.FC = () => (
  <div className="mb-5 flex flex-wrap gap-1.5 rounded-2xl border border-black/5 bg-white/70 p-1.5 backdrop-blur-md dark:border-white/10 dark:bg-white/5">
    {ANALYTICS_TABS.map((t) => (
      <NavLink
        key={t.to}
        to={t.to}
        end={t.end}
        className={({ isActive }) =>
          `rounded-xl px-3 py-1.5 text-xs font-medium transition ${
            isActive
              ? "bg-[var(--accent-primary)] text-white shadow-sm"
              : "text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/10"
          }`
        }
      >
        {t.label}
      </NavLink>
    ))}
  </div>
);

export const WorkspaceAnalyticsPage: React.FC<{ section: string }> = ({ section }) => {
  const { activeOrg, activeBranchId } = useTenant();
  const orgId = activeOrg?.id;

  const ovQuery = useQuery({
    queryKey: ["ws-an-ov", orgId, activeBranchId],
    queryFn: () => analyticsApi.getWorkspaceOverview(orgId, activeBranchId),
    enabled: Boolean(orgId && (section === "overview" || section === "sales" || section === "trends")),
  });
  const menuQuery = useQuery({
    queryKey: ["ws-an-menu", orgId, activeBranchId],
    queryFn: () => analyticsApi.getWorkspaceMenu(orgId, activeBranchId),
    enabled: Boolean(orgId && section === "menu"),
  });
  const branchesQuery = useQuery({
    queryKey: ["ws-an-branches", orgId],
    queryFn: () => analyticsApi.getWorkspaceBranches(orgId),
    enabled: Boolean(orgId && section === "branches"),
  });

  const ov = ovQuery.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Business Intelligence & Analytics</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Derived MongoDB projections reconciled against PostgreSQL authoritative transactions.
          </p>
        </div>
        {ov?.sales?.projection_source && (
          <StatusBadge
            tone={ov.sales.projection_source === "mongodb" ? "success" : "info"}
            label={`Source: ${ov.sales.projection_source}`}
          />
        )}
      </div>

      <WorkspaceAnalyticsSubNav />

      {ovQuery.isLoading || menuQuery.isLoading || branchesQuery.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : ovQuery.isError || menuQuery.isError || branchesQuery.isError ? (
        <GlassCard className="p-6">
          <EmptyState
            title="Unable to load analytics"
            description="Could not fetch analytics metrics from the server."
            action={
              <Button
                size="sm"
                onClick={() => {
                  void ovQuery.refetch();
                  void menuQuery.refetch();
                  void branchesQuery.refetch();
                }}
              >
                Retry
              </Button>
            }
          />
        </GlassCard>
      ) : section === "menu" && menuQuery.data ? (
        <GlassCard className="p-5 space-y-2.5">
          <h2 className="text-base font-semibold">Menu Product Performance</h2>
          {(menuQuery.data.top_products || []).map((p: any, idx: number) => (
            <div key={idx} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
              <span>{p.product_name} ({p.quantity_sold} sold)</span>
              <span className="font-mono font-semibold">
                ₹{p.revenue} {p.gross_margin_percentage !== null ? `· ${p.gross_margin_percentage}% margin` : ""}
              </span>
            </div>
          ))}
        </GlassCard>
      ) : section === "branches" && branchesQuery.data ? (
        <GlassCard className="p-5 space-y-2.5">
          <h2 className="text-base font-semibold">Branch Comparison</h2>
          {(Array.isArray(branchesQuery.data) ? branchesQuery.data : []).length === 0 ? (
            <EmptyState title="No branches found" description="Create a branch to compare branch performance." />
          ) : (
            (Array.isArray(branchesQuery.data) ? branchesQuery.data : []).map((b: any) => (
              <div key={b.branch_id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
                <span className="font-medium">{b.branch_name}</span>
                <span className="font-mono">Net Sales ₹{b.net_sales} · Net Profit ₹{b.net_profit}</span>
              </div>
            ))
          )}
        </GlassCard>
      ) : ov ? (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard label="Net Sales (30d)" value={`₹${ov.sales.net_sales}`} />
            <MetricCard label="Orders" value={String(ov.sales.order_count)} />
            <MetricCard label="Repeat Purchase Rate" value={`${ov.customers.repeat_purchase_rate}%`} />
            <MetricCard label="Inventory Value" value={`₹${ov.inventory.current_inventory_value}`} />
            <MetricCard label="Consumption Cost" value={`₹${ov.inventory.consumption_cost}`} />
            <MetricCard label="Wastage Cost" value={`₹${ov.inventory.wastage_cost}`} />
            <MetricCard label="Active Staff" value={String(ov.employees.active_employees)} />
            <MetricCard label="Worked Hours" value={`${ov.employees.total_worked_hours}h`} />
          </div>
          {(ov.sales.daily_trend || []).length > 0 && (
            <GlassCard className="p-5 space-y-2">
              <h2 className="text-base font-semibold">Daily Sales Trend</h2>
              {ov.sales.daily_trend.map((d: any) => (
                <div key={d.date} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-1.5 text-sm dark:border-white/10 dark:bg-white/5">
                  <span className="font-mono">{d.date}</span>
                  <span className="font-mono font-semibold">₹{d.revenue} ({d.orders} orders)</span>
                </div>
              ))}
            </GlassCard>
          )}
        </div>
      ) : null}
    </div>
  );
};

export const PlatformUsageAnalyticsPage: React.FC = () => {
  const query = useQuery({ queryKey: ["plat-usage-an"], queryFn: () => analyticsApi.getPlatformUsage() });
  const d = query.data;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Platform Usage & Outbox Analytics</h1>
      {d && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard label="Organizations" value={String(d.total_organizations)} />
          <MetricCard label="Restaurants" value={String(d.active_restaurants)} />
          <MetricCard label="Branches" value={String(d.active_branches)} />
          <MetricCard label="Platform Orders" value={String(d.total_orders_platform)} />
        </div>
      )}
    </div>
  );
};

export const PlatformReconciliationPage: React.FC = () => {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["plat-recon"], queryFn: () => analyticsApi.listReconciliations() });

  const runMut = useMutation({
    mutationFn: (rebuild: boolean) => analyticsApi.runReconciliation(undefined, rebuild),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ["plat-recon"] });
      pushToast({ title: `Reconciliation: ${res.status}`, tone: res.status === "matched" ? "success" : "warning" });
    },
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-[var(--text-primary)]">PostgreSQL ↔ MongoDB Reconciliation</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => runMut.mutate(false)}>Run Reconciliation</Button>
          <Button onClick={() => runMut.mutate(true)}>Rebuild & Reconcile</Button>
        </div>
      </div>

      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((r: any) => (
          <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-medium">{r.organization_name}</span>
              <p className="text-xs text-[var(--text-secondary)]">
                PG Orders: {r.pg_order_count} | Mongo Orders: {r.mongo_order_count ?? "N/A"} · PG Net: ₹{r.pg_net_sales}
              </p>
            </div>
            <StatusBadge
              tone={r.status === "matched" ? "success" : r.status === "discrepancy" ? "danger" : "warning"}
              label={r.status}
            />
          </div>
        ))}
      </GlassCard>
    </div>
  );
};
