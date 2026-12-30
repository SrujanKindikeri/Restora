import { apiRequest } from "./apiClient";

function qs(org?: string | null, branch?: string | null, extra?: Record<string, string | undefined>) {
  const p = new URLSearchParams();
  if (org) p.set("organization", org);
  if (branch) p.set("branch", branch);
  if (extra) {
    Object.entries(extra).forEach(([k, v]) => {
      if (v) p.set(k, v);
    });
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

export interface InventoryLocation {
  id: string;
  branch: string;
  branch_name: string;
  name: string;
  code: string;
  location_type: string;
  description: string;
  is_default: boolean;
  is_active: boolean;
}

export interface InventoryBalance {
  id: string;
  branch: string;
  branch_name: string;
  location: string;
  location_name: string;
  ingredient: string;
  ingredient_name: string;
  ingredient_code: string;
  ingredient_category: string;
  stock_unit: string;
  on_hand_quantity: string;
  reserved_quantity: string;
  available_quantity: string;
  incoming_quantity: string;
  average_unit_cost: string;
  total_value: string;
  min_stock_threshold: string;
  reorder_quantity: string;
  updated_at: string;
}

export interface StockMovement {
  id: string;
  branch_name: string;
  location_name: string;
  ingredient_name: string;
  movement_type: string;
  input_quantity: string;
  input_unit: string;
  quantity_delta: string;
  previous_balance: string;
  resulting_balance: string;
  unit_cost: string;
  total_value: string;
  reason: string;
  created_by_email: string;
  created_at: string;
}

export interface SupplierRecord {
  id: string;
  name: string;
  code: string;
  contact_person: string;
  phone: string;
  email: string;
  gstin: string;
  payment_terms: string;
  lead_time_days: number;
  is_active: boolean;
}

export interface PurchaseOrderRecord {
  id: string;
  po_number: string;
  supplier: string;
  supplier_name: string;
  branch: string;
  branch_name: string;
  delivery_location: string;
  location_name: string;
  status: string;
  order_date: string;
  expected_delivery_date: string | null;
  subtotal: string;
  tax_total: string;
  grand_total: string;
  items: Array<{
    id: string;
    ingredient: string;
    ingredient_name: string;
    requested_quantity: string;
    purchase_unit: string;
    converted_stock_quantity: string;
    received_stock_quantity: string;
    unit_price: string;
    line_total: string;
  }>;
}

export interface InventoryAlertRecord {
  id: string;
  branch_name: string;
  location_name: string;
  ingredient_name: string;
  alert_type: string;
  status: string;
  current_quantity: string;
  threshold_quantity: string;
  suggested_reorder_quantity: string;
  message: string;
  created_at: string;
}

export interface InventoryDashboardData {
  total_inventory_value: string;
  tracked_ingredients: number;
  low_stock_count: number;
  out_of_stock_count: number;
  pending_purchase_orders: number;
  incoming_stock_quantity: string;
  expiring_soon_count: number;
  expired_batches_count: number;
  wastage_value: string;
  recent_movements: StockMovement[];
  active_alerts: InventoryAlertRecord[];
}

export const inventoryApi = {
  getDashboard: (org?: string | null, branch?: string | null) =>
    apiRequest<InventoryDashboardData>(`/inventory/dashboard/${qs(org, branch)}`),

  getSettings: (org?: string | null) =>
    apiRequest<Record<string, any>>(`/inventory/settings/${qs(org)}`),
  updateSettings: (org: string, payload: Record<string, any>) =>
    apiRequest<Record<string, any>>(`/inventory/settings/${qs(org)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  listLocations: (org?: string | null, branch?: string | null) =>
    apiRequest<InventoryLocation[]>(`/inventory/locations/${qs(org, branch)}`),
  createLocation: (org: string, payload: Record<string, any>) =>
    apiRequest<InventoryLocation>(`/inventory/locations/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listIngredients: (org?: string | null) =>
    apiRequest<any[]>(`/inventory/ingredients/${qs(org)}`),
  upsertIngredientProfile: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/inventory/ingredients/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listBalances: (org?: string | null, branch?: string | null, location?: string) =>
    apiRequest<InventoryBalance[]>(`/inventory/balances/${qs(org, branch, { location })}`),

  listMovements: (org?: string | null, branch?: string | null, movement_type?: string) =>
    apiRequest<StockMovement[]>(`/inventory/movements/${qs(org, branch, { movement_type })}`),
  createMovement: (org: string, payload: Record<string, any>) =>
    apiRequest<StockMovement>(`/inventory/movements/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  reverseMovement: (org: string, movementId: string, reason: string) =>
    apiRequest<StockMovement>(`/inventory/movements/${movementId}/reverse/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  listAdjustments: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/inventory/adjustments/${qs(org, branch)}`),
  createAdjustment: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/inventory/adjustments/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  actionAdjustment: (org: string, id: string, action: string) =>
    apiRequest<any>(`/inventory/adjustments/${id}/${action}/${qs(org)}`, { method: "POST" }),

  listSuppliers: (org?: string | null) =>
    apiRequest<SupplierRecord[]>(`/inventory/suppliers/${qs(org)}`),
  createSupplier: (org: string, payload: Record<string, any>) =>
    apiRequest<SupplierRecord>(`/inventory/suppliers/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listPurchaseOrders: (org?: string | null, branch?: string | null) =>
    apiRequest<PurchaseOrderRecord[]>(`/inventory/purchase-orders/${qs(org, branch)}`),
  createPurchaseOrder: (org: string, payload: Record<string, any>) =>
    apiRequest<PurchaseOrderRecord>(`/inventory/purchase-orders/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  actionPurchaseOrder: (org: string, id: string, action: string) =>
    apiRequest<PurchaseOrderRecord>(`/inventory/purchase-orders/${id}/${action}/${qs(org)}`, {
      method: "POST",
    }),

  listGrns: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/inventory/grns/${qs(org, branch)}`),
  createGrn: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/inventory/grns/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listBatches: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/inventory/batches/${qs(org, branch)}`),
  actionBatch: (org: string, id: string, action: string) =>
    apiRequest<any>(`/inventory/batches/${id}/${action}/${qs(org)}`, { method: "POST" }),

  listTransfers: (org?: string | null) =>
    apiRequest<any[]>(`/inventory/transfers/${qs(org)}`),
  createTransfer: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/inventory/transfers/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  actionTransfer: (org: string, id: string, action: string, payload?: Record<string, any>) =>
    apiRequest<any>(`/inventory/transfers/${id}/${action}/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload || {}),
    }),

  listWastage: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/inventory/wastage/${qs(org, branch)}`),
  recordWastage: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/inventory/wastage/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getValuation: (org?: string | null, branch?: string | null) =>
    apiRequest<any>(`/inventory/valuation/${qs(org, branch)}`),
  createValuationSnapshot: (org: string, branch?: string | null) =>
    apiRequest<any>(`/inventory/valuation/${qs(org, branch)}`, { method: "POST" }),

  listAlerts: (org?: string | null, branch?: string | null) =>
    apiRequest<InventoryAlertRecord[]>(`/inventory/alerts/${qs(org, branch)}`),
  acknowledgeAlert: (org: string, id: string) =>
    apiRequest<InventoryAlertRecord>(`/inventory/alerts/${id}/acknowledge/${qs(org)}`, {
      method: "POST",
    }),
};
