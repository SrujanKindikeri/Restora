import crypto from "crypto";
import { ObjectId } from "mongodb";
import { getDb } from "../../database/mongo.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors.js";
import { generateOpaqueToken, hashPassword, sha256Hex } from "../../utils/crypto.js";
import { recordAuditEvent } from "../audit/audit.service.js";
import { sendRestoraEmail } from "../notifications/email.service.js";
import { formatOrganization } from "./org.service.js";

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export interface ProvisionOrganizationInput {
  organization: {
    name: string;
    contact_email: string;
    phone?: string;
    country?: string;
    timezone?: string;
    default_currency?: string;
    status?: "active" | "trial";
  };
  restaurant: {
    name: string;
    cuisine_type?: string;
    logo_url?: string;
    tax_rate_percent?: number;
    operating_hours?: string;
  };
  branches: Array<{
    name: string;
    city?: string;
    country?: string;
    timezone?: string;
    phone?: string;
    manager_name?: string;
    operating_hours?: string;
  }>;
  subscription: {
    plan_code?: string;
    status?: "active" | "trial";
    duration_days?: number;
    max_branches?: number;
    max_users?: number;
    features?: string[];
  };
  owner: {
    email: string;
    full_name: string;
    send_email?: boolean;
  };
}

export async function provisionFullOrganization(
  input: ProvisionOrganizationInput,
  actor: { id: string; email: string }
) {
  const db = getDb();
  const now = new Date();

  const maxBranches = input.subscription.max_branches ?? 10;
  const maxUsers = input.subscription.max_users ?? 50;
  if (input.branches.length > maxBranches) {
    throw new AppError(
      `Initial branch count (${input.branches.length}) exceeds subscription limit (${maxBranches}).`,
      400
    );
  }

  // 1. Organization
  const orgId = crypto.randomUUID();
  const suffix = crypto.randomBytes(3).toString("hex");
  const orgDoc = {
    _id: new ObjectId(),
    id: orgId,
    name: input.organization.name.trim(),
    slug: `${slugify(input.organization.name) || "org"}-${suffix}`,
    legal_name: input.organization.name.trim(),
    organization_code: `ORG-${suffix.toUpperCase()}`,
    contact_email: input.organization.contact_email.trim().toLowerCase(),
    phone: input.organization.phone || "",
    country: input.organization.country || "India",
    city: "",
    address: "",
    timezone: input.organization.timezone || "UTC",
    default_currency: input.organization.default_currency || "USD",
    status: input.organization.status || "active",
    owner_id: null as string | null,
    created_at: now,
    updated_at: now,
  };
  await db.collection("organizations").insertOne(orgDoc);

  // 2. Restaurant
  const restaurantId = crypto.randomUUID();
  const restDoc = {
    _id: new ObjectId(),
    id: restaurantId,
    organization_id: orgId,
    organization: orgId,
    name: input.restaurant.name.trim(),
    slug: `${slugify(input.restaurant.name) || "rest"}-${crypto.randomBytes(2).toString("hex")}`,
    restaurant_code: `RST-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
    cuisine_type: input.restaurant.cuisine_type || "Multi-Cuisine",
    logo_url: input.restaurant.logo_url || "",
    currency: orgDoc.default_currency,
    tax_rate_percent: input.restaurant.tax_rate_percent ?? 5,
    operating_hours: input.restaurant.operating_hours || "09:00 - 23:00",
    status: "active",
    created_at: now,
    updated_at: now,
  };
  await db.collection("restaurants").insertOne(restDoc);

  // 3. Branches
  const createdBranches = [];
  for (const br of input.branches) {
    const branchId = crypto.randomUUID();
    const brDoc = {
      _id: new ObjectId(),
      id: branchId,
      organization_id: orgId,
      organization: orgId,
      restaurant_id: restaurantId,
      restaurant: restaurantId,
      restaurant_name: restDoc.name,
      name: br.name.trim(),
      code: `BR-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
      city: br.city || "",
      country: br.country || orgDoc.country,
      timezone: br.timezone || orgDoc.timezone,
      phone: br.phone || "",
      manager_name: br.manager_name || null,
      operating_hours: br.operating_hours || restDoc.operating_hours,
      status: "active",
      created_at: now,
    };
    await db.collection("branches").insertOne(brDoc);
    createdBranches.push(brDoc);
  }

  // 4. Subscription
  const durationDays = input.subscription.duration_days ?? 30;
  const subDoc = {
    _id: new ObjectId(),
    id: crypto.randomUUID(),
    organization_id: orgId,
    plan_code: input.subscription.plan_code || "growth",
    plan_name:
      (input.subscription.plan_code || "growth").charAt(0).toUpperCase() +
      (input.subscription.plan_code || "growth").slice(1),
    status: input.subscription.status || orgDoc.status,
    max_branches: maxBranches,
    max_users: maxUsers,
    features: input.subscription.features || ["Multi-Branch", "POS", "Inventory", "Finance"],
    started_at: now,
    expires_at: new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000),
    updated_at: now,
  };
  await db.collection("organization_subscriptions").insertOne(subDoc);

  // 5. Owner Account & Secure Invitation
  const ownerEmail = input.owner.email.trim().toLowerCase();
  let ownerUser = await db.collection("users").findOne({ email: ownerEmail });
  if (!ownerUser) {
    const ownerDoc = {
      _id: new ObjectId(),
      email: ownerEmail,
      full_name: input.owner.full_name.trim(),
      password_hash: "",
      access_level: "organization_admin",
      status: "pending_invitation",
      is_active: false,
      email_verified_at: null,
      mfa_enabled: false,
      organization_id: orgId,
      assigned_branch_ids: createdBranches.map((b) => b.id),
      failed_login_attempts: 0,
      locked_until: null,
      last_login: null,
      created_at: now,
      updated_at: now,
    };
    await db.collection("users").insertOne(ownerDoc);
    ownerUser = ownerDoc;
  } else if (ownerUser.access_level === "platform_super_admin") {
    throw new ConflictError("Platform Super Admin email cannot be assigned as an organization owner.");
  }

  const ownerId = ownerUser._id.toString();
  await db.collection("organizations").updateOne({ id: orgId }, { $set: { owner_id: ownerId } });

  await db.collection("organization_memberships").updateOne(
    { organization_id: orgId, user_id: ownerId },
    {
      $setOnInsert: {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: orgId,
        user_id: ownerId,
        status: ownerUser.is_active ? "active" : "invited",
        is_owner: true,
        branch_ids: createdBranches.map((b) => b.id),
        joined_at: now,
        created_at: now,
      },
    },
    { upsert: true }
  );

  const invite = await createInvitationRecord({
    organizationId: orgId,
    organizationName: orgDoc.name,
    email: ownerEmail,
    fullName: input.owner.full_name.trim(),
    roleSlug: "organization-owner",
    isOwner: true,
    branchIds: createdBranches.map((b) => b.id),
    invitedBy: actor.id,
    sendEmail: input.owner.send_email ?? true,
  });

  await recordAuditEvent({
    actor_id: actor.id,
    actor_email: actor.email,
    action: "organization_provisioned",
    resource_type: "organization",
    resource_id: orgId,
    organization_id: orgId,
    metadata: {
      restaurant_id: restaurantId,
      branches_count: createdBranches.length,
      plan_code: subDoc.plan_code,
    },
  });

  return {
    organization: await formatOrganization(orgDoc),
    restaurant: restDoc,
    branches: createdBranches,
    subscription: subDoc,
    invitation: invite.summary,
    email_status: invite.emailStatus,
  };
}

