import { apiRequest } from "./apiClient";

export interface SeatingTable {
  id: string;
  branch: string;
  dining_area: string | null;
  dining_area_name: string | null;
  floor_plan: string | null;
  table_number: string;
  capacity: number;
  shape: "square" | "rectangle" | "circle" | "custom";
  pos_x: number;
  pos_y: number;
  width: number;
  height: number;
  rotation: number;
  status: string;
  description: string;
  is_active: boolean;
  active_session_id: string | null;
}

export interface DiningAreaItem {
  id: string;
  name: string;
  area_type: string;
}

export interface FloorPlanItem {
  id: string;
  name: string;
  version: number;
  is_published: boolean;
}

export interface ReservationItem {
  id: string;
  reservation_number: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  party_size: number;
  start_at: string;
  end_at: string;
  duration_minutes: number;
  status: string;
  source: string;
  special_requests: string;
  table_ids: string[];
  table_numbers: string[];
}

export interface DiningSessionItem {
  id: string;
  reservation: string | null;
  customer_name: string;
  customer_phone: string;
  guest_count: number;
  status: string;
  seated_at: string;
  closed_at: string | null;
  table_ids: string[];
  table_numbers: string[];
  orders_count: number;
}

function scopeQs(params: { organization?: string | null; branch?: string | null; status?: string; search?: string }) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v) qs.set(k, v);
  });
  const s = qs.toString();
  return s ? `?${s}` : "";
}

export const seatingApi = {
  listTables: (scope: { organization?: string | null; branch?: string | null }) =>
    apiRequest<{
      tables: SeatingTable[];
      combinations: Array<{ id: string; name: string; combined_capacity: number; table_numbers: string[] }>;
    }>(`/tables/${scopeQs(scope)}`),

  createTable: (
    scope: { organization?: string | null; branch?: string | null },
    payload: Partial<SeatingTable>
  ) =>
    apiRequest<SeatingTable>(`/tables/${scopeQs(scope)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateTable: (id: string, payload: Partial<SeatingTable>) =>
    apiRequest<SeatingTable>(`/tables/${id}/`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deactivateTable: (id: string) =>
    apiRequest(`/tables/${id}/deactivate/`, { method: "POST" }),

  mergeTables: (
    scope: { organization?: string | null; branch?: string | null },
    table_ids: string[],
    name?: string
  ) =>
    apiRequest(`/tables/merge/${scopeQs(scope)}`, {
      method: "POST",
      body: JSON.stringify({ table_ids, name }),
    }),

  splitTables: (scope: { organization?: string | null; branch?: string | null }, combination_id: string) =>
    apiRequest(`/tables/split/${scopeQs(scope)}`, {
      method: "POST",
      body: JSON.stringify({ combination_id }),
    }),

  transferSession: (session_id: string, target_table_ids: string[], reason?: string) =>
    apiRequest(`/tables/transfer/`, {
      method: "POST",
      body: JSON.stringify({ session_id, target_table_ids, reason }),
    }),

  listFloorPlans: (scope: { organization?: string | null; branch?: string | null }) =>
    apiRequest<{ floor_plans: FloorPlanItem[]; dining_areas: DiningAreaItem[] }>(
      `/floor-plans/${scopeQs(scope)}`
    ),

  createFloorPlan: (
    scope: { organization?: string | null; branch?: string | null },
    payload: { name: string; type?: string; area_type?: string }
  ) =>
    apiRequest(`/floor-plans/${scopeQs(scope)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  saveFloorPlanLayout: (fpId: string, tables: Array<Partial<SeatingTable>>) =>
    apiRequest<FloorPlanItem>(`/floor-plans/${fpId}/`, {
      method: "PATCH",
      body: JSON.stringify({ tables }),
    }),

  publishFloorPlan: (fpId: string) =>
    apiRequest<FloorPlanItem>(`/floor-plans/${fpId}/publish/`, { method: "POST" }),

  listReservations: (scope: { organization?: string | null; branch?: string | null; status?: string; search?: string }) =>
    apiRequest<ReservationItem[]>(`/reservations/${scopeQs(scope)}`),

  createReservation: (
    scope: { organization?: string | null; branch?: string | null },
    payload: Record<string, unknown>
  ) =>
    apiRequest<ReservationItem>(`/reservations/${scopeQs(scope)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  reservationAction: (id: string, action: "confirm" | "cancel" | "seat" | "no-show" | "reschedule", body?: Record<string, unknown>) =>
    apiRequest(`/reservations/${id}/${action}/`, {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
    }),

  listSessions: (scope: { organization?: string | null; branch?: string | null; status?: string }) =>
    apiRequest<DiningSessionItem[]>(`/dining-sessions/${scopeQs(scope)}`),

  startWalkInSession: (
    scope: { organization?: string | null; branch?: string | null },
    payload: { table_ids: string[]; guest_count: number; customer_name: string; customer_phone?: string }
  ) =>
    apiRequest<DiningSessionItem>(`/dining-sessions/${scopeQs(scope)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  closeSession: (sessionId: string) =>
    apiRequest<DiningSessionItem>(`/dining-sessions/${sessionId}/close/`, { method: "POST" }),
};
