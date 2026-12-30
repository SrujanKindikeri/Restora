import React, { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Mail } from "lucide-react";
import { RestoraLogo } from "@/components/brand/RestoraLogo";
import {
  Alert,
  Button,
  EmailInput,
  GlassSurface,
  PageHeading,
  SupportingText,
} from "@/components/ui";
import { ApiError, apiRequest } from "@/services/apiClient";

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!email.trim() || !email.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{ detail: string }>(
        "/auth/forgot-password/",
        {
          method: "POST",
          body: JSON.stringify({ email: email.trim() }),
        },
        false
      );
      setSuccess(res.detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to process request.");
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
          <div>
            <PageHeading>Reset password</PageHeading>
            <SupportingText className="mt-1.5">
              Enter your email address and we will send password recovery instructions.
            </SupportingText>
          </div>

          {error && <Alert tone="error">{error}</Alert>}
          {success && <Alert tone="success">{success}</Alert>}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <EmailInput
              label="Work email"
              leftIcon={<Mail className="h-4 w-4" />}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              required
            />
            <Button type="submit" loading={loading} className="w-full">
              Send recovery instructions
            </Button>
          </form>

          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to sign in
          </Link>
        </GlassSurface>
      </div>
    </div>
  );
};
