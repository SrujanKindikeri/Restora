import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Mail, ShieldCheck } from "lucide-react";
import { RestoraLogo } from "@/components/brand/RestoraLogo";
import {
  Alert,
  Button,
  Checkbox,
  EmailInput,
  GlassSurface,
  PageHeading,
  PasswordInput,
  SupportingText,
} from "@/components/ui";
import { useAuth } from "@/hooks/useAuth";
import { ApiError } from "@/services/apiClient";
import { AuthUser } from "@/types/api";

function resolvePostLoginRoute(user: AuthUser, fromPath?: string): string {
  // Prevent open redirects: only allow internal relative paths
  const safeFrom =
    fromPath && fromPath.startsWith("/") && !fromPath.startsWith("//") && fromPath !== "/login"
      ? fromPath
      : null;

  if (user.access_level === "platform_super_admin") {
    return safeFrom?.startsWith("/platform-admin") ? safeFrom : "/platform-admin";
  }
  if (
    safeFrom?.startsWith("/workspace") ||
    safeFrom?.startsWith("/organization") ||
    safeFrom?.startsWith("/branch")
  ) {
    return safeFrom;
  }
  return "/workspace";
}

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fromPath = (location.state as { from?: string } | null)?.from;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !email.includes("@")) {
      setError("Please enter a valid work email address.");
      return;
    }
    if (!password) {
      setError("Please enter your password.");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await login(email.trim(), password, rememberMe);
      if (result.mfaRequired) {
        navigate("/mfa", {
          state: { mfaToken: result.mfaToken, from: fromPath },
          replace: true,
        });
        return;
      }
      navigate(resolvePostLoginRoute(result.user, fromPath), { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Unable to reach authentication service. Please try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen relative flex flex-col justify-center bg-[var(--bg-secondary)] px-4 py-10 overflow-hidden">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 h-[420px] w-[720px] rounded-full bg-blue-500/10 blur-3xl" />
        <div className="absolute -bottom-32 right-1/4 h-[320px] w-[520px] rounded-full bg-slate-400/15 blur-3xl" />
      </div>

      <div className="relative mx-auto w-full max-w-[420px]">
        <div className="mb-8 flex justify-center">
          <RestoraLogo variant="primary" showTagline size="lg" />
        </div>

        <GlassSurface variant="primary" className="p-7 sm:p-9">
          <div className="mb-6">
            <PageHeading>Welcome back</PageHeading>
            <SupportingText className="mt-1.5">
              Sign in to access your Restora workspace.
            </SupportingText>
          </div>

          {error && (
            <Alert tone="error" className="mb-5">
              {error}
            </Alert>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <EmailInput
              label="Email address"
              leftIcon={<Mail className="h-4 w-4" />}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              required
            />

            <PasswordInput
              label="Password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              required
            />

            <div className="flex items-center justify-between pt-1">
              <Checkbox
                label="Remember me"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
              />

              <Link
                to="/forgot-password"
                className="text-xs font-medium text-[var(--accent-primary)] hover:text-[var(--accent-hover)] transition-colors"
              >
                Forgot password?
              </Link>
            </div>

            <Button type="submit" loading={isSubmitting} className="w-full mt-2">
              {isSubmitting ? "Signing in..." : "Sign in"}
            </Button>
          </form>

          <div className="mt-6 pt-5 border-t border-[var(--border-subtle)] flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>Protected by session-bound authentication & rate limiting</span>
          </div>
        </GlassSurface>
      </div>
    </div>
  );
};
