import { apiRequest } from "./apiClient";
import {
  AuditLogItem,
  BillingRecordItem,
  BranchItem,
  FeatureFlagItem,
  OrganizationDetail,
  OrganizationItem,
  OrganizationSubscriptionItem,
  PaginatedResponse,
  PlatformNotificationItem,
  PlatformOverviewResponse,
  PlatformUserItem,
  RestaurantItem,
  ServiceHealth,
  SubscriptionPlanItem,
  SupportTicketItem,
  SystemSettingItem,
  LoginAttemptItem,
  UserSessionItem,
} from "@/types/api";

export const platformAdminApi = {
  getOverview: () => apiRequest<PlatformOverviewResponse>("/platform-admin/overview/"),

  // Organizations
  listOrganizations: (params?: { search?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.status) qs.set("status", params.status);
    const q = qs.toString();
    return apiRequest<PaginatedResponse<OrganizationItem>>(
      `/platform-admin/organizations/${q ? `?${q}` : ""}`
    );
  },
  getOrganization: (id: string) =>
    apiRequest<OrganizationDetail>(`/platform-admin/organizations/${id}/`),
  createOrganization: (payload: {
    name: string;
    contact_email: string;
    phone?: string;
    country?: string;
    status?: string;
  }) =>
    apiRequest<OrganizationItem>("/platform-admin/organizations/", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  activateOrganization: (id: string) =>
    apiRequest<OrganizationItem>(`/platform-admin/organizations/${id}/activate/`, {
      method: "POST",
    }),
  suspendOrganization: (id: string) =>
    apiRequest<OrganizationItem>(`/platform-admin/organizations/${id}/suspend/`, {
      method: "POST",
    }),

  // Restaurants & Branches
  listRestaurants: (search?: string) =>
    apiRequest<PaginatedResponse<RestaurantItem>>(
      `/platform-admin/restaurants/${search ? `?search=${encodeURIComponent(search)}` : ""}`
    ),
  createRestaurant: (payload: { organization: string; name: string; cuisine_type?: string }) =>
    apiRequest<RestaurantItem>("/platform-admin/restaurants/", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listBranches: (search?: string) =>
    apiRequest<PaginatedResponse<BranchItem>>(
      `/platform-admin/branches/${search ? `?search=${encodeURIComponent(search)}` : ""}`
    ),

  // Users
  listUsers: (params?: { search?: string; access_level?: string; is_active?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.access_level) qs.set("access_level", params.access_level);
    if (params?.is_active) qs.set("is_active", params.is_active);
    const q = qs.toString();
    return apiRequest<PaginatedResponse<PlatformUserItem>>(
      `/platform-admin/users/${q ? `?${q}` : ""}`
    );
  },
  getUserDetail: (id: string) =>
    apiRequest<
      PlatformUserItem & { sessions: UserSessionItem[]; login_history: LoginAttemptItem[] }
    >(`/platform-admin/users/${id}/`),
  activateUser: (id: string) =>
    apiRequest<PlatformUserItem>(`/platform-admin/users/${id}/activate/`, { method: "POST" }),
  deactivateUser: (id: string) =>
    apiRequest<PlatformUserItem>(`/platform-admin/users/${id}/deactivate/`, { method: "POST" }),
  revokeUserSessions: (id: string) =>
    apiRequest<{ revoked_count: number }>(`/platform-admin/users/${id}/revoke-sessions/`, {
      method: "POST",
    }),

  // Subscriptions & Billing
  listPlans: () => apiRequest<PaginatedResponse<SubscriptionPlanItem>>("/platform-admin/plans/"),
  listSubscriptions: (statusFilter?: string) =>
    apiRequest<PaginatedResponse<OrganizationSubscriptionItem>>(
      `/platform-admin/subscriptions/${statusFilter ? `?status=${statusFilter}` : ""}`
    ),
  renewSubscription: (id: string) =>
    apiRequest<OrganizationSubscriptionItem>(`/platform-admin/subscriptions/${id}/renew/`, {
      method: "POST",
    }),
  listBillingRecords: () =>
    apiRequest<PaginatedResponse<BillingRecordItem>>("/platform-admin/billing-records/"),

  // Analytics
  getAnalytics: () =>
    apiRequest<{
      metrics: PlatformOverviewResponse["metrics"] & { source: string };
      outbox_published: number;
      outbox_pending: number;
      plans_summary: Array<{ plan__name: string; status: string; count: number }>;
    }>("/platform-admin/analytics/"),

  // Live Operations
  getLiveOperations: () =>
    apiRequest<{
      services: Record<string, ServiceHealth>;
      outbox: { pending: number; published: number; failed: number };
      recent_failures: Array<{
        id: string;
        event_type: string;
        attempts: number;
        last_error: string;
        created_at: string;
      }>;
      checked_at: string;
    }>("/platform-admin/live-operations/"),

  // Security Center
  getSecurityCenter: () =>
    apiRequest<{
      summary: { active_sessions: number; failed_logins_24h: number; locked_accounts: number };
      login_attempts: LoginAttemptItem[];
      failed_attempts: LoginAttemptItem[];
      active_sessions: UserSessionItem[];
      security_audit_logs: AuditLogItem[];
    }>("/platform-admin/security/"),
  revokeSession: (sessionId: string) =>
    apiRequest<{ detail: string }>(`/platform-admin/security/sessions/${sessionId}/revoke/`, {
      method: "POST",
    }),

  // Audit Logs
  listAuditLogs: (params?: { search?: string; severity?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.severity) qs.set("severity", params.severity);
    const q = qs.toString();
    return apiRequest<PaginatedResponse<AuditLogItem>>(
      `/platform-admin/audit-logs/${q ? `?${q}` : ""}`
    );
  },

  // Notifications
  listNotifications: () =>
    apiRequest<PaginatedResponse<PlatformNotificationItem>>("/platform-admin/notifications/"),
  markNotificationRead: (id: string) =>
    apiRequest<PlatformNotificationItem>(`/platform-admin/notifications/${id}/mark-read/`, {
      method: "POST",
    }),

  // Support Center
  listSupportTickets: () =>
    apiRequest<PaginatedResponse<SupportTicketItem>>("/platform-admin/support-tickets/"),
  createSupportTicket: (payload: {
    subject: string;
    description: string;
    priority: string;
    organization?: string | null;
  }) =>
    apiRequest<SupportTicketItem>("/platform-admin/support-tickets/", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateSupportTicketStatus: (id: string, status: string) =>
    apiRequest<SupportTicketItem>(`/platform-admin/support-tickets/${id}/`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),

  // Feature Flags
  listFeatureFlags: () =>
    apiRequest<PaginatedResponse<FeatureFlagItem>>("/platform-admin/feature-flags/"),
  toggleFeatureFlag: (id: string) =>
    apiRequest<FeatureFlagItem>(`/platform-admin/feature-flags/${id}/toggle/`, {
      method: "POST",
    }),

  // System Settings
  listSettings: () =>
    apiRequest<PaginatedResponse<SystemSettingItem>>("/platform-admin/settings/"),
  updateSetting: (key: string, value: Record<string, unknown>) =>
    apiRequest<SystemSettingItem>(`/platform-admin/settings/${key}/`, {
      method: "PATCH",
      body: JSON.stringify({ value }),
    }),
};
