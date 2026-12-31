import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { Award, HeartHandshake, MessageSquareWarning, Users } from "lucide-react";
import { Button, EmptyState, GlassCard, LoadingSkeleton, MetricCard, StatusBadge, TextInput, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { crmApi } from "@/services/crmApi";
import { CrmSubNav } from "./CrmShell";

export const CustomersListPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [search, setSearch] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");

  const query = useQuery({
    queryKey: ["crm-customers", orgId, search],
    queryFn: () => crmApi.listCustomers(orgId, search || undefined),
    enabled: Boolean(orgId),
  });

  const createMutation = useMutation({
    mutationFn: () => crmApi.createCustomer(orgId!, { full_name: fullName, phone, email }),
    onSuccess: () => {
      setFullName("");
      setPhone("");
      setEmail("");
      qc.invalidateQueries({ queryKey: ["crm-customers"] });
      pushToast({ title: "Customer profile saved", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Failed to save customer", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Customers & CRM</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Unified customer directory, 360-degree history, loyalty, and marketing consent.
          </p>
        </div>
        <TextInput
          placeholder="Search name, phone, email..."
          value={search}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)}
        />
      </div>

      <CrmSubNav />

      <GlassCard className="p-5">
        <h2 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">Register Customer</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <TextInput placeholder="Full name" value={fullName} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFullName(e.target.value)} />
          <TextInput placeholder="Phone (+91...)" value={phone} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPhone(e.target.value)} />
          <TextInput placeholder="Email" value={email} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)} />
          <Button disabled={!fullName || createMutation.isPending} onClick={() => createMutation.mutate()}>
            Save Customer
          </Button>
        </div>
      </GlassCard>

      <GlassCard className="p-5">
        {query.isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : query.isError ? (
          <EmptyState
            title="Unable to load customers"
            description={query.error instanceof Error ? query.error.message : "Failed to load customers."}
            action={<Button size="sm" onClick={() => void query.refetch()}>Retry</Button>}
          />
        ) : !Array.isArray(query.data) || query.data.length === 0 ? (
          <EmptyState title="No customers yet" description="Register a customer or collect customer details on POS orders." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-black/10 text-xs uppercase text-[var(--text-secondary)] dark:border-white/10">
                <tr>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Phone</th>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Tier / Points</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">360 View</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5 dark:divide-white/5">
                {(query.data || []).map((c: any) => (
                  <tr key={c.id}>
                    <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">{c.full_name}</td>
                    <td className="py-2 pr-3 font-mono text-xs">{c.phone || "—"}</td>
                    <td className="py-2 pr-3 text-xs text-[var(--text-secondary)]">{c.email || "—"}</td>
                    <td className="py-2 pr-3">
                      <StatusBadge label={`${c.tier_name || "Base"} · ${c.points_balance} pts`} />
                    </td>
                    <td className="py-2 pr-3">
                      <StatusBadge tone={c.status === "active" ? "success" : "warning"} label={c.status} />
                    </td>
                    <td className="py-2 text-right">
                      <Link className="text-xs font-medium text-[var(--accent-primary)] hover:underline" to={`/workspace/customers/${c.id}`}>
                        Open 360 →
                      </Link>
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

export const CustomerDetail360Page: React.FC = () => {
  const { customerId } = useParams<{ customerId: string }>();
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const query = useQuery({
    queryKey: ["crm-customer-360", orgId, customerId],
    queryFn: () => crmApi.getCustomer360(orgId!, customerId!),
    enabled: Boolean(orgId && customerId),
  });

  const consentMutation = useMutation({
    mutationFn: ({ channel, is_granted }: { channel: string; is_granted: boolean }) =>
      crmApi.updateConsent(orgId!, customerId!, { channel, purpose: "marketing", is_granted }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crm-customer-360", orgId, customerId] });
      pushToast({ title: "Marketing consent updated", tone: "success" });
    },
  });

  const anonymizeMutation = useMutation({
    mutationFn: () => crmApi.anonymizeCustomer(orgId!, customerId!),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crm-customer-360", orgId, customerId] });
      pushToast({ title: "Customer anonymized", tone: "success" });
    },
  });

  const d = query.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--text-primary)]">{d?.full_name || "Customer 360"}</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {d?.phone || "No phone"} · {d?.email || "No email"}
          </p>
        </div>
        {d && d.status !== "anonymized" && (
          <Button variant="destructive" size="sm" onClick={() => anonymizeMutation.mutate()}>
            Anonymize Profile
          </Button>
        )}
      </div>

      <CrmSubNav />

      {query.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : d ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard label="Net Spend (CLV)" value={`₹${d.analytics.net_spend}`} />
            <MetricCard label="Completed Orders" value={String(d.analytics.completed_orders)} />
            <MetricCard label="Avg Order Value" value={`₹${d.analytics.average_order_value}`} />
            <MetricCard label="Loyalty Balance" value={`${d.loyalty.points_balance} pts`} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <GlassCard className="p-5">
              <h2 className="mb-3 text-base font-semibold">Marketing Consent</h2>
              <div className="space-y-2">
                {["email", "sms", "whatsapp", "push", "in_app"].map((ch) => {
                  const current = (d.consents || []).find((c: any) => c.channel === ch && c.purpose === "marketing");
                  const granted = Boolean(current?.is_granted);
                  return (
                    <div key={ch} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
                      <span className="uppercase font-medium">{ch}</span>
                      <div className="flex items-center gap-2">
                        <StatusBadge tone={granted ? "success" : "warning"} label={granted ? "Opted In" : "Opted Out"} />
                        <Button size="sm" variant="outline" onClick={() => consentMutation.mutate({ channel: ch, is_granted: !granted })}>
                          {granted ? "Withdraw" : "Grant"}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </GlassCard>

            <GlassCard className="p-5">
              <h2 className="mb-3 text-base font-semibold">Recent Orders</h2>
              {(d.orders ?? []).length === 0 ? (
                <EmptyState title="No orders yet" description="Orders linked to this customer will appear here." />
              ) : (
                <div className="space-y-2">
                  {(d.orders ?? []).slice(0, 8).map((o: any) => (
                    <div key={o.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
                      <div>
                        <span className="font-mono font-medium">{o.order_number}</span>
                        <span className="ml-2 text-xs text-[var(--text-secondary)]">{o.branch_name}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge label={o.status} />
                        <span className="font-mono font-semibold">₹{o.total_amount}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>
          </div>
        </>
      ) : null}
    </div>
  );
};

export const CustomerSegmentsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [name, setName] = useState("");
  const [logicOp, setLogicOp] = useState("AND");
  const [field, setField] = useState("completed_orders");
  const [op, setOp] = useState("gte");
  const [value, setValue] = useState("2");

  const query = useQuery({
    queryKey: ["crm-segments", orgId],
    queryFn: () => crmApi.listSegments(orgId),
    enabled: Boolean(orgId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      crmApi.createSegment(orgId!, {
        name,
        logic_operator: logicOp,
        is_dynamic: true,
        rules: [{ field, op, value }],
      }),
    onSuccess: () => {
      setName("");
      qc.invalidateQueries({ queryKey: ["crm-segments"] });
      pushToast({ title: "Segment created & evaluated", tone: "success" });
    },
  });

  const refreshMutation = useMutation({
    mutationFn: (id: string) => crmApi.refreshSegment(orgId!, id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crm-segments"] });
      pushToast({ title: "Segment refreshed", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Customer Segments</h1>
      <CrmSubNav />
      <GlassCard className="p-5">
        <div className="grid gap-3 sm:grid-cols-6">
          <TextInput placeholder="Segment name" value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} />
          <select value={logicOp} onChange={(e) => setLogicOp(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="AND">AND</option>
            <option value="OR">OR</option>
          </select>
          <select value={field} onChange={(e) => setField(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="completed_orders">Completed Orders</option>
            <option value="net_spend">Net Spend</option>
            <option value="loyalty_points">Loyalty Points</option>
            <option value="last_visit_days">Days Since Last Visit</option>
            <option value="tag">Customer Tag</option>
          </select>
          <select value={op} onChange={(e) => setOp(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="gte">&gt;=</option>
            <option value="gt">&gt;</option>
            <option value="lte">&lt;=</option>
            <option value="eq">=</option>
          </select>
          <TextInput placeholder="Value" value={value} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setValue(e.target.value)} />
          <Button disabled={!name} onClick={() => createMutation.mutate()}>Create Segment</Button>
        </div>
      </GlassCard>

      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((s: any) => (
          <div key={s.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 p-3 dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-medium">{s.name}</span>
              <span className="ml-2 text-xs text-[var(--text-secondary)]">({s.logic_operator})</span>
              <p className="text-xs text-[var(--text-secondary)]">{s.member_count} members</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => refreshMutation.mutate(s.id)}>Refresh</Button>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const CustomerAnalyticsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({
    queryKey: ["crm-analytics", orgId],
    queryFn: () => crmApi.getAnalytics(orgId),
    enabled: Boolean(orgId),
  });
  const d = query.data;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">CRM & Retention Analytics</h1>
      <CrmSubNav />
      {query.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : d ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard label="Total Active Customers" value={String(d.total_customers)} icon={<Users className="h-4 w-4" />} />
          <MetricCard label="Repeat Purchase Rate" value={`${d.repeat_purchase_rate}%`} icon={<HeartHandshake className="h-4 w-4" />} />
          <MetricCard label="Outstanding Loyalty Pts" value={String(d.loyalty_points_outstanding)} icon={<Award className="h-4 w-4" />} />
          <MetricCard label="Open Complaints" value={String(d.open_complaints)} icon={<MessageSquareWarning className="h-4 w-4 text-amber-500" />} />
          <MetricCard label="Avg Feedback Rating" value={`${d.average_feedback_rating} / 5`} />
          <MetricCard label="Coupon Redemptions" value={String(d.coupon_redemptions)} />
          <MetricCard label="Campaigns Sent" value={String(d.campaign_deliveries_sent)} />
          <MetricCard label="Points Issued / Redeemed" value={`${d.loyalty_points_issued} / ${d.loyalty_points_redeemed}`} />
        </div>
      ) : null}
    </div>
  );
};
