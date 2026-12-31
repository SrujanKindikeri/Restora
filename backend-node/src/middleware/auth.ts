import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import { getConfig } from "../config/env.js";
import { getDb } from "../database/mongo.js";
import { resolveUserAccess, UserAccessContext } from "../modules/access-control/permissions.js";
import { ForbiddenError, UnauthorizedError } from "../shared/errors.js";

export interface AuthenticatedUser {
  id: string;
  email: string;
  full_name: string;
  access_level: "platform_super_admin" | "organization_admin" | "branch_user";
  status: string;
  is_active: boolean;
  is_email_verified: boolean;
  mfa_enabled: boolean;
  organization_id: string | null;
  organization_name: string | null;
  last_login: string | null;
  created_at: string;
  session_family_id: string;
  access: UserAccessContext;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
    }
  }
}

interface AccessTokenPayload {
  sub: string;
  family_id: string;
  access_level: string;
  type: "access";
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) {
      throw new UnauthorizedError("Authentication credentials were not provided.");
    }

    const cfg = getConfig();
    let payload: AccessTokenPayload;
    try {
      payload = jwt.verify(token, cfg.jwtAccessSecret) as AccessTokenPayload;
    } catch {
      throw new UnauthorizedError("Access token is invalid or expired.");
    }

    if (payload.type !== "access" || !payload.sub || !payload.family_id) {
      throw new UnauthorizedError("Invalid token payload.");
    }

    const db = getDb();
    let objectId: ObjectId;
    try {
      objectId = new ObjectId(payload.sub);
    } catch {
      throw new UnauthorizedError("Invalid user identifier in token.");
    }

    const user = await db.collection("users").findOne({ _id: objectId });
    if (!user || !user.is_active || user.status !== "active") {
      throw new UnauthorizedError("Account is inactive or suspended.");
    }

    // Verify session family has not been logged out or revoked
    const activeSession = await db.collection("refresh_sessions").findOne({
      user_id: user._id.toString(),
      family_id: payload.family_id,
      is_active: true,
    });
    if (!activeSession) {
      throw new UnauthorizedError("Session has been revoked or logged out.");
    }

    const access = await resolveUserAccess(user as never);
    let orgName: string | null = null;
    if (user.organization_id) {
      const org = await db.collection("organizations").findOne({ id: String(user.organization_id) });
      orgName = org ? String(org.name) : null;
    }

    req.authUser = {
      id: user._id.toString(),
      email: String(user.email),
      full_name: String(user.full_name),
      access_level: user.access_level,
      status: String(user.status),
      is_active: Boolean(user.is_active),
      is_email_verified: Boolean(user.email_verified_at),
      mfa_enabled: Boolean(user.mfa_enabled),
      organization_id: user.organization_id ? String(user.organization_id) : null,
      organization_name: orgName,
      last_login: user.last_login ? new Date(user.last_login).toISOString() : null,
      created_at: user.created_at ? new Date(user.created_at).toISOString() : new Date().toISOString(),
      session_family_id: payload.family_id,
      access,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requirePlatformPermission(permissionCode: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      next(new UnauthorizedError());
      return;
    }
    if (
      user.access_level !== "platform_super_admin" ||
      !user.access.platform_permissions.includes(permissionCode)
    ) {
      next(new ForbiddenError(`Missing required platform permission: ${permissionCode}`));
      return;
    }
    next();
  };
}

export function requireOrgPermission(permissionCode: string, paramName = "orgId") {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      next(new UnauthorizedError());
      return;
    }
    if (user.access_level === "platform_super_admin") {
      next();
      return;
    }
    const orgId = req.params[paramName] || String(req.query.organization || "");
    if (!orgId) {
      next(new ForbiddenError("Organization context is required."));
      return;
    }
    const membership = user.access.organizations.find((o) => o.id === orgId);
    if (!membership || !membership.permissions.includes(permissionCode)) {
      next(new ForbiddenError(`Missing organization permission: ${permissionCode}`));
      return;
    }
    next();
  };
}
