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

export const analyticsApi = {
  getWorkspaceOverview: (org?: string | null, branch?: string | null) =>
    apiRequest<any>(`/analytics/workspace/overview/${qs(org, branch)}`),
  getWorkspaceSales: (org?: string | null, branch?: string | null) =>
    apiRequest<any>(`/analytics/workspace/sales/${qs(org, branch)}`),
  getWorkspaceMenu: (org?: string | null, branch?: string | null) =>
    apiRequest<any>(`/analytics/workspace/menu/${qs(org, branch)}`),
  getWorkspaceCustomers: (org?: string | null) =>
    apiRequest<any>(`/analytics/workspace/customers/${qs(org)}`),
  getWorkspaceInventory: (org?: string | null, branch?: string | null) =>
    apiRequest<any>(`/analytics/workspace/inventory/${qs(org, branch)}`),
  getWorkspaceEmployees: (org?: string | null, branch?: string | null) =>
    apiRequest<any>(`/analytics/workspace/employees/${qs(org, branch)}`),
  getWorkspaceBranches: (org?: string | null) =>
    apiRequest<any[]>(`/analytics/workspace/branches/${qs(org)}`),

  getPlatformUsage: () => apiRequest<any>(`/analytics/platform/usage/`),
  listReconciliations: () => apiRequest<any[]>(`/analytics/platform/reconciliation/`),
  runReconciliation: (organization_id?: string, rebuild?: boolean) =>
    apiRequest<any>(`/analytics/platform/reconciliation/`, {
      method: "POST",
      body: JSON.stringify({ organization_id, rebuild: Boolean(rebuild) }),
    }),
};
