import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, GlassCard, StatusBadge, TextInput, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { inventoryApi } from "@/services/inventoryApi";
import { InventorySubNav } from "./InventoryShell";

export const InventoryBatchesPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const query = useQuery({
    queryKey: ["inventory-batches", orgId, activeBranchId],
    queryFn: () => inventoryApi.listBatches(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) =>
      inventoryApi.actionBatch(orgId!, id, action),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory-batches"] });
      qc.invalidateQueries({ queryKey: ["inventory-balances"] });
      pushToast({ title: "Batch updated", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Batch action failed", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Batches & Expiry (FEFO)</h1>
      <InventorySubNav />
      <GlassCard className="p-5">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-black/10 text-xs uppercase text-[var(--text-secondary)] dark:border-white/10">
              <tr>
                <th className="py-2 pr-3">Batch #</th>
                <th className="py-2 pr-3">Ingredient</th>
                <th className="py-2 pr-3">Location</th>
                <th className="py-2 pr-3 text-right">Remaining</th>
                <th className="py-2 pr-3">Expiry</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5 dark:divide-white/5">
              {(query.data || []).map((b: any) => (
                <tr key={b.id}>
                  <td className="py-2 pr-3 font-mono text-xs">{b.batch_number}</td>
                  <td className="py-2 pr-3 font-medium">{b.ingredient_name}</td>
                  <td className="py-2 pr-3 text-[var(--text-secondary)]">{b.location_name}</td>
                  <td className="py-2 pr-3 text-right font-mono">{b.remaining_quantity}</td>
                  <td className="py-2 pr-3">{b.expiry_date || "No expiry"}</td>
                  <td className="py-2 pr-3">
                    <StatusBadge
                      tone={b.status === "expired" ? "danger" : b.status === "expiring_soon" ? "warning" : "info"}
                      label={b.status.replace("_", " ")}
                    />
                  </td>
                  <td className="py-2 text-right space-x-1">
                    {b.status !== "disposed" && (
                      <>
                        <Button size="sm" variant="outline" onClick={() => actionMutation.mutate({ id: b.id, action: "quarantine" })}>
                          Quarantine
                        </Button>
                        <Button size="sm" variant="destructive" onClick={() => actionMutation.mutate({ id: b.id, action: "dispose" })}>
                          Dispose
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>
    </div>
  );
};

export const InventoryTransfersPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [srcLoc, setSrcLoc] = useState("");
  const [dstLoc, setDstLoc] = useState("");
  const [ingredientId, setIngredientId] = useState("");
  const [qty, setQty] = useState("");

  const trfQuery = useQuery({
    queryKey: ["inventory-transfers", orgId],
    queryFn: () => inventoryApi.listTransfers(orgId),
    enabled: Boolean(orgId),
  });
  const locQuery = useQuery({
    queryKey: ["inventory-locations", orgId],
    queryFn: () => inventoryApi.listLocations(orgId),
    enabled: Boolean(orgId),
  });
  const ingQuery = useQuery({
    queryKey: ["inventory-ingredients", orgId],
    queryFn: () => inventoryApi.listIngredients(orgId),
    enabled: Boolean(orgId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      inventoryApi.createTransfer(orgId!, {
        source_location: srcLoc,
        destination_location: dstLoc,
        items: [{ ingredient_id: ingredientId, requested_quantity: qty }],
      }),
    onSuccess: () => {
      setQty("");
      qc.invalidateQueries({ queryKey: ["inventory-transfers"] });
      pushToast({ title: "Transfer created", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Failed to create transfer", tone: "error" }),
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) =>
      inventoryApi.actionTransfer(orgId!, id, action),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory-transfers"] });
      qc.invalidateQueries({ queryKey: ["inventory-balances"] });
      pushToast({ title: "Transfer updated", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Transfer action failed", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Stock Transfers</h1>
      <InventorySubNav />
      <GlassCard className="p-5">
        <div className="grid gap-3 sm:grid-cols-5">
          <select value={srcLoc} onChange={(e) => setSrcLoc(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="">Source Location</option>
            {(locQuery.data || []).map((l) => <option key={l.id} value={l.id}>{l.branch_name} · {l.name}</option>)}
          </select>
          <select value={dstLoc} onChange={(e) => setDstLoc(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="">Destination Location</option>
            {(locQuery.data || []).map((l) => <option key={l.id} value={l.id}>{l.branch_name} · {l.name}</option>)}
          </select>
          <select value={ingredientId} onChange={(e) => setIngredientId(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="">Ingredient</option>
            {(ingQuery.data || []).map((i: any) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <TextInput placeholder="Qty (stock unit)" value={qty} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQty(e.target.value)} />
          <Button disabled={!srcLoc || !dstLoc || !ingredientId || !qty} onClick={() => createMutation.mutate()}>
            Create Transfer
          </Button>
        </div>
      </GlassCard>

      <GlassCard className="p-5 space-y-3">
        {(trfQuery.data || []).map((t: any) => (
          <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/5 bg-white/60 p-3 dark:border-white/10 dark:bg-white/5">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-semibold">{t.transfer_number}</span>
                <StatusBadge label={t.status.replace("_", " ")} />
              </div>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {t.source_branch_name} ({t.source_location_name}) → {t.destination_branch_name} ({t.destination_location_name})
              </p>
            </div>
            <div className="flex gap-2">
              {t.status === "draft" && <Button size="sm" variant="outline" onClick={() => actionMutation.mutate({ id: t.id, action: "submit" })}>Submit</Button>}
              {(t.status === "draft" || t.status === "submitted") && <Button size="sm" onClick={() => actionMutation.mutate({ id: t.id, action: "approve" })}>Approve</Button>}
              {t.status === "approved" && <Button size="sm" onClick={() => actionMutation.mutate({ id: t.id, action: "dispatch" })}>Dispatch</Button>}
              {(t.status === "dispatched" || t.status === "partially_received") && (
                <Button size="sm" onClick={() => actionMutation.mutate({ id: t.id, action: "receive" })}>Receive All</Button>
              )}
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const InventoryWastagePage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [locationId, setLocationId] = useState("");
  const [ingredientId, setIngredientId] = useState("");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("spoilage");

  const wastageQuery = useQuery({
    queryKey: ["inventory-wastage", orgId, activeBranchId],
    queryFn: () => inventoryApi.listWastage(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });
  const locQuery = useQuery({
    queryKey: ["inventory-locations", orgId, activeBranchId],
    queryFn: () => inventoryApi.listLocations(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });
  const ingQuery = useQuery({
    queryKey: ["inventory-ingredients", orgId],
    queryFn: () => inventoryApi.listIngredients(orgId),
    enabled: Boolean(orgId),
  });

  const recordMutation = useMutation({
    mutationFn: () =>
      inventoryApi.recordWastage(orgId!, {
        location: locationId,
        ingredient: ingredientId,
        quantity: qty,
        reason,
      }),
    onSuccess: () => {
      setQty("");
      qc.invalidateQueries({ queryKey: ["inventory-wastage"] });
      qc.invalidateQueries({ queryKey: ["inventory-balances"] });
      pushToast({ title: "Wastage recorded", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Failed to record wastage", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Wastage & Stock Loss</h1>
      <InventorySubNav />
      <GlassCard className="p-5">
        <div className="grid gap-3 sm:grid-cols-5">
          <select value={locationId} onChange={(e) => setLocationId(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="">Location</option>
            {(locQuery.data || []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <select value={ingredientId} onChange={(e) => setIngredientId(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="">Ingredient</option>
            {(ingQuery.data || []).map((i: any) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <TextInput placeholder="Qty (stock unit)" value={qty} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQty(e.target.value)} />
          <select value={reason} onChange={(e) => setReason(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="spoilage">Spoilage</option>
            <option value="expired">Expired</option>
            <option value="prep_waste">Prep Waste</option>
            <option value="overproduction">Overproduction</option>
            <option value="damaged">Damaged</option>
            <option value="other">Other</option>
          </select>
          <Button disabled={!locationId || !ingredientId || !qty} onClick={() => recordMutation.mutate()}>
            Record Wastage
          </Button>
        </div>
      </GlassCard>

      <GlassCard className="p-5">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-black/10 text-xs uppercase text-[var(--text-secondary)] dark:border-white/10">
              <tr>
                <th className="py-2 pr-3">Ingredient</th>
                <th className="py-2 pr-3">Location</th>
                <th className="py-2 pr-3">Reason</th>
                <th className="py-2 pr-3 text-right">Qty</th>
                <th className="py-2 text-right">Est. Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5 dark:divide-white/5">
              {(wastageQuery.data || []).map((w: any) => (
                <tr key={w.id}>
                  <td className="py-2 pr-3 font-medium">{w.ingredient_name}</td>
                  <td className="py-2 pr-3">{w.location_name}</td>
                  <td className="py-2 pr-3"><StatusBadge tone="warning" label={w.reason} /></td>
                  <td className="py-2 pr-3 text-right font-mono">{w.quantity} {w.unit}</td>
                  <td className="py-2 text-right font-mono">₹{w.estimated_cost}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>
    </div>
  );
};

export const InventoryValuationPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const valQuery = useQuery({
    queryKey: ["inventory-valuation", orgId, activeBranchId],
    queryFn: () => inventoryApi.getValuation(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });

  const snapMutation = useMutation({
    mutationFn: () => inventoryApi.createValuationSnapshot(orgId!, activeBranchId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory-valuation"] });
      pushToast({ title: "Valuation snapshot recorded", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Inventory Valuation</h1>
        <Button onClick={() => snapMutation.mutate()}>Capture Snapshot</Button>
      </div>
      <InventorySubNav />
      {valQuery.data && (
        <div className="grid gap-6 lg:grid-cols-2">
          <GlassCard className="p-5">
            <p className="text-xs uppercase text-[var(--text-secondary)]">Active Costing Policy</p>
            <p className="mt-1 text-2xl font-semibold">{valQuery.data.costing_method.toUpperCase()}</p>
            <p className="mt-3 text-xs uppercase text-[var(--text-secondary)]">Total Valuation</p>
            <p className="mt-1 text-3xl font-bold text-[var(--accent-primary)]">₹{valQuery.data.total_value}</p>
          </GlassCard>
          <GlassCard className="p-5">
            <h2 className="mb-3 text-sm font-semibold">Valuation Snapshots</h2>
            <div className="space-y-2">
              {(valQuery.data.snapshots || []).map((s: any) => (
                <div key={s.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/50 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
                  <span>{s.snapshot_date} ({s.costing_method.toUpperCase()})</span>
                  <span className="font-mono font-semibold">₹{s.total_value}</span>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      )}
    </div>
  );
};

export const InventorySettingsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const query = useQuery({
    queryKey: ["inventory-settings", orgId],
    queryFn: () => inventoryApi.getSettings(orgId),
    enabled: Boolean(orgId),
  });

  const [form, setForm] = useState<Record<string, any>>({});
  useEffect(() => {
    if (query.data) setForm(query.data);
  }, [query.data]);

  const saveMutation = useMutation({
    mutationFn: () => inventoryApi.updateSettings(orgId!, form),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory-settings"] });
      pushToast({ title: "Inventory policy saved", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Inventory Settings & Policy</h1>
      <InventorySubNav />
      <GlassCard className="max-w-2xl space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">Costing Method</label>
            <select
              value={form.default_costing_method || "wac"}
              onChange={(e) => setForm({ ...form, default_costing_method: e.target.value })}
              className="h-10 w-full rounded-xl border border-black/10 bg-white/80 px-3 text-sm dark:border-white/15 dark:bg-slate-900"
            >
              <option value="wac">Weighted Average Cost (WAC)</option>
              <option value="fifo">First In, First Out (FIFO)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">Recipe Consumption Trigger</label>
            <select
              value={form.consumption_trigger || "kitchen_start"}
              onChange={(e) => setForm({ ...form, consumption_trigger: e.target.value })}
              className="h-10 w-full rounded-xl border border-black/10 bg-white/80 px-3 text-sm dark:border-white/15 dark:bg-slate-900"
            >
              <option value="kitchen_start">Kitchen Preparation Start (Default)</option>
              <option value="kitchen_ready">Kitchen Item Ready</option>
              <option value="order_placed">POS Order Placed</option>
            </select>
          </div>
        </div>
        <div className="space-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={Boolean(form.allow_negative_stock)}
              onChange={(e) => setForm({ ...form, allow_negative_stock: e.target.checked })}
            />
            Allow negative stock (controlled policy)
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={Boolean(form.separation_of_duties)}
              onChange={(e) => setForm({ ...form, separation_of_duties: e.target.checked })}
            />
            Enforce separation of duties on adjustment approvals
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={Boolean(form.auto_reverse_on_cancel)}
              onChange={(e) => setForm({ ...form, auto_reverse_on_cancel: e.target.checked })}
            />
            Auto-reverse recipe consumption on order cancellation
          </label>
        </div>
        <Button onClick={() => saveMutation.mutate()}>Save Inventory Policy</Button>
      </GlassCard>
    </div>
  );
};
