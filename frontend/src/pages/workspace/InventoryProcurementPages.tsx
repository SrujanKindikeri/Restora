import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, GlassCard, StatusBadge, TextInput, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { inventoryApi } from "@/services/inventoryApi";
import { InventorySubNav } from "./InventoryShell";

export const InventorySuppliersPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [phone, setPhone] = useState("");
  const [gstin, setGstin] = useState("");

  const query = useQuery({
    queryKey: ["inventory-suppliers", orgId],
    queryFn: () => inventoryApi.listSuppliers(orgId),
    enabled: Boolean(orgId),
  });

  const createMutation = useMutation({
    mutationFn: () => inventoryApi.createSupplier(orgId!, { name, code, phone, gstin }),
    onSuccess: () => {
      setName("");
      setCode("");
      setPhone("");
      setGstin("");
      qc.invalidateQueries({ queryKey: ["inventory-suppliers"] });
      pushToast({ title: "Supplier added", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Failed to add supplier", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Suppliers</h1>
      <InventorySubNav />
      <GlassCard className="p-5">
        <div className="grid gap-3 sm:grid-cols-5">
          <TextInput placeholder="Supplier name" value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} />
          <TextInput placeholder="Code (SUP-01)" value={code} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value)} />
          <TextInput placeholder="Phone" value={phone} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPhone(e.target.value)} />
          <TextInput placeholder="GSTIN (optional)" value={gstin} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setGstin(e.target.value)} />
          <Button disabled={!name || !code} onClick={() => createMutation.mutate()}>
            Add Supplier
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
                <th className="py-2 pr-3">Phone</th>
                <th className="py-2 pr-3">GSTIN</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5 dark:divide-white/5">
              {(query.data || []).map((s) => (
                <tr key={s.id}>
                  <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">{s.name}</td>
                  <td className="py-2 pr-3 font-mono text-xs">{s.code}</td>
                  <td className="py-2 pr-3">{s.phone || "—"}</td>
                  <td className="py-2 pr-3 font-mono text-xs">{s.gstin || "—"}</td>
                  <td className="py-2"><StatusBadge tone={s.is_active ? "success" : "info"} label={s.is_active ? "Active" : "Inactive"} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>
    </div>
  );
};

export const InventoryPurchaseOrdersPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [supplierId, setSupplierId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [ingredientId, setIngredientId] = useState("");
  const [qty, setQty] = useState("");
  const unit = "kg";
  const [unitPrice, setUnitPrice] = useState("");

  const poQuery = useQuery({
    queryKey: ["inventory-pos", orgId, activeBranchId],
    queryFn: () => inventoryApi.listPurchaseOrders(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });
  const supQuery = useQuery({
    queryKey: ["inventory-suppliers", orgId],
    queryFn: () => inventoryApi.listSuppliers(orgId),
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
      inventoryApi.createPurchaseOrder(orgId!, {
        supplier: supplierId,
        delivery_location: locationId,
        items: [{ ingredient_id: ingredientId, requested_quantity: qty, purchase_unit: unit, unit_price: unitPrice }],
      }),
    onSuccess: () => {
      setQty("");
      setUnitPrice("");
      qc.invalidateQueries({ queryKey: ["inventory-pos"] });
      pushToast({ title: "Purchase order created", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Failed to create PO", tone: "error" }),
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) =>
      inventoryApi.actionPurchaseOrder(orgId!, id, action),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory-pos"] });
      qc.invalidateQueries({ queryKey: ["inventory-balances"] });
      pushToast({ title: "PO status updated", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Action failed", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Purchase Orders</h1>
      <InventorySubNav />
      <GlassCard className="p-5">
        <div className="grid gap-3 sm:grid-cols-6">
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="">Supplier</option>
            {(supQuery.data || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select value={locationId} onChange={(e) => setLocationId(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="">Delivery Location</option>
            {(locQuery.data || []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <select value={ingredientId} onChange={(e) => setIngredientId(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="">Ingredient</option>
            {(ingQuery.data || []).map((i: any) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <TextInput placeholder="Qty" value={qty} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQty(e.target.value)} />
          <TextInput placeholder="Unit Price (₹)" value={unitPrice} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setUnitPrice(e.target.value)} />
          <Button disabled={!supplierId || !locationId || !ingredientId || !qty || !unitPrice} onClick={() => createMutation.mutate()}>
            Create PO
          </Button>
        </div>
      </GlassCard>

      <GlassCard className="p-5">
        <div className="space-y-3">
          {(poQuery.data || []).map((po) => (
            <div key={po.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/5 bg-white/60 p-3 dark:border-white/10 dark:bg-white/5">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold">{po.po_number}</span>
                  <StatusBadge label={po.status.replace("_", " ")} />
                  <span className="text-sm text-[var(--text-primary)]">{po.supplier_name}</span>
                </div>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {po.location_name} · Total: ₹{po.grand_total} · {po.items.length} item(s)
                </p>
              </div>
              <div className="flex gap-2">
                {po.status === "draft" && (
                  <Button size="sm" variant="outline" onClick={() => actionMutation.mutate({ id: po.id, action: "submit" })}>Submit</Button>
                )}
                {(po.status === "draft" || po.status === "submitted") && (
                  <Button size="sm" onClick={() => actionMutation.mutate({ id: po.id, action: "approve" })}>Approve</Button>
                )}
                {po.status === "approved" && (
                  <Button size="sm" onClick={() => actionMutation.mutate({ id: po.id, action: "send" })}>Send to Supplier</Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
};

export const InventoryReceivingPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [supplierId, setSupplierId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [ingredientId, setIngredientId] = useState("");
  const [acceptedQty, setAcceptedQty] = useState("");
  const [rejectedQty, setRejectedQty] = useState("0");
  const [unitCost, setUnitCost] = useState("");
  const [batchNumber, setBatchNumber] = useState("");
  const [expiryDate, setExpiryDate] = useState("");

  const grnQuery = useQuery({
    queryKey: ["inventory-grns", orgId, activeBranchId],
    queryFn: () => inventoryApi.listGrns(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });
  const supQuery = useQuery({
    queryKey: ["inventory-suppliers", orgId],
    queryFn: () => inventoryApi.listSuppliers(orgId),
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

  const postGrnMutation = useMutation({
    mutationFn: () => {
      const acc = Number(acceptedQty || 0);
      const rej = Number(rejectedQty || 0);
      return inventoryApi.createGrn(orgId!, {
        supplier: supplierId,
        location: locationId,
        items: [
          {
            ingredient_id: ingredientId,
            purchase_unit: "kg",
            received_quantity: String(acc + rej),
            accepted_quantity: String(acc),
            rejected_quantity: String(rej),
            unit_cost: unitCost || "0",
            batch_number: batchNumber,
            expiry_date: expiryDate || null,
          },
        ],
      });
    },
    onSuccess: () => {
      setAcceptedQty("");
      setBatchNumber("");
      qc.invalidateQueries({ queryKey: ["inventory-grns"] });
      qc.invalidateQueries({ queryKey: ["inventory-balances"] });
      qc.invalidateQueries({ queryKey: ["inventory-batches"] });
      pushToast({ title: "GRN posted & stock updated", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Failed to post GRN", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Goods Received Notes (GRN)</h1>
      <InventorySubNav />
      <GlassCard className="p-5">
        <div className="grid gap-3 sm:grid-cols-4">
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="">Supplier</option>
            {(supQuery.data || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select value={locationId} onChange={(e) => setLocationId(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="">Location</option>
            {(locQuery.data || []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <select value={ingredientId} onChange={(e) => setIngredientId(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="">Ingredient</option>
            {(ingQuery.data || []).map((i: any) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <TextInput placeholder="Accepted Qty (kg)" value={acceptedQty} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAcceptedQty(e.target.value)} />
          <TextInput placeholder="Rejected Qty (kg)" value={rejectedQty} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRejectedQty(e.target.value)} />
          <TextInput placeholder="Unit Cost (₹/kg)" value={unitCost} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setUnitCost(e.target.value)} />
          <TextInput placeholder="Batch #" value={batchNumber} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setBatchNumber(e.target.value)} />
          <div className="flex gap-2">
            <TextInput type="date" value={expiryDate} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setExpiryDate(e.target.value)} />
            <Button disabled={!supplierId || !locationId || !ingredientId || !acceptedQty} onClick={() => postGrnMutation.mutate()}>
              Post GRN
            </Button>
          </div>
        </div>
      </GlassCard>

      <GlassCard className="p-5">
        <div className="space-y-2.5">
          {(grnQuery.data || []).map((g: any) => (
            <div key={g.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 p-3 dark:border-white/10 dark:bg-white/5">
              <div>
                <span className="font-mono text-sm font-semibold">{g.grn_number}</span>
                <span className="ml-2 text-sm text-[var(--text-primary)]">{g.supplier_name}</span>
                <p className="text-xs text-[var(--text-secondary)]">
                  {g.location_name} · {g.received_date} · {g.items?.length || 0} item(s)
                </p>
              </div>
              <StatusBadge tone="success" label="Posted" />
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
};
