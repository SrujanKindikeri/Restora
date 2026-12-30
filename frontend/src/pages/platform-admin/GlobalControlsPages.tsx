import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Megaphone, Plus } from "lucide-react";
import {
  Alert,
  Button,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  Modal,
  PageHeading,
  Select,
  StatusBadge,
  SupportingText,
  Textarea,
  TextInput,
  toneForStatus,
  useToast,
} from "@/components/ui";
import { apiRequest } from "@/services/apiClient";
import { PaginatedResponse } from "@/types/api";

interface AnnouncementItem {
  id: string;
  title: string;
  message: string;
  audience: string;
  status: string;
  created_at: string;
}

export const AnnouncementsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    title: "",
    message: "",
    audience: "all_organizations",
  });

  const { data, isLoading } = useQuery({
    queryKey: ["platform-announcements"],
    queryFn: () => apiRequest<PaginatedResponse<AnnouncementItem>>("/platform/announcements/"),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest("/platform/announcements/", { method: "POST", body: JSON.stringify(form) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform-announcements"] });
      setOpen(false);
      setForm({ title: "", message: "", audience: "all_organizations" });
      pushToast({ tone: "success", title: "Announcement created" });
    },
  });

  const publishMutation = useMutation({
    mutationFn: ({ id, publish }: { id: string; publish: boolean }) =>
      apiRequest(`/platform/announcements/${id}/${publish ? "publish" : "unpublish"}/`, {
        method: "POST",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform-announcements"] });
      pushToast({ tone: "success", title: "Announcement status updated" });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <PageHeading>Platform Announcements</PageHeading>
          <SupportingText>
            Publish targeted notices to organizations, administrators, or employees.
          </SupportingText>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          New Announcement
        </Button>
      </div>

      <GlassCard className="p-5">
        {isLoading ? (
          <LoadingSkeleton rows={3} />
        ) : !data || data.results.length === 0 ? (
          <EmptyState
            title="No announcements"
            description="Create an announcement to communicate platform updates."
          />
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {data.results.map((a) => (
              <div key={a.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Megaphone className="h-4 w-4 text-[var(--accent-primary)]" />
                    <p className="font-semibold text-[var(--text-primary)]">{a.title}</p>
                    <StatusBadge label={a.status} tone={toneForStatus(a.status === "published" ? "active" : "pending")} />
                  </div>
                  <p className="text-sm text-[var(--text-secondary)] mt-1">{a.message}</p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 capitalize">
                    Audience: {a.audience.replace(/_/g, " ")}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant={a.status === "published" ? "secondary" : "primary"}
                  onClick={() =>
                    publishMutation.mutate({ id: a.id, publish: a.status !== "published" })
                  }
                >
                  {a.status === "published" ? "Unpublish" : "Publish"}
                </Button>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      <Modal open={open} onClose={() => setOpen(false)} title="Create Announcement">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <TextInput
            label="Title"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            required
          />
          <Textarea
            label="Message"
            value={form.message}
            onChange={(e) => setForm({ ...form, message: e.target.value })}
            required
          />
          <Select
            label="Target Audience"
            value={form.audience}
            onChange={(e) => setForm({ ...form, audience: e.target.value })}
            options={[
              { value: "all_organizations", label: "All Organizations" },
              { value: "platform_admins", label: "Platform Administrators" },
              { value: "org_admins", label: "Organization Administrators" },
              { value: "employees", label: "Restaurant Employees" },
            ]}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Save Draft
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const MaintenanceModePage: React.FC = () => {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [message, setMessage] = useState(
    "Restora is undergoing scheduled maintenance. Please check back shortly."
  );

  const { data, isLoading } = useQuery({
    queryKey: ["maintenance-mode"],
    queryFn: () => apiRequest<{ enabled: boolean; message?: string }>("/platform/maintenance/"),
  });

  const toggleMutation = useMutation({
    mutationFn: (enabled: boolean) =>
      apiRequest("/platform/maintenance/", {
        method: "POST",
        body: JSON.stringify({ enabled, message }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["maintenance-mode"] });
      pushToast({ tone: "success", title: "Maintenance mode updated" });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>Maintenance Mode</PageHeading>
        <SupportingText>
          Enforce server-side maintenance responses (503) while keeping platform admin routes accessible.
        </SupportingText>
      </div>

      {isLoading || !data ? (
        <LoadingSkeleton rows={2} />
      ) : (
        <GlassCard className="p-6 space-y-5">
          <Alert tone={data.enabled ? "warning" : "info"}>
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              <span>
                Maintenance mode is currently <strong>{data.enabled ? "ACTIVE" : "DISABLED"}</strong>.
              </span>
            </div>
          </Alert>

          <Textarea
            label="Maintenance Banner Message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />

          <div className="flex justify-end">
            <Button
              variant={data.enabled ? "primary" : "destructive"}
              loading={toggleMutation.isPending}
              onClick={() => toggleMutation.mutate(!data.enabled)}
            >
              {data.enabled ? "Disable Maintenance Mode" : "Enable Maintenance Mode"}
            </Button>
          </div>
        </GlassCard>
      )}
    </div>
  );
};
