import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  PageHeading,
  SearchInput,
  Select,
  StatusBadge,
  SupportingText,
} from "@/components/ui";
import { apiRequest } from "@/services/apiClient";
import { LoginAttemptItem } from "@/types/api";

export const LoginActivityPage: React.FC = () => {
  const [search, setSearch] = useState("");
  const [successFilter, setSuccessFilter] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["platform-login-activity", search, successFilter],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search) qs.set("search", search);
      if (successFilter) qs.set("success", successFilter);
      const q = qs.toString();
      return apiRequest<LoginAttemptItem[]>(`/platform/login-activity/${q ? `?${q}` : ""}`);
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>Login Activity</PageHeading>
        <SupportingText>
          Platform-wide authentication attempts, IP addresses, and outcomes.
        </SupportingText>
      </div>

      <GlassCard className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="flex-1">
          <SearchInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by email or IP..."
          />
        </div>
        <Select
          value={successFilter}
          onChange={(e) => setSuccessFilter(e.target.value)}
          className="sm:w-44"
          options={[
            { value: "", label: "All outcomes" },
            { value: "true", label: "Successful" },
            { value: "false", label: "Failed" },
          ]}
        />
      </GlassCard>

      <GlassCard className="overflow-hidden">
        {isLoading ? (
          <div className="p-6">
            <LoadingSkeleton rows={5} />
          </div>
        ) : !data || data.length === 0 ? (
          <EmptyState title="No login attempts" description="Authentication history will appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-xs font-medium text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-3.5">Email</th>
                  <th className="px-5 py-3.5">IP Address</th>
                  <th className="px-5 py-3.5">Outcome</th>
                  <th className="px-5 py-3.5">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.map((row) => (
                  <tr key={row.id}>
                    <td className="px-5 py-3.5 font-medium text-[var(--text-primary)]">{row.email}</td>
                    <td className="px-5 py-3.5 text-[var(--text-secondary)]">{row.ip_address || "—"}</td>
                    <td className="px-5 py-3.5">
                      <StatusBadge
                        label={row.success ? "success" : row.failure_reason || "failed"}
                        tone={row.success ? "success" : "danger"}
                      />
                    </td>
                    <td className="px-5 py-3.5 text-xs text-[var(--text-muted)]">
                      {new Date(row.created_at).toLocaleString()}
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
