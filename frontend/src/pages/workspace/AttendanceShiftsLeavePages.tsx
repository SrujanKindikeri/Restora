import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, GlassCard, StatusBadge, TextInput, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { workforceApi } from "@/services/workforceApi";
import { WorkforceSubNav } from "./WorkforceShell";

export const AttendancePage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;
  const [empId, setEmpId] = useState("");

  const attQuery = useQuery({ queryKey: ["wf-att", orgId, activeBranchId], queryFn: () => workforceApi.listAttendance(orgId, activeBranchId), enabled: Boolean(orgId) });
  const empQuery = useQuery({ queryKey: ["wf-employees", orgId, activeBranchId], queryFn: () => workforceApi.listEmployees(orgId, activeBranchId), enabled: Boolean(orgId) });

  const inMut = useMutation({
    mutationFn: () => workforceApi.checkIn(orgId!, { employee_id: empId || undefined, branch: activeBranchId || undefined, method: "manager" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wf-att"] });
      pushToast({ title: "Checked in", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Check-in failed", tone: "error" }),
  });

  const outMut = useMutation({
    mutationFn: () => workforceApi.checkOut(orgId!, { employee_id: empId || undefined }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wf-att"] });
      pushToast({ title: "Checked out", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Check-out failed", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Attendance</h1>
      <WorkforceSubNav />
      <GlassCard className="p-5 flex flex-wrap gap-3 items-center">
        <select value={empId} onChange={(e) => setEmpId(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-3 text-sm dark:border-white/15 dark:bg-slate-900">
          <option value="">My Linked Profile</option>
          {(empQuery.data || []).map((e: any) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
        </select>
        <Button onClick={() => inMut.mutate()}>Check In</Button>
        <Button variant="outline" onClick={() => outMut.mutate()}>Check Out</Button>
      </GlassCard>

      <GlassCard className="p-5 space-y-2">
        {(attQuery.data || []).map((r: any) => (
          <div key={r.id} className="flex flex-wrap items-center justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-medium">{r.employee_name}</span>
              <span className="ml-2 text-xs text-[var(--text-secondary)]">{r.attendance_date} · {r.worked_minutes}m worked</span>
            </div>
            <StatusBadge label={r.status} />
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const ShiftsPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [name, setName] = useState("");
  const [shiftDate, setShiftDate] = useState(new Date().toISOString().slice(0, 10));

  const query = useQuery({ queryKey: ["wf-shifts", orgId, activeBranchId], queryFn: () => workforceApi.listShifts(orgId, activeBranchId), enabled: Boolean(orgId) });

  const createMut = useMutation({
    mutationFn: () =>
      workforceApi.createShift(orgId!, {
        name,
        shift_date: shiftDate,
        start_at: `${shiftDate}T09:00:00Z`,
        end_at: `${shiftDate}T17:00:00Z`,
        branch: activeBranchId || undefined,
      }),
    onSuccess: () => {
      setName("");
      qc.invalidateQueries({ queryKey: ["wf-shifts"] });
      pushToast({ title: "Shift created", tone: "success" });
    },
  });

  const pubMut = useMutation({
    mutationFn: (id: string) => workforceApi.actionShift(orgId!, id, "publish"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wf-shifts"] });
      pushToast({ title: "Shift published", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Shift Scheduling</h1>
      <WorkforceSubNav />
      <GlassCard className="p-5 grid gap-3 sm:grid-cols-3">
        <TextInput placeholder="Shift name (e.g. Morning)" value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} />
        <TextInput type="date" value={shiftDate} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setShiftDate(e.target.value)} />
        <Button disabled={!name} onClick={() => createMut.mutate()}>Create Shift</Button>
      </GlassCard>

      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((s: any) => (
          <div key={s.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-medium">{s.name}</span>
              <span className="ml-2 text-xs text-[var(--text-secondary)]">{s.shift_date} · {s.branch_name}</span>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge label={s.status} />
              {s.status === "draft" && <Button size="sm" onClick={() => pubMut.mutate(s.id)}>Publish</Button>}
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const LeavePage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [ltName, setLtName] = useState("");
  const [ltCode, setLtCode] = useState("");
  const typesQuery = useQuery({ queryKey: ["wf-leave-types", orgId], queryFn: () => workforceApi.listLeaveTypes(orgId), enabled: Boolean(orgId) });
  const reqQuery = useQuery({ queryKey: ["wf-leave-reqs", orgId], queryFn: () => workforceApi.listLeaveRequests(orgId), enabled: Boolean(orgId) });

  const createTypeMut = useMutation({
    mutationFn: () => workforceApi.createLeaveType(orgId!, { name: ltName, code: ltCode }),
    onSuccess: () => {
      setLtName("");
      setLtCode("");
      qc.invalidateQueries({ queryKey: ["wf-leave-types"] });
      pushToast({ title: "Leave type created", tone: "success" });
    },
  });

  const actionMut = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) => workforceApi.actionLeaveRequest(orgId!, id, action),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wf-leave-reqs"] });
      pushToast({ title: "Leave request updated", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Leave action failed", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Leave Management</h1>
      <WorkforceSubNav />
      <GlassCard className="p-5 grid gap-3 sm:grid-cols-3">
        <TextInput placeholder="Leave Type Name" value={ltName} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLtName(e.target.value)} />
        <TextInput placeholder="Code (e.g. CL)" value={ltCode} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLtCode(e.target.value)} />
        <Button disabled={!ltName || !ltCode} onClick={() => createTypeMut.mutate()}>Add Leave Type ({(typesQuery.data || []).length})</Button>
      </GlassCard>

      <GlassCard className="p-5 space-y-2.5">
        {(reqQuery.data || []).map((lr: any) => (
          <div key={lr.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-medium">{lr.employee_name}</span>
              <span className="ml-2 text-xs text-[var(--text-secondary)]">{lr.leave_type_name} · {lr.start_date} → {lr.end_date} ({lr.days_requested}d)</span>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge label={lr.status} />
              {lr.status === "submitted" && (
                <>
                  <Button size="sm" onClick={() => actionMut.mutate({ id: lr.id, action: "approve" })}>Approve</Button>
                  <Button size="sm" variant="destructive" onClick={() => actionMut.mutate({ id: lr.id, action: "reject" })}>Reject</Button>
                </>
              )}
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const MyProfilePage: React.FC = () => {
  const { activeOrg } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({ queryKey: ["wf-my-profile", orgId], queryFn: () => workforceApi.getMyProfile(orgId), enabled: Boolean(orgId) });
  const d = query.data;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Employee Self-Service</h1>
      <WorkforceSubNav />
      {d && !d.linked ? (
        <GlassCard className="p-5 text-sm text-[var(--text-secondary)]">
          Your login account is not currently linked to an employee profile in this organization.
        </GlassCard>
      ) : d?.employee ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <GlassCard className="p-5 space-y-2 text-sm">
            <h2 className="text-base font-semibold">{d.employee.full_name}</h2>
            <p>Code: {d.employee.employee_code} · Branch: {d.employee.primary_branch_name || "—"}</p>
            <p>Upcoming Shifts: {d.upcoming_shifts.length} · Payslips: {d.payslips.length}</p>
          </GlassCard>
          <GlassCard className="p-5 space-y-2 text-sm">
            <h2 className="text-base font-semibold">My Payslips</h2>
            {d.payslips.map((p: any) => (
              <div key={p.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 dark:border-white/10 dark:bg-white/5">
                <span className="font-mono">{p.payslip_number}</span>
                <span className="font-mono font-semibold">₹{p.snapshot?.net_payable}</span>
              </div>
            ))}
          </GlassCard>
        </div>
      ) : null}
    </div>
  );
};
