import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { RestoraLogo } from "@/components/brand/RestoraLogo";
import {
  Alert,
  Button,
  EmailInput,
  GlassSurface,
  PageHeading,
  Spinner,
  SupportingText,
} from "@/components/ui";
import { ApiError, apiRequest } from "@/services/apiClient";

export const VerifyEmailPage: React.FC = () => {
  const [params] = useSearchParams();
  const token = params.get("token") || "";

  const [status, setStatus] = useState<"idle" | "verifying" | "verified" | "error">(
    token ? "verifying" : "idle"
  );
  const [message, setMessage] = useState<string>("");
  const [resendEmail, setResendEmail] = useState("");
  const [resendMsg, setResendMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    const verify = async () => {
      try {
        const res = await apiRequest<{ detail: string }>(
          "/auth/verify-email/",
          { method: "POST", body: JSON.stringify({ token }) },
          false
        );
        setStatus("verified");
        setMessage(res.detail);
      } catch (err) {
        setStatus("error");
        setMessage(err instanceof ApiError ? err.message : "Verification failed.");
      }
    };
    verify();
  }, [token]);

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    setResendMsg(null);
    const res = await apiRequest<{ detail: string }>(
      "/auth/resend-verification/",
      { method: "POST", body: JSON.stringify({ email: resendEmail.trim() }) },
      false
    );
    setResendMsg(res.detail);
  };

  return (
    <div className="min-h-screen flex flex-col justify-center bg-[var(--bg-secondary)] px-4 py-10">
      <div className="mx-auto w-full max-w-[420px]">
        <div className="mb-8 flex justify-center">
          <RestoraLogo variant="primary" size="lg" />
        </div>

        <GlassSurface variant="primary" className="p-7 sm:p-9 space-y-5">
          <div>
            <PageHeading>Email verification</PageHeading>
            <SupportingText className="mt-1.5">
              Verify your email address to activate your Restora account.
            </SupportingText>
          </div>

          {status === "verifying" && <Spinner label="Verifying token..." />}
          {status === "verified" && (
            <Alert tone="success">
              {message}{" "}
              <Link to="/login" className="underline font-semibold ml-1">
                Continue to sign in
              </Link>
            </Alert>
          )}
          {status === "error" && <Alert tone="error">{message}</Alert>}
          {resendMsg && <Alert tone="info">{resendMsg}</Alert>}

          <form onSubmit={handleResend} className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
            <EmailInput
              label="Need a new verification link?"
              value={resendEmail}
              onChange={(e) => setResendEmail(e.target.value)}
              placeholder="name@company.com"
            />
            <Button type="submit" variant="secondary" className="w-full">
              Resend verification email
            </Button>
          </form>
        </GlassSurface>
      </div>
    </div>
  );
};
