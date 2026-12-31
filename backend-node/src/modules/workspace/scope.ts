import { Decimal128 } from "mongodb";
import { getDb } from "../../database/mongo.js";
import { AuthenticatedUser } from "../../middleware/auth.js";
import { ForbiddenError, NotFoundError } from "../../shared/errors.js";

export interface ResolvedScope {
  orgId: string;
  org: Record<string, unknown>;
  restaurantId: string | null;
  branchId: string | null;
  allowedBranchIds: string[] | null;
}

export async function resolveWorkspaceScope(
  user: AuthenticatedUser,
  query: Record<string, unknown>
): Promise<ResolvedScope> {
  const db = getDb();
  const requestedOrg = typeof query.organization === "string" ? query.organization.trim() : "";
  const requestedRest = typeof query.restaurant === "string" ? query.restaurant.trim() : "";
  const requestedBranch = typeof query.branch === "string" ? query.branch.trim() : "";

  let orgId = requestedOrg;
  let allowedBranchIds: string[] | null = null;

  if (user.access_level !== "platform_super_admin") {
    const orgs = user.access.organizations;
    if (!orgs.length) {
      throw new ForbiddenError("No active organization membership found.");
    }
    if (!orgId) {
      orgId = orgs[0].id;
    }
    const membership = orgs.find((o) => o.id === orgId);
    if (!membership) {
      throw new ForbiddenError("You do not have access to this organization.");
    }
    if (!membership.permissions.includes("organization.branches.manage")) {
      allowedBranchIds = membership.branch_ids;
      if (requestedBranch && !allowedBranchIds.includes(requestedBranch)) {
        throw new ForbiddenError("You do not have access to this branch.");
      }
    }
  } else if (!orgId) {
    const firstOrg = await db.collection("organizations").findOne({});
    if (!firstOrg) {
      throw new NotFoundError("No organization exists yet.");
    }
    orgId = String(firstOrg.id);
  }

  const org = await db.collection("organizations").findOne({ id: orgId });
  if (!org) {
    throw new NotFoundError("Organization not found.");
  }

  return {
    orgId,
    org,
    restaurantId: requestedRest || null,
    branchId: requestedBranch || null,
    allowedBranchIds,
  };
}

/** Exact integer-cent arithmetic (never JS float math for money). */
export function parseCents(value: string | number | Decimal128 | null | undefined): bigint {
  if (value === null || value === undefined) return 0n;
  const raw = typeof value === "number" ? value.toFixed(2) : value.toString().trim();
  const neg = raw.startsWith("-");
  const abs = neg ? raw.slice(1) : raw;
  const [whole, frac = ""] = abs.split(".");
  const padded = (frac + "00").slice(0, 2);
  const cents = BigInt(whole || "0") * 100n + BigInt(padded);
  return neg ? -cents : cents;
}

export function centsToString(cents: bigint): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

export function centsToDecimal128(cents: bigint): Decimal128 {
  return Decimal128.fromString(centsToString(cents));
}
