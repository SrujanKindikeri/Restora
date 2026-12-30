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

export const financeApi = {
  getDashboard: (org?: string | null, branch?: string | null, start_date?: string, end_date?: string) =>
    apiRequest<any>(`/finance/dashboard/${qs(org, branch, { start_date, end_date })}`),
  getSalesReport: (org?: string | null, branch?: string | null, start_date?: string, end_date?: string) =>
    apiRequest<any>(`/finance/sales-report/${qs(org, branch, { start_date, end_date })}`),
  getTaxReport: (org?: string | null, branch?: string | null, start_date?: string, end_date?: string) =>
    apiRequest<any>(`/finance/tax-report/${qs(org, branch, { start_date, end_date })}`),
  getProfitLoss: (org?: string | null, branch?: string | null, start_date?: string, end_date?: string) =>
    apiRequest<any>(`/finance/profit-loss/${qs(org, branch, { start_date, end_date })}`),
  getBranchSummaries: (org?: string | null, start_date?: string, end_date?: string) =>
    apiRequest<any[]>(`/finance/branch-summaries/${qs(org, undefined, { start_date, end_date })}`),

  listAccounts: (org?: string | null) => apiRequest<any[]>(`/finance/accounts/${qs(org)}`),
  createAccount: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/finance/accounts/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listPeriods: (org?: string | null) => apiRequest<any[]>(`/finance/periods/${qs(org)}`),
  createPeriod: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/finance/periods/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  actionPeriod: (org: string, id: string, action: string) =>
    apiRequest<any>(`/finance/periods/${id}/${action}/${qs(org)}`, { method: "POST" }),

  listJournal: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/finance/journal/${qs(org, branch)}`),
  reverseJournal: (org: string, id: string, reason: string) =>
    apiRequest<any>(`/finance/journal/${id}/reverse/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  listExpenseCategories: (org?: string | null) =>
    apiRequest<any[]>(`/finance/expense-categories/${qs(org)}`),
  createExpenseCategory: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/finance/expense-categories/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  listExpenses: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/finance/expenses/${qs(org, branch)}`),
  createExpense: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/finance/expenses/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  actionExpense: (org: string, id: string, action: string) =>
    apiRequest<any>(`/finance/expenses/${id}/${action}/${qs(org)}`, { method: "POST" }),

  listCashSessions: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/finance/cash-sessions/${qs(org, branch)}`),
  openCashSession: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/finance/cash-sessions/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  actionCashSession: (org: string, id: string, action: string, payload: Record<string, any>) =>
    apiRequest<any>(`/finance/cash-sessions/${id}/${action}/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listReconciliations: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/finance/reconciliations/${qs(org, branch)}`),
  reconcilePayment: (org: string, id: string, payload: Record<string, any>) =>
    apiRequest<any>(`/finance/reconciliations/${id}/reconcile/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listRefunds: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/finance/refunds/${qs(org, branch)}`),

  listPayables: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/finance/payables/${qs(org, branch)}`),
  payPayable: (org: string, id: string, payload: Record<string, any>) =>
    apiRequest<any>(`/finance/payables/${id}/pay/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listReceivables: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/finance/receivables/${qs(org, branch)}`),
  payReceivable: (org: string, id: string, payload: Record<string, any>) =>
    apiRequest<any>(`/finance/receivables/${id}/pay/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listAudit: (org?: string | null) => apiRequest<any[]>(`/finance/audit/${qs(org)}`),
};
