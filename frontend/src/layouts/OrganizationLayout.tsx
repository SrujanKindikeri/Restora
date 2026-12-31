import React, { useState } from "react";
import {
  Activity,
  Building2,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  LogOut,
  PlusCircle,
  Settings,
  ShieldCheck,
  Store,
  Users,
} from "lucide-react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { NavItemConfig, SidebarNav } from "@/components/navigation/SidebarNav";
import { TopNav } from "@/components/navigation/TopNav";
import { useAuth } from "@/hooks/useAuth";
import { useTenant } from "@/hooks/useTenant";
import { organizationApi } from "@/services/organizationApi";

const ORG_NAV_ITEMS: NavItemConfig[] = [
  { to: "/organization/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/organization/restaurants", label: "Restaurants", icon: Store },
  { to: "/organization/branches", label: "Branches", icon: GitBranch },
  {
    to: "/organization/team",
    label: "Team",
    icon: Users,
    children: [
      { to: "/organization/team/administrators", label: "Administrators" },
      { to: "/organization/team/employees", label: "Employees" },
    ],
  },
  { to: "/organization/roles", label: "Roles & Permissions", icon: KeyRound },
  { to: "/organization/activity", label: "Activity History", icon: Activity },
  { to: "/organization/settings", label: "Organization Settings", icon: Settings },
  { to: "/organization/security", label: "Account Security", icon: ShieldCheck },
];

export const OrganizationLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const { organizations, activeOrg, activeBranchId, switchOrganization, switchBranch } =
    useTenant();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const branchesQuery = useQuery({
    queryKey: ["org-branches-switcher", activeOrg?.id],
    queryFn: () => organizationApi.listBranches(activeOrg!.id),
    enabled: Boolean(activeOrg?.id),
  });

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  const activeItem =
    ORG_NAV_ITEMS.find((item) => location.pathname.startsWith(item.to)) || ORG_NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[var(--bg-secondary)] flex">
      <SidebarNav
        items={ORG_NAV_ITEMS}
        workspaceLabel={activeOrg?.name || "Organization Workspace"}
        userFullName={user?.full_name}
        userEmail={user?.email}
        onLogout={handleLogout}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((c) => !c)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopNav
          title={activeItem.label}
          breadcrumbs={[
            { label: activeOrg?.name || "Organization", to: "/organization/dashboard" },
            { label: activeItem.label },
          ]}
          onOpenMobileNav={() => setMobileOpen(true)}
          userLabel={user?.full_name || "Member"}
          profileMenuItems={[
            {
              id: "onboard",
              label: "New Organization",
              icon: <PlusCircle className="h-3.5 w-3.5" />,
              onClick: () => navigate("/onboarding"),
            },
            {
              id: "sec",
              label: "Account Security",
              icon: <ShieldCheck className="h-3.5 w-3.5" />,
              onClick: () => navigate("/organization/security"),
            },
            {
              id: "logout",
              label: "Sign out",
              icon: <LogOut className="h-3.5 w-3.5" />,
              destructive: true,
              onClick: handleLogout,
            },
          ]}
        />

        {/* Tenant Context Switcher Bar */}
        {organizations.length > 0 && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--glass-secondary)] px-4 sm:px-8 py-2 flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-2">
              <Building2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <select
                aria-label="Switch organization"
                value={activeOrg?.id || ""}
                onChange={(e) => switchOrganization(e.target.value)}
                className="glass-input py-1 px-2.5 text-xs w-48"
              >
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>

            {branchesQuery.data && branchesQuery.data.length > 0 && (
              <div className="flex items-center gap-2">
                <GitBranch className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <select
                  aria-label="Switch branch"
                  value={activeBranchId || ""}
                  onChange={(e) => switchBranch(e.target.value || null)}
                  className="glass-input py-1 px-2.5 text-xs w-48"
                >
                  <option value="">All Authorized Branches</option>
                  {branchesQuery.data.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
};
