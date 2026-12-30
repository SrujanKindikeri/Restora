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

export const crmApi = {
  listCustomers: (org?: string | null, search?: string) =>
    apiRequest<any[]>(`/crm/customers/${qs(org, undefined, { search })}`),
  createCustomer: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/crm/customers/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  getCustomer360: (org: string, id: string) =>
    apiRequest<any>(`/crm/customers/${id}/${qs(org)}`),
  mergeCustomers: (org: string, source_id: string, target_id: string) =>
    apiRequest<any>(`/crm/customers/merge/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify({ source_id, target_id }),
    }),
  updateConsent: (org: string, id: string, payload: { channel: string; purpose?: string; is_granted: boolean }) =>
    apiRequest<any>(`/crm/customers/${id}/consent/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  anonymizeCustomer: (org: string, id: string) =>
    apiRequest<any>(`/crm/customers/${id}/privacy/${qs(org)}`, { method: "POST" }),

  listSegments: (org?: string | null) => apiRequest<any[]>(`/crm/segments/${qs(org)}`),
  createSegment: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/crm/segments/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  refreshSegment: (org: string, id: string) =>
    apiRequest<any>(`/crm/segments/${id}/refresh/${qs(org)}`, { method: "POST" }),

  getLoyalty: (org?: string | null) => apiRequest<any>(`/crm/loyalty/${qs(org)}`),
  updateLoyaltyProgram: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/crm/loyalty/${qs(org)}`, { method: "PATCH", body: JSON.stringify(payload) }),
  createTier: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/crm/loyalty/tiers/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  createReward: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/crm/loyalty/rewards/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  adjustPoints: (org: string, payload: { customer_id: string; points_delta: number; reason: string }) =>
    apiRequest<any>(`/crm/loyalty/adjust/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  claimReward: (org: string, payload: { customer_id: string; reward_id: string }) =>
    apiRequest<any>(`/crm/loyalty/claim-reward/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listCoupons: (org?: string | null) => apiRequest<any[]>(`/crm/coupons/${qs(org)}`),
  createCoupon: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/crm/coupons/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listOffers: (org?: string | null) => apiRequest<any[]>(`/crm/offers/${qs(org)}`),
  createOffer: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/crm/offers/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listFeedback: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/crm/feedback/${qs(org, branch)}`),
  createFeedback: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/crm/feedback/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  respondFeedback: (org: string, id: string, payload: Record<string, any>) =>
    apiRequest<any>(`/crm/feedback/${id}/respond/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listComplaints: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/crm/complaints/${qs(org, branch)}`),
  createComplaint: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/crm/complaints/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  actionComplaint: (org: string, id: string, action: string, payload?: Record<string, any>) =>
    apiRequest<any>(`/crm/complaints/${id}/${action}/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload || {}),
    }),

  listCampaigns: (org?: string | null) => apiRequest<any[]>(`/crm/campaigns/${qs(org)}`),
  createCampaign: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/crm/campaigns/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  dispatchCampaign: (org: string, id: string) =>
    apiRequest<any>(`/crm/campaigns/${id}/dispatch/${qs(org)}`, { method: "POST" }),

  getAnalytics: (org?: string | null) => apiRequest<any>(`/crm/analytics/${qs(org)}`),
};
