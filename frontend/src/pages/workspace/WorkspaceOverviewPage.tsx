import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Clock,
  DollarSign,
  ShoppingBag,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { Link, useOutletContext } from "react-router-dom";
import {
  ActivityCard,
  AnalyticsCard,
  Button,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  MetricCard,
  PageHeading,
  Select,
  StatusBadge,
  SupportingText,
  toneForStatus,
} from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { workspaceApi } from "@/services/workspaceApi";

interface WorkspaceOutletContext {
  activeRestaurantId: string;
  permissions: string[];
}

export const WorkspaceOverviewPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const outlet = useOutletContext<WorkspaceOutletContext>();
  const activeRestaurantId = outlet?.activeRestaurantId || "";
  const [range, setRange] = useState("today");

  const overviewQuery = useQuery({
    queryKey: ["workspace-overview", activeOrg?.id, activeRestaurantId, activeBranchId, range],
    queryFn: () =>
      workspaceApi.getOverview({
        organization: activeOrg?.id,
        restaurant: activeRestaurantId || null,
        branch: activeBranchId,
        range,
      }),
    enabled: Boolean(activeOrg?.id),
  });

  const salesQuery = useQuery({
    queryKey: ["workspace-sales", activeOrg?.id, activeRestaurantId, activeBranchId, range],
    queryFn: () =>
      workspaceApi.getSales({
        organization: activeOrg?.id,
        restaurant: activeRestaurantId || null,
        branch: activeBranchId,
        range: range === "today" ? "7d" : range,
      }),
    enabled: Boolean(activeOrg?.id),
  });

  if (!activeOrg) {
    return (
      <GlassCard className="p-8 text-center space-y-2">
        <PageHeading>Welcome to Restora</PageHeading>
        <SupportingText>
          No active organization membership found.{" "}
          <Link to="/onboarding" className="text-[var(--accent-primary)] underline">
            Onboard a new organization
          </Link>
          .
        </SupportingText>
      </GlassCard>
    );
  }

  if (overviewQuery.isLoading) {
    return <LoadingSkeleton rows={6} />;
  }

  if (overviewQuery.isError) {
    return (
      <GlassCard className="p-8 text-center space-y-3">
        <PageHeading>Unable to load workspace overview</PageHeading>
        <SupportingText>
          {overviewQuery.error instanceof Error
            ? overviewQuery.error.message
            : "An unexpected error occurred while loading workspace metrics."}
        </SupportingText>
        <div className="pt-2">
          <Button onClick={() => void overviewQuery.refetch()}>Retry</Button>
        </div>
      </GlassCard>
    );
  }

  if (!overviewQuery.data) {
    return (
      <EmptyState
        title="No workspace metrics yet"
        description="Operational metrics will appear once restaurant activity is recorded."
      />
    );
  }

  const kpis = overviewQuery.data.kpis;
  const currency = overviewQuery.data.currency || "USD";
  const recent_orders = overviewQuery.data.recent_orders ?? [];
  const recent_activity = overviewQuery.data.recent_activity ?? [];
  const fmt = (n: number) => `${currency} ${(n ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <PageHeading>Restaurant Overview</PageHeading>
          <SupportingText>
            Live performance metrics scoped to your authorized organization and branches.
          </SupportingText>
        </div>
        <Select
          aria-label="Date range"
          value={range}
          onChange={(e) => setRange(e.target.value)}
          className="sm:w-44"
          options={[
            { value: "today", label: "Today" },
            { value: "yesterday", label: "Yesterday" },
            { value: "7d", label: "Last 7 days" },
            { value: "30d", label: "Last 30 days" },
            { value: "month", label: "This month" },
          ]}
        />
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Gross Sales"
          value={fmt(kpis.todays_sales)}
          icon={<DollarSign className="h-4 w-4" />}
          trend={
            kpis.sales_change_pct !== null
              ? `${kpis.sales_change_pct >= 0 ? "+" : ""}${kpis.sales_change_pct}% vs previous period`
              : "No prior period baseline"
          }
        />
        <MetricCard
          label="Net Revenue"
          value={fmt(kpis.net_revenue)}
          icon={<TrendingUp className="h-4 w-4" />}
          trend={`Discounts: ${fmt(kpis.discounts)} · Tax: ${fmt(kpis.taxes)}`}
        />
        <MetricCard
          label="Total Orders"
          value={kpis.todays_orders}
          icon={<ShoppingBag className="h-4 w-4" />}
          trend={`Avg Order: ${fmt(kpis.average_order_value)}`}
        />
        <MetricCard
          label="Pending / Cancelled"
          value={`${kpis.pending_orders} / ${kpis.cancelled_orders}`}
          icon={kpis.cancelled_orders > 0 ? <XCircle className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
          trend="Real-time order queue"
        />
      </div>

      {/* Sales Analytics & Payment Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <AnalyticsCard
          title="Sales & Revenue Trend"
          subtitle="Aggregated by date from live order records"
          className="lg:col-span-2"
        >
          {salesQuery.isError ? (
            <EmptyState
              title="Unable to load sales trend"
              description="Please try again."
              action={<Button size="sm" variant="secondary" onClick={() => void salesQuery.refetch()}>Retry</Button>}
            />
          ) : (salesQuery.data?.series ?? []).length === 0 ? (
            <EmptyState
              title="No transactions in this period"
              description="Sales trends will appear automatically as orders are recorded."
            />
          ) : (
            <div className="space-y-3">
              {(salesQuery.data?.series ?? []).map((pt) => {
                const maxVal = Math.max(...(salesQuery.data?.series ?? []).map((s) => s.gross_sales), 1);
                const pct = Math.round((pt.gross_sales / maxVal) * 100);
                return (
                  <div key={pt.date}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="font-medium text-[var(--text-primary)]">{pt.date}</span>
                      <span className="text-[var(--text-muted)] tabular-nums">
                        {fmt(pt.gross_sales)} ({pt.orders} orders)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--accent-primary)]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </AnalyticsCard>

        <AnalyticsCard title="Payment Methods" subtitle="Gross collections by method">
          {salesQuery.isError ? (
            <p className="text-sm text-[var(--text-muted)]">Unable to load payment breakdown.</p>
          ) : (salesQuery.data?.payment_breakdown ?? []).length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">No payment records yet.</p>
          ) : (
            <div className="space-y-2.5">
              {(salesQuery.data?.payment_breakdown ?? []).map((p) => (
                <div
                  key={p.method}
                  className="flex items-center justify-between rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] px-3.5 py-2.5 text-sm"
                >
                  <span className="capitalize font-medium text-[var(--text-primary)]">{p.method}</span>
                  <span className="tabular-nums text-[var(--text-secondary)]">
                    {fmt(p.amount)} ({p.count})
                  </span>
                </div>
              ))}
            </div>
          )}
        </AnalyticsCard>
      </div>

      {/* Recent Orders & Staff Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GlassCard className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Recent Orders</h3>
            <Link to="/workspace/orders" className="text-xs font-medium text-[var(--accent-primary)]">
              View all
            </Link>
          </div>
          {recent_orders.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">No orders recorded in this period.</p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {recent_orders.slice(0, 6).map((ord) => (
                <div key={ord.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-medium text-[var(--text-primary)]">
                      #{ord.order_number} · {ord.branch_name}
                    </p>
                    <p className="text-xs text-[var(--text-muted)] capitalize">
                      {ord.order_type.replace(/_/g, " ")} · {currency} {ord.gross_amount}
                    </p>
                  </div>
                  <StatusBadge label={ord.status} tone={toneForStatus(ord.status)} />
                </div>
              ))}
            </div>
          )}
        </GlassCard>

        <ActivityCard
          title="Staff & Organization Activity"
          items={recent_activity.map((a) => ({
            id: a.id,
            title: a.description || a.event_type,
            subtitle: `${a.actor_email || "System"} · ${new Date(a.timestamp).toLocaleString()}`,
            badge: <StatusBadge label={a.resource_type} tone="info" />,
          }))}
        />
      </div>
    </div>
  );
};
