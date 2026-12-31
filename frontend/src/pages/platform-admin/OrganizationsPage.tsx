import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Eye, Plus, Search, Trash2 } from "lucide-react";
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

type DetailTab =
  | "overview"
  | "restaurants"
  | "branches"
  | "members"
  | "subscription"
  | "permissions"
  | "activity";

interface ProvisionDetail {
  id: string;
  name: string;
  slug: string;
  status: string;
  contact_email: string;
  phone: string;
  country: string;
  timezone?: string;
  default_currency?: string;
  restaurants_count: number;
  branches_count: number;
  users_count: number;
  restaurants: Array<{
    id: string;
    name: string;
    cuisine_type: string;
    business_type?: string;
    description?: string;
    contact_email?: string;
    phone?: string;
    address?: string;
    currency?: string;
    timezone?: string;
    tax_rate_percent?: number;
    logo_url?: string;
    status: string;
    branches_count?: number;
    operating_hours?: string;
  }>;
  branches: Array<{ id: string; name: string; city: string; code: string; status: string; manager_name?: string | null; operating_hours?: string }>;
  members?: Array<{ id: string; user_email: string; user_name: string; status: string; is_owner: boolean }>;
  invitations?: Array<{ id: string; email: string; full_name: string; status: string; is_owner: boolean }>;
  subscription_detail?: { plan_name?: string; plan_code?: string; status?: string; max_branches?: number; max_users?: number; features?: string[] } | null;
  roles?: Array<{ id: string; name: string; slug: string; scope: string; permissions?: string[] }>;
  recent_activity: Array<{ id: string; actor_email: string | null; action: string; resource_type: string; created_at: string }>;
}

const WIZARD_STEPS = [
  "1. Organization",
  "2. Restaurant",
  "3. Branches",
  "4. Subscription",
  "5. Owner & Activate",
];

