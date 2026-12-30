import { apiRequest } from "./apiClient";

export interface PosMenuCategory {
  id: string;
  name: string;
  sort_order: number;
}

export interface PosVariant {
  id: string;
  name: string;
  price_delta: string;
  is_default: boolean;
  is_available: boolean;
}

export interface PosCustomizationGroup {
  id: string;
  name: string;
  is_required: boolean;
  max_selections: number;
  options: Array<{ id: string; name: string; price_delta: string; is_available: boolean }>;
}

export interface PosAddon {
  id: string;
  name: string;
  price: string;
  is_available: boolean;
}

export interface PosMenuItem {
  id: string;
  category: string | null;
  category_name: string | null;
  name: string;
  description: string;
  image_url: string;
  base_price: string;
  is_available: boolean;
  is_popular: boolean;
  variants: PosVariant[];
  customization_groups: PosCustomizationGroup[];
  addons: PosAddon[];
}

export interface PosOrder {
  id: string;
  order_number: string;
  order_type: "dine_in" | "takeout" | "delivery";
  status: string;
  payment_status: string;
  branch: string;
  branch_name: string;
  restaurant_name: string;
  table_reference: string;
  customer_name: string;
  subtotal: string;
  discount_total: string;
  tax_total: string;
  total_amount: string;
  paid_amount: string;
  refunded_amount: string;
  balance_due: string;
  created_by_name: string | null;
  created_at: string;
  items: Array<{
    id: string;
    product_name_snapshot: string;
    variant_name_snapshot: string;
    unit_price: string;
    quantity: number;
    line_total: string;
    customizations: Array<{ id: string; name_snapshot: string; price_delta: string }>;
    addons: Array<{ id: string; name_snapshot: string; price: string; quantity: number }>;
  }>;
  tax_lines: Array<{
    id: string;
    component_name: string;
    rate_percent: string;
    tax_amount: string;
    is_inclusive: boolean;
  }>;
  payments: Array<{
    id: string;
    transaction_id: string;
    method: string;
    amount: string;
    change_amount: string;
    created_at: string;
  }>;
  refunds: Array<{
    id: string;
    refund_number: string;
    amount: string;
    reason: string;
    status: string;
    created_at: string;
  }>;
}

function scopeQs(params: {
  organization?: string | null;
  restaurant?: string | null;
  branch?: string | null;
  search?: string;
  status?: string;
  payment_status?: string;
  order_type?: string;
}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v) qs.set(k, v);
  });
  const s = qs.toString();
  return s ? `?${s}` : "";
}

export const posApi = {
  getMenu: (scope: {
    organization?: string | null;
    restaurant?: string | null;
    search?: string;
  }) =>
    apiRequest<{
      categories: PosMenuCategory[];
      items: PosMenuItem[];
    }>(`/pos/menu/${scopeQs(scope)}`),

  listOrders: (scope: {
    organization?: string | null;
    restaurant?: string | null;
    branch?: string | null;
    search?: string;
    status?: string;
    payment_status?: string;
    order_type?: string;
  }) => apiRequest<PosOrder[]>(`/pos/orders/${scopeQs(scope)}`),

  createOrder: (
    scope: { organization?: string | null; restaurant?: string | null; branch?: string | null },
    payload: Record<string, unknown>
  ) =>
    apiRequest<PosOrder>(`/pos/orders/${scopeQs(scope)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  changeStatus: (orderId: string, status: string, reason?: string) =>
    apiRequest<PosOrder>(`/pos/orders/${orderId}/status/`, {
      method: "POST",
      body: JSON.stringify({ status, reason }),
    }),

  collectPayments: (
    orderId: string,
    payments: Array<{
      method: string;
      amount: string;
      tendered_amount?: string;
      external_reference?: string;
    }>,
    idempotency_key: string
  ) =>
    apiRequest<PosOrder>(`/pos/orders/${orderId}/payments/`, {
      method: "POST",
      body: JSON.stringify({ payments, idempotency_key }),
    }),

  createRefund: (orderId: string, amount: string, reason: string) =>
    apiRequest(`/pos/orders/${orderId}/refunds/`, {
      method: "POST",
      body: JSON.stringify({ amount, reason }),
    }),

  getReceipt: (orderId: string) =>
    apiRequest<{ receipt_number: string; snapshot: Record<string, unknown> }>(
      `/pos/orders/${orderId}/receipt/`
    ),
};
