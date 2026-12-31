import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, GlassCard, StatusBadge, TextInput, useToast } from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { enterpriseApi } from "@/services/enterpriseApi";

export const WorkspaceRolesPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;
  const [name, setName] = useState("");
  const [perms, setPerms] = useState("branch.orders.view,inventory.view");

  const query = useQuery({ queryKey: ["ent-roles", orgId], queryFn: () => enterpriseApi.listRoles(orgId), enabled: Boolean(orgId) });
  const mut = useMutation({
    mutationFn: () => enterpriseApi.createRole(orgId!, { name, scope: "organization", permissions: perms.split(",").map((s) => s.trim()).filter(Boolean) }),
    onSuccess: () => {
      setName("");
      qc.invalidateQueries({ queryKey: ["ent-roles"] });
      pushToast({ title: "Custom role created", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Failed to create role", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Custom Roles & Permissions</h1>
      <GlassCard className="p-5 grid gap-3 sm:grid-cols-3">
        <TextInput placeholder="Role Name" value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} />
        <TextInput placeholder="Permissions (comma-separated)" value={perms} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPerms(e.target.value)} />
        <Button disabled={!name} onClick={() => mut.mutate()}>Create Custom Role</Button>
      </GlassCard>
      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((r: any) => (
          <div key={r.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <span>{r.name} ({r.scope})</span>
            <StatusBadge label={`${(r.permissions || []).length} permissions`} />
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const WorkspaceWorkflowsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState("inventory.low_stock");

  const query = useQuery({ queryKey: ["ent-wf", orgId], queryFn: () => enterpriseApi.listWorkflows(orgId), enabled: Boolean(orgId) });
  const mut = useMutation({
    mutationFn: () => enterpriseApi.createWorkflow(orgId!, { name, trigger_event: trigger, actions: [{ type: "send_notification", subject: name }] }),
    onSuccess: () => {
      setName("");
      qc.invalidateQueries({ queryKey: ["ent-wf"] });
      pushToast({ title: "Workflow saved", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Workflow Automation</h1>
      <GlassCard className="p-5 grid gap-3 sm:grid-cols-3">
        <TextInput placeholder="Workflow Name" value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} />
        <select value={trigger} onChange={(e) => setTrigger(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
          <option value="inventory.low_stock">Low Inventory</option>
          <option value="pos.order_placed">New Order</option>
          <option value="finance.expense_submitted">Expense Submitted</option>
          <option value="workforce.leave_submitted">Leave Submitted</option>
        </select>
        <Button disabled={!name} onClick={() => mut.mutate()}>Create Workflow</Button>
      </GlassCard>
      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((w: any) => (
          <div key={w.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <span>{w.name} · Trigger: {w.trigger_event}</span>
            <StatusBadge tone={w.is_active ? "success" : "warning"} label={w.is_active ? "Active" : "Paused"} />
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const WorkspaceScheduledReportsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;
  const [name, setName] = useState("");
  const [reportType, setReportType] = useState("sales");

  const savedQ = useQuery({ queryKey: ["ent-saved-rep", orgId], queryFn: () => enterpriseApi.listSavedReports(orgId), enabled: Boolean(orgId) });
  const schedQ = useQuery({ queryKey: ["ent-sched-rep", orgId], queryFn: () => enterpriseApi.listScheduledReports(orgId), enabled: Boolean(orgId) });

  const mut = useMutation({
    mutationFn: () => enterpriseApi.createSavedReport(orgId!, { name, report_type: reportType }),
    onSuccess: () => {
      setName("");
      qc.invalidateQueries({ queryKey: ["ent-saved-rep"] });
      pushToast({ title: "Saved report created", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Saved & Scheduled Reports</h1>
      <GlassCard className="p-5 grid gap-3 sm:grid-cols-3">
        <TextInput placeholder="Report Name" value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} />
        <select value={reportType} onChange={(e) => setReportType(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
          <option value="sales">Sales</option>
          <option value="pnl">Profit & Loss</option>
          <option value="tax">Tax</option>
          <option value="inventory">Inventory</option>
        </select>
        <Button disabled={!name} onClick={() => mut.mutate()}>Save Report</Button>
      </GlassCard>
      <GlassCard className="p-5 space-y-2">
        <h2 className="text-sm font-semibold">Saved Reports ({(savedQ.data || []).length}) · Scheduled ({(schedQ.data || []).length})</h2>
        {(savedQ.data || []).map((r: any) => (
          <div key={r.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <span>{r.name}</span>
            <StatusBadge label={r.report_type} />
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const WorkspaceIntegrationsAndKeysPage: React.FC<{ mode: "integrations" | "api-keys" | "webhooks" }> = ({ mode }) => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;

  const [name, setName] = useState("");
  const [urlOrSecret, setUrlOrSecret] = useState("");
  const [newRawKey, setNewRawKey] = useState("");

  const intQ = useQuery({ queryKey: ["ent-ints", orgId], queryFn: () => enterpriseApi.listIntegrations(orgId), enabled: Boolean(orgId && mode === "integrations") });
  const keyQ = useQuery({ queryKey: ["ent-keys", orgId], queryFn: () => enterpriseApi.listApiKeys(orgId), enabled: Boolean(orgId && mode === "api-keys") });
  const whQ = useQuery({ queryKey: ["ent-wh", orgId], queryFn: () => enterpriseApi.listWebhooks(orgId), enabled: Boolean(orgId && mode === "webhooks") });

  const createMut = useMutation({
    mutationFn: () => {
      if (mode === "integrations") return enterpriseApi.createIntegration(orgId!, { name, secret: urlOrSecret });
      if (mode === "api-keys") return enterpriseApi.createApiKey(orgId!, { name, scopes: ["read"] });
      return enterpriseApi.createWebhook(orgId!, { url: urlOrSecret, description: name, events: ["order.created"] });
    },
    onSuccess: (res: any) => {
      setName("");
      setUrlOrSecret("");
      if (res?.raw_key) setNewRawKey(res.raw_key);
      qc.invalidateQueries({ queryKey: ["ent-ints"] });
      qc.invalidateQueries({ queryKey: ["ent-keys"] });
      qc.invalidateQueries({ queryKey: ["ent-wh"] });
      pushToast({ title: "Saved successfully", tone: "success" });
    },
    onError: (e: any) => pushToast({ title: e.message || "Validation failed", tone: "error" }),
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">
        {mode === "integrations" ? "API Integrations" : mode === "api-keys" ? "API Keys" : "Webhooks"}
      </h1>
      {newRawKey && (
        <Alert tone="warning" title="Copy your API key now (shown once)">
          <span className="font-mono text-xs">{newRawKey}</span>
        </Alert>
      )}
      <GlassCard className="p-5 grid gap-3 sm:grid-cols-3">
        <TextInput placeholder={mode === "webhooks" ? "Description" : "Name"} value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} />
        {mode !== "api-keys" && (
          <TextInput
            placeholder={mode === "webhooks" ? "https://..." : "Encrypted Secret"}
            value={urlOrSecret}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setUrlOrSecret(e.target.value)}
          />
        )}
        <Button onClick={() => createMut.mutate()}>Create</Button>
      </GlassCard>

      <GlassCard className="p-5 space-y-2.5">
        {mode === "integrations" && (intQ.data || []).map((i: any) => (
          <div key={i.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <span>{i.name} ({i.category})</span>
            <StatusBadge tone={i.is_active ? "success" : "warning"} label={i.has_secret ? "Secret Encrypted" : "No Secret"} />
          </div>
        ))}
        {mode === "api-keys" && (keyQ.data || []).map((k: any) => (
          <div key={k.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <span>{k.name} (<span className="font-mono">{k.key_prefix}...</span>)</span>
            <StatusBadge tone={k.is_active ? "success" : "warning"} label={k.is_active ? "Active" : "Revoked"} />
          </div>
        ))}
        {mode === "webhooks" && (whQ.data || []).map((w: any) => (
          <div key={w.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <span className="font-mono text-xs">{w.url}</span>
            <StatusBadge tone={w.is_active ? "success" : "warning"} label={w.is_active ? "Active" : "Inactive"} />
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const WorkspaceImportExportPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const orgId = activeOrg?.id;
  const [entityType, setEntityType] = useState("customers");
  const [csvText, setCsvText] = useState("full_name,phone,email\nSample Guest,+919800000099,guest@example.com");

  const query = useQuery({ queryKey: ["ent-imp", orgId], queryFn: () => enterpriseApi.listImportExport(orgId), enabled: Boolean(orgId) });
  const mut = useMutation({
    mutationFn: () => enterpriseApi.runImport(orgId!, { entity_type: entityType, csv_text: csvText, file_name: `${entityType}.csv` }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ["ent-imp"] });
      pushToast({ title: `Import ${res.status}: ${res.imported_rows}/${res.total_rows} rows`, tone: res.failed_rows ? "warning" : "success" });
    },
  });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Data Import & Export</h1>
      <GlassCard className="p-5 space-y-3">
        <div className="flex gap-3">
          <select value={entityType} onChange={(e) => setEntityType(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white/80 px-2.5 text-sm dark:border-white/15 dark:bg-slate-900">
            <option value="customers">Customers CSV</option>
            <option value="ingredients">Ingredients CSV</option>
          </select>
          <Button onClick={() => mut.mutate()}>Validate & Import CSV</Button>
        </div>
        <textarea
          rows={4}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          className="w-full rounded-xl border border-black/10 bg-white/80 p-3 font-mono text-xs dark:border-white/15 dark:bg-slate-900"
        />
      </GlassCard>
      <GlassCard className="p-5 space-y-2">
        {(query.data?.imports || []).map((j: any) => (
          <div key={j.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <span>{j.file_name} ({j.entity_type}) · {j.imported_rows}/{j.total_rows}</span>
            <StatusBadge tone={j.status === "completed" ? "success" : "warning"} label={j.status} />
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const WorkspaceSystemConfigPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const orgId = activeOrg?.id;
  const query = useQuery({ queryKey: ["ent-syscfg", orgId], queryFn: () => enterpriseApi.listSystemConfig(orgId), enabled: Boolean(orgId) });
  const items = Array.isArray(query.data) ? query.data : [];

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">System Configuration</h1>
      <GlassCard className="p-5 space-y-2">
        {query.isLoading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading configuration...</p>
        ) : query.isError ? (
          <p className="text-sm text-[var(--error)]">Unable to load system configuration.</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">No custom system configuration entries yet. Organization defaults are active.</p>
        ) : (
          items.map((c: any) => (
            <div key={c.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
              <span className="font-mono">{c.key}</span>
              <StatusBadge label={`v${c.version} (${c.scope})`} />
            </div>
          ))
        )}
      </GlassCard>
    </div>
  );
};
