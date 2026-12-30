import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, GlassCard, StatusBadge, TextInput, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { workforceApi } from "@/services/workforceApi";
import { WorkforceSubNav } from "./WorkforceShell";

export const PayrollPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [periodStart, setPeriodStart] = useState(new Date().toISOString().slice(0, 8) + "01");
  const [periodEnd, setPeriodEnd] = useState(new Date().toISOString().slice(0, 10));

  const runsQuery = useQuery({ queryKey: ["wf-payroll-runs", orgId], queryFn: () => workforceApi.listPayrollRuns(orgId), enabled: Boolean(orgId) });

  const calcMut = useMutation({
    mutationFn: () => workforceApi.createPayrollRun(orgId!, { period_start: periodStart, period_end: periodEnd }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wf-payroll-runs"] });
      pushToast({ title: "Payroll run calculated", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Payroll calculation failed", tone: "error" }),
  });

  const actionMut = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) => workforceApi.actionPayrollRun(orgId!, id, action),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wf-payroll-runs"] });
      pushToast({ title: "Payroll run updated", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Payroll action failed", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Payroll Runs & Payslips</h1>
      <WorkforceSubNav />
      <GlassCard className="p-5 grid gap-3 sm:grid-cols-3">
        <TextInput type="date" value={periodStart} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPeriodStart(e.target.value)} />
        <TextInput type="date" value={periodEnd} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPeriodEnd(e.target.value)} />
        <Button onClick={() => calcMut.mutate()}>Calculate Payroll Run</Button>
      </GlassCard>

      <GlassCard className="p-5 space-y-3">
        {(runsQuery.data || []).map((run: any) => (
          <div key={run.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/5 bg-white/60 p-3 dark:border-white/10 dark:bg-white/5">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-semibold">{run.run_number}</span>
                <StatusBadge label={run.status} />
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                {run.period_start} → {run.period_end} · Net Payable: ₹{run.total_net} ({run.items?.length || 0} employees)
              </p>
            </div>
            <div className="flex gap-2">
              {run.status === "calculated" && <Button size="sm" onClick={() => actionMut.mutate({ id: run.id, action: "approve" })}>Approve</Button>}
              {run.status === "approved" && <Button size="sm" onClick={() => actionMut.mutate({ id: run.id, action: "finalize" })}>Finalize & Issue Payslips</Button>}
              {run.status === "finalized" && <Button size="sm" variant="outline" onClick={() => actionMut.mutate({ id: run.id, action: "pay" })}>Mark Paid</Button>}
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};
