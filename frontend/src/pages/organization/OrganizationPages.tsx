import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, GitBranch, Plus, Store, Users } from "lucide-react";
import { Link } from "react-router-dom";
import {
  ActivityCard,
  Button,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  MetricCard,
  Modal,
  PageHeading,
  Select,
  StatusBadge,
  SupportingText,
  TextInput,
  toneForStatus,
  useToast,
} from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { organizationApi } from "@/services/organizationApi";

const NoOrgNotice: React.FC = () => (
  <GlassCard className="p-8 text-center space-y-3">
    <PageHeading>No organization selected</PageHeading>
    <SupportingText>Onboard a new restaurant organization to get started.</SupportingText>
    <Link to="/onboarding">
      <Button>Start Organization Onboarding</Button>
    </Link>
  </GlassCard>
);

export const OrgDashboardPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["org-dashboard", activeOrg?.id],
    queryFn: () => organizationApi.getDashboard(activeOrg!.id),
    enabled: Boolean(activeOrg?.id),
  });

  if (!activeOrg) return <NoOrgNotice />;
  if (isLoading) return <LoadingSkeleton rows={4} />;
  if (isError || !data) {
    return (
      <GlassCard className="p-8 text-center space-y-3">
        <PageHeading>Unable to load organization dashboard</PageHeading>
        <SupportingText>Could not load metrics for {activeOrg.name}.</SupportingText>
        <Button size="sm" onClick={() => void refetch()}>Retry</Button>
      </GlassCard>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>{data.organization.name}</PageHeading>
        <SupportingText>
          Organization Code: {data.organization.organization_code || "—"} · Plan:{" "}
          {data.metrics.plan_name} ({data.metrics.subscription_status})
        </SupportingText>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricCard
          label="Restaurants"
          value={data.metrics.restaurants_count}
          icon={<Store className="h-4 w-4" />}
        />
        <MetricCard
          label="Authorized Branches"
          value={data.metrics.branches_count}
          icon={<GitBranch className="h-4 w-4" />}
        />
        <MetricCard
          label="Active Team Members"
          value={data.metrics.active_members_count}
          icon={<Users className="h-4 w-4" />}
        />
      </div>

      <ActivityCard
        title="Recent Organization Activity"
        items={data.recent_activity.map((a) => ({
          id: a.id,
          title: a.description || a.event_type,
          subtitle: a.actor_email || "System",
          badge: <StatusBadge label={a.resource_type} tone="info" />,
        }))}
      />
    </div>
  );
};

