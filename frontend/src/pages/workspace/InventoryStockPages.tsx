import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, EmptyState, GlassCard, StatusBadge, TextInput, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { inventoryApi } from "@/services/inventoryApi";
import { InventorySubNav } from "./InventoryShell";

export const InventoryIngredientsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [baseUnit, setBaseUnit] = useState("g");
  const [purchaseUnit, setPurchaseUnit] = useState("kg");
  const [minThreshold, setMinThreshold] = useState("500");
  const reorderQty = "2000";

  const query = useQuery({
    queryKey: ["inventory-ingredients", orgId],
    queryFn: () => inventoryApi.listIngredients(orgId),
    enabled: Boolean(orgId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      inventoryApi.upsertIngredientProfile(orgId!, {
        name,
        code,
        base_unit: baseUnit,
        stock_unit: baseUnit,
        purchase_unit: purchaseUnit,
        min_stock_threshold: minThreshold,
        reorder_quantity: reorderQty,
      }),
    onSuccess: () => {
      setName("");
      setCode("");
      qc.invalidateQueries({ queryKey: ["inventory-ingredients"] });
      pushToast({ title: "Ingredient & inventory profile saved", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Error saving ingredient", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Inventory Ingredients</h1>
      <InventorySubNav />
      <GlassCard className="p-5">
        <h2 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">Add / Configure Ingredient</h2>
        <div className="grid gap-3 sm:grid-cols-6">
          <TextInput placeholder="Name" value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} />
          <TextInput placeholder="SKU / Code" value={code} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value)} />
          <select
            value={baseUnit}
            onChange={(e) => setBaseUnit(e.target.value)}
            className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900"
          >
            <option value="g">Stock: g</option>
            <option value="kg">Stock: kg</option>
            <option value="ml">Stock: ml</option>
            <option value="l">Stock: l</option>
            <option value="pcs">Stock: pcs</option>
          </select>
          <select
            value={purchaseUnit}
            onChange={(e) => setPurchaseUnit(e.target.value)}
            className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900"
          >
            <option value="kg">Buy: kg</option>
            <option value="g">Buy: g</option>
            <option value="l">Buy: l</option>
            <option value="ml">Buy: ml</option>
            <option value="pcs">Buy: pcs</option>
            <option value="box">Buy: box</option>
          </select>
          <TextInput placeholder="Min Threshold" value={minThreshold} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setMinThreshold(e.target.value)} />
          <Button disabled={!name || !code || createMutation.isPending} onClick={() => createMutation.mutate()}>
            Save Item
          </Button>
        </div>
      </GlassCard>

      <GlassCard className="p-5">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-black/10 text-xs uppercase text-[var(--text-secondary)] dark:border-white/10">
              <tr>
                <th className="py-2 pr-3">Name</th>
                <th className="py-2 pr-3">Code</th>
                <th className="py-2 pr-3">Purchase / Stock Unit</th>
                <th className="py-2 pr-3 text-right">Min Threshold</th>
                <th className="py-2 text-right">Reorder Qty</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5 dark:divide-white/5">
              {(query.data || []).map((item: any) => (
                <tr key={item.id}>
                  <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">{item.name}</td>
                  <td className="py-2 pr-3 font-mono text-xs">{item.code}</td>
                  <td className="py-2 pr-3">
                    <StatusBadge label={item.profile?.purchase_unit || item.base_unit} /> →{" "}
                    <StatusBadge label={item.profile?.stock_unit || item.base_unit} />
                  </td>
                  <td className="py-2 pr-3 text-right font-mono">{item.profile?.min_stock_threshold ?? "0"}</td>
                  <td className="py-2 text-right font-mono">{item.profile?.reorder_quantity ?? "0"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>
    </div>
  );
};

export const InventoryStockPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [locationId, setLocationId] = useState("");
  const [ingredientId, setIngredientId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("g");
  const [unitCost, setUnitCost] = useState("");

  const balancesQuery = useQuery({
    queryKey: ["inventory-balances", orgId, activeBranchId],
    queryFn: () => inventoryApi.listBalances(orgId, activeBranchId),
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

  const initMutation = useMutation({
    mutationFn: () =>
      inventoryApi.createMovement(orgId!, {
        location: locationId,
        ingredient: ingredientId,
        movement_type: "initial_stock",
        quantity,
        unit,
        unit_cost: unitCost || undefined,
        reason: "Initial stock entry",
      }),
    onSuccess: () => {
      setQuantity("");
      qc.invalidateQueries({ queryKey: ["inventory-balances"] });
      qc.invalidateQueries({ queryKey: ["inventory-movements"] });
      pushToast({ title: "Stock posted to ledger", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Failed to post stock", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Stock Levels</h1>
      <InventorySubNav />

      <GlassCard className="p-5">
        <h2 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">Post Initial / Direct Stock Entry</h2>
        <div className="grid gap-3 sm:grid-cols-6">
          <select
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900"
          >
            <option value="">Select Location</option>
            {(locQuery.data || []).map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>
          <select
            value={ingredientId}
            onChange={(e) => setIngredientId(e.target.value)}
            className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900"
          >
            <option value="">Select Ingredient</option>
            {(ingQuery.data || []).map((i: any) => (
              <option key={i.id} value={i.id}>{i.name}</option>
            ))}
          </select>
          <TextInput placeholder="Quantity" value={quantity} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuantity(e.target.value)} />
          <select
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900"
          >
            <option value="g">g</option>
            <option value="kg">kg</option>
            <option value="ml">ml</option>
            <option value="l">l</option>
            <option value="pcs">pcs</option>
          </select>
          <TextInput placeholder="Unit Cost (₹)" value={unitCost} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setUnitCost(e.target.value)} />
          <Button disabled={!locationId || !ingredientId || !quantity} onClick={() => initMutation.mutate()}>
            Post Stock
          </Button>
        </div>
      </GlassCard>

      <GlassCard className="p-5">
        {(balancesQuery.data || []).length === 0 ? (
          <EmptyState title="No stock balances" description="Post initial stock or receive a purchase order." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-black/10 text-xs uppercase text-[var(--text-secondary)] dark:border-white/10">
                <tr>
                  <th className="py-2 pr-3">Ingredient</th>
                  <th className="py-2 pr-3">Branch / Location</th>
                  <th className="py-2 pr-3 text-right">On Hand</th>
                  <th className="py-2 pr-3 text-right">Incoming</th>
                  <th className="py-2 pr-3 text-right">Avg Cost</th>
                  <th className="py-2 text-right">Total Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5 dark:divide-white/5">
                {(balancesQuery.data || []).map((b) => (
                  <tr key={b.id}>
                    <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">{b.ingredient_name}</td>
                    <td className="py-2 pr-3 text-[var(--text-secondary)]">{b.branch_name} · {b.location_name}</td>
                    <td className="py-2 pr-3 text-right font-mono">{b.on_hand_quantity} {b.stock_unit}</td>
                    <td className="py-2 pr-3 text-right font-mono">{b.incoming_quantity}</td>
                    <td className="py-2 pr-3 text-right font-mono">₹{b.average_unit_cost}</td>
                    <td className="py-2 text-right font-mono font-medium">₹{b.total_value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
};

export const InventoryMovementsPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;
  const [mType, setMType] = useState("");

  const query = useQuery({
    queryKey: ["inventory-movements", orgId, activeBranchId, mType],
    queryFn: () => inventoryApi.listMovements(orgId, activeBranchId, mType || undefined),
    enabled: Boolean(orgId),
  });

  const reverseMutation = useMutation({
    mutationFn: (id: string) => inventoryApi.reverseMovement(orgId!, id, "Manual ledger reversal"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory-movements"] });
      qc.invalidateQueries({ queryKey: ["inventory-balances"] });
      pushToast({ title: "Reversal movement posted", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Cannot reverse movement", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Immutable Stock Movement Ledger</h1>
        <select
          value={mType}
          onChange={(e) => setMType(e.target.value)}
          className="h-10 rounded-xl border border-black/10 bg-white/80 px-3 text-sm dark:border-white/15 dark:bg-slate-900"
        >
          <option value="">All Movement Types</option>
          <option value="goods_received">Goods Received</option>
          <option value="recipe_consumption">Recipe Consumption</option>
          <option value="manual_adjustment">Manual Adjustment</option>
          <option value="transfer_out">Transfer Out</option>
          <option value="transfer_in">Transfer In</option>
          <option value="wastage">Wastage</option>
          <option value="reversal">Reversal</option>
        </select>
      </div>
      <InventorySubNav />
      <GlassCard className="p-5">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-black/10 text-xs uppercase text-[var(--text-secondary)] dark:border-white/10">
              <tr>
                <th className="py-2 pr-3">Ingredient</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Location</th>
                <th className="py-2 pr-3 text-right">Delta</th>
                <th className="py-2 pr-3 text-right">Prev → New</th>
                <th className="py-2 pr-3">Reason</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5 dark:divide-white/5">
              {(query.data || []).map((m) => (
                <tr key={m.id}>
                  <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">{m.ingredient_name}</td>
                  <td className="py-2 pr-3"><StatusBadge label={m.movement_type.replace("_", " ")} /></td>
                  <td className="py-2 pr-3 text-[var(--text-secondary)]">{m.location_name}</td>
                  <td className="py-2 pr-3 text-right font-mono">{m.quantity_delta}</td>
                  <td className="py-2 pr-3 text-right font-mono">{m.previous_balance} → {m.resulting_balance}</td>
                  <td className="py-2 pr-3 text-xs text-[var(--text-secondary)]">{m.reason}</td>
                  <td className="py-2 text-right">
                    {m.movement_type !== "reversal" && (
                      <Button size="sm" variant="ghost" onClick={() => reverseMutation.mutate(m.id)}>
                        Reverse
                      </Button>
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

export const InventoryAdjustmentsPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [locationId, setLocationId] = useState("");
  const [ingredientId, setIngredientId] = useState("");
  const [countedQty, setCountedQty] = useState("");
  const [reason, setReason] = useState("Physical stock count");

  const adjQuery = useQuery({
    queryKey: ["inventory-adjustments", orgId, activeBranchId],
    queryFn: () => inventoryApi.listAdjustments(orgId, activeBranchId),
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

  const createMutation = useMutation({
    mutationFn: () =>
      inventoryApi.createAdjustment(orgId!, {
        location: locationId,
        adjustment_type: "physical_count",
        reason,
        items: [{ ingredient_id: ingredientId, counted_quantity: countedQty }],
      }),
    onSuccess: () => {
      setCountedQty("");
      qc.invalidateQueries({ queryKey: ["inventory-adjustments"] });
      pushToast({ title: "Adjustment draft created", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Failed to create adjustment", tone: "error" }),
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) =>
      inventoryApi.actionAdjustment(orgId!, id, action),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory-adjustments"] });
      qc.invalidateQueries({ queryKey: ["inventory-balances"] });
      pushToast({ title: "Adjustment updated", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Action rejected", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Stock Adjustments & Physical Counts</h1>
      <InventorySubNav />
      <GlassCard className="p-5">
        <div className="grid gap-3 sm:grid-cols-5">
          <select
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900"
          >
            <option value="">Location</option>
            {(locQuery.data || []).map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>
          <select
            value={ingredientId}
            onChange={(e) => setIngredientId(e.target.value)}
            className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900"
          >
            <option value="">Ingredient</option>
            {(ingQuery.data || []).map((i: any) => (
              <option key={i.id} value={i.id}>{i.name}</option>
            ))}
          </select>
          <TextInput placeholder="Counted Qty" value={countedQty} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCountedQty(e.target.value)} />
          <TextInput placeholder="Reason" value={reason} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setReason(e.target.value)} />
          <Button disabled={!locationId || !ingredientId || !countedQty} onClick={() => createMutation.mutate()}>
            Create Count
          </Button>
        </div>
      </GlassCard>

      <GlassCard className="p-5">
        <div className="space-y-3">
          {(adjQuery.data || []).map((adj: any) => (
            <div key={adj.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/5 bg-white/60 p-3 dark:border-white/10 dark:bg-white/5">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold">{adj.adjustment_number}</span>
                  <StatusBadge label={adj.status} />
                  <span className="text-xs text-[var(--text-secondary)]">{adj.location_name}</span>
                </div>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">{adj.reason}</p>
              </div>
              <div className="flex gap-2">
                {adj.status === "draft" && (
                  <Button size="sm" variant="outline" onClick={() => actionMutation.mutate({ id: adj.id, action: "submit" })}>
                    Submit
                  </Button>
                )}
                {adj.status === "submitted" && (
                  <>
                    <Button size="sm" onClick={() => actionMutation.mutate({ id: adj.id, action: "approve" })}>
                      Approve & Post
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => actionMutation.mutate({ id: adj.id, action: "reject" })}>
                      Reject
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
};
