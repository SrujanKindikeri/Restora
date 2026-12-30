import React, { useState } from "react";
import {
  Activity,
  Bell,
  Building2,
  Check,
  LayoutDashboard,
  Moon,
  MoreHorizontal,
  Plus,
  Settings,
  Sliders,
  Sun,
  Trash2,
} from "lucide-react";
import { RestoraLogo } from "@/components/brand/RestoraLogo";
import { TopNav } from "@/components/navigation/TopNav";
import {
  ActivityCard,
  Alert,
  AnalyticsCard,
  BodyText,
  Button,
  CaptionText,
  CardTitle,
  Checkbox,
  ConfirmDialog,
  ContextMenu,
  DataColumn,
  DataTable,
  DatePicker,
  DisplayHeading,
  Drawer,
  DropdownMenu,
  EmailInput,
  GlassCard,
  GlassSurface,
  GlassVariant,
  InteractiveCard,
  LabelText,
  LoadingSkeleton,
  MetricCard,
  Modal,
  NumberInput,
  NumericValue,
  PageHeading,
  PasswordInput,
  Popover,
  Radio,
  SearchInput,
  SectionHeading,
  Select,
  Spinner,
  StandardCard,
  StatusBadge,
  SupportingText,
  Switch,
  Textarea,
  TextInput,
  Tooltip,
  useToast,
} from "@/components/ui";
import { useTheme } from "@/hooks/useTheme";
import { designTokens } from "@/styles/tokens";

interface DemoRow {
  id: string;
  name: string;
  category: string;
  status: string;
  amount: number;
}

const DEMO_ROWS: DemoRow[] = [
  { id: "1", name: "Component Row Alpha", category: "Surface", status: "active", amount: 120 },
  { id: "2", name: "Component Row Beta", category: "Navigation", status: "trial", amount: 240 },
  { id: "3", name: "Component Row Gamma", category: "Overlay", status: "pending", amount: 85 },
  { id: "4", name: "Component Row Delta", category: "Feedback", status: "suspended", amount: 410 },
];

