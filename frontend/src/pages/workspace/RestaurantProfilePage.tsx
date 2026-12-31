import React, { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  Clock,
  Edit3,
  Globe,
  Image as ImageIcon,
  MapPin,
  Receipt,
  Save,
  ShieldAlert,
  Store,
  Upload,
  X,
} from "lucide-react";
import { useOutletContext } from "react-router-dom";
import {
  Alert,
  Button,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  PageHeading,
  Select,
  StatusBadge,
  SupportingText,
  TextInput,
  useToast,
} from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { ApiError } from "@/services/apiClient";
import { DayOperatingHours, RestaurantProfile, workspaceApi } from "@/services/workspaceApi";

type ProfileTab =
  | "overview"
  | "business"
  | "contact"
  | "hours"
  | "tax"
  | "branding";

const TABS: Array<{ id: ProfileTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "overview", label: "Overview", icon: Store },
  { id: "business", label: "Business Information", icon: Building2 },
  { id: "contact", label: "Contact & Location", icon: MapPin },
  { id: "hours", label: "Operating Hours", icon: Clock },
  { id: "tax", label: "Tax & Billing", icon: Receipt },
  { id: "branding", label: "Branding & Social Media", icon: Globe },
];

const DAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

const DEFAULT_HOURS: Record<string, DayOperatingHours> = {
  monday: { open: "09:00", close: "22:00", closed: false },
  tuesday: { open: "09:00", close: "22:00", closed: false },
  wednesday: { open: "09:00", close: "22:00", closed: false },
  thursday: { open: "09:00", close: "22:00", closed: false },
  friday: { open: "09:00", close: "23:00", closed: false },
  saturday: { open: "09:00", close: "23:00", closed: false },
  sunday: { open: "10:00", close: "22:00", closed: false },
};

function createEmptyForm(orgName = ""): Omit<RestaurantProfile, "id" | "organization_id" | "restaurant_code" | "status" | "updated_at"> {
  return {
    name: orgName || "",
    legal_business_name: "",
    logo_url: "",
    cover_image_url: "",
    description: "",
    cuisine_type: "",
    restaurant_category: "Fine Dining",
    business_registration_number: "",
    primary_contact_person: "",
    business_email: "",
    phone_number: "",
    alternative_phone: "",
    website: "",
    address_line_1: "",
    address_line_2: "",
    city: "",
    state: "",
    postal_code: "",
    country: "",
    default_currency: "USD",
    timezone: "UTC",
    date_format: "YYYY-MM-DD",
    operating_hours: DEFAULT_HOURS,
    weekly_closing_days: [],
    gstin: "",
    tax_registration_details: "",
    invoice_business_name: "",
    invoice_address: "",
    tax_configuration: {
      tax_label: "GST",
      default_rate_percent: 5,
      tax_inclusive: false,
    },
    social_links: {
      instagram: "",
      facebook: "",
      website: "",
      other: "",
    },
  };
}

