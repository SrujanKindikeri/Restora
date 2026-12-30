import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck, ShieldOff } from "lucide-react";
import {
  Alert,
  Button,
  CardTitle,
  GlassCard,
  LoadingSkeleton,
  Modal,
  PageHeading,
  PasswordInput,
  StatusBadge,
  SupportingText,
  TextInput,
  useToast,
} from "@/components/ui";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/services/apiClient";

interface SessionItem {
  id: string;
  ip_address: string | null;
  device_name: string;
  last_activity_at: string;
  is_current: boolean;
}

export const AccountSecurityPage: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [mfaSetup, setMfaSetup] = useState<{
    qr_svg: string;
    manual_secret: string;
  } | null>(null);
  const [verifyCode, setVerifyCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [disableOpen, setDisableOpen] = useState(false);
  const [disablePassword, setDisablePassword] = useState("");

  const sessionsQuery = useQuery({
    queryKey: ["my-sessions"],
    queryFn: () => apiRequest<SessionItem[]>("/auth/sessions/"),
  });

  const revokeOneMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/auth/sessions/${id}/`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-sessions"] });
      pushToast({ tone: "success", title: "Session revoked" });
    },
  });

  const revokeAllMutation = useMutation({
    mutationFn: () => apiRequest("/auth/sessions/revoke-all/", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-sessions"] });
      pushToast({ tone: "success", title: "All other sessions revoked" });
    },
  });

  const handleStartMfa = async () => {
    const res = await apiRequest<{ qr_svg: string; manual_secret: string }>("/auth/mfa/setup/", {
      method: "POST",
    });
    setMfaSetup(res);
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiRequest<{ enabled: boolean; backup_codes: string[] }>(
      "/auth/mfa/verify-setup/",
      { method: "POST", body: JSON.stringify({ code: verifyCode.trim() }) }
    );
    setBackupCodes(res.backup_codes);
    setMfaSetup(null);
    setVerifyCode("");
    await refreshUser();
    pushToast({ tone: "success", title: "Two-factor authentication enabled" });
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest("/auth/mfa/disable/", {
      method: "POST",
      body: JSON.stringify({ password: disablePassword }),
    });
    setDisableOpen(false);
    setDisablePassword("");
    await refreshUser();
    pushToast({ tone: "info", title: "Two-factor authentication disabled" });
  };

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>Account Security</PageHeading>
        <SupportingText>
          Manage multi-factor authentication, active sessions, and recovery codes.
        </SupportingText>
      </div>

      {/* MFA Section */}
      <GlassCard className="p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 text-[var(--accent-primary)]" />
            <div>
              <CardTitle>Authenticator App (TOTP MFA)</CardTitle>
              <SupportingText>
                Add an extra layer of protection to your Restora account.
              </SupportingText>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <StatusBadge
              label={user?.mfa_enabled ? "enabled" : "disabled"}
              tone={user?.mfa_enabled ? "success" : "warning"}
            />
            {user?.mfa_enabled ? (
              <Button variant="destructive" size="sm" onClick={() => setDisableOpen(true)}>
                Disable MFA
              </Button>
            ) : (
              <Button size="sm" onClick={handleStartMfa}>
                Enable MFA
              </Button>
            )}
          </div>
        </div>

        {mfaSetup && (
          <div className="pt-4 border-t border-[var(--border-subtle)] grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div className="flex flex-col items-center p-4 rounded-xl bg-white border border-slate-200">
              <img src={mfaSetup.qr_svg} alt="TOTP QR Code" className="h-44 w-44" />
              <p className="mt-2 text-xs font-mono text-slate-600 break-all">
                {mfaSetup.manual_secret}
              </p>
            </div>
            <form onSubmit={handleVerifyMfa} className="space-y-3">
              <TextInput
                label="Enter 6-digit code from authenticator"
                value={verifyCode}
                onChange={(e) => setVerifyCode(e.target.value)}
                placeholder="123456"
                required
              />
              <Button type="submit">Verify & Activate</Button>
            </form>
          </div>
        )}

        {backupCodes && (
          <Alert tone="warning" title="Save your single-use recovery backup codes">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2 font-mono text-xs">
              {backupCodes.map((c) => (
                <div key={c} className="rounded bg-white/80 px-2 py-1 text-slate-900">
                  {c}
                </div>
              ))}
            </div>
          </Alert>
        )}
      </GlassCard>

      {/* Active Sessions */}
      <GlassCard className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Active Sessions</CardTitle>
            <SupportingText>Devices currently signed in to your account.</SupportingText>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => revokeAllMutation.mutate()}
          >
            <ShieldOff className="h-3.5 w-3.5" />
            Sign out other devices
          </Button>
        </div>

        {sessionsQuery.isLoading ? (
          <LoadingSkeleton rows={3} />
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {sessionsQuery.data?.map((s) => (
              <div key={s.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                <div>
                  <p className="font-medium text-[var(--text-primary)]">
                    {s.device_name}{" "}
                    {s.is_current && <StatusBadge label="current" tone="success" />}
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">
                    IP: {s.ip_address || "Unknown"}
                  </p>
                </div>
                {!s.is_current && (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => revokeOneMutation.mutate(s.id)}
                  >
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      <Modal open={disableOpen} onClose={() => setDisableOpen(false)} title="Disable MFA">
        <form onSubmit={handleDisableMfa} className="space-y-4">
          <PasswordInput
            label="Confirm your current password"
            value={disablePassword}
            onChange={(e) => setDisablePassword(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDisableOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive">
              Disable MFA
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
