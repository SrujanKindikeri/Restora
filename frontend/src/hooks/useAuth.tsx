import React, { createContext, useContext, useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { apiRequest, refreshAccessToken, tokenStorage } from "@/services/apiClient";
import { AuthUser, LoginResponse } from "@/types/api";
import { GlassCard, PageHeading, SupportingText } from "@/components/ui";

export type LoginResult =
  | { mfaRequired: true; mfaToken: string }
  | { mfaRequired: false; user: AuthUser };

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  login: (email: string, password: string, rememberMe: boolean) => Promise<LoginResult>;
  completeMfa: (mfaToken: string, code: string, isRecovery?: boolean) => Promise<AuthUser>;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshUser = async () => {
    const me = await apiRequest<AuthUser>("/auth/me/");
    setUser(me);
  };

  useEffect(() => {
    const init = async () => {
      try {
        const access = await refreshAccessToken();
        if (!access) {
          setIsLoading(false);
          return;
        }
        const me = await apiRequest<AuthUser>("/auth/me/");
        setUser(me);
      } catch {
        tokenStorage.clear();
        setUser(null);
      } finally {
        setIsLoading(false);
      }
    };
    init();
  }, []);

  const login = async (
    email: string,
    password: string,
    rememberMe: boolean
  ): Promise<LoginResult> => {
    const data = await apiRequest<LoginResponse>(
      "/auth/login/",
      {
        method: "POST",
        body: JSON.stringify({ email, password, remember_me: rememberMe }),
      },
      false
    );
    if (data.mfa_required && data.mfa_token) {
      return { mfaRequired: true, mfaToken: data.mfa_token };
    }
    if (!data.access || !data.user) {
      throw new Error("Invalid authentication response.");
    }
    tokenStorage.setAccess(data.access);
    setUser(data.user);
    return { mfaRequired: false, user: data.user };
  };

  const completeMfa = async (
    mfaToken: string,
    code: string,
    isRecovery = false
  ): Promise<AuthUser> => {
    const endpoint = isRecovery ? "/auth/mfa/recovery/" : "/auth/mfa/challenge/";
    const data = await apiRequest<LoginResponse>(
      endpoint,
      {
        method: "POST",
        body: JSON.stringify({ mfa_token: mfaToken, code }),
      },
      false
    );
    if (!data.access || !data.user) {
      throw new Error("Invalid MFA response.");
    }
    tokenStorage.setAccess(data.access);
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try {
      await apiRequest("/auth/logout/", { method: "POST", body: JSON.stringify({}) });
    } catch {
      // Clear local session regardless
    } finally {
      tokenStorage.clear();
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, login, completeMfa, refreshUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

const AccessDeniedScreen: React.FC<{ title: string; message: string }> = ({ title, message }) => (
  <div className="min-h-screen flex items-center justify-center bg-[var(--bg-secondary)] p-4">
    <GlassCard className="max-w-md p-8 text-center">
      <PageHeading>{title}</PageHeading>
      <SupportingText className="mt-2">{message}</SupportingText>
    </GlassCard>
  </div>
);

export const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-secondary)]">
        <GlassCard className="px-6 py-4 text-sm text-[var(--text-secondary)]">
          Verifying session...
        </GlassCard>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (user.status !== "active" || !user.is_active) {
    return (
      <AccessDeniedScreen
        title="Account Suspended"
        message="Your account is currently inactive or suspended. Contact your administrator."
      />
    );
  }

  return <>{children}</>;
};

export const RequirePlatformAdmin: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-secondary)]">
        <GlassCard className="px-6 py-4 text-sm text-[var(--text-secondary)]">
          Verifying session...
        </GlassCard>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (
    user.access_level !== "platform_super_admin" ||
    !user.access?.platform_permissions?.includes("platform.dashboard.view")
  ) {
    return (
      <AccessDeniedScreen
        title="Access Restricted"
        message="The Platform Command Center is restricted to authorized Restora platform administrators."
      />
    );
  }

  return <>{children}</>;
};
