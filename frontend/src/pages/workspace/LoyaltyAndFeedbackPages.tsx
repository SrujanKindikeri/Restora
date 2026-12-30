import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, GlassCard, StatusBadge, TextInput, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { crmApi } from "@/services/crmApi";
import { CrmSubNav } from "./CrmShell";

export const LoyaltyPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [tierName, setTierName] = useState("");
  const [minSpend, setMinSpend] = useState("1000");
  const [multiplier, setMultiplier] = useState("1.50");
  const [rewardName, setRewardName] = useState("");
  const [pointsCost, setPointsCost] = useState("100");

  const query = useQuery({
    queryKey: ["crm-loyalty", orgId],
    queryFn: () => crmApi.getLoyalty(orgId),
    enabled: Boolean(orgId),
  });

  const tierMutation = useMutation({
    mutationFn: () => crmApi.createTier(orgId!, { name: tierName, min_spend: minSpend, earn_multiplier: multiplier }),
    onSuccess: () => {
      setTierName("");
      qc.invalidateQueries({ queryKey: ["crm-loyalty"] });
      pushToast({ title: "Loyalty tier created", tone: "success" });
    },
  });

  const rewardMutation = useMutation({
    mutationFn: () =>
      crmApi.createReward(orgId!, { name: rewardName, reward_type: "fixed_discount", points_cost: Number(pointsCost), discount_value: "100.00" }),
    onSuccess: () => {
      setRewardName("");
      qc.invalidateQueries({ queryKey: ["crm-loyalty"] });
      pushToast({ title: "Loyalty reward created", tone: "success" });
    },
  });

  const d = query.data;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Loyalty Program, Tiers & Rewards</h1>
      <CrmSubNav />
      {d && (
        <div className="grid gap-6 lg:grid-cols-2">
          <GlassCard className="p-5 space-y-4">
            <h2 className="text-base font-semibold">Program: {d.program.name}</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Earn {d.program.points_per_unit} pt per ₹{d.program.currency_unit_amount} · Taxes excluded: {String(d.program.exclude_taxes)}
            </p>
            <div className="grid gap-2 sm:grid-cols-4">
              <TextInput placeholder="Tier name" value={tierName} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTierName(e.target.value)} />
              <TextInput placeholder="Min Spend" value={minSpend} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setMinSpend(e.target.value)} />
              <TextInput placeholder="Multiplier" value={multiplier} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setMultiplier(e.target.value)} />
              <Button disabled={!tierName} onClick={() => tierMutation.mutate()}>Add Tier</Button>
            </div>
            <div className="space-y-2">
              {d.tiers.map((t: any) => (
                <div key={t.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
                  <span className="font-medium">{t.name}</span>
                  <span className="text-xs text-[var(--text-secondary)]">Min ₹{t.min_spend} · {t.earn_multiplier}x</span>
                </div>
              ))}
            </div>
          </GlassCard>

          <GlassCard className="p-5 space-y-4">
            <h2 className="text-base font-semibold">Rewards Catalog</h2>
            <div className="grid gap-2 sm:grid-cols-3">
              <TextInput placeholder="Reward name" value={rewardName} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRewardName(e.target.value)} />
              <TextInput placeholder="Points cost" value={pointsCost} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPointsCost(e.target.value)} />
              <Button disabled={!rewardName} onClick={() => rewardMutation.mutate()}>Add Reward</Button>
            </div>
            <div className="space-y-2">
              {d.rewards.map((r: any) => (
                <div key={r.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
                  <span className="font-medium">{r.name}</span>
                  <StatusBadge label={`${r.points_cost} pts`} />
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      )}
    </div>
  );
};

