import React, { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { RestoraLogo } from "@/components/brand/RestoraLogo";
import {
  Alert,
  Button,
  GlassSurface,
  PageHeading,
  PasswordInput,
  SupportingText,
} from "@/components/ui";
import { ApiError, apiRequest } from "@/services/apiClient";

export const ResetPasswordPage: React.FC = () => {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const uid = params.get("uid") || "";

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!token) {
      setError("Reset token is missing or invalid.");
      return;
    }
    if (newPassword.length < 10) {
      setError("Password must be at least 10 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{ detail: string }>(
        "/auth/reset-password/",
        {
          method: "POST",
          body: JSON.stringify({
            uid,
            token,
            new_password: newPassword,
            confirm_password: confirmPassword,
          }),
        },
        false
      );
      setSuccess(res.detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to reset password.");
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
            <PageHeading>Set new password</PageHeading>
            <SupportingText className="mt-1.5">
              Choose a strong password of at least 10 characters.
            </SupportingText>
          </div>

          {error && <Alert tone="error">{error}</Alert>}
          {success && (
            <Alert tone="success">
              {success}{" "}
              <Link to="/login" className="underline font-semibold ml-1">
                Sign in
              </Link>
            </Alert>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <PasswordInput
              label="New password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <PasswordInput
              label="Confirm password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
            <Button type="submit" loading={loading} className="w-full">
              Update password
            </Button>
          </form>
        </GlassSurface>
      </div>
    </div>
  );
};
