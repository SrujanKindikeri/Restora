import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, GlassCard, StatusBadge, TextInput, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { crmApi } from "@/services/crmApi";
import { CrmSubNav } from "./CrmShell";

export const MarketingCampaignsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [channel, setChannel] = useState("email");

  const query = useQuery({
    queryKey: ["crm-campaigns", orgId],
    queryFn: () => crmApi.listCampaigns(orgId),
    enabled: Boolean(orgId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      crmApi.createCampaign(orgId!, { name, content, channels: [channel], campaign_type: "promotional" }),
    onSuccess: () => {
      setName("");
      setContent("");
      qc.invalidateQueries({ queryKey: ["crm-campaigns"] });
      pushToast({ title: "Campaign created", tone: "success" });
    },
  });

  const dispatchMutation = useMutation({
    mutationFn: (id: string) => crmApi.dispatchCampaign(orgId!, id),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ["crm-campaigns"] });
      pushToast({
        title: `Dispatched: ${res.delivery_stats.sent} sent, ${res.delivery_stats.skipped_no_consent} skipped (no consent)`,
        tone: "success",
      });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Marketing Campaigns</h1>
      <CrmSubNav />
      <GlassCard className="p-5">
        <div className="grid gap-3 sm:grid-cols-4">
          <TextInput placeholder="Campaign name" value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} />
          <select value={channel} onChange={(e) => setChannel(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="email">Email</option>
            <option value="sms">SMS</option>
            <option value="in_app">In-App</option>
            <option value="push">Push</option>
          </select>
          <TextInput placeholder="Message content" value={content} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setContent(e.target.value)} />
          <Button disabled={!name || !content} onClick={() => createMutation.mutate()}>Create Campaign</Button>
        </div>
      </GlassCard>

      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((c: any) => (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/5 bg-white/60 p-3 dark:border-white/10 dark:bg-white/5">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-medium text-sm">{c.name}</span>
                <StatusBadge label={c.status} />
              </div>
              <p className="text-xs text-[var(--text-secondary)]">Segment: {c.segment_name} · Channels: {(c.channels || []).join(", ")}</p>
            </div>
            {c.status !== "completed" && (
              <Button size="sm" onClick={() => dispatchMutation.mutate(c.id)}>Approve & Dispatch</Button>
            )}
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const MarketingCouponsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [code, setCode] = useState("");
  const [value, setValue] = useState("10");
  const [perCustomerLimit, setPerCustomerLimit] = useState("1");

  const query = useQuery({
    queryKey: ["crm-coupons", orgId],
    queryFn: () => crmApi.listCoupons(orgId),
    enabled: Boolean(orgId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      crmApi.createCoupon(orgId!, {
        code,
        discount_type: "percentage",
        value,
        per_customer_limit: Number(perCustomerLimit || 1),
      }),
    onSuccess: () => {
      setCode("");
      qc.invalidateQueries({ queryKey: ["crm-coupons"] });
      pushToast({ title: "Coupon created", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Coupons</h1>
      <CrmSubNav />
      <GlassCard className="p-5">
        <div className="grid gap-3 sm:grid-cols-4">
          <TextInput placeholder="Code (e.g. SAVE10)" value={code} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value)} />
          <TextInput placeholder="Discount %" value={value} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setValue(e.target.value)} />
          <TextInput placeholder="Per-customer limit" value={perCustomerLimit} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPerCustomerLimit(e.target.value)} />
          <Button disabled={!code} onClick={() => createMutation.mutate()}>Create Coupon</Button>
        </div>
      </GlassCard>

      <GlassCard className="p-5">
        <div className="space-y-2">
          {(query.data || []).map((c: any) => (
            <div key={c.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
              <div>
                <span className="font-mono font-semibold">{c.code}</span>
                <span className="ml-2 text-xs text-[var(--text-secondary)]">
                  {c.discount_value}% · Used {c.used_count}{c.max_uses ? ` / ${c.max_uses}` : ""}
                </span>
              </div>
              <StatusBadge tone={c.is_active ? "success" : "warning"} label={c.is_active ? "Active" : "Inactive"} />
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
};

export const MarketingOffersPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [name, setName] = useState("");
  const [offerType, setOfferType] = useState("happy_hour");
  const [discountValue, setDiscountValue] = useState("15");

  const query = useQuery({
    queryKey: ["crm-offers", orgId],
    queryFn: () => crmApi.listOffers(orgId),
    enabled: Boolean(orgId),
  });

  const createMutation = useMutation({
    mutationFn: () => crmApi.createOffer(orgId!, { name, offer_type: offerType, discount_value: discountValue }),
    onSuccess: () => {
      setName("");
      qc.invalidateQueries({ queryKey: ["crm-offers"] });
      pushToast({ title: "Promotional offer created", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Promotional Offers</h1>
      <CrmSubNav />
      <GlassCard className="p-5">
        <div className="grid gap-3 sm:grid-cols-4">
          <TextInput placeholder="Offer name" value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} />
          <select value={offerType} onChange={(e) => setOfferType(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="happy_hour">Happy Hour</option>
            <option value="percentage">Percentage</option>
            <option value="fixed">Fixed Discount</option>
            <option value="bogo">Buy One Get One</option>
            <option value="birthday">Birthday Offer</option>
          </select>
          <TextInput placeholder="Value" value={discountValue} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDiscountValue(e.target.value)} />
          <Button disabled={!name} onClick={() => createMutation.mutate()}>Create Offer</Button>
        </div>
      </GlassCard>

      <GlassCard className="p-5 space-y-2">
        {(query.data || []).map((o: any) => (
          <div key={o.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-medium">{o.name}</span>
              <span className="ml-2 text-xs text-[var(--text-secondary)]">({o.offer_type.replace("_", " ")})</span>
            </div>
            <StatusBadge tone={o.is_active ? "success" : "warning"} label={o.is_active ? "Active" : "Inactive"} />
          </div>
        ))}
      </GlassCard>
    </div>
  );
};
