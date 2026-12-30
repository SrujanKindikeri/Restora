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

export const notificationsApi = {
  listPreferences: (org?: string | null) => apiRequest<any[]>(`/notifications/preferences/${qs(org)}`),
  savePreference: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/notifications/preferences/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listTemplates: (org?: string | null) => apiRequest<any[]>(`/notifications/templates/${qs(org)}`),
  createTemplate: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/notifications/templates/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  testSendTemplate: (org: string, id: string) =>
    apiRequest<any>(`/notifications/templates/${id}/test-send/${qs(org)}`, { method: "POST", body: JSON.stringify({}) }),

  listHistory: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/notifications/history/${qs(org, branch)}`),

  listAnnouncements: (org?: string | null, scope?: string) =>
    apiRequest<any[]>(`/notifications/announcements/${qs(org, undefined, { scope })}`),
  createAnnouncement: (org: string | null, payload: Record<string, any>) =>
    apiRequest<any>(`/notifications/announcements/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  publishAnnouncement: (org: string | null, id: string) =>
    apiRequest<any>(`/notifications/announcements/${id}/publish/${qs(org)}`, { method: "POST" }),

  listProviders: () => apiRequest<any[]>(`/notifications/providers/`),
  createProvider: (payload: Record<string, any>) =>
    apiRequest<any>(`/notifications/providers/`, { method: "POST", body: JSON.stringify(payload) }),

  getAnalytics: (org?: string | null) => apiRequest<any>(`/notifications/analytics/${qs(org)}`),
};
