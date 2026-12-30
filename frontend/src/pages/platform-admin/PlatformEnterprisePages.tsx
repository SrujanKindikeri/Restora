import React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, GlassCard, MetricCard, StatusBadge, useToast } from "@/components/ui";
import { enterpriseApi } from "@/services/enterpriseApi";

export const PlatformEntitlementsPage: React.FC = () => {
  const query = useQuery({ queryKey: ["plat-entitlements"], queryFn: () => enterpriseApi.listEntitlements() });
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Feature Entitlements</h1>
      <GlassCard className="p-5 space-y-2">
        {(query.data || []).map((e: any) => (
          <div key={e.id} className="flex justify-between rounded-xl border border-black/5 bg-white/60 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
            <span>{e.organization_name} · <span className="font-mono">{e.feature_key}</span></span>
            <StatusBadge tone={e.is_enabled ? "success" : "warning"} label={e.is_enabled ? "Enabled" : "Disabled"} />
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const PlatformBackupsPage: React.FC = () => {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["plat-backups"], queryFn: () => enterpriseApi.listBackups() });
  const createMut = useMutation({
    mutationFn: () => enterpriseApi.createBackup("postgresql"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["plat-backups"] });
      pushToast({ title: "Backup snapshot recorded", tone: "success" });
    },
  });
  const verifyMut = useMutation({
    mutationFn: (id: string) => enterpriseApi.verifyBackup(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["plat-backups"] });
      pushToast({ title: "Backup checksum verified", tone: "success" });
    },
  });

  return (
    <div className="space-y-5">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Backups & Recovery</h1>
        <Button onClick={() => createMut.mutate()}>Create Backup Snapshot</Button>
      </div>
      <GlassCard className="p-5 space-y-2.5">
        {(query.data || []).map((b: any) => (
          <div key={b.id} className="flex items-center justify-between rounded-xl border border-black/5 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <div>
              <span className="font-mono">{b.file_reference}</span>
              <p className="text-xs text-[var(--text-secondary)]">RPO: {b.rpo_minutes}m · RTO: {b.rto_minutes}m · SHA256: {b.checksum_sha256.slice(0, 12)}...</p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge tone={b.status === "verified" ? "success" : "info"} label={b.status} />
              {b.status !== "verified" && <Button size="sm" variant="outline" onClick={() => verifyMut.mutate(b.id)}>Verify</Button>}
            </div>
          </div>
        ))}
      </GlassCard>
    </div>
  );
};

export const PlatformHealthPage: React.FC = () => {
  const query = useQuery({ queryKey: ["plat-health"], queryFn: () => enterpriseApi.getPlatformHealth() });
  const d = query.data;
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Platform Health & Monitoring</h1>
      {d && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard label="API Status" value={d.api_status} />
          <MetricCard label="PostgreSQL" value={d.postgresql} />
          <MetricCard label="MongoDB" value={d.mongodb?.status || "unknown"} />
          <MetricCard label="Backups Recorded" value={String(d.backups_total)} />
        </div>
      )}
    </div>
  );
};
