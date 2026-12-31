import React, { useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  Cpu,
  CreditCard,
  FileText,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  Palette,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Store,
  UserCheck,
  Users,
  Wrench,
} from "lucide-react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { NavItemConfig, NavSectionConfig, SidebarNav } from "@/components/navigation/SidebarNav";
import { TopNav } from "@/components/navigation/TopNav";
import { useAuth } from "@/hooks/useAuth";

const PLATFORM_NAV_SECTIONS: NavSectionConfig[] = [
  {
    title: "OVERVIEW",
    items: [{ to: "/platform-admin", label: "Overview", icon: LayoutDashboard, end: true }],
  },
  {
    title: "PLATFORM MANAGEMENT",
    items: [
      { to: "/platform-admin/organizations", label: "Organizations", icon: Building2 },
      { to: "/platform-admin/restaurants", label: "Restaurants", icon: Store },
      { to: "/platform-admin/branches", label: "Branches", icon: GitBranch },
    ],
  },
  {
    title: "IDENTITY & ACCESS",
    items: [
      { to: "/platform-admin/users", label: "Users", icon: Users },
      { to: "/platform-admin/administrators", label: "Administrators", icon: UserCheck },
      { to: "/platform-admin/roles", label: "Roles & Permissions", icon: KeyRound },
    ],
  },
  {
    title: "BUSINESS & GROWTH",
    items: [
      { to: "/platform-admin/subscriptions", label: "Subscriptions", icon: CreditCard },
      { to: "/platform-admin/analytics", label: "Analytics", icon: BarChart3 },
    ],
  },
  {
    title: "OPERATIONS",
    items: [
      { to: "/platform-admin/monitoring", label: "Platform Monitoring", icon: Activity },
      { to: "/platform-admin/jobs", label: "Background Jobs", icon: Cpu },
    ],
  },
  {
    title: "SECURITY & COMPLIANCE",
    items: [
      { to: "/platform-admin/security", label: "Security Center", icon: ShieldAlert },
      { to: "/platform-admin/audit-logs", label: "Audit Logs", icon: FileText },
      { to: "/platform-admin/login-activity", label: "Login Activity", icon: Lock },
    ],
  },
  {
    title: "PLATFORM CONTROLS",
    items: [
      { to: "/platform-admin/feature-flags", label: "Feature Flags", icon: Sliders },
      { to: "/platform-admin/announcements", label: "Announcements", icon: Megaphone },
      { to: "/platform-admin/configuration", label: "Global Configuration", icon: Wrench },
      { to: "/platform-admin/maintenance", label: "Maintenance Mode", icon: ShieldCheck },
      { to: "/platform-admin/notifications", label: "Platform Notifications", icon: Bell },
      { to: "/platform-admin/settings", label: "Settings", icon: Settings },
    ],
  },
];

const PLATFORM_NAV_ITEMS: NavItemConfig[] = PLATFORM_NAV_SECTIONS.flatMap((s) => s.items);

export const PlatformAdminLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  const activeItem =
    PLATFORM_NAV_ITEMS.find((item) =>
      item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
    ) || PLATFORM_NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[var(--bg-secondary)] flex">
      <SidebarNav
        items={PLATFORM_NAV_ITEMS}
        sections={PLATFORM_NAV_SECTIONS}
        workspaceLabel="Platform Command Center"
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
            { label: "Restora", to: "/platform-admin" },
            { label: activeItem.label },
          ]}
          onOpenMobileNav={() => setMobileOpen(true)}
          onNotificationClick={() => navigate("/platform-admin/notifications")}
          userLabel="Platform Admin"
          profileMenuItems={[
            {
              id: "account-sec",
              label: "Account Security & MFA",
              icon: <ShieldCheck className="h-3.5 w-3.5" />,
              onClick: () => navigate("/platform-admin/account-security"),
            },
            {
              id: "design-system",
              label: "Design System",
              icon: <Palette className="h-3.5 w-3.5" />,
              onClick: () => navigate("/design-system"),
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

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          <ErrorBoundary fallbackTitle="Platform Admin page error">
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
};
