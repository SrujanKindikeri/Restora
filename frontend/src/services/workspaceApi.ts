import { apiRequest } from "./apiClient";
import { OrgActivityItem, OrgBranch, OrgMember, OrgRestaurant, OrgSummary } from "./organizationApi";

export interface WorkspaceContextResponse {
  organizations: OrgSummary[];
  active_organization: OrgSummary | null;
  restaurants: OrgRestaurant[];
  branches: OrgBranch[];
  permissions: string[];
}

export interface WorkspaceOverviewResponse {
  currency: string;
  timezone: string;
  range: string;
  kpis: {
    todays_sales: number;
    todays_orders: number;
    average_order_value: number;
    gross_revenue: number;
    net_revenue: number;
    discounts: number;
    taxes: number;
    pending_orders: number;
    cancelled_orders: number;
    sales_change_pct: number | null;
  };
  recent_orders: WorkspaceOrderItem[];
  recent_activity: OrgActivityItem[];
}

export interface WorkspaceOrderItem {
  id: string;
  order_number: string;
  order_type: string;
  status: string;
  branch: string;
  branch_name: string;
  restaurant: string;
  restaurant_name: string;
  gross_amount: string;
  discount_amount: string;
  tax_amount: string;
  net_amount: string;
  payment_method: string;
  responsible_name: string | null;
  created_at: string;
}

export interface WorkspaceNotificationItem {
  id: string;
  organization: string;
  branch: string | null;
  branch_name: string | null;
  category: string;
  priority: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

function buildScopeQuery(params: {
  organization?: string | null;
  restaurant?: string | null;
  branch?: string | null;
  range?: string;
  category?: string;
}) {
  const qs = new URLSearchParams();
  if (params.organization) qs.set("organization", params.organization);
  if (params.restaurant) qs.set("restaurant", params.restaurant);
  if (params.branch) qs.set("branch", params.branch);
  if (params.range) qs.set("range", params.range);
  if (params.category) qs.set("category", params.category);
  const str = qs.toString();
  return str ? `?${str}` : "";
}

export const workspaceApi = {
  getContext: (organization?: string | null) =>
    apiRequest<WorkspaceContextResponse>(`/workspace/context/${buildScopeQuery({ organization })}`),

  getOverview: (scope: {
    organization?: string | null;
    restaurant?: string | null;
    branch?: string | null;
    range?: string;
  }) => apiRequest<WorkspaceOverviewResponse>(`/workspace/overview/${buildScopeQuery(scope)}`),

  getSales: (scope: {
    organization?: string | null;
    restaurant?: string | null;
    branch?: string | null;
    range?: string;
  }) =>
    apiRequest<{
      currency: string;
      range: string;
      series: Array<{ date: string; gross_sales: number; net_revenue: number; orders: number }>;
      payment_breakdown: Array<{ method: string; amount: number; count: number }>;
    }>(`/workspace/sales/${buildScopeQuery(scope)}`),

  getOrdersSummary: (scope: {
    organization?: string | null;
    restaurant?: string | null;
    branch?: string | null;
  }) =>
    apiRequest<{
      total: number;
      status_counts: Record<string, number>;
      recent_orders: WorkspaceOrderItem[];
    }>(`/workspace/orders-summary/${buildScopeQuery(scope)}`),

  getStaffActivity: (organization?: string | null) =>
    apiRequest<OrgActivityItem[]>(`/workspace/staff-activity/${buildScopeQuery({ organization })}`),

  listNotifications: (scope: {
    organization?: string | null;
    branch?: string | null;
    category?: string;
  }) => apiRequest<WorkspaceNotificationItem[]>(`/workspace/notifications/${buildScopeQuery(scope)}`),

  markNotificationRead: (id: string, organization?: string | null) =>
    apiRequest(`/workspace/notifications/${id}/read/${buildScopeQuery({ organization })}`, {
      method: "POST",
    }),

  markAllNotificationsRead: (organization?: string | null) =>
    apiRequest(`/workspace/notifications/read-all/${buildScopeQuery({ organization })}`, {
      method: "POST",
    }),

  getRestaurantSettings: (organization?: string | null) =>
    apiRequest<OrgRestaurant[]>(`/workspace/settings/restaurant/${buildScopeQuery({ organization })}`),

  updateRestaurantSettings: (organization: string, payload: Partial<OrgRestaurant>) =>
    apiRequest<OrgRestaurant>(`/workspace/settings/restaurant/${buildScopeQuery({ organization })}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  getBranchSettings: (organization?: string | null) =>
    apiRequest<OrgBranch[]>(`/workspace/settings/branches/${buildScopeQuery({ organization })}`),

  updateBranchSettings: (organization: string, payload: Partial<OrgBranch>) =>
    apiRequest<OrgBranch>(`/workspace/settings/branches/${buildScopeQuery({ organization })}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  getUsersSettings: (organization?: string | null) =>
    apiRequest<OrgMember[]>(`/workspace/settings/users/${buildScopeQuery({ organization })}`),
};
