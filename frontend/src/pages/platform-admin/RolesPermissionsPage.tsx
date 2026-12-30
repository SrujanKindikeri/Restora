import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import {
  Button,
  Checkbox,
  GlassCard,
  LoadingSkeleton,
  Modal,
  PageHeading,
  StatusBadge,
  SupportingText,
  TextInput,
  useToast,
} from "@/components/ui";
import { apiRequest } from "@/services/apiClient";
import { PaginatedResponse } from "@/types/api";

interface RoleItem {
  id: string;
  name: string;
  slug: string;
  scope: string;
  is_system: boolean;
  permissions: string[];
}

interface PermItem {
  id: string;
  code: string;
  description: string;
}

export const RolesPermissionsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);

  const rolesQuery = useQuery({
    queryKey: ["platform-roles"],
    queryFn: () => apiRequest<PaginatedResponse<RoleItem>>("/platform/roles/"),
  });

  const permsQuery = useQuery({
    queryKey: ["platform-permissions"],
    queryFn: () => apiRequest<PermItem[]>("/platform/permissions/"),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest("/platform/roles/", {
        method: "POST",
        body: JSON.stringify({ name, permission_codes: selectedCodes }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform-roles"] });
      setOpen(false);
      setName("");
      setSelectedCodes([]);
      pushToast({ tone: "success", title: "Platform role created" });
    },
  });

  const toggleCode = (code: string) => {
    setSelectedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <PageHeading>Roles & Permissions</PageHeading>
          <SupportingText>
            Configure granular platform RBAC roles strictly isolated from tenant workspaces.
          </SupportingText>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          New Platform Role
        </Button>
      </div>

      <GlassCard className="p-5">
        {rolesQuery.isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {rolesQuery.data?.results.map((role) => (
              <div key={role.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-[var(--text-primary)]">{role.name}</p>
                    {role.is_system && <StatusBadge label="System Role" tone="info" />}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-1">
                    Permissions: {role.permissions.length}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5 max-w-md">
                  {role.permissions.slice(0, 4).map((p) => (
                    <span
                      key={p}
                      className="rounded-lg bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-mono text-[var(--text-secondary)]"
                    >
                      {p}
                    </span>
                  ))}
                  {role.permissions.length > 4 && (
                    <span className="text-xs text-[var(--text-muted)]">
                      +{role.permissions.length - 4} more
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      <Modal open={open} onClose={() => setOpen(false)} title="Create Platform Role">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <TextInput
            label="Role Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Platform Support Analyst"
            required
          />
          <div className="max-h-56 overflow-y-auto space-y-2 border border-[var(--border-subtle)] rounded-xl p-3">
            {permsQuery.data?.map((p) => (
              <Checkbox
                key={p.id}
                label={p.code}
                checked={selectedCodes.includes(p.code)}
                onChange={() => toggleCode(p.code)}
              />
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Create Role
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
