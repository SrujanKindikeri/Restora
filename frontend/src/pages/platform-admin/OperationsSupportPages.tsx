import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus } from "lucide-react";
import {
  Button,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  Modal,
  StatusBadge,
  toneForStatus,
} from "@/components/ui/GlassPrimitives";
import { platformAdminApi } from "@/services/platformAdminApi";

export const NotificationsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["platform-notifications"],
    queryFn: platformAdminApi.listNotifications,
  });

  const markReadMutation = useMutation({
    mutationFn: platformAdminApi.markNotificationRead,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["platform-notifications"] }),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Notifications</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          System alerts, security notices, and platform-wide events.
        </p>
      </div>

      <GlassCard className="p-5">
        {isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : !data || data.results.length === 0 ? (
          <EmptyState title="No notifications" description="You are all caught up." />
        ) : (
          <div className="divide-y divide-slate-900/[0.06]">
            {data.results.map((n) => (
              <div key={n.id} className="py-3.5 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-medium text-slate-900">{n.title}</p>
                    <StatusBadge label={n.category} tone="info" />
                    {!n.is_read && <StatusBadge label="unread" tone="warning" />}
                  </div>
                  <p className="text-sm text-slate-600 mt-1">{n.message}</p>
                </div>
                {!n.is_read && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => markReadMutation.mutate(n.id)}
                  >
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

export const SupportCenterPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ subject: "", description: "", priority: "medium" });

  const { data, isLoading } = useQuery({
    queryKey: ["support-tickets"],
    queryFn: platformAdminApi.listSupportTickets,
  });

  const createMutation = useMutation({
    mutationFn: platformAdminApi.createSupportTicket,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["support-tickets"] });
      setOpen(false);
      setForm({ subject: "", description: "", priority: "medium" });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      platformAdminApi.updateSupportTicketStatus(id, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["support-tickets"] }),
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Support Center</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Track and resolve tenant escalations and platform support tickets.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          New Ticket
        </Button>
      </div>

      <GlassCard className="p-5">
        {isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : !data || data.results.length === 0 ? (
          <EmptyState title="No support tickets" description="All tenant queues are clear." />
        ) : (
          <div className="divide-y divide-slate-900/[0.06]">
            {data.results.map((t) => (
              <div key={t.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">{t.subject}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{t.description}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge label={t.priority} tone={toneForStatus(t.priority)} />
                  <select
                    value={t.status}
                    onChange={(e) => statusMutation.mutate({ id: t.id, status: e.target.value })}
                    className="glass-input py-1.5 text-xs w-36"
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="resolved">Resolved</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      <Modal open={open} onClose={() => setOpen(false)} title="Create Support Ticket">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate(form);
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Subject</label>
            <input
              required
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
              className="glass-input"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
            <textarea
              required
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="glass-input"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
            <select
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value })}
              className="glass-input"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Ticket</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const FeatureManagementPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["feature-flags"],
    queryFn: platformAdminApi.listFeatureFlags,
  });

  const toggleMutation = useMutation({
    mutationFn: platformAdminApi.toggleFeatureFlag,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["feature-flags"] }),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Feature Management
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Control global capability flags and progressive platform rollouts.
        </p>
      </div>

      <GlassCard className="p-5">
        {isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : !data || data.results.length === 0 ? (
          <EmptyState title="No feature flags" description="Seed platform data to initialize flags." />
        ) : (
          <div className="divide-y divide-slate-900/[0.06]">
            {data.results.map((flag) => (
              <div key={flag.id} className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium text-slate-900">{flag.name}</p>
                  <p className="text-xs text-slate-500">
                    <span className="font-mono">{flag.key}</span> — {flag.description}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant={flag.enabled ? "primary" : "secondary"}
                  onClick={() => toggleMutation.mutate(flag.id)}
                >
                  {flag.enabled ? "Enabled" : "Disabled"}
                </Button>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};

export const SystemSettingsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["system-settings"],
    queryFn: platformAdminApi.listSettings,
  });

  const updateMutation = useMutation({
    mutationFn: ({ key, value }: { key: string; value: Record<string, unknown> }) =>
      platformAdminApi.updateSetting(key, value),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["system-settings"] }),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">System Settings</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Global platform parameters persisted in PostgreSQL.
        </p>
      </div>

      <GlassCard className="p-5">
        {isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : !data || data.results.length === 0 ? (
          <EmptyState title="No settings configured" description="Run seed_platform_data to initialize defaults." />
        ) : (
          <div className="divide-y divide-slate-900/[0.06]">
            {data.results.map((s) => (
              <div key={s.key} className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <p className="font-mono text-sm font-medium text-slate-900">{s.key}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{s.description}</p>
                </div>
                <div className="flex items-center gap-3">
                  <code className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-700">
                    {JSON.stringify(s.value)}
                  </code>
                  {s.key === "maintenance_mode" && (
                    <Button
                      size="sm"
                      variant={s.value.enabled ? "danger" : "secondary"}
                      onClick={() =>
                        updateMutation.mutate({
                          key: s.key,
                          value: { enabled: !Boolean(s.value.enabled) },
                        })
                      }
                    >
                      {s.value.enabled ? "Disable Maintenance" : "Enable Maintenance"}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};
