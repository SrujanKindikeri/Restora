import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import {
  Button,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  StatusBadge,
  toneForStatus,
} from "@/components/ui/GlassPrimitives";
import { platformAdminApi } from "@/services/platformAdminApi";

export const SubscriptionsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("");

  const plansQuery = useQuery({
    queryKey: ["subscription-plans"],
    queryFn: platformAdminApi.listPlans,
  });

  const subsQuery = useQuery({
    queryKey: ["subscriptions", statusFilter],
    queryFn: () => platformAdminApi.listSubscriptions(statusFilter),
  });

  const billingQuery = useQuery({
    queryKey: ["billing-records"],
    queryFn: platformAdminApi.listBillingRecords,
  });

  const renewMutation = useMutation({
    mutationFn: platformAdminApi.renewSubscription,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["subscriptions"] });
      queryClient.invalidateQueries({ queryKey: ["platform-overview"] });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Subscriptions & Plans
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Manage SaaS tiers, trials, renewals, subscription limits, and billing history.
        </p>
      </div>

      {/* Plans */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {plansQuery.data?.results.map((plan) => (
          <GlassCard key={plan.id} className="p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-slate-900">{plan.name}</h3>
                <StatusBadge label={plan.is_active ? "active" : "inactive"} tone="success" />
              </div>
              <p className="mt-2 text-2xl font-semibold text-slate-900">
                ${plan.monthly_price}
                <span className="text-xs font-normal text-slate-500">/mo</span>
              </p>
              <p className="mt-2 text-xs text-slate-500">
                Up to {plan.max_restaurants} restaurants · {plan.max_branches} branches ·{" "}
                {plan.max_users} users
              </p>
            </div>
          </GlassCard>
        ))}
      </div>

      {/* Organization Subscriptions */}
      <GlassCard className="p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-semibold text-slate-900">Organization Subscriptions</h2>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="glass-input sm:w-44"
          >
            <option value="">All statuses</option>
            <option value="trial">Trial</option>
            <option value="active">Active</option>
            <option value="past_due">Past Due</option>
            <option value="expired">Expired</option>
          </select>
        </div>

        {subsQuery.isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : !subsQuery.data || subsQuery.data.results.length === 0 ? (
          <EmptyState
            title="No subscriptions found"
            description="Assign subscription plans to organizations as they onboard."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-900/[0.06] text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-3 pr-4">Organization</th>
                  <th className="py-3 pr-4">Plan</th>
                  <th className="py-3 pr-4">Cycle</th>
                  <th className="py-3 pr-4">Limits</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.05]">
                {subsQuery.data.results.map((sub) => (
                  <tr key={sub.id}>
                    <td className="py-3 pr-4 font-medium text-slate-900">
                      {sub.organization_name}
                    </td>
                    <td className="py-3 pr-4 text-slate-700">{sub.plan_name}</td>
                    <td className="py-3 pr-4 capitalize text-slate-600">{sub.billing_cycle}</td>
                    <td className="py-3 pr-4 text-xs text-slate-500">
                      {sub.max_branches} branches · {sub.max_users} users
                    </td>
                    <td className="py-3 pr-4">
                      <StatusBadge label={sub.status} tone={toneForStatus(sub.status)} />
                    </td>
                    <td className="py-3 text-right">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => renewMutation.mutate(sub.id)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Renew
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {/* Billing History */}
      <GlassCard className="p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-4">Billing History</h2>
        {!billingQuery.data || billingQuery.data.results.length === 0 ? (
          <p className="text-sm text-slate-500">No invoices recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-900/[0.06] text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-2.5 pr-4">Invoice</th>
                  <th className="py-2.5 pr-4">Organization</th>
                  <th className="py-2.5 pr-4">Amount</th>
                  <th className="py-2.5 pr-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.05]">
                {billingQuery.data.results.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2.5 pr-4 font-mono text-xs">{b.invoice_number}</td>
                    <td className="py-2.5 pr-4">{b.organization_name}</td>
                    <td className="py-2.5 pr-4 font-medium">
                      {b.currency} {b.amount}
                    </td>
                    <td className="py-2.5 pr-4">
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
