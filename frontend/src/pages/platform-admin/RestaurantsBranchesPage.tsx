import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import {
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  StatusBadge,
  toneForStatus,
} from "@/components/ui/GlassPrimitives";
import { platformAdminApi } from "@/services/platformAdminApi";

export const RestaurantsPage: React.FC = () => {
  const [search, setSearch] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["restaurants", search],
    queryFn: () => platformAdminApi.listRestaurants(search),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Restaurants</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          All restaurant brands registered across tenant organizations.
        </p>
      </div>

      <GlassCard className="p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search restaurants by name or cuisine..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="glass-input pl-10"
          />
        </div>
      </GlassCard>

      <GlassCard className="overflow-hidden">
        {isLoading ? (
          <div className="p-6">
            <LoadingSkeleton rows={4} />
          </div>
        ) : !data || data.results.length === 0 ? (
          <EmptyState
            title="No restaurants registered"
            description="Restaurants will appear here once organizations add their brands."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-900/[0.06] bg-slate-50/70 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Restaurant</th>
                  <th className="px-5 py-3.5">Organization</th>
                  <th className="px-5 py-3.5">Cuisine</th>
                  <th className="px-5 py-3.5">Branches</th>
                  <th className="px-5 py-3.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.05]">
                {data.results.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3.5 font-medium text-slate-900">{r.name}</td>
                    <td className="px-5 py-3.5 text-slate-600">{r.organization_name}</td>
                    <td className="px-5 py-3.5 text-slate-600">{r.cuisine_type || "—"}</td>
                    <td className="px-5 py-3.5 text-slate-700">{r.branches_count}</td>
                    <td className="px-5 py-3.5">
                      <StatusBadge label={r.status} tone={toneForStatus(r.status)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
};

export const BranchesPage: React.FC = () => {
  const [search, setSearch] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["branches", search],
    queryFn: () => platformAdminApi.listBranches(search),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Branches</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Physical restaurant locations provisioned across the platform.
        </p>
      </div>

      <GlassCard className="p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search branches by name, code, or city..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="glass-input pl-10"
          />
        </div>
      </GlassCard>

      <GlassCard className="overflow-hidden">
        {isLoading ? (
          <div className="p-6">
            <LoadingSkeleton rows={4} />
          </div>
        ) : !data || data.results.length === 0 ? (
          <EmptyState
            title="No branches provisioned"
            description="Branches will appear here once organizations configure their locations."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-900/[0.06] bg-slate-50/70 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Branch</th>
                  <th className="px-5 py-3.5">Code</th>
                  <th className="px-5 py-3.5">Restaurant</th>
                  <th className="px-5 py-3.5">Organization</th>
                  <th className="px-5 py-3.5">City</th>
                  <th className="px-5 py-3.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.05]">
                {data.results.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3.5 font-medium text-slate-900">{b.name}</td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600">{b.code}</td>
                    <td className="px-5 py-3.5 text-slate-700">{b.restaurant_name}</td>
                    <td className="px-5 py-3.5 text-slate-600">{b.organization_name}</td>
                    <td className="px-5 py-3.5 text-slate-600">{b.city || "—"}</td>
                    <td className="px-5 py-3.5">
                      <StatusBadge label={b.status} tone={toneForStatus(b.status)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
};
