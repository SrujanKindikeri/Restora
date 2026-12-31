import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCheck } from "lucide-react";
import { useOutletContext } from "react-router-dom";
import {
  Button,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  PageHeading,
  Select,
  StatusBadge,
  SupportingText,
  TextInput,
  toneForStatus,
  useToast,
} from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { workspaceApi } from "@/services/workspaceApi";

export const WorkspaceOrdersPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const outlet = useOutletContext<{ activeRestaurantId: string }>();

  const { data, isLoading } = useQuery({
    queryKey: ["workspace-orders", activeOrg?.id, outlet?.activeRestaurantId, activeBranchId],
    queryFn: () =>
      workspaceApi.getOrdersSummary({
        organization: activeOrg?.id,
        restaurant: outlet?.activeRestaurantId || null,
        branch: activeBranchId,
      }),
    enabled: Boolean(activeOrg?.id),
  });

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>Orders Summary</PageHeading>
        <SupportingText>Real-time order pipeline across your authorized branches.</SupportingText>
      </div>

      {isLoading || !data ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {Object.entries(data.status_counts).map(([st, count]) => (
              <GlassCard key={st} className="p-4 text-center">
                <p className="text-xs capitalize text-[var(--text-muted)]">{st}</p>
                <p className="mt-1 text-xl font-semibold text-[var(--text-primary)]">{count}</p>
              </GlassCard>
            ))}
          </div>

          <GlassCard className="overflow-hidden">
            {data.recent_orders.length === 0 ? (
              <EmptyState title="No orders yet" description="Orders will appear here as they are created." />
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-xs font-medium text-[var(--text-muted)]">
                  <tr>
                    <th className="px-5 py-3.5">Order #</th>
                    <th className="px-5 py-3.5">Branch</th>
                    <th className="px-5 py-3.5">Type</th>
                    <th className="px-5 py-3.5">Amount</th>
                    <th className="px-5 py-3.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {data.recent_orders.map((o) => (
                    <tr key={o.id}>
                      <td className="px-5 py-3.5 font-mono text-xs font-medium">{o.order_number}</td>
                      <td className="px-5 py-3.5">{o.branch_name}</td>
                      <td className="px-5 py-3.5 capitalize">{o.order_type.replace(/_/g, " ")}</td>
                      <td className="px-5 py-3.5 tabular-nums">{o.gross_amount}</td>
                      <td className="px-5 py-3.5">
                        <StatusBadge label={o.status} tone={toneForStatus(o.status)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </GlassCard>
        </>
      )}
    </div>
  );
};

