import React from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import {
  Button,
  GlassCard,
  LoadingSkeleton,
  StatusBadge,
  toneForStatus,
} from "@/components/ui/GlassPrimitives";
import { platformAdminApi } from "@/services/platformAdminApi";

export const LiveOperationsPage: React.FC = () => {
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["live-operations"],
    queryFn: platformAdminApi.getLiveOperations,
    refetchInterval: 15000,
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Live Operations
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Real-time infrastructure connectivity and background outbox health.
          </p>
        </div>
        <Button variant="secondary" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {isLoading || !data ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Object.entries(data.services).map(([name, svc]) => (
              <GlassCard key={name} className="p-5 flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                    Service
                  </p>
                  <p className="text-base font-semibold text-slate-900 capitalize mt-0.5">{name}</p>
                </div>
                <StatusBadge label={svc.status} tone={toneForStatus(svc.status)} />
              </GlassCard>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <GlassCard className="p-5">
              <p className="text-xs font-medium text-slate-500">Outbox Pending</p>
              <p className="mt-2 text-2xl font-semibold text-slate-900">{data.outbox.pending}</p>
            </GlassCard>
            <GlassCard className="p-5">
              <p className="text-xs font-medium text-slate-500">Outbox Published</p>
              <p className="mt-2 text-2xl font-semibold text-emerald-700">
                {data.outbox.published}
              </p>
            </GlassCard>
            <GlassCard className="p-5">
              <p className="text-xs font-medium text-slate-500">Outbox Failed</p>
              <p className="mt-2 text-2xl font-semibold text-rose-700">{data.outbox.failed}</p>
            </GlassCard>
          </div>
        </>
      )}
    </div>
  );
};
