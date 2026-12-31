import { getDb } from "../../database/mongo.js";

export const DEFAULT_PLATFORM_PERMISSIONS = [
  "platform.dashboard.view",
  "platform.organizations.view",
  "platform.organizations.manage",
  "platform.restaurants.manage",
  "platform.branches.manage",
  "platform.users.manage",
  "platform.administrators.manage",
  "platform.roles.manage",
  "platform.subscriptions.manage",
  "platform.analytics.view",
  "platform.monitoring.view",
  "platform.audit.view",
  "platform.audit.export",
  "platform.security.view",
  "platform.security.manage",
  "platform.feature_flags.manage",
  "platform.announcements.manage",
  "platform.configuration.manage",
  "platform.maintenance.manage",
  "platform.notifications.manage",
  "platform.settings.manage",
];

export const DEFAULT_ORG_ADMIN_PERMISSIONS = [
  "organization.dashboard.view",
  "organization.branches.manage",
  "organization.users.manage",
  "organization.settings.manage",
  "branch.orders.view",
  "branch.orders.create",
  "branch.inventory.view",
  "branch.inventory.manage",
  "finance.view",
  "workforce.view",
  "crm.view_customers",
];

export const DEFAULT_BRANCH_USER_PERMISSIONS = [
  "branch.orders.view",
  "branch.orders.create",
  "branch.inventory.view",
];

export interface UserAccessContext {
  platform_permissions: string[];
  organizations: Array<{
    id: string;
    name: string;
    slug: string;
    status: string;
    is_owner: boolean;
    permissions: string[];
    branch_ids: string[];
  }>;
}

export async function resolveUserAccess(userDoc: {
  _id: { toString(): string };
  access_level: string;
  status: string;
  is_active: boolean;
  organization_id?: string | null;
  assigned_branch_ids?: string[];
}): Promise<UserAccessContext> {
  const db = getDb();
  const userId = userDoc._id.toString();
  const platformPerms = new Set<string>();

  if (
    userDoc.is_active &&
    userDoc.status === "active" &&
    userDoc.access_level === "platform_super_admin"
  ) {
    const assignment = await db.collection("platform_admin_assignments").findOne({
      user_id: userId,
      is_active: true,
    });
    if (assignment) {
      DEFAULT_PLATFORM_PERMISSIONS.forEach((p) => platformPerms.add(p));
      if (assignment.role_id) {
        const role = await db.collection("roles").findOne({ slug: assignment.role_slug || "platform-super-admin" });
        if (role && Array.isArray(role.permissions)) {
          role.permissions.forEach((p: string) => platformPerms.add(p));
        }
      }
    }
  }

  const memberships = await db
    .collection("organization_memberships")
    .find({ user_id: userId, status: "active" })
    .toArray();

  const orgIds = new Set<string>(memberships.map((m) => String(m.organization_id)));
  if (userDoc.organization_id) {
    orgIds.add(String(userDoc.organization_id));
  }

  const orgEntries: UserAccessContext["organizations"] = [];
  for (const orgId of orgIds) {
    const org = await db.collection("organizations").findOne({ _id_str: orgId }).catch(() => null)
      || await db.collection("organizations").findOne({ id: orgId });
    if (!org || org.status === "suspended") continue;

    const membership = memberships.find((m) => String(m.organization_id) === orgId);
    const isOwner = Boolean(membership?.is_owner || userDoc.access_level === "organization_admin");

    const orgPerms = new Set<string>();
    if (isOwner) {
      DEFAULT_ORG_ADMIN_PERMISSIONS.forEach((p) => orgPerms.add(p));
    }

    const roleAssignments = await db
      .collection("user_role_assignments")
      .find({ user_id: userId, organization_id: orgId })
      .toArray();

    for (const ra of roleAssignments) {
      const role = await db.collection("roles").findOne({ id: ra.role_id });
      if (role && Array.isArray(role.permissions)) {
        role.permissions.forEach((p: string) => orgPerms.add(p));
      }
    }

    const branchIds = Array.isArray(membership?.branch_ids)
      ? membership.branch_ids.map(String)
      : Array.isArray(userDoc.assigned_branch_ids)
      ? userDoc.assigned_branch_ids.map(String)
      : [];

    if (orgPerms.size === 0 && branchIds.length > 0) {
      DEFAULT_BRANCH_USER_PERMISSIONS.forEach((p) => orgPerms.add(p));
    }

    orgEntries.push({
      id: orgId,
      name: String(org.name),
      slug: String(org.slug),
      status: String(org.status),
      is_owner: isOwner,
      permissions: Array.from(orgPerms).sort(),
      branch_ids: branchIds,
    });
  }

  return {
    platform_permissions: Array.from(platformPerms).sort(),
    organizations: orgEntries,
  };
}
