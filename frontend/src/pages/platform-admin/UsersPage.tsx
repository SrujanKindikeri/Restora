import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, ShieldOff } from "lucide-react";
import {
  Button,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  Modal,
  StatusBadge,
} from "@/components/ui/GlassPrimitives";
import { platformAdminApi } from "@/services/platformAdminApi";

export const UsersPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [activeFilter, setActiveFilter] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["platform-users", search, roleFilter, activeFilter],
    queryFn: () =>
      platformAdminApi.listUsers({
        search,
        access_level: roleFilter,
        is_active: activeFilter,
      }),
  });

  const userDetailQuery = useQuery({
    queryKey: ["platform-user-detail", selectedUserId],
    queryFn: () => platformAdminApi.getUserDetail(selectedUserId!),
    enabled: Boolean(selectedUserId),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      active ? platformAdminApi.deactivateUser(id) : platformAdminApi.activateUser(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform-users"] });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: platformAdminApi.revokeUserSessions,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform-users"] });
      if (selectedUserId) {
        queryClient.invalidateQueries({ queryKey: ["platform-user-detail", selectedUserId] });
      }
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">User Management</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Inspect platform and tenant accounts, review access history, and revoke active sessions.
        </p>
      </div>

      <GlassCard className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search by name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="glass-input pl-10"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="glass-input sm:w-52"
        >
          <option value="">All access levels</option>
          <option value="platform_super_admin">Platform Super Admin</option>
          <option value="organization_admin">Organization Admin</option>
          <option value="branch_user">Branch User</option>
        </select>
        <select
          value={activeFilter}
          onChange={(e) => setActiveFilter(e.target.value)}
          className="glass-input sm:w-40"
        >
          <option value="">All statuses</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </GlassCard>

      <GlassCard className="overflow-hidden">
        {isLoading ? (
          <div className="p-6">
            <LoadingSkeleton rows={5} />
          </div>
        ) : !data || data.results.length === 0 ? (
          <EmptyState title="No users found" description="Try adjusting your search or filters." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-900/[0.06] bg-slate-50/70 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">User</th>
                  <th className="px-5 py-3.5">Access Level</th>
                  <th className="px-5 py-3.5">Organization</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Sessions</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.05]">
                {data.results.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-900">{u.full_name}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge label={u.access_level} tone="info" />
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">
                      {u.organization_name || "Platform"}
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge
                        label={u.is_locked ? "locked" : u.is_active ? "active" : "inactive"}
                        tone={u.is_locked ? "danger" : u.is_active ? "success" : "neutral"}
                      />
                    </td>
                    <td className="px-5 py-3.5 text-slate-700">{u.active_sessions_count}</td>
                    <td className="px-5 py-3.5 text-right space-x-2">
                      <Button size="sm" variant="secondary" onClick={() => setSelectedUserId(u.id)}>
                        Inspect
                      </Button>
                      <Button
                        size="sm"
                        variant={u.is_active ? "danger" : "primary"}
                        onClick={() => toggleMutation.mutate({ id: u.id, active: u.is_active })}
                      >
                        {u.is_active ? "Deactivate" : "Activate"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <Modal
        open={Boolean(selectedUserId)}
        onClose={() => setSelectedUserId(null)}
        title={userDetailQuery.data?.full_name || "User Details"}
        subtitle={userDetailQuery.data?.email}
      >
        {userDetailQuery.isLoading || !userDetailQuery.data ? (
          <LoadingSkeleton rows={3} />
        ) : (
          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Active Sessions</span>
              <Button
                size="sm"
                variant="danger"
                onClick={() => revokeMutation.mutate(userDetailQuery.data.id)}
              >
                <ShieldOff className="h-3.5 w-3.5" />
                Revoke All Sessions
              </Button>
            </div>
            <div className="space-y-2">
              {userDetailQuery.data.login_history.slice(0, 6).map((attempt) => (
                <div
                  key={attempt.id}
                  className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
                >
                  <span>{attempt.ip_address || "Unknown IP"}</span>
                  <StatusBadge
                    label={attempt.success ? "success" : attempt.failure_reason || "failed"}
                    tone={attempt.success ? "success" : "danger"}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
