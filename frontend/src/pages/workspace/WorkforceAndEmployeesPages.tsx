import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { CalendarCheck, Clock, Users } from "lucide-react";
import { Button, EmptyState, GlassCard, LoadingSkeleton, MetricCard, StatusBadge, TextInput, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { workforceApi } from "@/services/workforceApi";
import { WorkforceSubNav } from "./WorkforceShell";

export const WorkforceDashboardPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({
    queryKey: ["wf-dashboard", orgId, activeBranchId],
    queryFn: () => workforceApi.getDashboard(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });
  const d = query.data;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Workforce Command</h1>
      <WorkforceSubNav />
      {query.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : d ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard label="Active / Total Staff" value={`${d.active_employees} / ${d.total_employees}`} icon={<Users className="h-4 w-4" />} />
          <MetricCard label="Present Today" value={String(d.present_today)} icon={<Clock className="h-4 w-4" />} />
          <MetricCard label="Checked In Now" value={String(d.currently_checked_in)} />
          <MetricCard label="Upcoming Shifts (7d)" value={String(d.upcoming_shifts_7d)} icon={<CalendarCheck className="h-4 w-4" />} />
          <MetricCard label="Pending Leave Requests" value={String(d.pending_leave_requests)} />
          <MetricCard label="Pending Shift Swaps" value={String(d.pending_shift_swaps)} />
          <MetricCard label="Late Arrivals Today" value={String(d.late_today)} />
          {d.latest_payroll_run && (
            <MetricCard label={`Payroll (${d.latest_payroll_run.status})`} value={`₹${d.latest_payroll_run.total_net}`} />
          )}
        </div>
      ) : null}
    </div>
  );
};

