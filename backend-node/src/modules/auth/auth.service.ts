import crypto from "crypto";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";
import { getConfig } from "../../config/env.js";
import { getDb } from "../../database/mongo.js";
import { AppError, ConflictError, UnauthorizedError } from "../../shared/errors.js";
import { generateOpaqueToken, hashPassword, sha256Hex, verifyPassword } from "../../utils/crypto.js";
import { resolveUserAccess } from "../access-control/permissions.js";
import { recordAuditEvent } from "../audit/audit.service.js";
import { sendRestoraEmail } from "../notifications/email.service.js";

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

function signAccessToken(userId: string, familyId: string, accessLevel: string): string {
  const cfg = getConfig();
  return jwt.sign(
    {
      sub: userId,
      family_id: familyId,
      access_level: accessLevel,
      type: "access",
    },
    cfg.jwtAccessSecret,
    { expiresIn: `${cfg.accessTtlMinutes}m` }
  );
}

export async function formatUserSummary(userDoc: Record<string, unknown>) {
  const db = getDb();
  const id = (userDoc._id as ObjectId).toString();
  const access = await resolveUserAccess(userDoc as never);
  let orgName: string | null = null;
  if (userDoc.organization_id) {
    const org = await db.collection("organizations").findOne({ id: String(userDoc.organization_id) });
    orgName = org ? String(org.name) : null;
  }
  return {
    id,
    email: String(userDoc.email),
    full_name: String(userDoc.full_name),
    access_level: String(userDoc.access_level),
    status: String(userDoc.status),
    is_email_verified: Boolean(userDoc.email_verified_at),
    mfa_enabled: Boolean(userDoc.mfa_enabled),
    organization: userDoc.organization_id ? String(userDoc.organization_id) : null,
    organization_name: orgName,
    is_active: Boolean(userDoc.is_active),
    last_login: userDoc.last_login ? new Date(userDoc.last_login as string | Date).toISOString() : null,
    created_at: userDoc.created_at
      ? new Date(userDoc.created_at as string | Date).toISOString()
      : new Date().toISOString(),
    access,
  };
}

export async function registerUser(input: {
  email: string;
  password: string;
  full_name: string;
  ip?: string | null;
}) {
  const db = getDb();
  const email = input.email.trim().toLowerCase();
  const existing = await db.collection("users").findOne({ email });
  if (existing) {
    throw new ConflictError("An account with this email already exists.");
  }

  const now = new Date();
  const passwordHash = await hashPassword(input.password);
  const doc = {
    _id: new ObjectId(),
    email,
    full_name: input.full_name.trim(),
    password_hash: passwordHash,
    // Public registration never grants platform_super_admin
    access_level: "organization_admin",
    status: "active",
    is_active: true,
    email_verified_at: now,
    mfa_enabled: false,
    organization_id: null,
    assigned_branch_ids: [],
    failed_login_attempts: 0,
    locked_until: null,
    last_login: null,
    created_at: now,
    updated_at: now,
  };

  await db.collection("users").insertOne(doc);
  await recordAuditEvent({
    actor_id: doc._id.toString(),
    actor_email: email,
    action: "user_registered",
    resource_type: "user",
    resource_id: doc._id.toString(),
    ip_address: input.ip ?? null,
  });

  return formatUserSummary(doc);
}

