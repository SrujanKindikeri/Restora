import { getDb } from "../../database/mongo.js";
import { ForbiddenError } from "../../shared/errors.js";

export async function getOrgSubscriptionLimits(orgId: string): Promise<{
  status: string;
  max_branches: number;
  max_users: number;
  features: string[];
}> {
  const db = getDb();
  const sub = await db.collection("organization_subscriptions").findOne({ organization_id: orgId });
  if (!sub) {
    return { status: "active", max_branches: 10, max_users: 50, features: [] };
  }
  return {
    status: String(sub.status || "active"),
    max_branches: Number(sub.max_branches ?? 10),
    max_users: Number(sub.max_users ?? 50),
    features: Array.isArray(sub.features) ? sub.features.map(String) : [],
  };
}

export async function enforceBranchLimit(orgId: string): Promise<void> {
  const db = getDb();
  const sub = await getOrgSubscriptionLimits(orgId);
  if (sub.status === "suspended" || sub.status === "expired") {
    throw new ForbiddenError(`Subscription is ${sub.status}; cannot create additional branches.`);
  }
  const currentBranches = await db.collection("branches").countDocuments({ organization_id: orgId });
  if (currentBranches >= sub.max_branches) {
    throw new ForbiddenError(
      `Subscription branch limit reached (${currentBranches}/${sub.max_branches}). Upgrade plan to add more branches.`
    );
  }
}

export async function enforceUserLimit(orgId: string): Promise<void> {
  const db = getDb();
  const sub = await getOrgSubscriptionLimits(orgId);
  if (sub.status === "suspended" || sub.status === "expired") {
    throw new ForbiddenError(`Subscription is ${sub.status}; cannot invite additional users.`);
  }
  const currentMembers = await db
    .collection("organization_memberships")
    .countDocuments({ organization_id: orgId, status: { $in: ["active", "invited"] } });
  if (currentMembers >= sub.max_users) {
    throw new ForbiddenError(
      `Subscription user limit reached (${currentMembers}/${sub.max_users}). Upgrade plan to invite more users.`
    );
  }
}
