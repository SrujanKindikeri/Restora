import React, { useState } from "react";
import { Building2, LayoutDashboard, LogOut, ShieldCheck } from "lucide-react";
import { Outlet, useNavigate } from "react-router-dom";
import { NavItemConfig, SidebarNav } from "@/components/navigation/SidebarNav";
import { TopNav } from "@/components/navigation/TopNav";
import { CardTitle, GlassCard, PageHeading, StatusBadge, SupportingText } from "@/components/ui";
import { useAuth } from "@/hooks/useAuth";

export const WorkspaceLayout: React.FC<{ workspaceTitle: string; basePath: string }> = ({
  workspaceTitle,
  basePath,
}) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: NavItemConfig[] = [
    { to: basePath, label: "Workspace", icon: LayoutDashboard, end: true },
    { to: `${basePath}/security`, label: "Account Security", icon: ShieldCheck },
  ];

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  return (
    <div className="min-h-screen bg-[var(--bg-secondary)] flex">
      <SidebarNav
        items={navItems}
        workspaceLabel={workspaceTitle}
        userFullName={user?.full_name}
        userEmail={user?.email}
        onLogout={handleLogout}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className="flex-1 min-w-0 flex flex-col">
        <TopNav
          title={workspaceTitle}
          onOpenMobileNav={() => setMobileOpen(true)}
          userLabel={user?.access_level.replace(/_/g, " ") || "User"}
          profileMenuItems={[
            {
              id: "sec",
              label: "Account Security",
              icon: <ShieldCheck className="h-3.5 w-3.5" />,
              onClick: () => navigate(`${basePath}/security`),
            },
            {
              id: "out",
              label: "Sign out",
              icon: <LogOut className="h-3.5 w-3.5" />,
              destructive: true,
              onClick: handleLogout,
            },
          ]}
        />
        <main className="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export const WorkspaceHomePage: React.FC = () => {
  const { user } = useAuth();
  const orgs = user?.access?.organizations || [];

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>Welcome, {user?.full_name}</PageHeading>
        <SupportingText>
          Your authorized organizations, branch assignments, and server-resolved permissions.
        </SupportingText>
      </div>

      {orgs.length === 0 ? (
        <GlassCard className="p-6">
          <CardTitle>No active organization memberships</CardTitle>
          <SupportingText className="mt-1">
            Contact your organization administrator to be assigned to a restaurant or branch.
          </SupportingText>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {orgs.map((org) => (
            <GlassCard key={org.id} className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Building2 className="h-4 w-4 text-[var(--accent-primary)]" />
                  <CardTitle>{org.name}</CardTitle>
                </div>
                <StatusBadge label={org.status} tone="success" />
              </div>
              <SupportingText>
                Assigned branches: {org.branch_ids.length} · Permissions: {org.permissions.length}
              </SupportingText>
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
};
