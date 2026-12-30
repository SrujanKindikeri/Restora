import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import {
  Button,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  MetricCard,
  Modal,
  PageHeading,
  StatusBadge,
  SupportingText,
  TextInput,
  useToast,
} from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { kitchenApi } from "@/services/kitchenApi";

export const KitchenStationsPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", code: "", default_prep_minutes: "12" });

  const { data, isLoading } = useQuery({
    queryKey: ["kitchen-stations", activeOrg?.id, activeBranchId],
    queryFn: () => kitchenApi.listStations({ organization: activeOrg?.id, branch: activeBranchId }),
    enabled: Boolean(activeOrg?.id),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      kitchenApi.createStation(
        { organization: activeOrg?.id, branch: activeBranchId },
        {
          name: form.name,
          code: form.code,
          default_prep_minutes: Number(form.default_prep_minutes),
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["kitchen-stations"] });
      setOpen(false);
      setForm({ name: "", code: "", default_prep_minutes: "12" });
      pushToast({ tone: "success", title: "Kitchen station created" });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <PageHeading>Kitchen Stations & Routing</PageHeading>
          <SupportingText>Configure preparation stations and item routing targets.</SupportingText>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          New Station
        </Button>
      </div>

      <GlassCard className="p-5">
        {isLoading ? (
          <LoadingSkeleton rows={3} />
        ) : !data || data.stations.length === 0 ? (
          <EmptyState
            title="No kitchen stations"
            description="Create stations (e.g. Grill, Fryer, Beverage) to route POS items."
          />
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {data.stations.map((s) => (
              <div key={s.id} className="py-3 flex items-center justify-between">
                <div>
                  <p className="font-semibold text-[var(--text-primary)]">
                    {s.name} ({s.code})
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">
                    Default prep target: {s.default_prep_minutes} mins
                  </p>
                </div>
                <StatusBadge label={s.is_default ? "Default" : "Active"} tone="success" />
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      <Modal open={open} onClose={() => setOpen(false)} title="Create Kitchen Station">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <TextInput label="Station Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Grill" required />
          <TextInput label="Code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="GRL" required />
          <TextInput label="Default Prep Minutes" type="number" value={form.default_prep_minutes} onChange={(e) => setForm({ ...form, default_prep_minutes: e.target.value })} required />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createMutation.isPending}>Create</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const KitchenAnalyticsPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { data, isLoading } = useQuery({
    queryKey: ["kitchen-analytics", activeOrg?.id, activeBranchId],
    queryFn: () => kitchenApi.getAnalytics({ organization: activeOrg?.id, branch: activeBranchId }),
    enabled: Boolean(activeOrg?.id),
  });

  if (isLoading || !data) return <LoadingSkeleton rows={4} />;

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>Kitchen Performance Analytics</PageHeading>
        <SupportingText>Real preparation times, station workload, and on-time completion.</SupportingText>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard label="Total Tickets" value={data.total_tickets} />
        <MetricCard label="Avg Prep Time" value={`${data.avg_prep_minutes}m`} />
        <MetricCard label="On-Time Completion" value={`${data.on_time_percentage}%`} />
        <MetricCard label="Delayed Tickets" value={`${data.delayed_tickets} (${data.delayed_percentage}%)`} />
      </div>

      <GlassCard className="p-5">
        <h3 className="text-sm font-semibold mb-3">Workload by Station</h3>
        {data.by_station.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">No station tickets recorded yet.</p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {data.by_station.map((row, idx) => (
              <div key={idx} className="py-2.5 flex justify-between text-sm">
                <span className="font-medium">{row.station__name}</span>
                <span className="text-[var(--text-muted)]">
                  {row.total} tickets · {row.delayed} delayed
                </span>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};
