import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Eye, Plus, Search } from "lucide-react";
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
import { OrganizationDetail } from "@/types/api";

export const OrganizationsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [detailOrg, setDetailOrg] = useState<OrganizationDetail | null>(null);

  const [form, setForm] = useState({
    name: "",
    contact_email: "",
    phone: "",
    country: "United States",
    status: "trial",
  });

  const { data, isLoading } = useQuery({
    queryKey: ["organizations", search, statusFilter],
    queryFn: () => platformAdminApi.listOrganizations({ search, status: statusFilter }),
  });

  const createMutation = useMutation({
    mutationFn: platformAdminApi.createOrganization,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["organizations"] });
      queryClient.invalidateQueries({ queryKey: ["platform-overview"] });
      setCreateOpen(false);
      setForm({ name: "", contact_email: "", phone: "", country: "United States", status: "trial" });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "activate" | "suspend" }) =>
      action === "activate"
        ? platformAdminApi.activateOrganization(id)
        : platformAdminApi.suspendOrganization(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["organizations"] });
      queryClient.invalidateQueries({ queryKey: ["platform-overview"] });
    },
  });

  const handleViewDetails = async (id: string) => {
    const detail = await platformAdminApi.getOrganization(id);
    setDetailOrg(detail);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Organizations</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Provision, monitor, activate, and suspend restaurant tenant organizations.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          New Organization
        </Button>
      </div>

      {/* Filters */}
      <GlassCard className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search by name, email, or country..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="glass-input pl-10"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="glass-input sm:w-48"
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="trial">Trial</option>
          <option value="suspended">Suspended</option>
        </select>
      </GlassCard>

      {/* Table */}
      <GlassCard className="overflow-hidden">
        {isLoading ? (
          <div className="p-6">
            <LoadingSkeleton rows={5} />
          </div>
        ) : !data || data.results.length === 0 ? (
          <EmptyState
            title="No organizations found"
            description="Create your first restaurant organization to begin onboarding."
            action={
              <Button onClick={() => setCreateOpen(true)}>
                <Building2 className="h-4 w-4" />
                Create Organization
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-900/[0.06] bg-slate-50/70 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Organization</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Restaurants</th>
                  <th className="px-5 py-3.5">Branches</th>
                  <th className="px-5 py-3.5">Users</th>
                  <th className="px-5 py-3.5">Plan</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.05]">
                {data.results.map((org) => (
                  <tr key={org.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-900">{org.name}</p>
                      <p className="text-xs text-slate-500">{org.contact_email}</p>
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge label={org.status} tone={toneForStatus(org.status)} />
                    </td>
                    <td className="px-5 py-3.5 text-slate-700">{org.restaurants_count}</td>
                    <td className="px-5 py-3.5 text-slate-700">{org.branches_count}</td>
                    <td className="px-5 py-3.5 text-slate-700">{org.users_count}</td>
                    <td className="px-5 py-3.5 text-slate-600">{org.plan_name || "Unassigned"}</td>
                    <td className="px-5 py-3.5 text-right space-x-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleViewDetails(org.id)}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Details
                      </Button>
                      {org.status === "suspended" ? (
                        <Button
                          size="sm"
                          onClick={() => statusMutation.mutate({ id: org.id, action: "activate" })}
                        >
                          Activate
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => statusMutation.mutate({ id: org.id, action: "suspend" })}
                        >
                          Suspend
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {/* Create Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Organization"
        subtitle="Provision a new restaurant tenant in PostgreSQL."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate(form);
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Organization Name
            </label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Velvet Fork Hospitality"
              className="glass-input"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Contact Email</label>
            <input
              required
              type="email"
              value={form.contact_email}
              onChange={(e) => setForm({ ...form, contact_email: e.target.value })}
              placeholder="ops@velvetfork.com"
              className="glass-input"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Country</label>
              <input
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
                className="glass-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Initial Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="glass-input"
              >
                <option value="trial">Trial</option>
                <option value="active">Active</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Creating..." : "Create Organization"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Detail Modal */}
      <Modal
        open={Boolean(detailOrg)}
        onClose={() => setDetailOrg(null)}
        title={detailOrg?.name || "Organization Details"}
        subtitle={detailOrg?.contact_email}
      >
        {detailOrg && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Status</span>
              <StatusBadge label={detailOrg.status} tone={toneForStatus(detailOrg.status)} />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Subscription</span>
              <span className="font-medium text-slate-900">
                {detailOrg.subscription_detail
                  ? `${detailOrg.subscription_detail.plan_name} (${detailOrg.subscription_detail.status})`
                  : "None assigned"}
              </span>
            </div>
            <div>
              <h4 className="font-semibold text-slate-900 mb-1.5">
                Restaurants ({detailOrg.restaurants.length})
              </h4>
              {detailOrg.restaurants.length === 0 ? (
                <p className="text-xs text-slate-500">No restaurants created yet.</p>
              ) : (
                <ul className="space-y-1 text-xs text-slate-700">
                  {detailOrg.restaurants.map((r) => (
                    <li key={r.id}>• {r.name}</li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h4 className="font-semibold text-slate-900 mb-1.5">
                Recent Audit Activity ({detailOrg.recent_activity.length})
              </h4>
              {detailOrg.recent_activity.slice(0, 5).map((a) => (
                <p key={a.id} className="text-xs text-slate-600">
                  {a.action} — {a.actor_email || "System"}
                </p>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
