import React, { useState } from "react";
import {
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  ChefHat,
  ClipboardList,
  CreditCard,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Package,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Store,
  UserCheck,
  Users,
  Utensils,
} from "lucide-react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RestoraLogo } from "@/components/brand/RestoraLogo";
import { TopNav } from "@/components/navigation/TopNav";
import { Tooltip } from "@/components/ui";
import { useAuth } from "@/hooks/useAuth";
import { useTenant } from "@/hooks/useTenant";
import { workspaceApi } from "@/services/workspaceApi";

interface WorkspaceNavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
  available: boolean;
  requiredPermission?: string;
}

const WORKSPACE_NAV: WorkspaceNavItem[] = [
  { to: "/workspace", label: "Overview", icon: LayoutDashboard, end: true, available: true },
  { to: "/workspace/orders", label: "Orders", icon: ShoppingBag, available: true },
  { to: "/workspace/pos", label: "POS", icon: CreditCard, available: true },
  { to: "/workspace/tables", label: "Tables", icon: Utensils, available: true },
  { to: "/workspace/kitchen", label: "Kitchen Display", icon: ChefHat, available: true },
  { to: "/workspace/menu", label: "Menu", icon: ClipboardList, available: true },
  { to: "/workspace/inventory", label: "Inventory", icon: Package, available: true },
  { to: "/workspace/customers", label: "Customers", icon: UserCheck, available: true },
  {
    to: "/workspace/employees",
    label: "Employees",
    icon: Users,
    available: true,
    requiredPermission: "employees.view",
  },
  { to: "/workspace/reservations", label: "Reservations", icon: CalendarClock, available: true },
  { to: "/workspace/finance", label: "Finance", icon: CreditCard, available: true },
  { to: "/workspace/analytics", label: "Reports", icon: BarChart3, available: true },
  { to: "/workspace/notifications", label: "Notifications", icon: Bell, available: true },
  { to: "/workspace/settings/restaurant", label: "Settings", icon: Settings, available: true },
];

export const WorkspaceShellLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const { activeOrg, activeBranchId, switchOrganization, switchBranch } = useTenant();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeRestaurantId, setActiveRestaurantId] = useState<string>("");

  const contextQuery = useQuery({
    queryKey: ["workspace-context", activeOrg?.id],
    queryFn: () => workspaceApi.getContext(activeOrg?.id),
    enabled: Boolean(user),
  });

  const permissions = contextQuery.data?.permissions || activeOrg?.permissions || [];
  const organizations = contextQuery.data?.organizations || [];
  const restaurants = contextQuery.data?.restaurants || [];
  const branches = (contextQuery.data?.branches || []).filter(
    (b) => !activeRestaurantId || b.restaurant === activeRestaurantId
  );

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  const handleOrgChange = async (orgId: string) => {
    setActiveRestaurantId("");
    await switchOrganization(orgId);
    queryClient.invalidateQueries({ queryKey: ["workspace-context"] });
  };

  const handleRestaurantChange = (restId: string) => {
    setActiveRestaurantId(restId);
    switchBranch(null);
    queryClient.invalidateQueries({ queryKey: ["workspace-overview"] });
    queryClient.invalidateQueries({ queryKey: ["workspace-sales"] });
  };

  const visibleNav = WORKSPACE_NAV.filter(
    (item) => !item.requiredPermission || permissions.includes(item.requiredPermission)
  );

  const activeNav =
    visibleNav.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to))) ||
    visibleNav[0];

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="px-4 py-4 border-b border-[var(--border-subtle)]">
        <RestoraLogo variant="compact" size="sm" />
        <p className="mt-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Restaurant Workspace
        </p>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          if (!item.available) {
            return (
              <Tooltip key={item.to} content="Scheduled in upcoming phase">
                <div
                  aria-disabled="true"
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-medium text-[var(--text-muted)] opacity-55 cursor-not-allowed select-none"
                >
                  <span className="flex items-center gap-3 truncate">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="text-[10px] rounded bg-[var(--bg-subtle)] px-1.5 py-0.5">
                    Soon
                  </span>
                </div>
              </Tooltip>
            );
          }

          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-all duration-150 ${
                  isActive
                    ? "bg-slate-900 text-white dark:bg-blue-600 shadow-sm"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="p-3 border-t border-[var(--border-subtle)]">
        <div className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2.5 mb-2">
          <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
            {user?.full_name}
          </p>
          <p className="text-[11px] text-[var(--text-muted)] truncate">{user?.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--error-soft)] hover:text-[var(--error)] transition-colors"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-secondary)] flex">
      <aside className="hidden lg:block w-64 shrink-0 glass-sidebar sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/30 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] glass-modal rounded-none h-full">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <TopNav
          title={activeNav.label}
          breadcrumbs={[
            { label: activeOrg?.name || "Workspace", to: "/workspace" },
            { label: activeNav.label },
          ]}
          onOpenMobileNav={() => setMobileOpen(true)}
          onNotificationClick={() => navigate("/workspace/notifications")}
          userLabel={user?.full_name || "User"}
          profileMenuItems={[
            {
              id: "org-mgmt",
              label: "Organization Console",
              icon: <Building2 className="h-3.5 w-3.5" />,
              onClick: () => navigate("/organization/dashboard"),
            },
            {
              id: "branch-settings",
              label: "Branch Settings",
              icon: <GitBranch className="h-3.5 w-3.5" />,
              onClick: () => navigate("/workspace/settings/branches"),
            },
            {
              id: "account-sec",
              label: "Account Security",
              icon: <ShieldCheck className="h-3.5 w-3.5" />,
              onClick: () => navigate("/workspace/security"),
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

        {/* Organization -> Restaurant -> Branch Context Selectors */}
        <div className="border-b border-[var(--border-subtle)] bg-[var(--glass-secondary)] px-4 sm:px-8 py-2.5 flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Building2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <select
              aria-label="Organization selector"
              value={activeOrg?.id || ""}
              onChange={(e) => handleOrgChange(e.target.value)}
              className="glass-input py-1 px-2.5 text-xs w-44"
            >
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <Store className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <select
              aria-label="Restaurant selector"
              value={activeRestaurantId}
              onChange={(e) => handleRestaurantChange(e.target.value)}
              className="glass-input py-1 px-2.5 text-xs w-44"
            >
              <option value="">All Restaurants</option>
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <GitBranch className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <select
              aria-label="Branch selector"
              value={activeBranchId || ""}
              onChange={(e) => switchBranch(e.target.value || null)}
              className="glass-input py-1 px-2.5 text-xs w-44"
            >
              <option value="">All Authorized Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>
        </div>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          <Outlet context={{ activeRestaurantId, permissions }} />
        </main>
      </div>
    </div>
  );
};
