import { NextFunction, Request, Response } from "express";
import { getConfig } from "../../config/env.js";
import { getDb } from "../../database/mongo.js";
import {
  confirmPasswordReset,
  formatUserSummary,
  loginUser,
  logoutSession,
  registerUser,
  requestPasswordReset,
  rotateRefreshToken,
} from "./auth.service.js";

function getClientIp(req: Request): string | null {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.length > 0) {
    return xff.split(",")[0].trim();
  }
  return req.ip || null;
}

function setRefreshCookie(res: Response, token: string, expiresAt: Date): void {
  const cfg = getConfig();
  res.cookie("refresh_token", token, {
    httpOnly: true,
    secure: cfg.nodeEnv === "production",
    sameSite: "lax",
    path: "/api/v1/auth/",
    expires: expiresAt,
  });
}

export async function registerHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await registerUser({
      ...req.body,
      ip: getClientIp(req),
    });
    res.status(201).json({ user });
  } catch (err) {
    next(err);
  }
}

export async function loginHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await loginUser({
      ...req.body,
      ip: getClientIp(req),
      userAgent: req.headers["user-agent"] || "",
    });
    setRefreshCookie(res, result.refresh, result.expiresAt);
    res.status(200).json({
      access: result.access,
      refresh: result.refresh,
      session_id: result.session_id,
      user: result.user,
    });
  } catch (err) {
    next(err);
  }
}

export async function refreshHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawToken = (req.cookies?.refresh_token as string | undefined) || req.body?.refresh || "";
    const rotated = await rotateRefreshToken(rawToken, getClientIp(req));
    setRefreshCookie(res, rotated.refresh, rotated.expiresAt);
    res.status(200).json({
      access: rotated.access,
      refresh: rotated.refresh,
    });
  } catch (err) {
    next(err);
  }
}

export async function logoutHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (req.authUser) {
      await logoutSession(req.authUser.id, req.authUser.session_family_id, getClientIp(req));
    }
    res.clearCookie("refresh_token", { path: "/api/v1/auth/" });
    res.status(200).json({ detail: "Logged out successfully." });
  } catch (err) {
    next(err);
  }
}

export async function meHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.authUser!;
    res.status(200).json({
      id: user.id,
      email: user.email,
      full_name: user.full_name,
      access_level: user.access_level,
      status: user.status,
      is_email_verified: user.is_email_verified,
      mfa_enabled: user.mfa_enabled,
      organization: user.organization_id,
      organization_name: user.organization_name,
      is_active: user.is_active,
      last_login: user.last_login,
      created_at: user.created_at,
      access: user.access,
    });
  } catch (err) {
    next(err);
  }
}

export async function forgotPasswordHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await requestPasswordReset(req.body.email, getClientIp(req));
    if (result.issued && result.emailStatus === "permanently_failed") {
      res.status(502).json({
        detail: "Unable to deliver password reset email right now. Please try again later.",
        code: "EMAIL_DELIVERY_FAILED",
      });
      return;
    }
    res.status(200).json({
      detail: "If an account with that email exists, password reset instructions have been sent.",
    });
  } catch (err) {
    next(err);
  }
}

export async function resetPasswordHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await confirmPasswordReset(req.body.token, req.body.new_password, getClientIp(req));
    res.status(200).json({ detail: "Password has been reset successfully." });
  } catch (err) {
    next(err);
  }
}

export async function listSessionsHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const db = getDb();
    const sessions = await db
      .collection("refresh_sessions")
      .find({ user_id: req.authUser!.id, is_active: true })
      .sort({ created_at: -1 })
      .toArray();
    res.status(200).json(
      sessions.map((s) => ({
        id: s.family_id,
        ip_address: s.ip_address,
        user_agent: s.user_agent,
        created_at: s.created_at,
        expires_at: s.expires_at,
      }))
    );
  } catch (err) {
    next(err);
  }
}

export async function revokeAllSessionsHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const db = getDb();
    const result = await db.collection("refresh_sessions").updateMany(
      {
        user_id: req.authUser!.id,
        is_active: true,
        family_id: { $ne: req.authUser!.session_family_id },
      },
      { $set: { is_active: false, revoked_at: new Date(), revocation_reason: "revoke_all_other" } }
    );
    res.status(200).json({ revoked_count: result.modifiedCount });
  } catch (err) {
    next(err);
  }
}

export { formatUserSummary };