export const DesignSystemPage: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const { pushToast } = useToast();

  // Interactive states
  const [switchOn, setSwitchOn] = useState(true);
  const [checkboxOn, setCheckboxOn] = useState(true);
  const [radioVal, setRadioVal] = useState("a");
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const columns: DataColumn<DemoRow>[] = [
    {
      key: "name",
      header: "Item",
      sortable: true,
      sortValue: (r) => r.name,
      render: (r) => <span className="font-medium text-[var(--text-primary)]">{r.name}</span>,
    },
    {
      key: "category",
      header: "Category",
      sortable: true,
      sortValue: (r) => r.category,
      render: (r) => <span className="text-[var(--text-secondary)]">{r.category}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <StatusBadge
          label={r.status}
          tone={
            r.status === "active"
              ? "success"
              : r.status === "trial"
                ? "warning"
                : r.status === "suspended"
                  ? "danger"
                  : "info"
          }
        />
      ),
    },
    {
      key: "amount",
      header: "Units",
      align: "right",
      sortable: true,
      sortValue: (r) => r.amount,
      render: (r) => <span className="tabular-nums font-medium">{r.amount}</span>,
    },
  ];

  const glassVariants: GlassVariant[] = [
    "primary",
    "secondary",
    "floating",
    "nav",
    "modal",
    "dropdown",
    "sidebar",
    "card",
  ];

  return (
    <div className="min-h-screen bg-[var(--bg-secondary)]">
      <TopNav
        title="Restora Design System"
        breadcrumbs={[{ label: "Restora", to: "/login" }, { label: "Design System" }]}
        userLabel={theme === "light" ? "Light Theme" : "Dark Theme"}
      />

      <main className="mx-auto max-w-7xl px-4 sm:px-8 py-8 space-y-10">
        {/* Header */}
        <GlassSurface variant="primary" className="p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <RestoraLogo variant="primary" size="lg" showTagline />
            <SupportingText className="mt-3 max-w-2xl">
              Centralized Apple-inspired Liquid Glass design tokens, typography, surfaces,
              reusable components, and accessible interactions for the Restora platform.
            </SupportingText>
          </div>
          <Button variant="secondary" onClick={toggleTheme}>
            {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            Switch to {theme === "light" ? "Dark" : "Light"} Theme
          </Button>
        </GlassSurface>

        {/* 1. Brand Identity */}
        <section className="space-y-4">
          <SectionHeading>1. Brand Identity</SectionHeading>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <GlassCard className="p-6 space-y-4">
              <CaptionText>Primary & Compact (Light)</CaptionText>
              <div className="rounded-xl bg-white p-4 border border-slate-200 space-y-4">
                <RestoraLogo variant="primary" theme="light" size="md" showTagline />
                <div className="flex items-center gap-4 pt-2 border-t border-slate-100">
                  <RestoraLogo variant="compact" theme="light" size="sm" />
                  <RestoraLogo variant="icon-only" theme="light" size="sm" />
                </div>
              </div>
            </GlassCard>

            <GlassCard className="p-6 space-y-4">
              <CaptionText>Primary & Compact (Dark)</CaptionText>
              <div className="rounded-xl bg-slate-900 p-4 border border-slate-800 space-y-4">
                <RestoraLogo variant="primary" theme="dark" size="md" showTagline />
                <div className="flex items-center gap-4 pt-2 border-t border-slate-800">
                  <RestoraLogo variant="compact" theme="dark" size="sm" />
                  <RestoraLogo variant="icon-only" theme="dark" size="sm" />
                </div>
              </div>
            </GlassCard>

            <GlassCard className="p-6 space-y-4">
              <CaptionText>Favicon & App Icon</CaptionText>
              <div className="flex items-center gap-4">
                <img src="/favicon.svg" alt="Restora Favicon" className="h-14 w-14 rounded-2xl shadow-sm" />
                <div>
                  <CardTitle>Precision Architectural Mark</CardTitle>
                  <SupportingText>Clean geometric R + accent dot. No clipart.</SupportingText>
                </div>
              </div>
            </GlassCard>
          </div>
        </section>

        {/* 2. Color Palette */}
        <section className="space-y-4">
          <SectionHeading>2. Color Palette (Light & Dark Tokens)</SectionHeading>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {(["light", "dark"] as const).map((mode) => (
              <GlassCard key={mode} className="p-5">
                <CardTitle className="capitalize mb-3">{mode} Theme Tokens</CardTitle>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {designTokens.colors[mode].map((c) => (
                    <div
                      key={c.token}
                      className="rounded-xl border border-[var(--border-subtle)] p-2.5 bg-[var(--bg-primary)]"
                    >
                      <div
                        className="h-9 w-full rounded-lg border border-black/10 mb-2"
                        style={{ backgroundColor: c.hex }}
                      />
                      <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                        {c.name}
                      </p>
                      <p className="text-[11px] font-mono text-[var(--text-muted)]">{c.hex}</p>
                    </div>
                  ))}
                </div>
              </GlassCard>
            ))}
          </div>
        </section>

        {/* 3. Typography */}
        <section className="space-y-4">
          <SectionHeading>3. Typography System</SectionHeading>
          <GlassCard className="p-6 space-y-4">
            <DisplayHeading>Display Heading — Run Your Restaurant Smarter.</DisplayHeading>
            <PageHeading>Page Heading — Platform Command Center</PageHeading>
            <SectionHeading>Section Heading — Active Organizations</SectionHeading>
            <CardTitle>Card Title — System Health Snapshot</CardTitle>
            <BodyText>
              Body Text — Clean, readable sans-serif typography with balanced line-height for
              enterprise SaaS workflows.
            </BodyText>
            <SupportingText>
              Supporting Text — Secondary guidance and contextual metadata.
            </SupportingText>
            <div className="flex flex-wrap items-center gap-6 pt-2 border-t border-[var(--border-subtle)]">
              <LabelText>Field Label</LabelText>
              <CaptionText>Caption / Timestamp</CaptionText>
              <NumericValue className="text-xl">$14,820.00</NumericValue>
            </div>
          </GlassCard>
        </section>

        {/* 4. Liquid Glass Surfaces */}
        <section className="space-y-4">
          <SectionHeading>4. Liquid Glass Surface System</SectionHeading>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {glassVariants.map((variant) => (
              <GlassSurface key={variant} variant={variant} className="p-5">
                <CardTitle className="capitalize">{variant} Glass</CardTitle>
                <SupportingText className="mt-1">
                  Controlled blur, fine border, soft depth.
                </SupportingText>
              </GlassSurface>
            ))}
          </div>
        </section>

        {/* 5. Buttons */}
        <section className="space-y-4">
          <SectionHeading>5. Buttons</SectionHeading>
          <GlassCard className="p-6 flex flex-wrap items-center gap-3">
            <Button variant="primary">Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">
              <Trash2 className="h-4 w-4" />
              Destructive
            </Button>
            <Button variant="secondary" size="icon" aria-label="Add item">
              <Plus className="h-4 w-4" />
            </Button>
            <Button variant="primary" loading>
              Loading
            </Button>
            <Button variant="primary" disabled>
              Disabled
            </Button>
          </GlassCard>
        </section>

        {/* 6. Inputs */}
        <section className="space-y-4">
          <SectionHeading>6. Inputs & Form Controls</SectionHeading>
          <GlassCard className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <TextInput label="Text Input" placeholder="Organization name" />
            <EmailInput label="Email Input" placeholder="admin@restora.io" />
            <PasswordInput label="Password Input" placeholder="Enter password" />
            <SearchInput label="Search Input" placeholder="Search tenants..." />
            <NumberInput label="Number Input" placeholder="25" />
            <DatePicker label="Date Picker" />
            <Select
              label="Select"
              options={[
                { value: "starter", label: "Starter Plan" },
                { value: "growth", label: "Growth Plan" },
                { value: "enterprise", label: "Enterprise Plan" },
              ]}
            />
            <Textarea label="Textarea" placeholder="Additional notes..." />
            <div className="space-y-3 pt-2">
              <Checkbox
                label="Checkbox Control"
                checked={checkboxOn}
                onChange={(e) => setCheckboxOn(e.target.checked)}
              />
              <div className="flex gap-4">
                <Radio
                  name="demo-radio"
                  label="Option A"
                  checked={radioVal === "a"}
                  onChange={() => setRadioVal("a")}
                />
                <Radio
                  name="demo-radio"
                  label="Option B"
                  checked={radioVal === "b"}
                  onChange={() => setRadioVal("b")}
                />
              </div>
              <Switch
                label="Switch Control"
                checked={switchOn}
                onChange={setSwitchOn}
              />
            </div>
          </GlassCard>
        </section>

        {/* 7. Cards */}
        <section className="space-y-4">
          <SectionHeading>7. Cards</SectionHeading>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <StandardCard className="p-5">
              <CardTitle>Standard Card</CardTitle>
              <SupportingText className="mt-1">Solid elevated surface.</SupportingText>
            </StandardCard>
            <GlassCard className="p-5">
              <CardTitle>Glass Card</CardTitle>
              <SupportingText className="mt-1">Translucent surface with backdrop blur.</SupportingText>
            </GlassCard>
            <InteractiveCard
              className="p-5"
              onClick={() =>
                pushToast({ tone: "info", title: "Interactive Card clicked" })
              }
            >
              <CardTitle>Interactive Card</CardTitle>
              <SupportingText className="mt-1">Hover elevation + keyboard focus ring.</SupportingText>
            </InteractiveCard>
            <MetricCard
              label="Metric Card (Sample)"
              value="1,284"
              icon={<Building2 className="h-4 w-4" />}
              trend="+4.2% sample trend"
            />
            <AnalyticsCard title="Analytics Card" subtitle="Projection summary">
              <div className="h-14 rounded-xl bg-[var(--accent-soft)] flex items-center justify-center text-xs font-medium text-[var(--accent-primary)]">
                Chart / Projection Slot
              </div>
            </AnalyticsCard>
            <ActivityCard
              title="Activity Card"
              items={[
                {
                  id: "a1",
                  title: "Session verified",
                  subtitle: "Example audit item",
                  badge: <StatusBadge label="info" tone="info" />,
                },
              ]}
            />
          </div>
        </section>

        {/* 8. Tables */}
        <section className="space-y-4">
          <SectionHeading>8. Data Table (Sort, Filter, Pagination)</SectionHeading>
          <GlassCard className="overflow-hidden">
            <DataTable
              data={DEMO_ROWS}
              columns={columns}
              rowKey={(r) => r.id}
              searchable
              searchPlaceholder="Filter demo rows..."
              searchFilter={(r, q) =>
                r.name.toLowerCase().includes(q) || r.category.toLowerCase().includes(q)
              }
              pageSize={3}
            />
          </GlassCard>
        </section>

        {/* 9. Navigation Preview */}
        <section className="space-y-4">
          <SectionHeading>9. Navigation Architecture</SectionHeading>
          <GlassCard className="p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-2 rounded-xl bg-slate-900 text-white px-3 py-2 text-xs font-medium">
                <LayoutDashboard className="h-4 w-4" />
                Active Nav Item
              </span>
              <span className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]">
                <Activity className="h-4 w-4" />
                Default Nav Item
              </span>
              <span className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-secondary)]">
                <Sliders className="h-4 w-4" />
                Configurable Per Workspace
              </span>
            </div>
            <SupportingText>
              Sidebar supports collapse, nested groups, tooltips, and mobile drawer.
            </SupportingText>
          </GlassCard>
        </section>

        {/* 10 & 11. Modals, Drawers, Dropdowns, Popover, ContextMenu, Tooltip */}
        <section className="space-y-4">
          <SectionHeading>10 & 11. Overlays, Modals, Drawers & Dropdowns</SectionHeading>
          <GlassCard className="p-6 flex flex-wrap items-center gap-3">
            <Button onClick={() => setModalOpen(true)}>Open Modal</Button>
            <Button variant="secondary" onClick={() => setDrawerOpen(true)}>
              Open Drawer
            </Button>
            <Button variant="destructive" onClick={() => setConfirmOpen(true)}>
              Confirm Dialog
            </Button>

            <DropdownMenu
              trigger={
                <Button variant="outline">
                  Dropdown Menu
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              }
              items={[
                { id: "1", label: "Edit settings", icon: <Settings className="h-3.5 w-3.5" />, onClick: () => {} },
                { id: "2", label: "Remove item", icon: <Trash2 className="h-3.5 w-3.5" />, destructive: true, onClick: () => {} },
              ]}
            />

            <Popover
              trigger={<Button variant="secondary">Open Popover</Button>}
            >
              <CardTitle>Glass Popover</CardTitle>
              <SupportingText className="mt-1">
                Contextual details and quick actions inside a floating glass surface.
              </SupportingText>
            </Popover>

            <Tooltip content="Liquid Glass Tooltip">
              <Button variant="ghost">Hover for Tooltip</Button>
            </Tooltip>

            <ContextMenu
              items={[
                { id: "c1", label: "Inspect", icon: <Check className="h-3.5 w-3.5" />, onClick: () => {} },
                { id: "c2", label: "Delete", icon: <Trash2 className="h-3.5 w-3.5" />, destructive: true, onClick: () => {} },
              ]}
            >
              <div className="rounded-xl border border-dashed border-[var(--border-strong)] px-3 py-2 text-xs text-[var(--text-muted)] select-none">
                Right-click here (Context Menu)
              </div>
            </ContextMenu>
          </GlassCard>
        </section>

        {/* 12, 13 & 14. Toasts, Alerts, Badges, Skeletons */}
        <section className="space-y-4">
          <SectionHeading>12, 13 & 14. Feedback, Badges & Loading States</SectionHeading>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <GlassCard className="p-5 space-y-4">
              <CardTitle>Toasts & Alerts</CardTitle>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  onClick={() => pushToast({ tone: "success", title: "Changes saved" })}
                >
                  <Bell className="h-3.5 w-3.5" />
                  Success Toast
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => pushToast({ tone: "warning", title: "Rate limit approaching" })}
                >
                  Warning Toast
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => pushToast({ tone: "error", title: "Action failed" })}
                >
                  Error Toast
                </Button>
              </div>
              <div className="space-y-2">
                <Alert tone="info">Informational status message.</Alert>
                <Alert tone="success">Operation completed successfully.</Alert>
                <Alert tone="warning">Review configuration before deploying.</Alert>
                <Alert tone="error">Authentication session expired.</Alert>
              </div>
            </GlassCard>

            <GlassCard className="p-5 space-y-4">
              <CardTitle>Status Badges & Skeletons</CardTitle>
              <div className="flex flex-wrap gap-2">
                <StatusBadge label="active" tone="success" />
                <StatusBadge label="trial" tone="warning" />
                <StatusBadge label="suspended" tone="danger" />
                <StatusBadge label="info" tone="info" />
                <StatusBadge label="archived" tone="neutral" />
              </div>
              <Spinner label="Syncing projection..." />
              <LoadingSkeleton rows={2} />
            </GlassCard>
          </div>
        </section>

        {/* 15 & 16. Theme & Responsive */}
        <section className="space-y-4">
          <SectionHeading>15 & 16. Light/Dark Themes & Responsive Breakpoints</SectionHeading>
          <GlassCard className="p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {Object.entries(designTokens.breakpoints).map(([bp, size]) => (
              <div
                key={bp}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3 text-center"
              >
                <p className="text-xs font-semibold uppercase text-[var(--text-primary)]">{bp}</p>
                <p className="text-xs font-mono text-[var(--text-muted)] mt-0.5">{size}</p>
              </div>
            ))}
          </GlassCard>
        </section>
      </main>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Glass Modal"
        subtitle="Accessible dialog with Escape key support."
      >
        <BodyText>Modals use the high-blur `glass-modal` surface.</BodyText>
        <div className="mt-4 flex justify-end">
          <Button onClick={() => setModalOpen(false)}>Close</Button>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          pushToast({ tone: "success", title: "Confirmed" });
        }}
        title="Confirm Action"
        description="Are you sure you want to proceed with this demonstration?"
        destructive
      />

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Glass Drawer"
        subtitle="Slide-over panel for detail views"
      >
        <BodyText>Use drawers for inspecting records without leaving the current table.</BodyText>
      </Drawer>
    </div>
  );
};
