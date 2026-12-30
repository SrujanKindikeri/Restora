import React, { createContext, useContext, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "./useAuth";
import { apiRequest } from "@/services/apiClient";
import { OrganizationAccessSummary } from "@/types/api";

interface TenantContextValue {
  organizations: OrganizationAccessSummary[];
  activeOrg: OrganizationAccessSummary | null;
  activeBranchId: string | null;
  switchOrganization: (orgId: string) => Promise<void>;
  switchBranch: (branchId: string | null) => Promise<void>;
}

const TenantContext = createContext<TenantContextValue | null>(null);

export const TenantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const organizations = user?.access?.organizations || [];

  const [activeOrgId, setActiveOrgId] = useState<string | null>(() => {
    try {
      return localStorage.getItem("restora_active_org");
    } catch {
      return null;
    }
  });
  const [activeBranchId, setActiveBranchId] = useState<string | null>(null);

  const activeOrg =
    organizations.find((o) => o.id === activeOrgId) || organizations[0] || null;

  useEffect(() => {
    if (activeOrg && activeOrg.id !== activeOrgId) {
      setActiveOrgId(activeOrg.id);
      setActiveBranchId(null);
    }
  }, [activeOrg, activeOrgId]);

  const switchOrganization = async (orgId: string) => {
    await apiRequest(`/organizations/${orgId}/context/`, { method: "POST" });
    setActiveOrgId(orgId);
    setActiveBranchId(null);
    try {
      localStorage.setItem("restora_active_org", orgId);
    } catch {
      // Ignore storage errors
    }
    // Invalidate all tenant-scoped caches to prevent cross-tenant data leakage
    queryClient.clear();
  };

  const switchBranch = async (branchId: string | null) => {
    if (!activeOrg) return;
    if (branchId) {
      await apiRequest(`/organizations/${activeOrg.id}/branches/${branchId}/context/`, {
        method: "POST",
      });
    }
    setActiveBranchId(branchId);
    queryClient.invalidateQueries({ queryKey: ["org-branches"] });
  };

  return (
    <TenantContext.Provider
      value={{ organizations, activeOrg, activeBranchId, switchOrganization, switchBranch }}
    >
      {children}
    </TenantContext.Provider>
  );
};

export function useTenant() {
  const ctx = useContext(TenantContext);
  if (!ctx) throw new Error("useTenant must be used within TenantProvider");
  return ctx;
}
