import React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldOff } from "lucide-react";
import {
  Button,
  GlassCard,
  LoadingSkeleton,
  StatusBadge,
  toneForStatus,
} from "@/components/ui/GlassPrimitives";
import { platformAdminApi } from "@/services/platformAdminApi";

export const SecurityCenterPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["security-center"],
    queryFn: platformAdminApi.getSecurityCenter,
  });

  const revokeMutation = useMutation({
    mutationFn: platformAdminApi.revokeSession,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["security-center"] });
    },
  });

  if (isLoading || !data) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold text-slate-900">Security Center</h1>
        <LoadingSkeleton rows={5} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Security Center</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Monitor authentication activity, locked accounts, and active user sessions.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <GlassCard className="p-5">
          <p className="text-xs font-medium text-slate-500">Active Sessions</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900">
            {data.summary.active_sessions}
          </p>
        </GlassCard>
        <GlassCard className="p-5">
          <p className="text-xs font-medium text-slate-500">Failed Logins (24h)</p>
          <p className="mt-2 text-2xl font-semibold text-rose-700">
            {data.summary.failed_logins_24h}
          </p>
        </GlassCard>
        <GlassCard className="p-5">
          <p className="text-xs font-medium text-slate-500">Locked Accounts</p>
          <p className="mt-2 text-2xl font-semibold text-amber-700">
            {data.summary.locked_accounts}
          </p>
        </GlassCard>
      </div>

      <GlassCard className="p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-4">Active Sessions</h2>
        {data.active_sessions.length === 0 ? (
          <p className="text-sm text-slate-500">No active sessions.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-900/[0.06] text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-2.5 pr-4">User</th>
                  <th className="py-2.5 pr-4">IP Address</th>
                  <th className="py-2.5 pr-4">Remember Me</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.05]">
                {data.active_sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 pr-4">
                      <p className="font-medium text-slate-900">{s.user_name}</p>
                      <p className="text-xs text-slate-500">{s.user_email}</p>
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600">{s.ip_address || "—"}</td>
                    <td className="py-2.5 pr-4 text-slate-600">{s.remember_me ? "Yes" : "No"}</td>
                    <td className="py-2.5 text-right">
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => revokeMutation.mutate(s.id)}
                      >
                        <ShieldOff className="h-3.5 w-3.5" />
                        Revoke
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <GlassCard className="p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-4">Recent Login Attempts</h2>
        <div className="divide-y divide-slate-900/[0.05]">
          {data.login_attempts.slice(0, 10).map((att) => (
            <div key={att.id} className="py-2.5 flex items-center justify-between text-sm">
              <div>
                <span className="font-medium text-slate-800">{att.email}</span>
                <span className="ml-2 text-xs text-slate-500">{att.ip_address || "—"}</span>
              </div>
              <StatusBadge
                label={att.success ? "success" : att.failure_reason || "failed"}
                tone={toneForStatus(att.success ? "success" : "failed")}
              />
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
};