export const OrgRestaurantsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [cuisine, setCuisine] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["org-restaurants", activeOrg?.id],
    queryFn: () => organizationApi.listRestaurants(activeOrg!.id),
    enabled: Boolean(activeOrg?.id),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      organizationApi.createRestaurant(activeOrg!.id, { name, cuisine_type: cuisine }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["org-restaurants", activeOrg?.id] });
      queryClient.invalidateQueries({ queryKey: ["org-dashboard", activeOrg?.id] });
      setOpen(false);
      setName("");
      setCuisine("");
      pushToast({ tone: "success", title: "Restaurant created" });
    },
  });

  if (!activeOrg) return <NoOrgNotice />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <PageHeading>Restaurants</PageHeading>
          <SupportingText>Manage restaurant brands within {activeOrg.name}.</SupportingText>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          New Restaurant
        </Button>
      </div>

      <GlassCard className="overflow-hidden">
        {isLoading ? (
          <div className="p-6">
            <LoadingSkeleton rows={3} />
          </div>
        ) : !data || data.length === 0 ? (
          <EmptyState title="No restaurants" description="Add your first restaurant brand." />
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-xs font-medium text-[var(--text-muted)]">
              <tr>
                <th className="px-5 py-3.5">Name</th>
                <th className="px-5 py-3.5">Cuisine</th>
                <th className="px-5 py-3.5">Branches</th>
                <th className="px-5 py-3.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {data.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-3.5 font-medium text-[var(--text-primary)]">{r.name}</td>
                  <td className="px-5 py-3.5 text-[var(--text-secondary)]">{r.cuisine_type || "—"}</td>
                  <td className="px-5 py-3.5">{r.branches_count}</td>
                  <td className="px-5 py-3.5">
                    <StatusBadge label={r.status} tone={toneForStatus(r.status)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </GlassCard>

      <Modal open={open} onClose={() => setOpen(false)} title="Register Restaurant">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <TextInput label="Restaurant Name" value={name} onChange={(e) => setName(e.target.value)} required />
          <TextInput label="Cuisine Type" value={cuisine} onChange={(e) => setCuisine(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createMutation.isPending}>Create</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const OrgBranchesPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ restaurant: "", name: "", code: "", city: "" });

  const branchesQuery = useQuery({
    queryKey: ["org-branches", activeOrg?.id],
    queryFn: () => organizationApi.listBranches(activeOrg!.id),
    enabled: Boolean(activeOrg?.id),
  });

  const restaurantsQuery = useQuery({
    queryKey: ["org-restaurants", activeOrg?.id],
    queryFn: () => organizationApi.listRestaurants(activeOrg!.id),
    enabled: Boolean(activeOrg?.id),
  });

  const createMutation = useMutation({
    mutationFn: () => organizationApi.createBranch(activeOrg!.id, form),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["org-branches", activeOrg?.id] });
      setOpen(false);
      setForm({ restaurant: "", name: "", code: "", city: "" });
      pushToast({ tone: "success", title: "Branch created" });
    },
  });

  if (!activeOrg) return <NoOrgNotice />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <PageHeading>Branches</PageHeading>
          <SupportingText>Physical locations authorized for your account.</SupportingText>
        </div>
        <Button
          onClick={() => {
            if (restaurantsQuery.data?.[0]) {
              setForm((f) => ({ ...f, restaurant: restaurantsQuery.data![0].id }));
            }
            setOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          New Branch
        </Button>
      </div>

      <GlassCard className="overflow-hidden">
        {branchesQuery.isLoading ? (
          <div className="p-6"><LoadingSkeleton rows={3} /></div>
        ) : !branchesQuery.data || branchesQuery.data.length === 0 ? (
          <EmptyState title="No branches" description="Create a branch under one of your restaurants." />
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-xs font-medium text-[var(--text-muted)]">
              <tr>
                <th className="px-5 py-3.5">Branch</th>
                <th className="px-5 py-3.5">Code</th>
                <th className="px-5 py-3.5">Restaurant</th>
                <th className="px-5 py-3.5">City</th>
                <th className="px-5 py-3.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {branchesQuery.data.map((b) => (
                <tr key={b.id}>
                  <td className="px-5 py-3.5 font-medium text-[var(--text-primary)]">{b.name}</td>
                  <td className="px-5 py-3.5 font-mono text-xs">{b.code}</td>
                  <td className="px-5 py-3.5">{b.restaurant_name}</td>
                  <td className="px-5 py-3.5">{b.city || "—"}</td>
                  <td className="px-5 py-3.5">
                    <StatusBadge label={b.status} tone={toneForStatus(b.status)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </GlassCard>

      <Modal open={open} onClose={() => setOpen(false)} title="Create Branch">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <Select
            label="Restaurant"
            value={form.restaurant}
            onChange={(e) => setForm({ ...form, restaurant: e.target.value })}
            options={(restaurantsQuery.data || []).map((r) => ({ value: r.id, label: r.name }))}
          />
          <TextInput label="Branch Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <TextInput label="Branch Code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required />
          <TextInput label="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createMutation.isPending}>Create</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const OrgTeamPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [roleSlug, setRoleSlug] = useState("branch-manager");

  const membersQuery = useQuery({
    queryKey: ["org-members", activeOrg?.id],
    queryFn: () => organizationApi.listMembers(activeOrg!.id),
    enabled: Boolean(activeOrg?.id),
  });

  const inviteMutation = useMutation({
    mutationFn: () => organizationApi.inviteMember(activeOrg!.id, { email, role_slug: roleSlug }),
    onSuccess: () => {
      setInviteOpen(false);
      setEmail("");
      pushToast({ tone: "success", title: "Invitation created" });
    },
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "suspend" | "activate" | "remove" }) =>
      organizationApi.memberAction(activeOrg!.id, id, action),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["org-members", activeOrg?.id] });
      pushToast({ tone: "success", title: "Membership updated" });
    },
    onError: (err: Error) => pushToast({ tone: "error", title: err.message }),
  });

  if (!activeOrg) return <NoOrgNotice />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <PageHeading>Team & Memberships</PageHeading>
          <SupportingText>Manage organization administrators and branch employees.</SupportingText>
        </div>
        <Button onClick={() => setInviteOpen(true)}>
          <Plus className="h-4 w-4" />
          Invite Member
        </Button>
      </div>

      <GlassCard className="overflow-hidden">
        {membersQuery.isLoading ? (
          <div className="p-6"><LoadingSkeleton rows={4} /></div>
        ) : !membersQuery.data || membersQuery.data.length === 0 ? (
          <EmptyState title="No members" description="Invite team members to your organization." />
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-xs font-medium text-[var(--text-muted)]">
              <tr>
                <th className="px-5 py-3.5">Member</th>
                <th className="px-5 py-3.5">Roles</th>
                <th className="px-5 py-3.5">Branches</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {membersQuery.data.map((m) => (
                <tr key={m.id}>
                  <td className="px-5 py-3.5">
                    <p className="font-medium text-[var(--text-primary)]">
                      {m.user_name} {m.is_owner && <StatusBadge label="Owner" tone="info" />}
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">{m.user_email}</p>
                  </td>
                  <td className="px-5 py-3.5 text-xs">{m.roles.join(", ") || "Member"}</td>
                  <td className="px-5 py-3.5 text-xs">{m.branch_ids.length}</td>
                  <td className="px-5 py-3.5">
                    <StatusBadge label={m.status} tone={toneForStatus(m.status)} />
                  </td>
                  <td className="px-5 py-3.5 text-right space-x-2">
                    {m.status === "suspended" ? (
                      <Button size="sm" onClick={() => actionMutation.mutate({ id: m.id, action: "activate" })}>
                        Activate
                      </Button>
                    ) : (
                      <Button size="sm" variant="destructive" onClick={() => actionMutation.mutate({ id: m.id, action: "suspend" })}>
                        Suspend
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </GlassCard>

      <Modal open={inviteOpen} onClose={() => setInviteOpen(false)} title="Invite Team Member">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            inviteMutation.mutate();
          }}
          className="space-y-4"
        >
          <TextInput label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <Select
            label="Role"
            value={roleSlug}
            onChange={(e) => setRoleSlug(e.target.value)}
            options={[
              { value: "organization-admin", label: "Organization Admin" },
              { value: "branch-manager", label: "Branch Manager" },
              { value: "branch-staff", label: "Branch Staff" },
            ]}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>Cancel</Button>
            <Button type="submit" loading={inviteMutation.isPending}>Send Invite</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const OrgRolesPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { data, isLoading } = useQuery({
    queryKey: ["org-roles", activeOrg?.id],
    queryFn: () => organizationApi.listRoles(activeOrg!.id),
    enabled: Boolean(activeOrg?.id),
  });

  if (!activeOrg) return <NoOrgNotice />;

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>Organization & Branch Roles</PageHeading>
        <SupportingText>Scoped role templates and custom roles for {activeOrg.name}.</SupportingText>
      </div>
      <GlassCard className="p-5">
        {isLoading ? (
          <LoadingSkeleton rows={3} />
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {data?.map((r) => (
              <div key={r.id} className="py-3 flex items-center justify-between">
                <div>
                  <p className="font-medium text-[var(--text-primary)]">{r.name}</p>
                  <p className="text-xs text-[var(--text-muted)] capitalize">Scope: {r.scope}</p>
                </div>
                <StatusBadge label={`${r.permissions.length} perms`} tone="info" />
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};

export const OrgActivityPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["org-activity", activeOrg?.id],
    queryFn: () => organizationApi.listActivity(activeOrg!.id),
    enabled: Boolean(activeOrg?.id),
  });

  if (!activeOrg) return <NoOrgNotice />;

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>Activity History</PageHeading>
        <SupportingText>Audit trail scoped strictly to {activeOrg.name}.</SupportingText>
      </div>
      <GlassCard className="p-5">
        {isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : isError ? (
          <EmptyState
            title="Unable to load activity history"
            description="Could not retrieve audit events for this organization."
            action={<Button size="sm" onClick={() => void refetch()}>Retry</Button>}
          />
        ) : (
          <ActivityCard
            title="Events"
            items={(Array.isArray(data) ? data : []).map((a) => ({
              id: a.id,
              title: a.description || a.event_type,
              subtitle: `${a.actor_email || "System"} · ${new Date(a.timestamp).toLocaleString()}`,
              badge: <StatusBadge label={a.resource_type} tone="info" />,
            }))}
          />
        )}
      </GlassCard>
    </div>
  );
};

export const OrgSettingsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const [name, setName] = useState(activeOrg?.name || "");

  const updateMutation = useMutation({
    mutationFn: () => organizationApi.updateOrganization(activeOrg!.id, { name }),
    onSuccess: () => pushToast({ tone: "success", title: "Organization updated" }),
  });

  if (!activeOrg) return <NoOrgNotice />;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Building2 className="h-5 w-5 text-[var(--accent-primary)]" />
        <div>
          <PageHeading>Organization Settings</PageHeading>
          <SupportingText>Manage profile and workspace preferences for {activeOrg.name}.</SupportingText>
        </div>
      </div>
      <GlassCard className="p-6 max-w-xl">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateMutation.mutate();
          }}
          className="space-y-4"
        >
          <TextInput label="Organization Name" value={name} onChange={(e) => setName(e.target.value)} required />
          <Button type="submit" loading={updateMutation.isPending}>Save Changes</Button>
        </form>
      </GlassCard>
    </div>
  );
};
