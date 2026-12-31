import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Boxes, ClipboardCheck, PackagePlus, TrendingDown } from "lucide-react";
import { Button, EmptyState, GlassCard, LoadingSkeleton, MetricCard, StatusBadge, TextInput, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { inventoryApi } from "@/services/inventoryApi";
import { InventorySubNav } from "./InventoryShell";

export const InventoryDashboardPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [locName, setLocName] = useState("");
  const [locCode, setLocCode] = useState("");
  const [locType, setLocType] = useState("main");

  const dashQuery = useQuery({
    queryKey: ["inventory-dashboard", orgId, activeBranchId],
    queryFn: () => inventoryApi.getDashboard(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });

  const locQuery = useQuery({
    queryKey: ["inventory-locations", orgId, activeBranchId],
    queryFn: () => inventoryApi.listLocations(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });

  const createLocMutation = useMutation({
    mutationFn: () =>
      inventoryApi.createLocation(orgId!, {
        name: locName,
        code: locCode,
        location_type: locType,
        branch: activeBranchId || undefined,
        is_default: (locQuery.data || []).length === 0,
      }),
    onSuccess: () => {
      setLocName("");
      setLocCode("");
      qc.invalidateQueries({ queryKey: ["inventory-locations"] });
      pushToast({ title: "Storage location created", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Failed to create location", tone: "error" }),
  });

  const ackMutation = useMutation({
    mutationFn: (id: string) => inventoryApi.acknowledgeAlert(orgId!, id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory-dashboard"] });
      pushToast({ title: "Alert acknowledged", tone: "success" });
    },
  });

  const d = dashQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Inventory & Procurement
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Real-time stock ledger, batch expiry, supplier purchasing, and recipe consumption.
          </p>
        </div>
      </div>

      <InventorySubNav />

      {dashQuery.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : dashQuery.isError ? (
        <GlassCard className="p-8">
          <EmptyState
            title="Unable to load inventory dashboard"
            description={dashQuery.error instanceof Error ? dashQuery.error.message : "Request failed."}
            action={<Button size="sm" onClick={() => void dashQuery.refetch()}>Retry</Button>}
          />
        </GlassCard>
      ) : d ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard label="Inventory Value" value={`₹${d.total_inventory_value ?? "0.00"}`} icon={<Boxes className="h-4 w-4" />} />
            <MetricCard
              label="Low / Out of Stock"
              value={`${d.low_stock_count ?? 0} / ${d.out_of_stock_count ?? 0}`}
              icon={<AlertTriangle className="h-4 w-4 text-amber-500" />}
            />
            <MetricCard
              label="Pending POs"
              value={String(d.pending_purchase_orders ?? 0)}
              icon={<ClipboardCheck className="h-4 w-4" />}
            />
            <MetricCard
              label="Wastage Value"
              value={`₹${d.wastage_value ?? "0.00"}`}
              icon={<TrendingDown className="h-4 w-4 text-rose-500" />}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <GlassCard className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">Active Stock & Expiry Alerts</h2>
                <StatusBadge
                  tone={(d.active_alerts ?? []).length ? "warning" : "success"}
                  label={`${(d.active_alerts ?? []).length} Open`}
                />
              </div>
              {(d.active_alerts ?? []).length === 0 ? (
                <EmptyState
                  title="No active inventory alerts"
                  description="All tracked ingredients and batches are within thresholds."
                />
              ) : (
                <div className="space-y-2.5">
                  {(d.active_alerts ?? []).map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-black/5 bg-white/60 p-3 dark:border-white/10 dark:bg-white/5"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <StatusBadge
                            tone={a.alert_type === "out_of_stock" || a.alert_type === "expired" ? "danger" : "warning"}
                            label={a.alert_type.replace("_", " ")}
                          />
                          <span className="text-sm font-medium text-[var(--text-primary)]">{a.ingredient_name}</span>
                        </div>
                        <p className="mt-1 text-xs text-[var(--text-secondary)]">{a.message}</p>
                      </div>
                      {a.status === "active" && (
                        <Button size="sm" variant="outline" onClick={() => ackMutation.mutate(a.id)}>
                          Acknowledge
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>

            <GlassCard className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">Storage Locations</h2>
                <StatusBadge label={`${(locQuery.data || []).length} Locations`} />
              </div>
              <div className="mb-4 grid gap-2 sm:grid-cols-3">
                <TextInput placeholder="Location name" value={locName} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLocName(e.target.value)} />
                <TextInput placeholder="Code (e.g. MAIN)" value={locCode} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLocCode(e.target.value)} />
                <div className="flex gap-2">
                  <select
                    value={locType}
                    onChange={(e) => setLocType(e.target.value)}
                    className="h-10 w-full rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900"
                  >
                    <option value="main">Main</option>
                    <option value="refrigerator">Refrigerator</option>
                    <option value="freezer">Freezer</option>
                    <option value="dry">Dry</option>
                    <option value="kitchen">Kitchen</option>
                    <option value="bar">Bar</option>
                  </select>
                  <Button
                    size="sm"
                    disabled={!locName || !locCode || createLocMutation.isPending}
                    onClick={() => createLocMutation.mutate()}
                  >
                    <PackagePlus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <div className="space-y-2">
                {(locQuery.data || []).map((loc) => (
                  <div
                    key={loc.id}
                    className="flex items-center justify-between rounded-xl border border-black/5 bg-white/50 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5"
                  >
                    <div>
                      <span className="font-medium text-[var(--text-primary)]">{loc.name}</span>
                      <span className="ml-2 text-xs text-[var(--text-secondary)]">({loc.code})</span>
                    </div>
                    <StatusBadge label={loc.location_type} />
                  </div>
                ))}
              </div>
            </GlassCard>
          </div>

          <GlassCard className="p-5">
            <h2 className="mb-3 text-base font-semibold text-[var(--text-primary)]">Recent Stock Movements</h2>
            {d.recent_movements.length === 0 ? (
              <EmptyState title="No movements recorded yet" description="Post initial stock or receive a GRN to begin the ledger." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-black/10 text-xs uppercase text-[var(--text-secondary)] dark:border-white/10">
                    <tr>
                      <th className="py-2 pr-3">Ingredient</th>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Location</th>
                      <th className="py-2 pr-3 text-right">Delta</th>
                      <th className="py-2 pr-3 text-right">Balance</th>
                      <th className="py-2 text-right">Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/5 dark:divide-white/5">
                    {d.recent_movements.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">{m.ingredient_name}</td>
                        <td className="py-2 pr-3">
                          <StatusBadge label={m.movement_type.replace("_", " ")} />
                        </td>
                        <td className="py-2 pr-3 text-[var(--text-secondary)]">{m.location_name}</td>
                        <td className="py-2 pr-3 text-right font-mono">{m.quantity_delta}</td>
                        <td className="py-2 pr-3 text-right font-mono">{m.resulting_balance}</td>
                        <td className="py-2 text-right font-mono">₹{m.total_value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </>
      ) : null}
    </div>
  );
};
