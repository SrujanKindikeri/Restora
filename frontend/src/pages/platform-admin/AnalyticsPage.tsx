import React from "react";
import { useQuery } from "@tanstack/react-query";
import { GlassCard, LoadingSkeleton, StatusBadge } from "@/components/ui/GlassPrimitives";
import { platformAdminApi } from "@/services/platformAdminApi";

export const AnalyticsPage: React.FC = () => {
  const { data, isLoading } = useQuery({
    queryKey: ["platform-analytics"],
    queryFn: platformAdminApi.getAnalytics,
  });

  if (isLoading || !data) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold text-slate-900">Platform Analytics</h1>
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Platform Analytics
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Aggregated read-model projections and outbox event pipeline metrics.
          </p>
        </div>
        <StatusBadge
          label={data.metrics.source === "mongodb_projection" ? "MongoDB Projection" : "PostgreSQL Live"}
          tone="info"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <GlassCard className="p-5">
          <p className="text-xs font-medium text-slate-500">Outbox Events Published</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{data.outbox_published}</p>
        </GlassCard>
        <GlassCard className="p-5">
          <p className="text-xs font-medium text-slate-500">Outbox Events Pending</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{data.outbox_pending}</p>
        </GlassCard>
        <GlassCard className="p-5">
          <p className="text-xs font-medium text-slate-500">Monthly Recurring Revenue</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900">
            ${data.metrics.monthly_recurring_revenue.toLocaleString()}
          </p>
        </GlassCard>
      </div>

      <GlassCard className="p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-3">Subscription Plan Distribution</h2>
        {data.plans_summary.length === 0 ? (
          <p className="text-sm text-slate-500">No subscription data available yet.</p>
        ) : (
          <div className="space-y-2">
            {data.plans_summary.map((row, i) => (
              <div
                key={i}
                className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-2.5 text-sm"
              >
                <span className="font-medium text-slate-800">
                  {row.plan__name} ({row.status})
                </span>
                <span className="font-semibold text-slate-900">{row.count}</span>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};