export async function loginUser(input: {
  email: string;
  password: string;
  remember_me: boolean;
  ip?: string | null;
  userAgent?: string;
}) {
  const db = getDb();
  const cfg = getConfig();
  const email = input.email.trim().toLowerCase();
  const user = await db.collection("users").findOne({ email });

  if (!user) {
    await db.collection("login_attempts").insertOne({
      email,
      success: false,
      ip_address: input.ip ?? null,
      created_at: new Date(),
    });
    throw new UnauthorizedError("Invalid email or password.");
  }

  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    throw new AppError(
      "Too many failed login attempts. Please wait before trying again.",
      429,
      "ACCOUNT_COOLDOWN"
    );
  }

  if (!user.is_active || user.status !== "active") {
    throw new UnauthorizedError("Account is inactive or suspended.");
  }

  const valid = await verifyPassword(String(user.password_hash || ""), input.password);
  if (!valid) {
    const attempts = Number(user.failed_login_attempts || 0) + 1;
    const lockedUntil = attempts >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCKOUT_MS) : null;
    await db.collection("users").updateOne(
      { _id: user._id },
      { $set: { failed_login_attempts: attempts, locked_until: lockedUntil, updated_at: new Date() } }
    );
    await db.collection("login_attempts").insertOne({
      email,
      user_id: user._id.toString(),
      success: false,
      ip_address: input.ip ?? null,
      created_at: new Date(),
    });
    throw new UnauthorizedError("Invalid email or password.");
  }

  const now = new Date();
  await db.collection("users").updateOne(
    { _id: user._id },
    {
      $set: {
        failed_login_attempts: 0,
        locked_until: null,
        last_login: now,
        last_login_ip: input.ip ?? null,
        updated_at: now,
      },
    }
  );

  const familyId = crypto.randomUUID();
  const refresh = generateOpaqueToken(32);
  const ttlDays = input.remember_me ? Math.max(cfg.refreshTtlDays, 30) : cfg.refreshTtlDays;
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  await db.collection("refresh_sessions").insertOne({
    _id: new ObjectId(),
    user_id: user._id.toString(),
    family_id: familyId,
    token_hash: refresh.hash,
    is_active: true,
    used_at: null,
    revoked_at: null,
    ip_address: input.ip ?? null,
    user_agent: input.userAgent || "",
    remember_me: input.remember_me,
    expires_at: expiresAt,
    created_at: now,
  });

  await db.collection("login_attempts").insertOne({
    email,
    user_id: user._id.toString(),
    success: true,
    ip_address: input.ip ?? null,
    created_at: now,
  });

  await recordAuditEvent({
    actor_id: user._id.toString(),
    actor_email: email,
    action: "user_login",
    resource_type: "session",
    resource_id: familyId,
    organization_id: user.organization_id ? String(user.organization_id) : null,
    ip_address: input.ip ?? null,
  });

  const access = signAccessToken(user._id.toString(), familyId, String(user.access_level));
  const summary = await formatUserSummary({ ...user, last_login: now });

  return {
    access,
    refresh: refresh.raw,
    session_id: familyId,
    expiresAt,
    user: summary,
  };
}

export async function rotateRefreshToken(rawRefreshToken: string, ip?: string | null) {
  if (!rawRefreshToken) {
    throw new UnauthorizedError("Refresh token is missing.");
  }

  const db = getDb();
  const cfg = getConfig();
  const tokenHash = sha256Hex(rawRefreshToken);
  const existing = await db.collection("refresh_sessions").findOne({ token_hash: tokenHash });

  if (!existing) {
    throw new UnauthorizedError("Invalid refresh token.");
  }

  // Reuse detection: if a rotated/used token is presented again, revoke the entire token family
  if (existing.used_at || !existing.is_active || new Date(existing.expires_at) <= new Date()) {
    await db.collection("refresh_sessions").updateMany(
      { family_id: existing.family_id },
      {
        $set: {
          is_active: false,
          revoked_at: new Date(),
          revocation_reason: existing.used_at ? "refresh_token_reuse_detected" : "expired_or_revoked",
        },
      }
    );
    if (existing.used_at) {
      await recordAuditEvent({
        actor_id: String(existing.user_id),
        action: "refresh_token_reuse_detected",
        resource_type: "session_family",
        resource_id: String(existing.family_id),
        severity: "critical",
        ip_address: ip ?? null,
      });
    }
    throw new UnauthorizedError("Session expired or refresh token reuse detected.");
  }

  const user = await db.collection("users").findOne({ _id: new ObjectId(String(existing.user_id)) });
  if (!user || !user.is_active || user.status !== "active") {
    throw new UnauthorizedError("Account is inactive or suspended.");
  }

  const now = new Date();
  const markUsed = await db.collection("refresh_sessions").updateOne(
    { _id: existing._id, is_active: true, used_at: null },
    { $set: { used_at: now, is_active: false } }
  );
  if (markUsed.modifiedCount === 0) {
    throw new UnauthorizedError("Refresh token already used.");
  }

  const nextRefresh = generateOpaqueToken(32);
  const ttlDays = existing.remember_me ? Math.max(cfg.refreshTtlDays, 30) : cfg.refreshTtlDays;
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  await db.collection("refresh_sessions").insertOne({
    _id: new ObjectId(),
    user_id: user._id.toString(),
    family_id: existing.family_id,
    token_hash: nextRefresh.hash,
    is_active: true,
    used_at: null,
    revoked_at: null,
    ip_address: ip ?? null,
    user_agent: existing.user_agent || "",
    remember_me: Boolean(existing.remember_me),
    expires_at: expiresAt,
    created_at: now,
  });

  const access = signAccessToken(
    user._id.toString(),
    String(existing.family_id),
    String(user.access_level)
  );

  return {
    access,
    refresh: nextRefresh.raw,
    expiresAt,
  };
}