export const WorkspaceNotificationsPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [category, setCategory] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["workspace-notifications", activeOrg?.id, activeBranchId, category],
    queryFn: () =>
      workspaceApi.listNotifications({
        organization: activeOrg?.id,
        branch: activeBranchId,
        category,
      }),
    enabled: Boolean(activeOrg?.id),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => workspaceApi.markNotificationRead(id, activeOrg?.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["workspace-notifications"] }),
  });

  const markAllMutation = useMutation({
    mutationFn: () => workspaceApi.markAllNotificationsRead(activeOrg?.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace-notifications"] });
      pushToast({ tone: "success", title: "All notifications marked as read" });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <PageHeading>Operational Notifications</PageHeading>
          <SupportingText>Real-time alerts for orders, staff, inventory, and system events.</SupportingText>
        </div>
        <div className="flex items-center gap-2">
          <Select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-40"
            options={[
              { value: "", label: "All categories" },
              { value: "orders", label: "Orders" },
              { value: "staff", label: "Staff" },
              { value: "inventory", label: "Inventory" },
              { value: "payments", label: "Payments" },
              { value: "security", label: "Security" },
            ]}
          />
          <Button variant="secondary" size="sm" onClick={() => markAllMutation.mutate()}>
            <CheckCheck className="h-4 w-4" />
            Mark all read
          </Button>
        </div>
      </div>

      <GlassCard className="p-5">
        {isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : !data || data.length === 0 ? (
          <EmptyState title="No notifications" description="Operational alerts will appear here." />
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {data.map((n) => (
              <div key={n.id} className="py-3.5 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-medium text-[var(--text-primary)]">{n.title}</p>
                    <StatusBadge label={n.category} tone="info" />
                    {!n.is_read && <StatusBadge label="unread" tone="warning" />}
                  </div>
                  <p className="text-sm text-[var(--text-secondary)] mt-1">{n.message}</p>
                </div>
                {!n.is_read && (
                  <Button size="sm" variant="secondary" onClick={() => markReadMutation.mutate(n.id)}>
                    <Check className="h-3.5 w-3.5" />
                    Mark read
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};

export const WorkspaceRestaurantSettingsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["workspace-rest-settings", activeOrg?.id],
    queryFn: () => workspaceApi.getRestaurantSettings(activeOrg?.id),
    enabled: Boolean(activeOrg?.id),
  });

  const [editingName, setEditingName] = useState<Record<string, string>>({});

  const saveMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      workspaceApi.updateRestaurantSettings(activeOrg!.id, { id, name }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace-rest-settings"] });
      queryClient.invalidateQueries({ queryKey: ["workspace-context"] });
      pushToast({ tone: "success", title: "Restaurant settings saved" });
    },
    onError: (err: Error) => pushToast({ tone: "error", title: err.message }),
  });

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>Restaurant Settings</PageHeading>
        <SupportingText>Update restaurant profile, contact details, and status.</SupportingText>
      </div>
      {isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : isError ? (
        <GlassCard className="p-6">
          <EmptyState
            title="Unable to load restaurant settings"
            description="Please try again."
            action={<Button size="sm" onClick={() => void refetch()}>Retry</Button>}
          />
        </GlassCard>
      ) : !Array.isArray(data) || data.length === 0 ? (
        <GlassCard className="p-6">
          <EmptyState title="No restaurants found" description="Create a restaurant to configure its settings." />
        </GlassCard>
      ) : (
        <div className="space-y-4">
          {data.map((r) => (
            <GlassCard key={r.id} className="p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="flex-1">
                <TextInput
                  label={`Restaurant Name (${r.restaurant_code || "Active"})`}
                  value={editingName[r.id] ?? r.name}
                  onChange={(e) => setEditingName({ ...editingName, [r.id]: e.target.value })}
                />
              </div>
              <Button
                onClick={() => saveMutation.mutate({ id: r.id, name: editingName[r.id] ?? r.name })}
              >
                Save
              </Button>
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
};

export const WorkspaceBranchSettingsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["workspace-branch-settings", activeOrg?.id],
    queryFn: () => workspaceApi.getBranchSettings(activeOrg?.id),
    enabled: Boolean(activeOrg?.id),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      workspaceApi.updateBranchSettings(activeOrg!.id, {
        id,
        status: status === "active" ? "suspended" : "active",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace-branch-settings"] });
      pushToast({ tone: "success", title: "Branch status updated" });
    },
    onError: (err: Error) => pushToast({ tone: "error", title: err.message }),
  });

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>Branch Settings</PageHeading>
        <SupportingText>Manage operational status and details for your authorized branches.</SupportingText>
      </div>
      <GlassCard className="p-5">
        {isLoading ? (
          <LoadingSkeleton rows={3} />
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {data?.map((b) => (
              <div key={b.id} className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium text-[var(--text-primary)]">
                    {b.name} ({b.code})
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {b.restaurant_name} · {b.city || "Location unset"}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <StatusBadge label={b.status} tone={toneForStatus(b.status)} />
                  <Button
                    size="sm"
                    variant={b.status === "active" ? "destructive" : "primary"}
                    onClick={() => toggleStatusMutation.mutate({ id: b.id, status: b.status })}
                  >
                    {b.status === "active" ? "Suspend" : "Activate"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};

export const WorkspaceUsersSettingsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["workspace-users-settings", activeOrg?.id],
    queryFn: () => workspaceApi.getUsersSettings(activeOrg?.id),
    enabled: Boolean(activeOrg?.id),
  });

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>Employees & Permissions</PageHeading>
        <SupportingText>Team members and branch assignments in your organization.</SupportingText>
      </div>
      <GlassCard className="p-5">
        {isLoading ? (
          <LoadingSkeleton rows={3} />
        ) : isError ? (
          <EmptyState title="Access Restricted" description="You do not have permission to manage users." />
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {data?.map((m) => (
              <div key={m.id} className="py-3 flex items-center justify-between">
                <div>
                  <p className="font-medium text-[var(--text-primary)]">{m.user_name}</p>
                  <p className="text-xs text-[var(--text-muted)]">{m.user_email}</p>
                </div>
                <StatusBadge label={m.status} tone={toneForStatus(m.status)} />
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};