export const RestaurantProfilePage: React.FC = () => {
  const { activeOrg } = useTenant();
  const outlet = useOutletContext<{ activeRestaurantId?: string }>();
  const activeRestaurantId = outlet?.activeRestaurantId || "";
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<ProfileTab>("overview");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(() => createEmptyForm(activeOrg?.name));
  const [initialSnapshot, setInitialSnapshot] = useState<string>("");
  const [validationError, setValidationError] = useState<string>("");

  const profileQuery = useQuery({
    queryKey: ["workspace-restaurant-profile", activeOrg?.id, activeRestaurantId],
    queryFn: () => workspaceApi.getRestaurantProfile(activeOrg?.id, activeRestaurantId || null),
    enabled: Boolean(activeOrg?.id),
  });

  useEffect(() => {
    const res = profileQuery.data;
    if (!res) return;
    if (res.profile) {
      const { id: _id, organization_id: _oid, restaurant_code: _rc, status: _st, updated_at: _ua, ...rest } =
        res.profile;
      const merged = {
        ...createEmptyForm(res.organization.name),
        ...rest,
        operating_hours: { ...DEFAULT_HOURS, ...(rest.operating_hours || {}) },
        weekly_closing_days: Array.isArray(rest.weekly_closing_days) ? rest.weekly_closing_days : [],
        tax_configuration: {
          tax_label: rest.tax_configuration?.tax_label || "GST",
          default_rate_percent: Number(rest.tax_configuration?.default_rate_percent ?? 5),
          tax_inclusive: Boolean(rest.tax_configuration?.tax_inclusive),
        },
        social_links: {
          instagram: rest.social_links?.instagram || "",
          facebook: rest.social_links?.facebook || "",
          website: rest.social_links?.website || rest.website || "",
          other: rest.social_links?.other || "",
        },
      };
      setForm(merged);
      setInitialSnapshot(JSON.stringify(merged));
      setEditing(false);
    } else {
      const blank = createEmptyForm(res.organization.name);
      setForm(blank);
      setInitialSnapshot(JSON.stringify(blank));
    }
  }, [profileQuery.data]);

  const isDirty = useMemo(
    () => Boolean(initialSnapshot) && JSON.stringify(form) !== initialSnapshot,
    [form, initialSnapshot]
  );

  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  const completion = useMemo(() => {
    const requiredChecks = [
      form.name.trim().length >= 2,
      Boolean(form.cuisine_type.trim()),
      Boolean(form.primary_contact_person.trim()),
      Boolean(form.business_email.trim()),
      Boolean(form.phone_number.trim()),
      Boolean(form.address_line_1.trim()),
      Boolean(form.city.trim()),
      Boolean(form.country.trim()),
      Boolean(form.default_currency.trim()),
      Boolean(form.timezone.trim()),
    ];
    const done = requiredChecks.filter(Boolean).length;
    return Math.round((done / requiredChecks.length) * 100);
  }, [form]);

  const saveMutation = useMutation({
    mutationFn: () =>
      workspaceApi.updateRestaurantProfile(activeOrg!.id, {
        ...form,
        restaurant_id: profileQuery.data?.profile?.id || undefined,
      }),
    onSuccess: () => {
      setValidationError("");
      setEditing(false);
      setInitialSnapshot(JSON.stringify(form));
      queryClient.invalidateQueries({ queryKey: ["workspace-restaurant-profile"] });
      queryClient.invalidateQueries({ queryKey: ["workspace-context"] });
      pushToast({ tone: "success", title: "Restaurant profile saved" });
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.message : "Failed to save restaurant profile.";
      setValidationError(msg);
      pushToast({ tone: "error", title: msg });
    },
  });

  const mediaMutation = useMutation({
    mutationFn: ({ kind, data_url }: { kind: "logo" | "cover"; data_url: string }) =>
      workspaceApi.uploadRestaurantMedia(activeOrg!.id, {
        kind,
        data_url,
        restaurant_id: profileQuery.data?.profile?.id || undefined,
      }),
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ["workspace-restaurant-profile"] });
      pushToast({
        tone: "success",
        title: vars.kind === "logo" ? "Logo updated" : "Cover image updated",
      });
    },
    onError: (err) => {
      pushToast({
        tone: "error",
        title: err instanceof ApiError ? err.message : "Image upload failed.",
      });
    },
  });

  const handleFileUpload = (kind: "logo" | "cover", file: File | undefined) => {
    if (!file) return;
    if (file.size > 1_000_000) {
      pushToast({ tone: "error", title: "Image must be under 1 MB." });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      setForm((prev) =>
        kind === "logo" ? { ...prev, logo_url: dataUrl } : { ...prev, cover_image_url: dataUrl }
      );
      if (!profileQuery.data?.setup_required) {
        mediaMutation.mutate({ kind, data_url: dataUrl });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = () => {
    if (form.name.trim().length < 2) {
      setValidationError("Restaurant name must be at least 2 characters.");
      return;
    }
    if (form.business_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.business_email)) {
      setValidationError("Please enter a valid business email address.");
      return;
    }
    setValidationError("");
    saveMutation.mutate();
  };

  const handleCancel = () => {
    if (initialSnapshot) {
      setForm(JSON.parse(initialSnapshot));
    }
    setValidationError("");
    setEditing(false);
  };

  if (!activeOrg) {
    return (
      <GlassCard className="p-8">
        <EmptyState
          title="No active organization"
          description="Select or create an organization to manage its restaurant profile."
        />
      </GlassCard>
    );
  }

  if (profileQuery.isLoading) {
    return <LoadingSkeleton rows={6} />;
  }

  if (profileQuery.isError) {
    return (
      <GlassCard className="p-8">
        <EmptyState
          title="Unable to load restaurant profile"
          description={
            profileQuery.error instanceof Error
              ? profileQuery.error.message
              : "Could not load restaurant profile."
          }
          action={
            <Button size="sm" onClick={() => void profileQuery.refetch()}>
              Retry
            </Button>
          }
        />
      </GlassCard>
    );
  }

  const canEdit = Boolean(profileQuery.data?.can_edit);
  const setupRequired = Boolean(profileQuery.data?.setup_required);
  const readOnly = !editing && !setupRequired;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <PageHeading>Restaurant Profile</PageHeading>
          <SupportingText>
            Manage brand identity, contact details, operating hours, tax billing, and online presence.
          </SupportingText>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isDirty && (
            <StatusBadge tone="warning" label="Unsaved changes" />
          )}
          {canEdit && !setupRequired && !editing && (
            <Button onClick={() => setEditing(true)}>
              <Edit3 className="h-4 w-4" />
              Edit Profile
            </Button>
          )}
          {canEdit && (editing || setupRequired) && (
            <>
              {!setupRequired && (
                <Button variant="secondary" onClick={handleCancel} disabled={saveMutation.isPending}>
                  <X className="h-4 w-4" />
                  Cancel
                </Button>
              )}
              <Button onClick={handleSave} loading={saveMutation.isPending}>
                <Save className="h-4 w-4" />
                {setupRequired ? "Create Restaurant Profile" : "Save Changes"}
              </Button>
            </>
          )}
        </div>
      </div>

      {!canEdit && (
        <Alert tone="info" title="Read-only access">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>Your current role has read-only access to the restaurant profile.</span>
          </div>
        </Alert>
      )}

      {setupRequired && (
        <Alert tone="warning" title="Setup required">
          No restaurant profile exists for {activeOrg.name} yet. Complete the details below to create it.
        </Alert>
      )}

      {validationError && (
        <Alert tone="error" title="Validation error">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{validationError}</span>
          </div>
        </Alert>
      )}

      {/* Profile Summary & Completion */}
      <GlassCard className="overflow-hidden">
        <div className="relative h-36 sm:h-44 bg-gradient-to-r from-slate-900 via-slate-800 to-blue-950">
          {form.cover_image_url ? (
            <img
              src={form.cover_image_url}
              alt="Restaurant cover"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-white/60 gap-2">
              <ImageIcon className="h-4 w-4" />
              <span>No cover image configured</span>
            </div>
          )}
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="h-16 w-16 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] overflow-hidden flex items-center justify-center shrink-0">
              {form.logo_url ? (
                <img src={form.logo_url} alt="Restaurant logo" className="h-full w-full object-cover" />
              ) : (
                <Store className="h-7 w-7 text-[var(--text-muted)]" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                  {form.name || "Untitled Restaurant"}
                </h2>
                {profileQuery.data?.profile?.status && (
                  <StatusBadge
                    tone={profileQuery.data.profile.status === "active" ? "success" : "warning"}
                    label={profileQuery.data.profile.status}
                  />
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                {[form.cuisine_type, form.restaurant_category, form.city, form.country]
                  .filter(Boolean)
                  .join(" · ") || "Complete business & location details"}
              </p>
            </div>
          </div>

          <div className="w-full sm:w-56 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text-secondary)]">Profile Completion</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">{completion}%</span>
            </div>
            <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-300"
                style={{ width: `${completion}%` }}
              />
            </div>
          </div>
        </div>
      </GlassCard>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--glass-primary)] p-1.5 backdrop-blur-md">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                active
                  ? "bg-slate-900 text-white dark:bg-blue-600 shadow-sm"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {tab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <GlassCard className="p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Identity Summary</h3>
            <p className="text-sm text-[var(--text-secondary)]">
              {form.description || "No restaurant description added yet."}
            </p>
            <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
              <div>
                <span className="text-[var(--text-muted)]">Legal Name</span>
                <p className="font-medium text-[var(--text-primary)]">{form.legal_business_name || "—"}</p>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Registration #</span>
                <p className="font-medium text-[var(--text-primary)]">{form.business_registration_number || "—"}</p>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Currency & Timezone</span>
                <p className="font-medium text-[var(--text-primary)]">
                  {form.default_currency} · {form.timezone}
                </p>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Date Format</span>
                <p className="font-medium text-[var(--text-primary)]">{form.date_format}</p>
              </div>
            </div>
          </GlassCard>

          <GlassCard className="p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Contact & Address</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-[var(--text-muted)]">Primary Contact</span>
                <p className="font-medium text-[var(--text-primary)]">{form.primary_contact_person || "—"}</p>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Business Email</span>
                <p className="font-medium text-[var(--text-primary)]">{form.business_email || "—"}</p>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Phone</span>
                <p className="font-medium text-[var(--text-primary)]">{form.phone_number || "—"}</p>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">GSTIN / Tax ID</span>
                <p className="font-medium text-[var(--text-primary)]">{form.gstin || "—"}</p>
              </div>
              <div className="col-span-2">
                <span className="text-[var(--text-muted)]">Location</span>
                <p className="font-medium text-[var(--text-primary)]">
                  {[form.address_line_1, form.address_line_2, form.city, form.state, form.postal_code, form.country]
                    .filter(Boolean)
                    .join(", ") || "—"}
                </p>
              </div>
            </div>
          </GlassCard>
        </div>
      )}

      {tab === "business" && (
        <GlassCard className="p-6 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Business Information</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TextInput
              label="Restaurant Name *"
              value={form.name}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <TextInput
              label="Legal Business Name"
              value={form.legal_business_name}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, legal_business_name: e.target.value })}
            />
            <TextInput
              label="Cuisine Type"
              placeholder="e.g., Contemporary Indian, Italian"
              value={form.cuisine_type}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, cuisine_type: e.target.value })}
            />
            <TextInput
              label="Restaurant Category"
              placeholder="e.g., Fine Dining, QSR, Cafe"
              value={form.restaurant_category}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, restaurant_category: e.target.value })}
            />
            <TextInput
              label="Business Registration Number"
              value={form.business_registration_number}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, business_registration_number: e.target.value })}
            />
            <Select
              label="Default Currency"
              value={form.default_currency}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, default_currency: e.target.value })}
              options={[
                { value: "USD", label: "USD ($)" },
                { value: "INR", label: "INR (₹)" },
                { value: "EUR", label: "EUR (€)" },
                { value: "GBP", label: "GBP (£)" },
                { value: "AED", label: "AED" },
              ]}
            />
            <TextInput
              label="Timezone"
              value={form.timezone}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
            />
            <Select
              label="Date Format"
              value={form.date_format}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, date_format: e.target.value })}
              options={[
                { value: "YYYY-MM-DD", label: "YYYY-MM-DD" },
                { value: "DD/MM/YYYY", label: "DD/MM/YYYY" },
                { value: "MM/DD/YYYY", label: "MM/DD/YYYY" },
              ]}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Restaurant Description
            </label>
            <textarea
              rows={3}
              disabled={readOnly}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="glass-input w-full px-3.5 py-2.5 text-sm"
              placeholder="Describe your restaurant concept, ambiance, and specialties..."
            />
          </div>
        </GlassCard>
      )}

      {tab === "contact" && (
        <GlassCard className="p-6 space-y-5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Contact & Location</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TextInput
              label="Primary Contact Person"
              value={form.primary_contact_person}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, primary_contact_person: e.target.value })}
            />
            <TextInput
              label="Business Email"
              type="email"
              value={form.business_email}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, business_email: e.target.value })}
            />
            <TextInput
              label="Phone Number"
              value={form.phone_number}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, phone_number: e.target.value })}
            />
            <TextInput
              label="Alternative Phone"
              value={form.alternative_phone}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, alternative_phone: e.target.value })}
            />
            <TextInput
              label="Address Line 1"
              value={form.address_line_1}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, address_line_1: e.target.value })}
            />
            <TextInput
              label="Address Line 2"
              value={form.address_line_2}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, address_line_2: e.target.value })}
            />
            <TextInput
              label="City"
              value={form.city}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
            />
            <TextInput
              label="State / Province"
              value={form.state}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
            />
            <TextInput
              label="Postal Code"
              value={form.postal_code}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, postal_code: e.target.value })}
            />
            <TextInput
              label="Country"
              value={form.country}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, country: e.target.value })}
            />
          </div>
        </GlassCard>
      )}

      {tab === "hours" && (
        <GlassCard className="p-6 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Weekly Operating Hours</h3>
          <div className="divide-y divide-[var(--border-subtle)]">
            {DAYS.map((day) => {
              const cfg = form.operating_hours[day] || { open: "09:00", close: "22:00", closed: false };
              return (
                <div key={day} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <span className="w-28 capitalize text-sm font-medium text-[var(--text-primary)]">{day}</span>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={cfg.closed}
                        onChange={(e) => {
                          const closed = e.target.checked;
                          const nextHours = {
                            ...form.operating_hours,
                            [day]: { ...cfg, closed },
                          };
                          const closingDays = DAYS.filter((d) => nextHours[d]?.closed);
                          setForm({
                            ...form,
                            operating_hours: nextHours,
                            weekly_closing_days: closingDays,
                          });
                        }}
                      />
                      Closed
                    </label>
                    <input
                      type="time"
                      disabled={readOnly || cfg.closed}
                      value={cfg.open}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          operating_hours: {
                            ...form.operating_hours,
                            [day]: { ...cfg, open: e.target.value },
                          },
                        })
                      }
                      className="glass-input px-2.5 py-1 text-xs"
                    />
                    <span className="text-xs text-[var(--text-muted)]">to</span>
                    <input
                      type="time"
                      disabled={readOnly || cfg.closed}
                      value={cfg.close}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          operating_hours: {
                            ...form.operating_hours,
                            [day]: { ...cfg, close: e.target.value },
                          },
                        })
                      }
                      className="glass-input px-2.5 py-1 text-xs"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </GlassCard>
      )}

      {tab === "tax" && (
        <GlassCard className="p-6 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Tax & Invoice Configuration</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TextInput
              label="GSTIN / Tax ID"
              value={form.gstin}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, gstin: e.target.value })}
            />
            <TextInput
              label="Tax Registration Details"
              value={form.tax_registration_details}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, tax_registration_details: e.target.value })}
            />
            <TextInput
              label="Invoice Business Name"
              value={form.invoice_business_name}
              disabled={readOnly}
              onChange={(e) => setForm({ ...form, invoice_business_name: e.target.value })}
            />
            <TextInput
              label="Tax Label (e.g. GST, VAT, Sales Tax)"
              value={form.tax_configuration.tax_label}
              disabled={readOnly}
              onChange={(e) =>
                setForm({
                  ...form,
                  tax_configuration: { ...form.tax_configuration, tax_label: e.target.value },
                })
              }
            />
            <TextInput
              label="Default Tax Rate (%)"
              type="number"
              value={String(form.tax_configuration.default_rate_percent)}
              disabled={readOnly}
              onChange={(e) =>
                setForm({
                  ...form,
                  tax_configuration: {
                    ...form.tax_configuration,
                    default_rate_percent: Number(e.target.value || 0),
                  },
                })
              }
            />
            <div className="flex items-center pt-5">
              <label className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={form.tax_configuration.tax_inclusive}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      tax_configuration: {
                        ...form.tax_configuration,
                        tax_inclusive: e.target.checked,
                      },
                    })
                  }
                />
                Prices are tax-inclusive
              </label>
            </div>
          </div>
          <TextInput
            label="Invoice Billing Address"
            value={form.invoice_address}
            disabled={readOnly}
            onChange={(e) => setForm({ ...form, invoice_address: e.target.value })}
          />
        </GlassCard>
      )}

      {tab === "branding" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <GlassCard className="p-6 space-y-4">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Brand Media</h3>
            <div className="space-y-3">
              <TextInput
                label="Logo URL"
                value={form.logo_url}
                disabled={readOnly}
                onChange={(e) => setForm({ ...form, logo_url: e.target.value })}
                placeholder="https://... or upload an image below"
              />
              {canEdit && (
                <label className="inline-flex items-center gap-2 cursor-pointer rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload Logo Image</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    className="hidden"
                    onChange={(e) => handleFileUpload("logo", e.target.files?.[0])}
                  />
                </label>
              )}
            </div>

            <div className="space-y-3 pt-2">
              <TextInput
                label="Cover Image URL"
                value={form.cover_image_url}
                disabled={readOnly}
                onChange={(e) => setForm({ ...form, cover_image_url: e.target.value })}
                placeholder="https://... or upload an image below"
              />
              {canEdit && (
                <label className="inline-flex items-center gap-2 cursor-pointer rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload Cover Image</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => handleFileUpload("cover", e.target.files?.[0])}
                  />
                </label>
              )}
            </div>
          </GlassCard>

          <GlassCard className="p-6 space-y-4">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Online Presence & Social Media</h3>
            <TextInput
              label="Website"
              placeholder="https://yourrestaurant.com"
              value={form.website}
              disabled={readOnly}
              onChange={(e) =>
                setForm({
                  ...form,
                  website: e.target.value,
                  social_links: { ...form.social_links, website: e.target.value },
                })
              }
            />
            <TextInput
              label="Instagram"
              placeholder="https://instagram.com/..."
              value={form.social_links.instagram}
              disabled={readOnly}
              onChange={(e) =>
                setForm({
                  ...form,
                  social_links: { ...form.social_links, instagram: e.target.value },
                })
              }
            />
            <TextInput
              label="Facebook"
              placeholder="https://facebook.com/..."
              value={form.social_links.facebook}
              disabled={readOnly}
              onChange={(e) =>
                setForm({
                  ...form,
                  social_links: { ...form.social_links, facebook: e.target.value },
                })
              }
            />
            <TextInput
              label="Other Social / Linktree"
              placeholder="https://..."
              value={form.social_links.other}
              disabled={readOnly}
              onChange={(e) =>
                setForm({
                  ...form,
                  social_links: { ...form.social_links, other: e.target.value },
                })
              }
            />
          </GlassCard>
        </div>
      )}
    </div>
  );
};