export async function createInvitationRecord(input: {
  organizationId: string;
  organizationName: string;
  email: string;
  fullName: string;
  roleSlug?: string;
  isOwner?: boolean;
  branchIds?: string[];
  invitedBy: string;
  sendEmail?: boolean;
  transporter?: import("nodemailer").Transporter;
}) {
  const db = getDb();
  const email = input.email.trim().toLowerCase();
  const now = new Date();
  const token = generateOpaqueToken(32);
  const inviteId = crypto.randomUUID();

  const doc = {
    _id: new ObjectId(),
    id: inviteId,
    organization_id: input.organizationId,
    email,
    full_name: input.fullName,
    role_slug: input.roleSlug || (input.isOwner ? "organization-owner" : "branch-staff"),
    is_owner: Boolean(input.isOwner),
    branch_ids: input.branchIds || [],
    token_hash: token.hash,
    status: "pending",
    invited_by: input.invitedBy,
    accepted_at: null,
    revoked_at: null,
    expires_at: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    created_at: now,
  };
  await db.collection("invitations").insertOne(doc);

  let emailStatus: string | undefined;
  let messageId: string | undefined;
  if (input.sendEmail !== false) {
    const frontendUrl = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "");
    const inviteUrl = `${frontendUrl}/accept-invitation?token=${token.raw}`;
    const res = await sendRestoraEmail({
      type: "restaurant_invitation",
      to: email,
      subject: `You're invited to ${input.organizationName} on Restora`,
      body: `You have been invited as ${input.isOwner ? "Organization Owner" : "Team Member"} for ${input.organizationName}. Use the link below to set your password and activate your workspace.`,
      actionUrl: inviteUrl,
      ctaLabel: "Accept Invitation & Set Password",
      idempotencyKey: `invite:${inviteId}`,
      organizationId: input.organizationId,
      transporter: input.transporter,
    });
    emailStatus = res.status;
    messageId = res.messageId;
  }

  return {
    rawToken: token.raw,
    emailStatus,
    messageId,
    summary: {
      id: inviteId,
      email,
      full_name: input.fullName,
      role_slug: doc.role_slug,
      is_owner: doc.is_owner,
      status: doc.status,
      expires_at: doc.expires_at.toISOString(),
    },
  };
}

