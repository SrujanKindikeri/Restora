import React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Building2,
  CreditCard,
  DollarSign,
  GitBranch,
  ShieldAlert,
  Store,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui";
import {
  GlassCard,
  LoadingSkeleton,
  StatusBadge,
  toneForStatus,
} from "@/components/ui/GlassPrimitives";
import { platformAdminApi } from "@/services/platformAdminApi";

export const OverviewPage: React.FC = () => {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["platform-overview"],
    queryFn: platformAdminApi.getOverview,
    refetchInterval: 30000,
    retry: 1,
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold text-slate-900">Platform Overview</h1>
        <LoadingSkeleton rows={6} />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <GlassCard className="p-6 space-y-3">
        <p className="text-sm text-rose-700">
          {error instanceof Error
            ? error.message
            : "Unable to load platform overview metrics. Please verify backend connectivity."}
        </p>
        <Button size="sm" onClick={() => void refetch()}>
          Retry
        </Button>
      </GlassCard>
    );
  }

  const {
    metrics,
    system_health,
    recent_activity = [],
    recent_security_events = [],
    org_status_breakdown = [],
  } = data;

  const kpis = [
    { label: "Total Organizations", value: metrics.total_organizations, icon: Building2 },
    { label: "Total Restaurants", value: metrics.total_restaurants, icon: Store },
    { label: "Total Branches", value: metrics.total_branches, icon: GitBranch },
    { label: "Registered Users", value: metrics.total_users, icon: Users },
    { label: "Active Subscriptions", value: metrics.active_subscriptions, icon: CreditCard },
    { label: "Trial Subscriptions", value: metrics.trial_subscriptions, icon: Activity },
    { label: "Suspended Orgs", value: metrics.suspended_organizations, icon: ShieldAlert },
    {
      label: "Monthly Recurring Rev",
      value: `$${Number(metrics.monthly_recurring_revenue || 0).toLocaleString()}`,
      icon: DollarSign,
    },
  ];

  const services = [
    { name: "Platform API", health: system_health?.api },
    { name: "MongoDB Atlas", health: system_health?.mongodb },
    { name: "Redis Queue", health: system_health?.redis },
    { name: "Background Workers", health: system_health?.celery },
  ].filter((svc): svc is { name: string; health: NonNullable<typeof svc.health> } => Boolean(svc.health));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Platform Overview
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Real-time operational metrics across all Restora tenants and services.
          </p>
        </div>
        <StatusBadge
          label={`API ${system_health.api.status}`}
          tone={toneForStatus(system_health.api.status)}
        />
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <GlassCard key={kpi.label} interactive className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{kpi.label}</span>
                <div className="h-8 w-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600">
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">
                {kpi.value}
              </p>
            </GlassCard>
          );
        })}
      </div>

      {/* System Health + Org Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <GlassCard className="p-5 lg:col-span-2">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">System Service Status</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {services.map((svc) => (
              <div
                key={svc.name}
                className="rounded-xl border border-slate-900/[0.06] bg-white/60 p-3.5 flex items-center justify-between"
              >
                <span className="text-sm font-medium text-slate-800">{svc.name}</span>
                <StatusBadge label={svc.health.status} tone={toneForStatus(svc.health.status)} />
              </div>
            ))}
          </div>
        </GlassCard>

        <GlassCard className="p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Organization Distribution</h2>
          {org_status_breakdown.length === 0 ? (
            <p className="text-sm text-slate-500">No organizations provisioned yet.</p>
          ) : (
            <div className="space-y-3">
              {org_status_breakdown.map((item) => {
                const pct =
                  metrics.total_organizations > 0
                    ? Math.round((item.count / metrics.total_organizations) * 100)
                    : 0;
                return (
                  <div key={item.status}>
                    <div className="flex justify-between text-xs font-medium mb-1">
                      <span className="capitalize text-slate-700">{item.status}</span>
                      <span className="text-slate-500">
                        {item.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-slate-900 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </GlassCard>
      </div>

      {/* Recent Activity & Security Events */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GlassCard className="p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Recent Platform Activity</h2>
          {recent_activity.length === 0 ? (
            <p className="text-sm text-slate-500">No audit events recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-900/[0.06]">
              {recent_activity.slice(0, 6).map((act) => (
                <div key={act.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-800 truncate">
                      {act.action.replace(/_/g, " ")}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {act.actor_email || "System"} · {act.resource_type}
                    </p>
                  </div>
                  <StatusBadge label={act.severity} tone={toneForStatus(act.severity)} />
                </div>
              ))}
            </div>
          )}
        </GlassCard>

        <GlassCard className="p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Recent Security Events</h2>
          {recent_security_events.length === 0 ? (
            <p className="text-sm text-slate-500">No failed authentication attempts recorded.</p>
          ) : (
            <div className="divide-y divide-slate-900/[0.06]">
              {recent_security_events.slice(0, 6).map((ev) => (
                <div key={ev.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-800 truncate">{ev.email}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {ev.failure_reason || "Failed login"} · {ev.ip_address || "Unknown IP"}
                    </p>
                  </div>
                  <StatusBadge label="failed" tone="danger" />
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
};
