import crypto from "crypto";
import { ObjectId } from "mongodb";
import { getDb } from "../../database/mongo.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import { hashPassword } from "../../utils/crypto.js";
import { recordAuditEvent } from "../audit/audit.service.js";

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export async function createOrganizationRecord(
  input: {
    name: string;
    contact_email: string;
    phone?: string;
    country?: string;
    timezone?: string;
    default_currency?: string;
    status?: "active" | "trial" | "suspended";
  },
  actor: { id: string; email: string }
) {
  const db = getDb();
  const baseSlug = slugify(input.name) || "org";
  const uniqueSuffix = crypto.randomBytes(3).toString("hex");
  const slug = `${baseSlug}-${uniqueSuffix}`;
  const orgCode = `ORG-${uniqueSuffix.toUpperCase()}`;
  const id = crypto.randomUUID();
  const now = new Date();

  const doc = {
    _id: new ObjectId(),
    id,
    name: input.name.trim(),
    slug,
    legal_name: input.name.trim(),
    organization_code: orgCode,
    contact_email: input.contact_email.trim().toLowerCase(),
    phone: input.phone || "",
    country: input.country || "India",
    city: "",
    address: "",
    timezone: input.timezone || "UTC",
    default_currency: input.default_currency || "USD",
    status: input.status || "active",
    owner_id: actor.id,
    created_at: now,
    updated_at: now,
  };

  await db.collection("organizations").insertOne(doc);

  // Create owner membership for creator if not a pure platform admin or explicitly requested
  await db.collection("organization_memberships").updateOne(
    { organization_id: id, user_id: actor.id },
    {
      $setOnInsert: {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: id,
        user_id: actor.id,
        status: "active",
        is_owner: true,
        branch_ids: [],
        joined_at: now,
        created_at: now,
      },
    },
    { upsert: true }
  );

  await recordAuditEvent({
    actor_id: actor.id,
    actor_email: actor.email,
    action: "organization_created",
    resource_type: "organization",
    resource_id: id,
    organization_id: id,
  });

  return formatOrganization(doc);
}

export async function formatOrganization(doc: Record<string, unknown>) {
  const db = getDb();
  const id = String(doc.id);
  const [restaurantsCount, branchesCount, usersCount] = await Promise.all([
    db.collection("restaurants").countDocuments({ organization_id: id }),
    db.collection("branches").countDocuments({ organization_id: id }),
    db.collection("organization_memberships").countDocuments({ organization_id: id, status: "active" }),
  ]);
  return {
    id,
    name: String(doc.name),
    slug: String(doc.slug),
    legal_name: String(doc.legal_name || doc.name),
    organization_code: String(doc.organization_code || ""),
    status: String(doc.status),
    contact_email: String(doc.contact_email || ""),
    phone: String(doc.phone || ""),
    country: String(doc.country || ""),
    city: String(doc.city || ""),
    address: String(doc.address || ""),
    timezone: String(doc.timezone || "UTC"),
    default_currency: String(doc.default_currency || "USD"),
    restaurants_count: restaurantsCount,
    branches_count: branchesCount,
    users_count: usersCount,
    members_count: usersCount,
    subscription_status: doc.status === "trial" ? "trial" : "active",
    plan_name: "Starter",
    created_at: new Date(doc.created_at as string | Date).toISOString(),
    updated_at: new Date(doc.updated_at as string | Date).toISOString(),
  };
}

export async function addOrganizationMember(
  orgId: string,
  input: {
    email: string;
    full_name?: string;
    password?: string;
    is_owner?: boolean;
    role_slug?: string;
    branch_ids?: string[];
  },
  actor: { id: string; email: string }
) {
  const db = getDb();
  const org = await db.collection("organizations").findOne({ id: orgId });
  if (!org) throw new NotFoundError("Organization not found.");

  const email = input.email.trim().toLowerCase();
  const now = new Date();
  let user = await db.collection("users").findOne({ email });

  if (!user) {
    const pwdHash = await hashPassword(input.password || crypto.randomBytes(16).toString("base64url"));
    const newUser = {
      _id: new ObjectId(),
      email,
      full_name: input.full_name?.trim() || email.split("@")[0],
      password_hash: pwdHash,
      access_level: input.is_owner ? "organization_admin" : "branch_user",
      status: "active",
      is_active: true,
      email_verified_at: now,
      mfa_enabled: false,
      organization_id: orgId,
      assigned_branch_ids: input.branch_ids || [],
      failed_login_attempts: 0,
      locked_until: null,
      last_login: null,
      created_at: now,
      updated_at: now,
    };
    await db.collection("users").insertOne(newUser);
    user = newUser;
  }

  const userId = user._id.toString();
  const existingMember = await db
    .collection("organization_memberships")
    .findOne({ organization_id: orgId, user_id: userId });

  if (existingMember) {
    throw new ConflictError("User is already a member of this organization.");
  }

  const memberId = crypto.randomUUID();
  await db.collection("organization_memberships").insertOne({
    _id: new ObjectId(),
    id: memberId,
    organization_id: orgId,
    user_id: userId,
    status: "active",
    is_owner: Boolean(input.is_owner),
    branch_ids: input.branch_ids || [],
    joined_at: now,
    created_at: now,
  });

  if (input.role_slug) {
    const role = await db.collection("roles").findOne({ slug: input.role_slug });
    if (role && role.scope !== "platform") {
      await db.collection("user_role_assignments").updateOne(
        { user_id: userId, role_id: String(role.id), organization_id: orgId },
        {
          $setOnInsert: {
            _id: new ObjectId(),
            id: crypto.randomUUID(),
            user_id: userId,
            role_id: String(role.id),
            organization_id: orgId,
            assigned_at: now,
          },
        },
        { upsert: true }
      );
    }
  }

  await recordAuditEvent({
    actor_id: actor.id,
    actor_email: actor.email,
    action: "organization_member_added",
    resource_type: "organization_membership",
    resource_id: memberId,
    organization_id: orgId,
    metadata: { member_email: email, is_owner: Boolean(input.is_owner) },
  });

  return {
    id: memberId,
    user: userId,
    user_email: email,
    user_name: String(user.full_name),
    status: "active",
    is_owner: Boolean(input.is_owner),
    roles: input.role_slug ? [input.role_slug] : [],
    branch_ids: input.branch_ids || [],
    joined_at: now.toISOString(),
  };
}
