import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BarChart3,
  Clock,
  Flame,
  Maximize2,
  Minimize2,
  RefreshCw,
  Settings2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  Button,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  PageHeading,
  SearchInput,
  Select,
  StatusBadge,
  SupportingText,
  toneForStatus,
  useToast,
} from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { kitchenApi, KitchenTicket } from "@/services/kitchenApi";

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}

export const KitchenDisplayPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [stationFilter, setStationFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"chronological" | "priority">("chronological");
  const [compactMode, setCompactMode] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);

  const stationsQuery = useQuery({
    queryKey: ["kitchen-stations", activeOrg?.id, activeBranchId],
    queryFn: () => kitchenApi.listStations({ organization: activeOrg?.id, branch: activeBranchId }),
    enabled: Boolean(activeOrg?.id),
  });

  const ticketsQuery = useQuery({
    queryKey: [
      "kitchen-tickets",
      activeOrg?.id,
      activeBranchId,
      stationFilter,
      statusFilter,
      search,
      sort,
    ],
    queryFn: () =>
      kitchenApi.listTickets({
        organization: activeOrg?.id,
        branch: activeBranchId,
        station: stationFilter,
        status: statusFilter,
        search,
        sort,
      }),
    enabled: Boolean(activeOrg?.id),
    refetchInterval: 5000,
  });

  const itemActionMutation = useMutation({
    mutationFn: ({
      itemId,
      action,
    }: {
      itemId: string;
      action: "accept" | "start" | "ready" | "served";
    }) => kitchenApi.itemAction(itemId, action),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["kitchen-tickets"] });
    },
  });

  const ticketActionMutation = useMutation({
    mutationFn: ({
      ticketId,
      action,
      body,
    }: {
      ticketId: string;
      action: "accept" | "start" | "complete" | "priority";
      body?: Record<string, unknown>;
    }) => kitchenApi.ticketAction(ticketId, action, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["kitchen-tickets"] });
      pushToast({ tone: "success", title: "Kitchen ticket updated" });
    },
  });

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setFullscreen(false);
    }
  };

  const tickets = ticketsQuery.data || [];
  const activeCount = tickets.filter((t) =>
    ["new", "accepted", "preparing"].includes(t.status)
  ).length;
  const delayedCount = tickets.filter((t) => t.is_delayed).length;
  const readyCount = tickets.filter((t) => t.status === "ready").length;

  return (
    <div className="space-y-5">
      {/* KDS Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <PageHeading>Kitchen Display System</PageHeading>
          <SupportingText>
            Active: {activeCount} · Delayed: {delayedCount} · Ready: {readyCount} · Live 5s sync
          </SupportingText>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to="/workspace/kitchen/stations">
            <Button size="sm" variant="secondary">
              <Settings2 className="h-4 w-4" />
              Stations
            </Button>
          </Link>
          <Link to="/workspace/kitchen/analytics">
            <Button size="sm" variant="secondary">
              <BarChart3 className="h-4 w-4" />
              Analytics
            </Button>
          </Link>
          <Button size="sm" variant="secondary" onClick={() => setCompactMode((c) => !c)}>
            {compactMode ? "Card View" : "Compact View"}
          </Button>
          <Button
            size="icon"
            variant="secondary"
            aria-label="Toggle sound"
            onClick={() => setSoundEnabled((s) => !s)}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </Button>
          <Button size="icon" variant="secondary" aria-label="Fullscreen" onClick={toggleFullscreen}>
            {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </Button>
          <Button size="icon" variant="secondary" aria-label="Refresh" onClick={() => ticketsQuery.refetch()}>
            <RefreshCw className={`h-4 w-4 ${ticketsQuery.isFetching ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {/* Filters */}
      <GlassCard className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <SearchInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search order # or ticket #..."
        />
        <Select
          value={stationFilter}
          onChange={(e) => setStationFilter(e.target.value)}
          options={[
            { value: "", label: "All Stations" },
            ...(stationsQuery.data?.stations || []).map((s) => ({
              value: s.id,
              label: s.name,
            })),
          ]}
        />
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          options={[
            { value: "", label: "All Queue Statuses" },
            { value: "new", label: "New" },
            { value: "accepted", label: "Accepted" },
            { value: "preparing", label: "Preparing" },
            { value: "ready", label: "Ready" },
            { value: "completed", label: "Completed" },
          ]}
        />
        <Select
          value={sort}
          onChange={(e) => setSort(e.target.value as "chronological" | "priority")}
          options={[
            { value: "chronological", label: "Sort: Chronological" },
            { value: "priority", label: "Sort: Priority" },
          ]}
        />
      </GlassCard>

      {/* Ticket Queue */}
      {ticketsQuery.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : tickets.length === 0 ? (
        <GlassCard className="p-10">
          <EmptyState
            title="Kitchen queue is clear"
            description="New POS orders will automatically route to their assigned kitchen stations."
          />
        </GlassCard>
      ) : (
        <div
          className={
            compactMode
              ? "space-y-3"
              : "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start"
          }
        >
          {tickets.map((ticket: KitchenTicket) => (
            <GlassCard
              key={ticket.id}
              className={`p-5 space-y-4 border-2 ${
                ticket.is_delayed
                  ? "border-rose-400"
                  : ticket.priority === "urgent"
                    ? "border-amber-400"
                    : "border-[var(--border-subtle)]"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-[var(--text-primary)]">
                      {ticket.order_number}
                    </span>
                    <StatusBadge label={ticket.station_name} tone="info" />
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 capitalize">
                    {ticket.order_type.replace(/_/g, " ")}{" "}
                    {ticket.table_reference ? `· Table ${ticket.table_reference}` : ""}
                  </p>
                </div>

                <div className="flex flex-col items-end gap-1">
                  <StatusBadge label={ticket.status} tone={toneForStatus(ticket.status)} />
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-mono font-semibold ${
                      ticket.is_delayed ? "text-rose-600" : "text-[var(--text-secondary)]"
                    }`}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    {formatDuration(ticket.elapsed_seconds)} / {ticket.target_prep_minutes}m
                  </span>
                </div>
              </div>

              {(ticket.is_delayed || ticket.priority !== "normal") && (
                <div className="flex items-center gap-2 text-xs">
                  {ticket.is_delayed && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 font-medium text-rose-800">
                      <AlertTriangle className="h-3 w-3" />
                      Delayed
                    </span>
                  )}
                  {ticket.priority !== "normal" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 font-medium text-amber-800 capitalize">
                      <Flame className="h-3 w-3" />
                      {ticket.priority}
                    </span>
                  )}
                </div>
              )}

              {/* Items */}
              <div className="divide-y divide-[var(--border-subtle)]">
                {ticket.items.map((item) => (
                  <div key={item.id} className="py-2.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm text-[var(--text-primary)]">
                          {item.quantity}x {item.item_name_snapshot}{" "}
                          {item.variant_snapshot ? `(${item.variant_snapshot})` : ""}
                        </p>
                        {item.customizations_snapshot.length > 0 && (
                          <p className="text-xs text-[var(--text-muted)]">
                            {item.customizations_snapshot.join(", ")}
                          </p>
                        )}
                        {item.special_instructions && (
                          <p className="text-xs text-amber-700 font-medium">
                            Note: {item.special_instructions}
                          </p>
                        )}
                      </div>
                      <StatusBadge label={item.status} tone={toneForStatus(item.status)} />
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(item.status === "pending" || item.status === "accepted") && (
                        <Button
                          size="sm"
                          onClick={() =>
                            itemActionMutation.mutate({ itemId: item.id, action: "start" })
                          }
                        >
                          Start
                        </Button>
                      )}
                      {item.status === "preparing" && (
                        <Button
                          size="sm"
                          onClick={() =>
                            itemActionMutation.mutate({ itemId: item.id, action: "ready" })
                          }
                        >
                          Mark Ready
                        </Button>
                      )}
                      {item.status === "ready" && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            itemActionMutation.mutate({ itemId: item.id, action: "served" })
                          }
                        >
                          Served
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Ticket Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <div className="flex gap-1.5">
                  {ticket.status === "new" && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        ticketActionMutation.mutate({ ticketId: ticket.id, action: "accept" })
                      }
                    >
                      Accept All
                    </Button>
                  )}
                  {ticket.status === "ready" && (
                    <Button
                      size="sm"
                      onClick={() =>
                        ticketActionMutation.mutate({ ticketId: ticket.id, action: "complete" })
                      }
                    >
                      Complete Ticket
                    </Button>
                  )}
                </div>

                {ticket.priority !== "urgent" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      ticketActionMutation.mutate({
                        ticketId: ticket.id,
                        action: "priority",
                        body: { priority: "urgent", reason: "Kitchen expedite" },
                      })
                    }
                  >
                    Prioritize
                  </Button>
                )}
              </div>
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
};