export async function verifyInvitationToken(rawToken: string) {
  const db = getDb();
  const tokenHash = sha256Hex(rawToken);
  const inv = await db.collection("invitations").findOne({
    token_hash: tokenHash,
    status: "pending",
    revoked_at: null,
    accepted_at: null,
    expires_at: { $gt: new Date() },
  });
  if (!inv) {
    throw new AppError("Invitation link is invalid, revoked, or expired.", 400, "INVALID_INVITATION");
  }
  const org = await db.collection("organizations").findOne({ id: String(inv.organization_id) });
  return {
    valid: true,
    email: String(inv.email),
    full_name: String(inv.full_name),
    organization_name: org ? String(org.name) : "Restora Organization",
    is_owner: Boolean(inv.is_owner),
  };
}

export async function acceptInvitation(rawToken: string, password: string, fullNameOverride?: string) {
  const db = getDb();
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();
  const inv = await db.collection("invitations").findOne({
    token_hash: tokenHash,
    status: "pending",
    revoked_at: null,
    accepted_at: null,
    expires_at: { $gt: now },
  });
  if (!inv) {
    throw new AppError("Invitation link is invalid, revoked, or expired.", 400, "INVALID_INVITATION");
  }

  const email = String(inv.email).toLowerCase();
  const passwordHash = await hashPassword(password);
  const orgId = String(inv.organization_id);

  let user = await db.collection("users").findOne({ email });
  if (!user) {
    const newUser = {
      _id: new ObjectId(),
      email,
      full_name: (fullNameOverride || String(inv.full_name)).trim(),
      password_hash: passwordHash,
      access_level: inv.is_owner ? "organization_admin" : "branch_user",
      status: "active",
      is_active: true,
      email_verified_at: now,
      mfa_enabled: false,
      organization_id: orgId,
      assigned_branch_ids: inv.branch_ids || [],
      failed_login_attempts: 0,
      locked_until: null,
      last_login: null,
      created_at: now,
      updated_at: now,
    };
    await db.collection("users").insertOne(newUser);
    user = newUser;
  } else {
    await db.collection("users").updateOne(
      { _id: user._id },
      {
        $set: {
          password_hash: passwordHash,
          full_name: (fullNameOverride || String(user.full_name || inv.full_name)).trim(),
          status: "active",
          is_active: true,
          email_verified_at: user.email_verified_at || now,
          organization_id: user.organization_id || orgId,
          updated_at: now,
        },
      }
    );
  }

  const userId = user._id.toString();
  await db.collection("organization_memberships").updateOne(
    { organization_id: orgId, user_id: userId },
    {
      $set: {
        status: "active",
        is_owner: Boolean(inv.is_owner),
        branch_ids: inv.branch_ids || [],
        updated_at: now,
      },
      $setOnInsert: {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: orgId,
        user_id: userId,
        joined_at: now,
        created_at: now,
      },
    },
    { upsert: true }
  );

  await db.collection("invitations").updateOne(
    { id: inv.id },
    { $set: { status: "accepted", accepted_at: now } }
  );

  await recordAuditEvent({
    actor_id: userId,
    actor_email: email,
    action: "invitation_accepted",
    resource_type: "invitation",
    resource_id: String(inv.id),
    organization_id: orgId,
  });

  return { email, userId, organization_id: orgId };
}
