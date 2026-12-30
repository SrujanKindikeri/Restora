import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NavLink } from "react-router-dom";
import { Button, GlassCard, MetricCard, StatusBadge, TextInput, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { notificationsApi } from "@/services/notificationsApi";

const NOTIF_TABS = [
  { to: "/workspace/notifications", label: "Inbox", end: true },
  { to: "/workspace/notifications/preferences", label: "Preferences" },
  { to: "/workspace/notifications/templates", label: "Templates" },
  { to: "/workspace/notifications/history", label: "Delivery History" },
  { to: "/workspace/notifications/announcements", label: "Announcements" },
];

export const NotificationSubNav: React.FC = () => (
  <div className="mb-5 flex flex-wrap gap-1.5 rounded-2xl border border-black/5 bg-white/70 p-1.5 backdrop-blur-md dark:border-white/10 dark:bg-white/5">
    {NOTIF_TABS.map((t) => (
      <NavLink
        key={t.to}
        to={t.to}
        end={t.end}
        className={({ isActive }) =>
          `rounded-xl px-3 py-1.5 text-xs font-medium transition ${
            isActive
              ? "bg-[var(--accent-primary)] text-white shadow-sm"
              : "text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/10"
          }`
        }
      >
        {t.label}
      </NavLink>
    ))}
  </div>
);

export const NotificationsPreferencesPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const query = useQuery({ queryKey: ["notif-prefs", orgId], queryFn: () => notificationsApi.listPreferences(orgId), enabled: Boolean(orgId) });
  const saveMut = useMutation({
    mutationFn: (payload: Record<string, any>) => notificationsApi.savePreference(orgId!, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notif-prefs"] });
      pushToast({ title: "Notification preference saved", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Cannot update preference", tone: "error" }),
  });

  const categories = ["orders", "kitchen", "inventory", "payments", "staff", "subscription", "security"];

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Notification Preferences</h1>
      <NotificationSubNav />
      <GlassCard className="p-5 space-y-3">
        {categories.map((cat) => {
          const existing = (query.data || []).find((p: any) => p.category === cat);
          const inApp = existing ? existing.in_app_enabled : true;
          const email = existing ? existing.email_enabled : true;
          const sms = existing ? existing.sms_enabled : false;
          return (
            <div key={cat} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
              <div>
                <span className="uppercase font-semibold">{cat}</span>
                {cat === "security" && <span className="ml-2 text-xs text-[var(--text-secondary)]">(Mandatory)</span>}
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant={inApp ? "primary" : "outline"} onClick={() => saveMut.mutate({ category: cat, in_app_enabled: !inApp, email_enabled: email, sms_enabled: sms })}>
                  In-App: {inApp ? "ON" : "OFF"}
                </Button>
                <Button size="sm" variant={email ? "primary" : "outline"} onClick={() => saveMut.mutate({ category: cat, in_app_enabled: inApp, email_enabled: !email, sms_enabled: sms })}>
                  Email: {email ? "ON" : "OFF"}
                </Button>
                <Button size="sm" variant={sms ? "primary" : "outline"} onClick={() => saveMut.mutate({ category: cat, in_app_enabled: inApp, email_enabled: email, sms_enabled: !sms })}>
                  SMS: {sms ? "ON" : "OFF"}
                </Button>
              </div>
            </div>
          );
        })}
      </GlassCard>
    </div>
  );
};

export const NotificationsTemplatesPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [name, setName] = useState("");
  const [eventType, setEventType] = useState("pos.order_placed");
  const [channel, setChannel] = useState("email");
  const [subject, setSubject] = useState("Order {{ order_number }}");
  const [body, setBody] = useState("Order {{ order_number }} total ₹{{ total_amount }}.");

  const query = useQuery({ queryKey: ["notif-templates", orgId], queryFn: () => notificationsApi.listTemplates(orgId), enabled: Boolean(orgId) });
  const createMut = useMutation({
    mutationFn: () => notificationsApi.createTemplate(orgId!, { name, event_type: eventType, channel, subject_template: subject, body_template: body }),
    onSuccess: () => {
      setName("");
      qc.invalidateQueries({ queryKey: ["notif-templates"] });
      pushToast({ title: "Template saved", tone: "success" });
    },
  });
  const testMut = useMutation({
    mutationFn: (id: string) => notificationsApi.testSendTemplate(orgId!, id),
    onSuccess: () => pushToast({ title: "Test notification dispatched", tone: "success" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Notification Templates</h1>
      <NotificationSubNav />
      <GlassCard className="p-5 grid gap-3 sm:grid-cols-5">
        <TextInput placeholder="Template Name" value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} />
        <TextInput placeholder="Event Type" value={eventType} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEventType(e.target.value)} />
        <select value={channel} onChange={(e) => setChannel(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
          <option value="email">Email</option>
          <option value="in_app">In-App</option>
          <option value="sms">SMS</option>
        </select>
        <TextInput placeholder="Subject" value={subject} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSubject(e.target.value)} />
        <Button disabled={!name} onClick={() => createMut.mutate()}>Save Template</Button>
        <div className="sm:col-span-5">
          <TextInput placeholder="Body template" value={body} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setBody(e.target.value)} />
        </div>
      </GlassCard>

      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((t: any) => (
          <div key={t.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-medium">{t.name}</span>
              <span className="ml-2 text-xs text-[var(--text-secondary)]">{t.event_type} · {t.channel}</span>
            </div>
            <Button size="sm" variant="outline" onClick={() => testMut.mutate(t.id)}>Test Send</Button>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const NotificationsHistoryPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({ queryKey: ["notif-history", orgId, activeBranchId], queryFn: () => notificationsApi.listHistory(orgId, activeBranchId), enabled: Boolean(orgId) });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Notification Delivery History</h1>
      <NotificationSubNav />
      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((d: any) => (
          <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-medium">{d.subject || d.event_type}</span>
              <p className="text-xs text-[var(--text-secondary)]">{d.channel.toUpperCase()} · {d.error_message || "OK"}</p>
            </div>
            <StatusBadge tone={d.status === "delivered" || d.status === "sent_to_provider" ? "success" : d.status === "permanently_failed" ? "danger" : "warning"} label={d.status} />
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const NotificationsAnnouncementsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const query = useQuery({ queryKey: ["notif-anns", orgId], queryFn: () => notificationsApi.listAnnouncements(orgId), enabled: Boolean(orgId) });

  const createMut = useMutation({
    mutationFn: () => notificationsApi.createAnnouncement(orgId!, { title, message, scope: "organization" }),
    onSuccess: () => {
      setTitle("");
      setMessage("");
      qc.invalidateQueries({ queryKey: ["notif-anns"] });
      pushToast({ title: "Announcement created", tone: "success" });
    },
  });
  const pubMut = useMutation({
    mutationFn: (id: string) => notificationsApi.publishAnnouncement(orgId!, id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notif-anns"] });
      pushToast({ title: "Announcement published", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Announcements</h1>
      <NotificationSubNav />
      <GlassCard className="p-5 grid gap-3 sm:grid-cols-3">
        <TextInput placeholder="Title" value={title} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)} />
        <TextInput placeholder="Message" value={message} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setMessage(e.target.value)} />
        <Button disabled={!title || !message} onClick={() => createMut.mutate()}>Create Announcement</Button>
      </GlassCard>

      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((a: any) => (
          <div key={a.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-medium">{a.title}</span>
              <p className="text-xs text-[var(--text-secondary)]">{a.message}</p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge label={a.status} />
              {a.status === "draft" && <Button size="sm" onClick={() => pubMut.mutate(a.id)}>Publish</Button>}
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const PlatformNotificationProvidersPage: React.FC = () => {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const [channel, setChannel] = useState("sms");
  const [providerName, setProviderName] = useState("msg91");
  const [senderId, setSenderId] = useState("RSTRAA");

  const query = useQuery({ queryKey: ["plat-notif-providers"], queryFn: () => notificationsApi.listProviders() });
  const createMut = useMutation({
    mutationFn: () => notificationsApi.createProvider({ channel, provider_name: providerName, sender_id: senderId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["plat-notif-providers"] });
      pushToast({ title: "Provider configuration saved", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Notification Providers</h1>
      <GlassCard className="p-5 grid gap-3 sm:grid-cols-4">
        <select value={channel} onChange={(e) => setChannel(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
          <option value="sms">SMS</option>
          <option value="email">Email</option>
        </select>
        <TextInput placeholder="Provider (e.g. msg91, smtp)" value={providerName} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setProviderName(e.target.value)} />
        <TextInput placeholder="Sender ID" value={senderId} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSenderId(e.target.value)} />
        <Button onClick={() => createMut.mutate()}>Save Provider</Button>
      </GlassCard>
      <GlassCard className="p-5 space-y-2">
        {(query.data || []).map((p: any) => (
          <div key={p.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <span>{p.channel.toUpperCase()} · {p.provider_name} ({p.sender_id || "—"})</span>
            <StatusBadge tone={p.is_active ? "success" : "warning"} label={p.is_active ? "Active" : "Inactive"} />
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const PlatformNotificationAnalyticsPage: React.FC = () => {
  const query = useQuery({ queryKey: ["plat-notif-analytics"], queryFn: () => notificationsApi.getAnalytics() });
  const d = query.data;
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Notification Delivery Analytics</h1>
      {d && (
        <div className="grid gap-4 sm:grid-cols-3">
          <MetricCard label="Total Deliveries" value={String(d.total_deliveries)} />
          {(d.by_channel || []).map((c: any) => (
            <MetricCard key={c.channel} label={`${c.channel.toUpperCase()} Count`} value={String(c.count)} />
          ))}
        </div>
      )}
    </div>
  );
};
