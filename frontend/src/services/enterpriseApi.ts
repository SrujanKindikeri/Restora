import { apiRequest } from "./apiClient";

function qs(org?: string | null) {
  return org ? `?organization=${org}` : "";
}

export const enterpriseApi = {
  listRoles: (org?: string | null) => apiRequest<any[]>(`/enterprise/roles/${qs(org)}`),
  createRole: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/enterprise/roles/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listSavedReports: (org?: string | null) => apiRequest<any[]>(`/enterprise/saved-reports/${qs(org)}`),
  createSavedReport: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/enterprise/saved-reports/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listScheduledReports: (org?: string | null) => apiRequest<any[]>(`/enterprise/scheduled-reports/${qs(org)}`),
  createScheduledReport: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/enterprise/scheduled-reports/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listWorkflows: (org?: string | null) => apiRequest<any[]>(`/enterprise/workflows/${qs(org)}`),
  createWorkflow: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/enterprise/workflows/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listIntegrations: (org?: string | null) => apiRequest<any[]>(`/enterprise/integrations/${qs(org)}`),
  createIntegration: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/enterprise/integrations/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listApiKeys: (org?: string | null) => apiRequest<any[]>(`/enterprise/api-keys/${qs(org)}`),
  createApiKey: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/enterprise/api-keys/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listWebhooks: (org?: string | null) => apiRequest<any[]>(`/enterprise/webhooks/${qs(org)}`),
  createWebhook: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/enterprise/webhooks/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listImportExport: (org?: string | null) => apiRequest<any>(`/enterprise/import-export/${qs(org)}`),
  runImport: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/enterprise/import-export/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listSystemConfig: (org?: string | null) => apiRequest<any[]>(`/enterprise/system-config/${qs(org)}`),
  saveSystemConfig: (org: string | null, payload: Record<string, any>) =>
    apiRequest<any>(`/enterprise/system-config/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listEntitlements: () => apiRequest<any[]>(`/enterprise/entitlements/`),
  saveEntitlement: (payload: Record<string, any>) =>
    apiRequest<any>(`/enterprise/entitlements/`, { method: "POST", body: JSON.stringify(payload) }),

  listBackups: () => apiRequest<any[]>(`/enterprise/backups/`),
  createBackup: (scope: string) =>
    apiRequest<any>(`/enterprise/backups/`, { method: "POST", body: JSON.stringify({ scope }) }),
  verifyBackup: (id: string) =>
    apiRequest<any>(`/enterprise/backups/${id}/verify/`, { method: "POST" }),

  getPlatformHealth: () => apiRequest<any>(`/enterprise/platform-health/`),
};