export async function logoutSession(userId: string, familyId: string, ip?: string | null) {
  const db = getDb();
  await db.collection("refresh_sessions").updateMany(
    { user_id: userId, family_id: familyId, is_active: true },
    { $set: { is_active: false, revoked_at: new Date(), revocation_reason: "user_logout" } }
  );
  await recordAuditEvent({
    actor_id: userId,
    action: "user_logout",
    resource_type: "session",
    resource_id: familyId,
    ip_address: ip ?? null,
  });
}

export async function requestPasswordReset(
  emailInput: string,
  ip?: string | null,
  options?: { transporter?: import("nodemailer").Transporter }
) {
  const db = getDb();
  const email = emailInput.trim().toLowerCase();
  const user = await db.collection("users").findOne({ email, is_active: true });
  if (!user) {
    return { issued: false };
  }

  const token = generateOpaqueToken(32);
  await db.collection("password_reset_tokens").insertOne({
    _id: new ObjectId(),
    user_id: user._id.toString(),
    token_hash: token.hash,
    used_at: null,
    expires_at: new Date(Date.now() + 30 * 60 * 1000),
    created_at: new Date(),
  });
  await recordAuditEvent({
    actor_id: user._id.toString(),
    actor_email: email,
    action: "password_reset_requested",
    resource_type: "user",
    resource_id: user._id.toString(),
    ip_address: ip ?? null,
  });

  const frontendUrl = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "");
  const resetUrl = `${frontendUrl}/reset-password?token=${token.raw}`;

  const emailRes = await sendRestoraEmail({
    type: "password_reset",
    to: email,
    subject: "Reset your Restora password",
    body: "Use the button below to reset your Restora password. This single-use link expires in 30 minutes.",
    actionUrl: resetUrl,
    ctaLabel: "Reset Password",
    idempotencyKey: `pwd-reset:${user._id.toString()}:${token.hash.slice(0, 16)}`,
    organizationId: user.organization_id ? String(user.organization_id) : null,
    transporter: options?.transporter,
  });

  return {
    issued: true,
    emailStatus: emailRes.status,
    messageId: emailRes.messageId,
  };
}

export async function confirmPasswordReset(rawToken: string, newPassword: string, ip?: string | null) {
  const db = getDb();
  const tokenHash = sha256Hex(rawToken);
  const record = await db.collection("password_reset_tokens").findOne({
    token_hash: tokenHash,
    used_at: null,
    expires_at: { $gt: new Date() },
  });
  if (!record) {
    throw new AppError("Invalid or expired password reset token.", 400, "INVALID_TOKEN");
  }

  const now = new Date();
  const newHash = await hashPassword(newPassword);
  const userId = String(record.user_id);

  await db.collection("password_reset_tokens").updateOne(
    { _id: record._id },
    { $set: { used_at: now } }
  );
  await db.collection("users").updateOne(
    { _id: new ObjectId(userId) },
    {
      $set: {
        password_hash: newHash,
        failed_login_attempts: 0,
        locked_until: null,
        updated_at: now,
      },
    }
  );
  await db.collection("refresh_sessions").updateMany(
    { user_id: userId, is_active: true },
    { $set: { is_active: false, revoked_at: now, revocation_reason: "password_reset" } }
  );
  await recordAuditEvent({
    actor_id: userId,
    action: "password_reset_completed",
    resource_type: "user",
    resource_id: userId,
    ip_address: ip ?? null,
  });
}
