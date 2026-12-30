import { apiRequest } from "./apiClient";

function qs(org?: string | null, branch?: string | null) {
  const p = new URLSearchParams();
  if (org) p.set("organization", org);
  if (branch) p.set("branch", branch);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export const workforceApi = {
  getDashboard: (org?: string | null, branch?: string | null) =>
    apiRequest<any>(`/workforce/dashboard/${qs(org, branch)}`),
  getMyProfile: (org?: string | null) =>
    apiRequest<any>(`/workforce/my-profile/${qs(org)}`),

  listDepartments: (org?: string | null) =>
    apiRequest<any[]>(`/workforce/departments/${qs(org)}`),
  createDepartment: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/workforce/departments/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listPositions: (org?: string | null) =>
    apiRequest<any[]>(`/workforce/positions/${qs(org)}`),
  createPosition: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/workforce/positions/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listEmployees: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/workforce/employees/${qs(org, branch)}`),
  createEmployee: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/workforce/employees/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  getEmployee: (org: string, id: string) =>
    apiRequest<any>(`/workforce/employees/${id}/${qs(org)}`),

  listAssignments: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/workforce/assignments/${qs(org, branch)}`),
  createAssignment: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/workforce/assignments/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listAttendance: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/workforce/attendance/${qs(org, branch)}`),
  checkIn: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/workforce/attendance/check-in/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  checkOut: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/workforce/attendance/check-out/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listShifts: (org?: string | null, branch?: string | null) =>
    apiRequest<any[]>(`/workforce/shifts/${qs(org, branch)}`),
  createShift: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/workforce/shifts/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  actionShift: (org: string, id: string, action: string, payload?: Record<string, any>) =>
    apiRequest<any>(`/workforce/shifts/${id}/${action}/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload || {}),
    }),

  listShiftSwaps: (org?: string | null) =>
    apiRequest<any[]>(`/workforce/shift-swaps/${qs(org)}`),
  reviewShiftSwap: (org: string, id: string, action: string) =>
    apiRequest<any>(`/workforce/shift-swaps/${id}/${action}/${qs(org)}`, { method: "POST" }),

  listLeaveTypes: (org?: string | null) =>
    apiRequest<any[]>(`/workforce/leave-types/${qs(org)}`),
  createLeaveType: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/workforce/leave-types/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  listLeaveRequests: (org?: string | null) =>
    apiRequest<any[]>(`/workforce/leave-requests/${qs(org)}`),
  createLeaveRequest: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/workforce/leave-requests/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  actionLeaveRequest: (org: string, id: string, action: string) =>
    apiRequest<any>(`/workforce/leave-requests/${id}/${action}/${qs(org)}`, { method: "POST" }),

  listSalaryStructures: (org?: string | null) =>
    apiRequest<any[]>(`/workforce/payroll/structures/${qs(org)}`),
  createSalaryStructure: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/workforce/payroll/structures/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  listCompensations: (org?: string | null) =>
    apiRequest<any[]>(`/workforce/payroll/compensations/${qs(org)}`),
  createCompensation: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/workforce/payroll/compensations/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  listPayrollRuns: (org?: string | null) =>
    apiRequest<any[]>(`/workforce/payroll/runs/${qs(org)}`),
  createPayrollRun: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/workforce/payroll/runs/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),
  actionPayrollRun: (org: string, id: string, action: string, payload?: Record<string, any>) =>
    apiRequest<any>(`/workforce/payroll/runs/${id}/${action}/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload || {}),
    }),
  listPayslips: (org?: string | null) =>
    apiRequest<any[]>(`/workforce/payroll/payslips/${qs(org)}`),

  listPerformance: (org?: string | null) =>
    apiRequest<any[]>(`/workforce/performance/${qs(org)}`),
  createPerformance: (org: string, payload: Record<string, any>) =>
    apiRequest<any>(`/workforce/performance/${qs(org)}`, { method: "POST", body: JSON.stringify(payload) }),

  listActivity: (org?: string | null) =>
    apiRequest<any[]>(`/workforce/activity/${qs(org)}`),
};
