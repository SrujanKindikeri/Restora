import { apiRequest } from "./apiClient";

export interface KitchenTicketItem {
  id: string;
  item_name_snapshot: string;
  variant_snapshot: string;
  quantity: number;
  customizations_snapshot: string[];
  addons_snapshot: string[];
  special_instructions: string;
  status: string;
  target_prep_minutes: number;
  elapsed_seconds: number;
  notes: string;
}

export interface KitchenTicket {
  id: string;
  ticket_number: string;
  order: string;
  order_number: string;
  order_type: string;
  table_reference: string;
  dining_session: string | null;
  station: string;
  station_name: string;
  status: string;
  priority: "normal" | "high" | "urgent";
  priority_reason: string;
  target_prep_minutes: number;
  is_delayed: boolean;
  created_at: string;
  elapsed_seconds: number;
  items: KitchenTicketItem[];
}

export interface KitchenStation {
  id: string;
  name: string;
  code: string;
  default_prep_minutes: number;
  is_default: boolean;
  is_active: boolean;
}

function scopeQs(params: {
  organization?: string | null;
  branch?: string | null;
  status?: string;
  station?: string;
  delayed?: string;
  search?: string;
  sort?: string;
}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v) qs.set(k, v);
  });
  const s = qs.toString();
  return s ? `?${s}` : "";
}

export const kitchenApi = {
  listTickets: (scope: {
    organization?: string | null;
    branch?: string | null;
    status?: string;
    station?: string;
    delayed?: string;
    search?: string;
    sort?: string;
  }) => apiRequest<KitchenTicket[]>(`/kitchen/tickets/${scopeQs(scope)}`),

  ticketAction: (
    ticketId: string,
    action: "accept" | "start" | "complete" | "priority",
    body?: Record<string, unknown>
  ) =>
    apiRequest<KitchenTicket>(`/kitchen/tickets/${ticketId}/${action}/`, {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
    }),

  itemAction: (
    itemId: string,
    action: "accept" | "start" | "pause" | "ready" | "served" | "cancel"
  ) => apiRequest<KitchenTicketItem>(`/kitchen/items/${itemId}/${action}/`, { method: "POST" }),

  listStations: (scope: { organization?: string | null; branch?: string | null }) =>
    apiRequest<{
      stations: KitchenStation[];
      assignments: Array<{
        id: string;
        menu_item: string;
        menu_item_name: string;
        station: string;
        station_name: string;
        prep_time_minutes: number;
      }>;
    }>(`/kitchen/stations/${scopeQs(scope)}`),

  createStation: (
    scope: { organization?: string | null; branch?: string | null },
    payload: { name: string; code: string; default_prep_minutes: number; is_default?: boolean }
  ) =>
    apiRequest<KitchenStation>(`/kitchen/stations/${scopeQs(scope)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  assignMenuItem: (
    scope: { organization?: string | null; branch?: string | null },
    payload: { menu_item: string; station: string; prep_time_minutes: number }
  ) =>
    apiRequest(`/kitchen/stations/${scopeQs(scope)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getAnalytics: (scope: { organization?: string | null; branch?: string | null }) =>
    apiRequest<{
      total_tickets: number;
      delayed_tickets: number;
      delayed_percentage: number;
      on_time_percentage: number;
      avg_prep_minutes: number;
      median_prep_minutes: number;
      by_station: Array<{ station__name: string; total: number; delayed: number }>;
    }>(`/kitchen/analytics/overview/${scopeQs(scope)}`),
};
