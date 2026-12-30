import { apiRequest } from "./apiClient";

export interface OrgSummary {
  id: string;
  name: string;
  slug: string;
  legal_name: string;
  organization_code: string;
  contact_email: string;
  phone: string;
  country: string;
  city: string;
  address: string;
  timezone: string;
  default_currency: string;
  status: string;
  restaurants_count: number;
  branches_count: number;
  members_count: number;
  plan_name: string | null;
  subscription_status: string | null;
}

export interface OrgRestaurant {
  id: string;
  organization: string;
  name: string;
  slug: string;
  restaurant_code: string;
  cuisine_type: string;
  contact_email: string;
  status: string;
  branches_count: number;
}

export interface OrgBranch {
  id: string;
  organization: string;
  restaurant: string;
  restaurant_name: string;
  name: string;
  code: string;
  city: string;
  country: string;
  timezone: string;
  manager_name: string | null;
  status: string;
}

export interface OrgMember {
  id: string;
  user: string;
  user_email: string;
  user_name: string;
  status: string;
  is_owner: boolean;
  roles: string[];
  branch_ids: string[];
  joined_at: string;
}

export interface OrgActivityItem {
  id: string;
  actor_email: string | null;
  event_type: string;
  resource_type: string;
  resource_id: string;
  description: string;
  timestamp: string;
}

export const organizationApi = {
  onboard: (payload: {
    idempotency_key: string;
    organization: Record<string, string>;
    restaurant: Record<string, string>;
    branch: Record<string, string>;
  }) =>
    apiRequest<{ organization: OrgSummary; idempotent_replay: boolean }>(
      "/organizations/onboarding/",
      { method: "POST", body: JSON.stringify(payload) }
    ),

  getDashboard: (orgId: string) =>
    apiRequest<{
      organization: OrgSummary;
      metrics: {
        restaurants_count: number;
        branches_count: number;
        active_members_count: number;
        subscription_status: string;
        plan_name: string;
      };
      recent_activity: OrgActivityItem[];
    }>(`/organizations/${orgId}/dashboard/`),

  updateOrganization: (orgId: string, payload: Partial<OrgSummary>) =>
    apiRequest<OrgSummary>(`/organizations/${orgId}/`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  listRestaurants: (orgId: string, search?: string) =>
    apiRequest<OrgRestaurant[]>(
      `/organizations/${orgId}/restaurants/${search ? `?search=${encodeURIComponent(search)}` : ""}`
    ),

  createRestaurant: (orgId: string, payload: { name: string; cuisine_type?: string }) =>
    apiRequest<OrgRestaurant>(`/organizations/${orgId}/restaurants/`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listBranches: (orgId: string, search?: string) =>
    apiRequest<OrgBranch[]>(
      `/organizations/${orgId}/branches/${search ? `?search=${encodeURIComponent(search)}` : ""}`
    ),

  createBranch: (
    orgId: string,
    payload: { restaurant: string; name: string; code: string; city?: string }
  ) =>
    apiRequest<OrgBranch>(`/organizations/${orgId}/branches/`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listMembers: (orgId: string) =>
    apiRequest<OrgMember[]>(`/organizations/${orgId}/members/`),

  inviteMember: (orgId: string, payload: { email: string; role_slug: string }) =>
    apiRequest(`/organizations/${orgId}/invitations/`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  memberAction: (
    orgId: string,
    memberId: string,
    action: "suspend" | "activate" | "remove" | "assign-branches",
    body?: Record<string, unknown>
  ) =>
    apiRequest<OrgMember>(`/organizations/${orgId}/members/${memberId}/${action}/`, {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
    }),

  listRoles: (orgId: string) =>
    apiRequest<Array<{ id: string; name: string; slug: string; scope: string; permissions: string[] }>>(
      `/organizations/${orgId}/roles/`
    ),

  listActivity: (orgId: string) =>
    apiRequest<OrgActivityItem[]>(`/organizations/${orgId}/activity/`),
};
