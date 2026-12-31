import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { RestoraLogo } from "@/components/brand/RestoraLogo";
import {
  Alert,
  Button,
  GlassSurface,
  PageHeading,
  PasswordInput,
  SupportingText,
} from "@/components/ui";
import { useAuth } from "@/hooks/useAuth";
import { ApiError, apiRequest, tokenStorage } from "@/services/apiClient";
import { LoginResponse } from "@/types/api";

export const AcceptInvitationPage: React.FC = () => {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const navigate = useNavigate();
  const { refreshUser } = useAuth();

  const [verifying, setVerifying] = useState(true);
  const [inviteInfo, setInviteInfo] = useState<{
    email: string;
    full_name: string;
    organization_name: string;
    is_owner: boolean;
  } | null>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const check = async () => {
      if (!token) {
        setError("Invitation token is missing.");
        setVerifying(false);
        return;
      }
      try {
        const res = await apiRequest<{
          valid: boolean;
          email: string;
          full_name: string;
          organization_name: string;
          is_owner: boolean;
        }>(`/auth/invitations/verify/?token=${encodeURIComponent(token)}`, {}, false);
        setInviteInfo(res);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Invitation is invalid or expired.");
      } finally {
        setVerifying(false);
      }
    };
    void check();
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 10) {
      setError("Password must be at least 10 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<LoginResponse>(
        "/auth/invitations/accept/",
        {
          method: "POST",
          body: JSON.stringify({ token, password }),
        },
        false
      );
      if (res.access) {
        tokenStorage.setAccess(res.access);
        await refreshUser();
      }
      navigate("/workspace", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to accept invitation.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center bg-[var(--bg-secondary)] px-4 py-10">
      <div className="mx-auto w-full max-w-[440px]">
        <div className="mb-8 flex justify-center">
          <RestoraLogo variant="primary" size="lg" />
        </div>

        <GlassSurface variant="primary" className="p-7 sm:p-9 space-y-5">
          {verifying ? (
            <SupportingText>Verifying invitation...</SupportingText>
          ) : !inviteInfo ? (
            <Alert tone="error">{error || "Invitation is invalid or expired."}</Alert>
          ) : (
            <>
              <div>
                <PageHeading>Activate your workspace</PageHeading>
                <SupportingText className="mt-1.5">
                  You were invited to join <strong>{inviteInfo.organization_name}</strong> as{" "}
                  {inviteInfo.is_owner ? "Organization Owner" : "Team Member"} ({inviteInfo.email}).
                </SupportingText>
              </div>

              {error && <Alert tone="error">{error}</Alert>}

              <form onSubmit={handleSubmit} className="space-y-4">
                <PasswordInput
                  label="Create password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <PasswordInput
                  label="Confirm password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
                <Button type="submit" loading={submitting} className="w-full">
                  Activate & Open Workspace
                </Button>
              </form>
            </>
          )}
        </GlassSurface>
      </div>
    </div>
  );
};
