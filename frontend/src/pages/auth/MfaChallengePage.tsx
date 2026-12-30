import React, { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { RestoraLogo } from "@/components/brand/RestoraLogo";
import {
  Alert,
  Button,
  GlassSurface,
  PageHeading,
  SupportingText,
  TextInput,
} from "@/components/ui";
import { useAuth } from "@/hooks/useAuth";
import { ApiError } from "@/services/apiClient";

export const MfaChallengePage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { completeMfa } = useAuth();

  const state = location.state as { mfaToken?: string; from?: string } | null;
  const mfaToken = state?.mfaToken;

  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!mfaToken) {
    return <Navigate to="/login" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!code.trim()) {
      setError("Please enter your verification code.");
      return;
    }
    setLoading(true);
    try {
      const user = await completeMfa(mfaToken, code.trim(), useRecovery);
      if (user.access_level === "platform_super_admin") {
        navigate("/platform-admin", { replace: true });
      } else {
        navigate("/workspace", { replace: true });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Invalid verification code.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center bg-[var(--bg-secondary)] px-4 py-10">
      <div className="mx-auto w-full max-w-[420px]">
        <div className="mb-8 flex justify-center">
          <RestoraLogo variant="primary" size="lg" />
        </div>

        <GlassSurface variant="primary" className="p-7 sm:p-9 space-y-5">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <PageHeading>Two-factor verification</PageHeading>
              <SupportingText className="mt-1">
                {useRecovery
                  ? "Enter one of your single-use recovery backup codes."
                  : "Enter the 6-digit code from your authenticator app."}
              </SupportingText>
            </div>
          </div>

          {error && <Alert tone="error">{error}</Alert>}

          <form onSubmit={handleSubmit} className="space-y-4">
            <TextInput
              label={useRecovery ? "Recovery backup code" : "Authenticator code"}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={useRecovery ? "XXXX-XXXX" : "123456"}
              autoFocus
              required
            />
            <Button type="submit" loading={loading} className="w-full">
              Verify & Sign in
            </Button>
          </form>

          <button
            type="button"
            onClick={() => {
              setUseRecovery((r) => !r);
              setCode("");
              setError(null);
            }}
            className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
          >
            {useRecovery ? "Use authenticator app code instead" : "Use a recovery backup code"}
          </button>
        </GlassSurface>
      </div>
    </div>
  );
};