export const CustomerFeedbackPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [rating, setRating] = useState("5");
  const [comment, setComment] = useState("");
  const [replyMap, setReplyMap] = useState<Record<string, string>>({});

  const query = useQuery({
    queryKey: ["crm-feedback", orgId, activeBranchId],
    queryFn: () => crmApi.listFeedback(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });

  const createMutation = useMutation({
    mutationFn: () => crmApi.createFeedback(orgId!, { overall_rating: Number(rating), comment, branch: activeBranchId || undefined }),
    onSuccess: () => {
      setComment("");
      qc.invalidateQueries({ queryKey: ["crm-feedback"] });
      pushToast({ title: "Feedback recorded", tone: "success" });
    },
  });

  const respondMutation = useMutation({
    mutationFn: ({ id, staff_response }: { id: string; staff_response: string }) =>
      crmApi.respondFeedback(orgId!, id, { staff_response }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crm-feedback"] });
      pushToast({ title: "Response saved", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Customer Feedback</h1>
      <CrmSubNav />
      <GlassCard className="p-5">
        <div className="grid gap-3 sm:grid-cols-4">
          <select value={rating} onChange={(e) => setRating(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} Stars</option>)}
          </select>
          <div className="sm:col-span-2">
            <TextInput placeholder="Customer comment..." value={comment} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setComment(e.target.value)} />
          </div>
          <Button onClick={() => createMutation.mutate()}>Log Feedback</Button>
        </div>
      </GlassCard>

      <GlassCard className="p-5 space-y-3">
        {(query.data || []).map((fb: any) => (
          <div key={fb.id} className="rounded-xl border border-black/5 bg-white/60 p-3 dark:border-white/10 dark:bg-white/5 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <StatusBadge tone={fb.overall_rating >= 4 ? "success" : "warning"} label={`${fb.overall_rating}/5`} />
                <span className="font-medium text-sm">{fb.customer_name}</span>
                <span className="text-xs text-[var(--text-secondary)]">{fb.branch_name}</span>
              </div>
              <StatusBadge label={fb.status} />
            </div>
            <p className="text-sm text-[var(--text-secondary)]">{fb.comment || "No comment"}</p>
            <div className="flex gap-2">
              <TextInput
                placeholder="Write staff response..."
                value={replyMap[fb.id] ?? fb.staff_response ?? ""}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setReplyMap({ ...replyMap, [fb.id]: e.target.value })}
              />
              <Button size="sm" variant="outline" onClick={() => respondMutation.mutate({ id: fb.id, staff_response: replyMap[fb.id] || "" })}>
                Respond
              </Button>
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const CustomerComplaintsPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [category, setCategory] = useState("food_quality");
  const [priority, setPriority] = useState("medium");
  const [description, setDescription] = useState("");

  const query = useQuery({
    queryKey: ["crm-complaints", orgId, activeBranchId],
    queryFn: () => crmApi.listComplaints(orgId, activeBranchId),
    enabled: Boolean(orgId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      crmApi.createComplaint(orgId!, { category, priority, description, branch: activeBranchId || undefined }),
    onSuccess: () => {
      setDescription("");
      qc.invalidateQueries({ queryKey: ["crm-complaints"] });
      pushToast({ title: "Complaint logged", tone: "success" });
    },
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) =>
      crmApi.actionComplaint(orgId!, id, action, { resolution_details: "Resolved by manager" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crm-complaints"] });
      pushToast({ title: "Complaint updated", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Complaints & Service Recovery</h1>
      <CrmSubNav />
      <GlassCard className="p-5">
        <div className="grid gap-3 sm:grid-cols-5">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="food_quality">Food Quality</option>
            <option value="incorrect_order">Incorrect Order</option>
            <option value="delayed_service">Delayed Service</option>
            <option value="billing">Billing Issue</option>
            <option value="other">Other</option>
          </select>
          <select value={priority} onChange={(e) => setPriority(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
          <div className="sm:col-span-2">
            <TextInput placeholder="Describe issue..." value={description} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDescription(e.target.value)} />
          </div>
          <Button disabled={!description} onClick={() => createMutation.mutate()}>Log Complaint</Button>
        </div>
      </GlassCard>

      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((c: any) => (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/5 bg-white/60 p-3 dark:border-white/10 dark:bg-white/5">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-semibold">{c.complaint_number}</span>
                <StatusBadge tone={c.priority === "urgent" || c.priority === "high" ? "danger" : "warning"} label={c.priority} />
                <StatusBadge label={c.status} />
              </div>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">{c.description}</p>
            </div>
            <div className="flex gap-2">
              {c.status !== "resolved" && (
                <Button size="sm" onClick={() => actionMutation.mutate({ id: c.id, action: "resolve" })}>Resolve</Button>
              )}
              {c.status === "resolved" && (
                <Button size="sm" variant="outline" onClick={() => actionMutation.mutate({ id: c.id, action: "reopen" })}>Reopen</Button>
              )}
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};
