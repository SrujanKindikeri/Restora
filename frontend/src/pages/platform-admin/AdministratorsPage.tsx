import React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import {
  Button,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  PageHeading,
  StatusBadge,
  SupportingText,
  toneForStatus,
  useToast,
} from "@/components/ui";
import { apiRequest } from "@/services/apiClient";
import { PaginatedResponse } from "@/types/api";

interface PlatformAdminItem {
  id: string;
  user: string;
  user_email: string;
  user_name: string;
  user_status: string;
  mfa_enabled: boolean;
  role_name: string;
  role_slug: string;
  is_active: boolean;
  last_login: string | null;
}

export const AdministratorsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const { data, isLoading } = useQuery({
    queryKey: ["platform-administrators"],
    queryFn: () => apiRequest<PaginatedResponse<PlatformAdminItem>>("/platform/administrators/"),
  });

  const suspendMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/platform/administrators/${id}/suspend/`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform-administrators"] });
      pushToast({ tone: "success", title: "Administrator suspended" });
    },
    onError: (err: Error) => {
      pushToast({ tone: "error", title: err.message });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>Platform Administrators</PageHeading>
        <SupportingText>
          Manage users with platform-level administrative privileges and verify MFA compliance.
        </SupportingText>
      </div>

      <GlassCard className="overflow-hidden">
        {isLoading ? (
          <div className="p-6">
            <LoadingSkeleton rows={4} />
          </div>
        ) : !data || data.results.length === 0 ? (
          <EmptyState
            title="No administrator assignments"
            description="Assign platform roles to authorized administrators."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-xs font-medium text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-3.5">Administrator</th>
                  <th className="px-5 py-3.5">Role</th>
                  <th className="px-5 py-3.5">MFA</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.results.map((admin) => (
                  <tr key={admin.id}>
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-[var(--text-primary)]">{admin.user_name}</p>
                      <p className="text-xs text-[var(--text-muted)]">{admin.user_email}</p>
                    </td>
                    <td className="px-5 py-3.5 text-[var(--text-secondary)]">{admin.role_name}</td>
                    <td className="px-5 py-3.5">
                      <StatusBadge
                        label={admin.mfa_enabled ? "MFA Enabled" : "MFA Required"}
                        tone={admin.mfa_enabled ? "success" : "warning"}
                      />
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge
                        label={admin.is_active ? "active" : "suspended"}
                        tone={toneForStatus(admin.is_active ? "active" : "suspended")}
                      />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {admin.is_active ? (
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => suspendMutation.mutate(admin.id)}
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                          Suspend
                        </Button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Suspended
                        </span>
                      )}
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
