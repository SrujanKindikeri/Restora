import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import {
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  StatusBadge,
  toneForStatus,
} from "@/components/ui/GlassPrimitives";
import { platformAdminApi } from "@/services/platformAdminApi";

export const AuditLogsPage: React.FC = () => {
  const [search, setSearch] = useState("");
  const [severity, setSeverity] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["audit-logs", search, severity],
    queryFn: () => platformAdminApi.listAuditLogs({ search, severity }),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Audit Logs</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Immutable administrative and security event trail stored in PostgreSQL.
        </p>
      </div>

      <GlassCard className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search by actor, action, or resource..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="glass-input pl-10"
          />
        </div>
        <select
          value={severity}
          onChange={(e) => setSeverity(e.target.value)}
          className="glass-input sm:w-44"
        >
          <option value="">All severities</option>
          <option value="info">Info</option>
          <option value="warning">Warning</option>
          <option value="critical">Critical</option>
        </select>
      </GlassCard>

      <GlassCard className="overflow-hidden">
        {isLoading ? (
          <div className="p-6">
            <LoadingSkeleton rows={5} />
          </div>
        ) : !data || data.results.length === 0 ? (
          <EmptyState title="No audit logs" description="Administrative actions will appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-900/[0.06] bg-slate-50/70 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Action</th>
                  <th className="px-5 py-3.5">Actor</th>
                  <th className="px-5 py-3.5">Resource</th>
                  <th className="px-5 py-3.5">Severity</th>
                  <th className="px-5 py-3.5">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.05]">
                {data.results.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3.5 font-medium text-slate-900">
                      {log.action.replace(/_/g, " ")}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">{log.actor_email || "System"}</td>
                    <td className="px-5 py-3.5 text-slate-600">
                      {log.resource_type}
                      {log.resource_id ? ` · ${log.resource_id.slice(0, 8)}` : ""}
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge label={log.severity} tone={toneForStatus(log.severity)} />
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">{log.ip_address || "—"}</td>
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