export const EmployeesListPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [code, setCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [empType, setEmpType] = useState("full_time");

  const query = useQuery({
    queryKey: ["wf-employees", orgId, activeBranchId],
    queryFn: () => workforceApi.listEmployees(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      workforceApi.createEmployee(orgId!, {
        employee_code: code,
        full_name: fullName,
        phone,
        employment_type: empType,
        primary_branch: activeBranchId || undefined,
      }),
    onSuccess: () => {
      setCode("");
      setFullName("");
      setPhone("");
      qc.invalidateQueries({ queryKey: ["wf-employees"] });
      pushToast({ title: "Employee profile created", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Failed to create employee", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Employees</h1>
      <WorkforceSubNav />
      <GlassCard className="p-5">
        <div className="grid gap-3 sm:grid-cols-5">
          <TextInput placeholder="Code (EMP-01)" value={code} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value)} />
          <TextInput placeholder="Full Name" value={fullName} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFullName(e.target.value)} />
          <TextInput placeholder="Phone" value={phone} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPhone(e.target.value)} />
          <select value={empType} onChange={(e) => setEmpType(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="full_time">Full-time</option>
            <option value="part_time">Part-time</option>
            <option value="contract">Contract</option>
            <option value="casual">Casual</option>
          </select>
          <Button disabled={!code || !fullName} onClick={() => createMutation.mutate()}>Add Employee</Button>
        </div>
      </GlassCard>

      <GlassCard className="p-5">
        {(query.data || []).length === 0 ? (
          <EmptyState title="No employees found" description="Create an employee profile above." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-black/10 text-xs uppercase text-[var(--text-secondary)] dark:border-white/10">
                <tr>
                  <th className="py-2 pr-3">Code</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Branch</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Profile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5 dark:divide-white/5">
                {(query.data || []).map((emp: any) => (
                  <tr key={emp.id}>
                    <td className="py-2 pr-3 font-mono text-xs">{emp.employee_code}</td>
                    <td className="py-2 pr-3 font-medium">{emp.full_name}</td>
                    <td className="py-2 pr-3 text-[var(--text-secondary)]">{emp.primary_branch_name || "Unassigned"}</td>
                    <td className="py-2 pr-3"><StatusBadge label={emp.employment_type.replace("_", " ")} /></td>
                    <td className="py-2 pr-3"><StatusBadge tone={emp.status === "active" ? "success" : "warning"} label={emp.status} /></td>
                    <td className="py-2 text-right">
                      <Link className="text-xs font-medium text-[var(--accent-primary)] hover:underline" to={`/workspace/employees/${emp.id}`}>
                        View →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
};

export const EmployeeDetailPage: React.FC = () => {
  const { employeeId } = useParams<{ employeeId: string }>();
  const { activeOrg } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({
    queryKey: ["wf-employee", orgId, employeeId],
    queryFn: () => workforceApi.getEmployee(orgId!, employeeId!),
    enabled: Boolean(orgId && employeeId),
  });
  const d = query.data;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">{d?.employee?.full_name || "Employee Profile"}</h1>
      <WorkforceSubNav />
      {d && (
        <div className="grid gap-6 lg:grid-cols-2">
          <GlassCard className="p-5 space-y-2 text-sm">
            <h2 className="text-base font-semibold">Employment Details</h2>
            <p>Code: <span className="font-mono">{d.employee.employee_code}</span></p>
            <p>Type: {d.employee.employment_type}</p>
            <p>Joined: {d.employee.joining_date}</p>
            <p>Account Linked: {d.employee.linked_user_email || "No login account linked"}</p>
          </GlassCard>
          <GlassCard className="p-5 space-y-2 text-sm">
            <h2 className="text-base font-semibold">Branch Assignment History</h2>
            {d.assignments.map((a: any) => (
              <div key={a.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 dark:border-white/10 dark:bg-white/5">
                <span>{a.branch_name}</span>
                <StatusBadge tone={a.is_primary ? "success" : "info"} label={a.is_primary ? "Primary" : "Secondary"} />
              </div>
            ))}
          </GlassCard>
        </div>
      )}
    </div>
  );
};

export const DepartmentsAndPositionsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [deptName, setDeptName] = useState("");
  const [deptCode, setDeptCode] = useState("");
  const [posTitle, setPosTitle] = useState("");
  const [posCode, setPosCode] = useState("");

  const deptQuery = useQuery({ queryKey: ["wf-depts", orgId], queryFn: () => workforceApi.listDepartments(orgId), enabled: Boolean(orgId) });
  const posQuery = useQuery({ queryKey: ["wf-positions", orgId], queryFn: () => workforceApi.listPositions(orgId), enabled: Boolean(orgId) });

  const deptMut = useMutation({
    mutationFn: () => workforceApi.createDepartment(orgId!, { name: deptName, code: deptCode }),
    onSuccess: () => {
      setDeptName("");
      setDeptCode("");
      qc.invalidateQueries({ queryKey: ["wf-depts"] });
      pushToast({ title: "Department added", tone: "success" });
    },
  });
  const posMut = useMutation({
    mutationFn: () => workforceApi.createPosition(orgId!, { title: posTitle, code: posCode }),
    onSuccess: () => {
      setPosTitle("");
      setPosCode("");
      qc.invalidateQueries({ queryKey: ["wf-positions"] });
      pushToast({ title: "Position added", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Departments & Job Positions</h1>
      <WorkforceSubNav />
      <div className="grid gap-6 lg:grid-cols-2">
        <GlassCard className="p-5 space-y-3">
          <h2 className="text-base font-semibold">Departments</h2>
          <div className="flex gap-2">
            <TextInput placeholder="Name" value={deptName} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDeptName(e.target.value)} />
            <TextInput placeholder="Code" value={deptCode} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDeptCode(e.target.value)} />
            <Button disabled={!deptName || !deptCode} onClick={() => deptMut.mutate()}>Add</Button>
          </div>
          {(deptQuery.data || []).map((d: any) => (
            <div key={d.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
              <span>{d.name}</span>
              <span className="font-mono text-xs">{d.code}</span>
            </div>
          ))}
        </GlassCard>

        <GlassCard className="p-5 space-y-3">
          <h2 className="text-base font-semibold">Job Positions</h2>
          <div className="flex gap-2">
            <TextInput placeholder="Title" value={posTitle} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPosTitle(e.target.value)} />
            <TextInput placeholder="Code" value={posCode} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPosCode(e.target.value)} />
            <Button disabled={!posTitle || !posCode} onClick={() => posMut.mutate()}>Add</Button>
          </div>
          {(posQuery.data || []).map((p: any) => (
            <div key={p.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
              <span>{p.title}</span>
              <span className="font-mono text-xs">{p.code}</span>
            </div>
          ))}
        </GlassCard>
      </div>
    </div>
  );
};

export const BranchAssignmentsPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({
    queryKey: ["wf-assignments", orgId, activeBranchId],
    queryFn: () => workforceApi.listAssignments(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Branch Assignments</h1>
      <WorkforceSubNav />
      <GlassCard className="p-5 space-y-2">
        {(query.data || []).map((a: any) => (
          <div key={a.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <span>{a.employee_name} → {a.branch_name}</span>
            <StatusBadge tone={a.is_primary ? "success" : "info"} label={a.is_primary ? "Primary" : "Assigned"} />
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const PerformanceAndActivityPage: React.FC<{ mode: "performance" | "activity" }> = ({ mode }) => {
  const { activeOrg } = useTenant();
  const orgId = activeOrg?.id;
  const perfQuery = useQuery({ queryKey: ["wf-perf", orgId], queryFn: () => workforceApi.listPerformance(orgId), enabled: Boolean(orgId && mode === "performance") });
  const actQuery = useQuery({ queryKey: ["wf-act", orgId], queryFn: () => workforceApi.listActivity(orgId), enabled: Boolean(orgId && mode === "activity") });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">
        {mode === "performance" ? "Employee Performance" : "Staff Activity Timeline"}
      </h1>
      <WorkforceSubNav />
      <GlassCard className="p-5 space-y-2">
        {mode === "performance"
          ? (perfQuery.data || []).map((r: any) => (
              <div key={r.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
                <span>{r.employee_name} · {r.review_period}</span>
                <StatusBadge label={r.status} />
              </div>
            ))
          : (actQuery.data || []).map((a: any) => (
              <div key={a.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
                <span>{a.description}</span>
                <StatusBadge label={a.event_type} />
              </div>
            ))}
      </GlassCard>
    </div>
  );
};