export const OrganizationsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [detailOrg, setDetailOrg] = useState<ProvisionDetail | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>("overview");
  const [restSearch, setRestSearch] = useState("");
  const [restStatusFilter, setRestStatusFilter] = useState("");
  const [addRestOpen, setAddRestOpen] = useState(false);
  const [addRestIdempKey, setAddRestIdempKey] = useState("");
  const [addRestError, setAddRestError] = useState<string | null>(null);
  const [newRest, setNewRest] = useState({
    name: "",
    logo_url: "",
    cuisine_type: "Multi-Cuisine",
    business_type: "Dine-in & Takeout",
    description: "",
    contact_email: "",
    phone: "",
    address: "",
    currency: "INR",
    timezone: "Asia/Kolkata",
    tax_rate_percent: 5,
    tax_inclusive: false,
    operating_hours: "09:00 - 23:00",
    create_initial_branch: true,
    branch_name: "Main Branch",
    branch_city: "",
    branch_phone: "",
    branch_manager: "",
  });
  const [selectedRest, setSelectedRest] = useState<{
    id: string;
    name: string;
    cuisine_type: string;
    business_type?: string;
    description?: string;
    contact_email?: string;
    phone?: string;
    address?: string;
    currency?: string;
    timezone?: string;
    tax_rate_percent?: number;
    operating_hours?: string;
    status: string;
    branches?: Array<{ id: string; name: string; code: string; city: string; status: string }>;
  } | null>(null);

  const [orgForm, setOrgForm] = useState({
    name: "",
    contact_email: "",
    phone: "",
    country: "India",
    timezone: "Asia/Kolkata",
    default_currency: "INR",
    status: "active" as "active" | "trial",
  });
  const [restForm, setRestForm] = useState({
    name: "",
    cuisine_type: "Multi-Cuisine",
    tax_rate_percent: 5,
    operating_hours: "09:00 - 23:00",
    logo_url: "",
  });
  const [branchesForm, setBranchesForm] = useState([
    { name: "Main Branch", city: "Bengaluru", manager_name: "", operating_hours: "09:00 - 23:00" },
  ]);
  const [subForm, setSubForm] = useState({
    plan_code: "growth",
    status: "active" as "active" | "trial",
    duration_days: 30,
    max_branches: 10,
    max_users: 50,
  });
  const [ownerForm, setOwnerForm] = useState({
    email: "",
    full_name: "",
    send_email: true,
  });

  const { data, isLoading } = useQuery({
    queryKey: ["organizations", search, statusFilter],
    queryFn: () => platformAdminApi.listOrganizations({ search, status: statusFilter }),
  });

  const provisionMutation = useMutation({
    mutationFn: platformAdminApi.provisionOrganization,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["organizations"] });
      queryClient.invalidateQueries({ queryKey: ["platform-overview"] });
      setCreateOpen(false);
      setStep(0);
      setWizardError(null);
    },
    onError: (err: Error) => {
      setWizardError(err.message || "Provisioning failed.");
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "activate" | "suspend" | "archive" }) => {
      if (action === "activate") return platformAdminApi.activateOrganization(id);
      if (action === "archive") return platformAdminApi.archiveOrganization(id);
      return platformAdminApi.suspendOrganization(id);
    },
    onSuccess: async (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ["organizations"] });
      queryClient.invalidateQueries({ queryKey: ["platform-overview"] });
      if (detailOrg?.id === vars.id) {
        const refreshed = await platformAdminApi.getOrganization(vars.id);
        setDetailOrg(refreshed as unknown as ProvisionDetail);
      }
    },
  });

  const handleViewDetails = async (id: string) => {
    const detail = await platformAdminApi.getOrganization(id);
    setDetailOrg(detail as unknown as ProvisionDetail);
    setActiveTab("overview");
  };

  const openAddRestaurantModal = () => {
    setAddRestIdempKey(`rst-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    setAddRestError(null);
    setAddRestOpen(true);
  };

  const addRestMutation = useMutation({
    mutationFn: (orgId: string) =>
      platformAdminApi.createOrganizationRestaurant(orgId, {
        idempotency_key: addRestIdempKey,
        name: newRest.name.trim(),
        logo_url: newRest.logo_url.trim(),
        cuisine_type: newRest.cuisine_type.trim(),
        business_type: newRest.business_type.trim(),
        description: newRest.description.trim(),
        contact_email: newRest.contact_email.trim(),
        phone: newRest.phone.trim(),
        address: newRest.address.trim(),
        currency: newRest.currency.trim() || "INR",
        timezone: newRest.timezone.trim() || "Asia/Kolkata",
        tax_rate_percent: Number(newRest.tax_rate_percent || 0),
        tax_inclusive: newRest.tax_inclusive,
        operating_hours: newRest.operating_hours.trim(),
        ...(newRest.create_initial_branch && newRest.branch_name.trim()
          ? {
              initial_branch: {
                name: newRest.branch_name.trim(),
                city: newRest.branch_city.trim(),
                phone: newRest.branch_phone.trim(),
                manager_name: newRest.branch_manager.trim(),
                operating_hours: newRest.operating_hours.trim(),
              },
            }
          : {}),
      }),
    onSuccess: async () => {
      if (detailOrg) {
        const refreshed = await platformAdminApi.getOrganization(detailOrg.id);
        setDetailOrg(refreshed as unknown as ProvisionDetail);
      }
      queryClient.invalidateQueries({ queryKey: ["organizations"] });
      queryClient.invalidateQueries({ queryKey: ["platform-overview"] });
      setAddRestOpen(false);
    },
    onError: (err: Error) => {
      setAddRestError(err.message || "Failed to create restaurant.");
    },
  });

  const handleRestaurantAction = async (restId: string, action: "activate" | "suspend") => {
    if (action === "activate") await platformAdminApi.activateRestaurant(restId);
    else await platformAdminApi.suspendRestaurant(restId);
    if (detailOrg) {
      const refreshed = await platformAdminApi.getOrganization(detailOrg.id);
      setDetailOrg(refreshed as unknown as ProvisionDetail);
    }
  };

  const handleProvisionSubmit = () => {
    setWizardError(null);
    if (!orgForm.name || !orgForm.contact_email) {
      setWizardError("Organization name and contact email are required.");
      setStep(0);
      return;
    }
    if (!restForm.name) {
      setWizardError("Restaurant name is required.");
      setStep(1);
      return;
    }
    if (branchesForm.some((b) => !b.name.trim())) {
      setWizardError("Every branch must have a name.");
      setStep(2);
      return;
    }
    if (!ownerForm.email || !ownerForm.full_name) {
      setWizardError("Owner email and full name are required.");
      setStep(4);
      return;
    }
    provisionMutation.mutate({
      organization: orgForm,
      restaurant: restForm,
      branches: branchesForm,
      subscription: subForm,
      owner: ownerForm,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Organizations</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Onboard restaurant tenants, provision branches &amp; subscriptions, and invite owners.
          </p>
        </div>
        <Button
          onClick={() => {
            setStep(0);
            setWizardError(null);
            setCreateOpen(true);
          }}
        >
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
          <option value="archived">Archived</option>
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
              <thead className="border-b border-slate-900/[0.06] text-xs uppercase text-slate-500 bg-slate-50/60">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Organization</th>
                  <th className="px-5 py-3.5 font-medium">Status</th>
                  <th className="px-5 py-3.5 font-medium">Plan</th>
                  <th className="px-5 py-3.5 font-medium">Restaurants / Branches</th>
                  <th className="px-5 py-3.5 font-medium">Users</th>
                  <th className="px-5 py-3.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.06]">
                {data.results.map((org) => (
                  <tr key={org.id} className="hover:bg-slate-900/[0.02]">
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-900">{org.name}</p>
                      <p className="text-xs text-slate-500">{org.contact_email}</p>
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge label={org.status} tone={toneForStatus(org.status)} />
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">{org.plan_name || "Starter"}</td>
                    <td className="px-5 py-3.5 text-slate-600">
                      {org.restaurants_count} / {org.branches_count}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">{org.users_count}</td>
                    <td className="px-5 py-3.5 text-right space-x-2">
                      <Button variant="ghost" size="sm" onClick={() => void handleViewDetails(org.id)}>
                        <Eye className="h-3.5 w-3.5" />
                        Details
                      </Button>
                      {org.status === "suspended" ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => statusMutation.mutate({ id: org.id, action: "activate" })}
                        >
                          Activate
                        </Button>
                      ) : org.status !== "archived" ? (
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => statusMutation.mutate({ id: org.id, action: "suspend" })}
                        >
                          Suspend
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {/* 5-Step Provisioning Wizard */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Provision New Organization"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
            {WIZARD_STEPS.map((label, idx) => (
              <button
                key={label}
                type="button"
                onClick={() => setStep(idx)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  step === idx
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {wizardError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
              {wizardError}
            </div>
          )}

          {step === 0 && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Organization Name</label>
                <input
                  className="glass-input"
                  value={orgForm.name}
                  onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })}
                  placeholder="Acme Hospitality Group"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Contact Email</label>
                <input
                  className="glass-input"
                  type="email"
                  value={orgForm.contact_email}
                  onChange={(e) => setOrgForm({ ...orgForm, contact_email: e.target.value })}
                  placeholder="ops@acme.com"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Country</label>
                  <input
                    className="glass-input"
                    value={orgForm.country}
                    onChange={(e) => setOrgForm({ ...orgForm, country: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Currency</label>
                  <input
                    className="glass-input"
                    value={orgForm.default_currency}
                    onChange={(e) => setOrgForm({ ...orgForm, default_currency: e.target.value })}
                  />
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Restaurant Name</label>
                <input
                  className="glass-input"
                  value={restForm.name}
                  onChange={(e) => setRestForm({ ...restForm, name: e.target.value })}
                  placeholder="Acme Bistro"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Cuisine Category</label>
                  <input
                    className="glass-input"
                    value={restForm.cuisine_type}
                    onChange={(e) => setRestForm({ ...restForm, cuisine_type: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tax Rate (%)</label>
                  <input
                    className="glass-input"
                    type="number"
                    value={restForm.tax_rate_percent}
                    onChange={(e) => setRestForm({ ...restForm, tax_rate_percent: Number(e.target.value) })}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Operating Hours</label>
                <input
                  className="glass-input"
                  value={restForm.operating_hours}
                  onChange={(e) => setRestForm({ ...restForm, operating_hours: e.target.value })}
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              {branchesForm.map((br, idx) => (
                <div key={idx} className="rounded-xl border border-slate-200 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">Branch #{idx + 1}</span>
                    {branchesForm.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setBranchesForm(branchesForm.filter((_, i) => i !== idx))}
                        className="text-rose-600 hover:text-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      className="glass-input"
                      placeholder="Branch name"
                      value={br.name}
                      onChange={(e) => {
                        const copy = [...branchesForm];
                        copy[idx].name = e.target.value;
                        setBranchesForm(copy);
                      }}
                    />
                    <input
                      className="glass-input"
                      placeholder="City"
                      value={br.city}
                      onChange={(e) => {
                        const copy = [...branchesForm];
                        copy[idx].city = e.target.value;
                        setBranchesForm(copy);
                      }}
                    />
                  </div>
                </div>
              ))}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setBranchesForm([
                    ...branchesForm,
                    { name: "", city: "", manager_name: "", operating_hours: restForm.operating_hours },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Add Another Branch
              </Button>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Plan</label>
                  <select
                    className="glass-input"
                    value={subForm.plan_code}
                    onChange={(e) => setSubForm({ ...subForm, plan_code: e.target.value })}
                  >
                    <option value="starter">Starter</option>
                    <option value="growth">Growth</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    className="glass-input"
                    value={subForm.status}
                    onChange={(e) => setSubForm({ ...subForm, status: e.target.value as "active" | "trial" })}
                  >
                    <option value="active">Active</option>
                    <option value="trial">Trial</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Max Branches</label>
                  <input
                    className="glass-input"
                    type="number"
                    value={subForm.max_branches}
                    onChange={(e) => setSubForm({ ...subForm, max_branches: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Max Users</label>
                  <input
                    className="glass-input"
                    type="number"
                    value={subForm.max_users}
                    onChange={(e) => setSubForm({ ...subForm, max_users: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Duration (Days)</label>
                  <input
                    className="glass-input"
                    type="number"
                    value={subForm.duration_days}
                    onChange={(e) => setSubForm({ ...subForm, duration_days: Number(e.target.value) })}
                  />
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Owner Full Name</label>
                <input
                  className="glass-input"
                  value={ownerForm.full_name}
                  onChange={(e) => setOwnerForm({ ...ownerForm, full_name: e.target.value })}
                  placeholder="Rohan Sharma"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Owner Email</label>
                <input
                  className="glass-input"
                  type="email"
                  value={ownerForm.email}
                  onChange={(e) => setOwnerForm({ ...ownerForm, email: e.target.value })}
                  placeholder="owner@acme.com"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={ownerForm.send_email}
                  onChange={(e) => setOwnerForm({ ...ownerForm, send_email: e.target.checked })}
                />
                Send secure activation invitation link via Gmail SMTP
              </label>
            </div>
          )}

          <div className="flex justify-between pt-3 border-t border-slate-200">
            <Button
              type="button"
              variant="secondary"
              disabled={step === 0}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
            >
              Previous
            </Button>
            {step < 4 ? (
              <Button type="button" onClick={() => setStep((s) => Math.min(4, s + 1))}>
                Next
              </Button>
            ) : (
              <Button
                type="button"
                disabled={provisionMutation.isPending}
                onClick={handleProvisionSubmit}
              >
                {provisionMutation.isPending ? "Provisioning..." : "Provision & Send Invite"}
              </Button>
            )}
          </div>
        </div>
      </Modal>

      {/* 7-Tab Organization Detail Modal */}
      <Modal
        open={Boolean(detailOrg)}
        onClose={() => setDetailOrg(null)}
        title={detailOrg ? detailOrg.name : "Organization Details"}
      >
        {detailOrg && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
              {(
                [
                  ["overview", "Overview"],
                  ["restaurants", "Restaurants"],
                  ["branches", "Branches"],
                  ["members", "Members"],
                  ["subscription", "Subscription"],
                  ["permissions", "Permissions"],
                  ["activity", "Activity"],
                ] as Array<[DetailTab, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                    activeTab === key
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {activeTab === "overview" && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3">
                  <div>
                    <p className="text-xs text-slate-500">Status</p>
                    <StatusBadge label={detailOrg.status} tone={toneForStatus(detailOrg.status)} />
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Contact</p>
                    <p className="font-medium">{detailOrg.contact_email}</p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => statusMutation.mutate({ id: detailOrg.id, action: "activate" })}
                  >
                    Activate
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => statusMutation.mutate({ id: detailOrg.id, action: "suspend" })}
                  >
                    Suspend
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => statusMutation.mutate({ id: detailOrg.id, action: "archive" })}
                  >
                    Archive
                  </Button>
                </div>
              </div>
            )}

            {activeTab === "restaurants" && (() => {
              const filteredRests = detailOrg.restaurants.filter((r) => {
                const matchSearch =
                  !restSearch ||
                  r.name.toLowerCase().includes(restSearch.toLowerCase()) ||
                  (r.cuisine_type || "").toLowerCase().includes(restSearch.toLowerCase());
                const matchStatus = !restStatusFilter || r.status === restStatusFilter;
                return matchSearch && matchStatus;
              });
              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-2 flex-1 min-w-[200px]">
                      <input
                        className="glass-input text-xs"
                        placeholder="Search restaurants..."
                        value={restSearch}
                        onChange={(e) => setRestSearch(e.target.value)}
                      />
                      <select
                        className="glass-input text-xs w-32"
                        value={restStatusFilter}
                        onChange={(e) => setRestStatusFilter(e.target.value)}
                      >
                        <option value="">All</option>
                        <option value="active">Active</option>
                        <option value="suspended">Suspended</option>
                      </select>
                    </div>
                    <Button size="sm" onClick={openAddRestaurantModal}>
                      <Plus className="h-3.5 w-3.5" />
                      Add Restaurant
                    </Button>
                  </div>

                  {filteredRests.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center space-y-2">
                      <p className="text-slate-600 font-medium">No restaurants found</p>
                      <p className="text-xs text-slate-500">
                        Add a restaurant under {detailOrg.name} to configure menus, branches, and POS.
                      </p>
                      <Button size="sm" onClick={openAddRestaurantModal}>
                        <Plus className="h-3.5 w-3.5" />
                        Add Restaurant
                      </Button>
                    </div>
                  ) : (
                    filteredRests.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <p className="font-medium text-slate-900">{r.name}</p>
                          <p className="text-xs text-slate-500">
                            {r.cuisine_type} · {r.branches_count ?? 0} branch(es) · {r.currency || "INR"}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge label={r.status} tone={toneForStatus(r.status)} />
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              const d = await platformAdminApi.getRestaurantDetail(r.id);
                              setSelectedRest(d as never);
                            }}
                          >
                            Details
                          </Button>
                          {r.status === "suspended" ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void handleRestaurantAction(r.id, "activate")}
                            >
                              Activate
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => void handleRestaurantAction(r.id, "suspend")}
                            >
                              Suspend
                            </Button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              );
            })()}

            {activeTab === "branches" && (
              <div className="space-y-2">
                {detailOrg.branches.length === 0 ? (
                  <p className="text-slate-500">No branches yet.</p>
                ) : (
                  detailOrg.branches.map((b) => (
                    <div key={b.id} className="rounded-xl border border-slate-200 p-3 flex justify-between">
                      <div>
                        <p className="font-medium">{b.name} ({b.code})</p>
                        <p className="text-xs text-slate-500">{b.city || "No city"}</p>
                      </div>
                      <StatusBadge label={b.status} tone={toneForStatus(b.status)} />
                    </div>
                  ))
                )}
              </div>
            )}

            {activeTab === "members" && (
              <div className="space-y-2">
                {(detailOrg.members || []).map((m) => (
                  <div key={m.id} className="rounded-xl border border-slate-200 p-3 flex justify-between">
                    <div>
                      <p className="font-medium">{m.user_name || m.user_email}</p>
                      <p className="text-xs text-slate-500">{m.user_email}</p>
                    </div>
                    <StatusBadge label={m.is_owner ? "owner" : m.status} tone={toneForStatus(m.status)} />
                  </div>
                ))}
                {(detailOrg.invitations || []).map((inv) => (
                  <div key={inv.id} className="rounded-xl border border-dashed border-slate-300 p-3 flex justify-between items-center">
                    <div>
                      <p className="font-medium">{inv.full_name} ({inv.email})</p>
                      <p className="text-xs text-slate-500">Invitation: {inv.status}</p>
                    </div>
                    {inv.status === "pending" && (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => platformAdminApi.revokeInvitation(inv.id).then(() => handleViewDetails(detailOrg.id))}
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {activeTab === "subscription" && (
              <div className="rounded-xl bg-slate-50 p-3 space-y-1">
                <p><strong>Plan:</strong> {detailOrg.subscription_detail?.plan_name || "Growth"}</p>
                <p><strong>Status:</strong> {detailOrg.subscription_detail?.status || "active"}</p>
                <p><strong>Max Branches:</strong> {detailOrg.subscription_detail?.max_branches ?? 10}</p>
                <p><strong>Max Users:</strong> {detailOrg.subscription_detail?.max_users ?? 50}</p>
              </div>
            )}

            {activeTab === "permissions" && (
              <div className="space-y-2">
                {(detailOrg.roles || []).map((role) => (
                  <div key={role.id} className="rounded-xl border border-slate-200 p-3">
                    <p className="font-medium">{role.name} ({role.scope})</p>
                  </div>
                ))}
              </div>
            )}

            {activeTab === "activity" && (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {detailOrg.recent_activity.map((a) => (
                  <div key={a.id} className="rounded-xl border border-slate-200 p-2.5 text-xs">
                    <span className="font-semibold">{a.action}</span> · {a.actor_email || "System"}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Multi-Section Add Restaurant Modal */}
      <Modal
        open={addRestOpen && Boolean(detailOrg)}
        onClose={() => setAddRestOpen(false)}
        title={`Add Restaurant${detailOrg ? ` — ${detailOrg.name}` : ""}`}
      >
        <div className="space-y-4 text-sm max-h-[75vh] overflow-y-auto pr-1">
          {addRestError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
              {addRestError}
            </div>
          )}

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              1. Identity &amp; Branding
            </p>
            <input
              className="glass-input"
              placeholder="Restaurant Name *"
              value={newRest.name}
              onChange={(e) => setNewRest({ ...newRest, name: e.target.value })}
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                className="glass-input"
                placeholder="Cuisine (e.g. Indian)"
                value={newRest.cuisine_type}
                onChange={(e) => setNewRest({ ...newRest, cuisine_type: e.target.value })}
              />
              <input
                className="glass-input"
                placeholder="Type (Dine-in & Takeout)"
                value={newRest.business_type}
                onChange={(e) => setNewRest({ ...newRest, business_type: e.target.value })}
              />
            </div>
            <input
              className="glass-input"
              placeholder="Logo URL (optional)"
              value={newRest.logo_url}
              onChange={(e) => setNewRest({ ...newRest, logo_url: e.target.value })}
            />
            <textarea
              className="glass-input"
              rows={2}
              placeholder="Description"
              value={newRest.description}
              onChange={(e) => setNewRest({ ...newRest, description: e.target.value })}
            />
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              2. Contact &amp; Address
            </p>
            <div className="grid grid-cols-2 gap-2">
              <input
                className="glass-input"
                type="email"
                placeholder="Contact Email"
                value={newRest.contact_email}
                onChange={(e) => setNewRest({ ...newRest, contact_email: e.target.value })}
              />
              <input
                className="glass-input"
                placeholder="Phone"
                value={newRest.phone}
                onChange={(e) => setNewRest({ ...newRest, phone: e.target.value })}
              />
            </div>
            <input
              className="glass-input"
              placeholder="Street Address"
              value={newRest.address}
              onChange={(e) => setNewRest({ ...newRest, address: e.target.value })}
            />
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              3. Currency, Tax &amp; Operating Hours
            </p>
            <div className="grid grid-cols-3 gap-2">
              <input
                className="glass-input"
                placeholder="Currency"
                value={newRest.currency}
                onChange={(e) => setNewRest({ ...newRest, currency: e.target.value })}
              />
              <input
                className="glass-input"
                placeholder="Timezone"
                value={newRest.timezone}
                onChange={(e) => setNewRest({ ...newRest, timezone: e.target.value })}
              />
              <input
                className="glass-input"
                type="number"
                placeholder="Tax %"
                value={newRest.tax_rate_percent}
                onChange={(e) => setNewRest({ ...newRest, tax_rate_percent: Number(e.target.value) })}
              />
            </div>
            <input
              className="glass-input"
              placeholder="Operating Hours (e.g. 09:00 - 23:00)"
              value={newRest.operating_hours}
              onChange={(e) => setNewRest({ ...newRest, operating_hours: e.target.value })}
            />
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={newRest.create_initial_branch}
                onChange={(e) => setNewRest({ ...newRest, create_initial_branch: e.target.checked })}
              />
              4. Create Optional Initial Branch
            </label>
            {newRest.create_initial_branch && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <input
                  className="glass-input"
                  placeholder="Branch Name *"
                  value={newRest.branch_name}
                  onChange={(e) => setNewRest({ ...newRest, branch_name: e.target.value })}
                />
                <input
                  className="glass-input"
                  placeholder="City"
                  value={newRest.branch_city}
                  onChange={(e) => setNewRest({ ...newRest, branch_city: e.target.value })}
                />
                <input
                  className="glass-input"
                  placeholder="Branch Phone"
                  value={newRest.branch_phone}
                  onChange={(e) => setNewRest({ ...newRest, branch_phone: e.target.value })}
                />
                <input
                  className="glass-input"
                  placeholder="Branch Manager"
                  value={newRest.branch_manager}
                  onChange={(e) => setNewRest({ ...newRest, branch_manager: e.target.value })}
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button variant="secondary" onClick={() => setAddRestOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={addRestMutation.isPending}
              onClick={() => {
                if (!newRest.name.trim()) {
                  setAddRestError("Restaurant name is required.");
                  return;
                }
                if (detailOrg) addRestMutation.mutate(detailOrg.id);
              }}
            >
              {addRestMutation.isPending ? "Saving..." : "Create Restaurant"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Restaurant Details & Branches Modal */}
      <Modal
        open={Boolean(selectedRest)}
        onClose={() => setSelectedRest(null)}
        title={selectedRest ? selectedRest.name : "Restaurant Details"}
      >
        {selectedRest && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3">
              <div>
                <p className="text-xs text-slate-500">Cuisine &amp; Type</p>
                <p className="font-medium">
                  {selectedRest.cuisine_type} · {selectedRest.business_type || "Dine-in"}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Status</p>
                <StatusBadge label={selectedRest.status} tone={toneForStatus(selectedRest.status)} />
              </div>
              <div>
                <p className="text-xs text-slate-500">Currency / Tax</p>
                <p className="font-medium">
                  {selectedRest.currency || "INR"} · {selectedRest.tax_rate_percent ?? 5}%
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Operating Hours</p>
                <p className="font-medium">{selectedRest.operating_hours || "09:00 - 23:00"}</p>
              </div>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500 mb-2">
                Branches ({selectedRest.branches?.length || 0})
              </p>
              {(selectedRest.branches || []).length === 0 ? (
                <p className="text-xs text-slate-500">No branches configured yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {selectedRest.branches!.map((b) => (
                    <div key={b.id} className="rounded-lg border border-slate-200 px-3 py-2 flex justify-between">
                      <span>{b.name} ({b.code})</span>
                      <StatusBadge label={b.status} tone={toneForStatus(b.status)} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
