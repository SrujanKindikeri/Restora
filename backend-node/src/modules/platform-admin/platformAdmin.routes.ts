import crypto from "crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { checkMongoHealth, getDb } from "../../database/mongo.js";
import { requireAuth, requirePlatformPermission } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { NotFoundError } from "../../shared/errors.js";
import { DEFAULT_PLATFORM_PERMISSIONS } from "../access-control/permissions.js";
import { recordAuditEvent } from "../audit/audit.service.js";
import { formatUserSummary } from "../auth/auth.service.js";
import { createOrganizationSchema, updateOrganizationSchema } from "../organizations/org.schema.js";
import { createOrganizationRecord, formatOrganization } from "../organizations/org.service.js";
import { createInvitationRecord, provisionFullOrganization } from "../organizations/provisioning.service.js";
import { enforceBranchLimit, enforceUserLimit } from "../subscriptions/limits.js";

export const platformAdminRouter = Router();
platformAdminRouter.use(requireAuth);

platformAdminRouter.get(
  "/overview/",
  requirePlatformPermission("platform.dashboard.view"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const [
        totalOrgs,
        suspendedOrgs,
        totalRestaurants,
        totalBranches,
        totalUsers,
        activeSubs,
        trialSubs,
        failedLogins,
        recentActivity,
        recentSecurity,
        mongoHealth,
      ] = await Promise.all([
        db.collection("organizations").countDocuments({}),
        db.collection("organizations").countDocuments({ status: "suspended" }),
        db.collection("restaurants").countDocuments({}),
        db.collection("branches").countDocuments({}),
        db.collection("users").countDocuments({}),
        db.collection("organization_subscriptions").countDocuments({ status: "active" }),
        db.collection("organization_subscriptions").countDocuments({ status: "trial" }),
        db.collection("login_attempts").countDocuments({ success: false }),
        db.collection("audit_logs").find({}).sort({ created_at: -1 }).limit(12).toArray(),
        db.collection("login_attempts").find({ success: false }).sort({ created_at: -1 }).limit(8).toArray(),
        checkMongoHealth(),
      ]);

      res.status(200).json({
        range_days: 30,
        metrics: {
          total_organizations: totalOrgs,
          suspended_organizations: suspendedOrgs,
          total_restaurants: totalRestaurants,
          total_branches: totalBranches,
          total_users: totalUsers,
          active_subscriptions: activeSubs,
          trial_subscriptions: trialSubs,
          monthly_recurring_revenue: 0,
          failed_login_attempts: failedLogins,
          computed_at: new Date().toISOString(),
        },
        system_health: {
          api: { status: mongoHealth.status === "healthy" ? "healthy" : "degraded" },
          mongodb: mongoHealth,
          redis: { status: "offline", detail: "Optional for local dev" },
          celery: { status: "offline", detail: "BullMQ worker optional" },
        },
        recent_activity: recentActivity.map((a) => ({
          id: a._id.toString(),
          actor_email: a.actor_email || null,
          action: String(a.action || "event"),
          resource_type: String(a.resource_type || "system"),
          resource_id: String(a.resource_id || ""),
          severity: String(a.severity || "info"),
          created_at: new Date(a.created_at).toISOString(),
        })),
        recent_security_events: recentSecurity.map((e) => ({
          id: e._id.toString(),
          email: String(e.email || "unknown"),
          success: Boolean(e.success),
          failure_reason: String(e.failure_reason || "Invalid credentials"),
          ip_address: e.ip_address || null,
          attempted_at: new Date(e.created_at).toISOString(),
        })),
        plan_breakdown: [],
        org_status_breakdown:
          totalOrgs > 0
            ? [
                { status: "active", count: Math.max(0, totalOrgs - suspendedOrgs) },
                { status: "suspended", count: suspendedOrgs },
              ].filter((s) => s.count > 0)
            : [],
      });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/organizations/",
  requirePlatformPermission("platform.organizations.view"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const filter: Record<string, unknown> = {};
      if (typeof req.query.status === "string" && req.query.status) filter.status = req.query.status;
      if (typeof req.query.search === "string" && req.query.search) {
        filter.name = { $regex: req.query.search, $options: "i" };
      }
      const docs = await db.collection("organizations").find(filter).sort({ created_at: -1 }).toArray();
      const results = await Promise.all(docs.map((d) => formatOrganization(d)));
      res.status(200).json({ count: results.length, next: null, previous: null, results });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/organizations/:id/",
  requirePlatformPermission("platform.organizations.view"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const orgId = String(req.params.id);
      const doc = await db.collection("organizations").findOne({ id: orgId });
      if (!doc) throw new NotFoundError("Organization not found.");
      const [formatted, restaurants, branches, memberships, invitations, sub, roles, activity] =
        await Promise.all([
          formatOrganization(doc),
          db.collection("restaurants").find({ organization_id: orgId }).toArray(),
          db.collection("branches").find({ organization_id: orgId }).toArray(),
          db.collection("organization_memberships").find({ organization_id: orgId }).toArray(),
          db.collection("invitations").find({ organization_id: orgId }).sort({ created_at: -1 }).toArray(),
          db.collection("organization_subscriptions").findOne({ organization_id: orgId }),
          db.collection("roles").find({ $or: [{ organization_id: orgId }, { scope: "organization" }] }).toArray(),
          db.collection("audit_logs").find({ organization_id: orgId }).sort({ created_at: -1 }).limit(25).toArray(),
        ]);

      const members = [];
      for (const m of memberships) {
        const u = await db.collection("users").findOne({ _id: new ObjectId(String(m.user_id)) }).catch(() => null);
        members.push({
          id: m.id,
          user: m.user_id,
          user_email: u ? String(u.email) : "",
          user_name: u ? String(u.full_name) : "",
          status: m.status,
          is_owner: Boolean(m.is_owner),
          branch_ids: m.branch_ids || [],
          joined_at: m.joined_at,
        });
      }

      const restaurantsWithCounts = restaurants.map((r) => ({
        ...r,
        branches_count: branches.filter((b) => String(b.restaurant_id || b.restaurant) === String(r.id)).length,
      }));

      res.status(200).json({
        ...formatted,
        restaurants: restaurantsWithCounts,
        branches,
        members,
        invitations: invitations.map((i) => ({
          id: i.id,
          email: i.email,
          full_name: i.full_name,
          role_slug: i.role_slug,
          is_owner: Boolean(i.is_owner),
          status: i.status,
          expires_at: i.expires_at,
        })),
        subscription_detail: sub || null,
        roles,
        recent_activity: activity.map((a) => ({
          id: a._id.toString(),
          actor_email: a.actor_email || null,
          action: a.action,
          resource_type: a.resource_type,
          resource_id: a.resource_id,
          severity: a.severity || "info",
          created_at: new Date(a.created_at).toISOString(),
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

const provisionSchema = z.object({
  organization: z.object({
    name: z.string().min(2).max(140),
    contact_email: z.string().email(),
    phone: z.string().optional().default(""),
    country: z.string().optional().default("India"),
    timezone: z.string().optional().default("UTC"),
    default_currency: z.string().optional().default("USD"),
    status: z.enum(["active", "trial"]).optional().default("active"),
  }),
  restaurant: z.object({
    name: z.string().min(2).max(140),
    cuisine_type: z.string().optional().default("Multi-Cuisine"),
    logo_url: z.string().optional().default(""),
    tax_rate_percent: z.number().min(0).max(50).optional().default(5),
    operating_hours: z.string().optional().default("09:00 - 23:00"),
  }),
  branches: z
    .array(
      z.object({
        name: z.string().min(2),
        city: z.string().optional().default(""),
        country: z.string().optional().default("India"),
        timezone: z.string().optional().default("UTC"),
        phone: z.string().optional().default(""),
        manager_name: z.string().optional().default(""),
        operating_hours: z.string().optional().default("09:00 - 23:00"),
      })
    )
    .min(1),
  subscription: z.object({
    plan_code: z.string().optional().default("growth"),
    status: z.enum(["active", "trial"]).optional().default("active"),
    duration_days: z.number().int().positive().optional().default(30),
    max_branches: z.number().int().positive().optional().default(10),
    max_users: z.number().int().positive().optional().default(50),
    features: z.array(z.string()).optional(),
  }),
  owner: z.object({
    email: z.string().email(),
    full_name: z.string().min(2),
    send_email: z.boolean().optional().default(true),
  }),
});

platformAdminRouter.post(
  "/organizations/provision/",
  requirePlatformPermission("platform.organizations.manage"),
  validateBody(provisionSchema),
  async (req, res, next) => {
    try {
      const result = await provisionFullOrganization(req.body, {
        id: req.authUser!.id,
        email: req.authUser!.email,
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.patch(
  "/organizations/:id/",
  requirePlatformPermission("platform.organizations.manage"),
  validateBody(updateOrganizationSchema),
  async (req, res, next) => {
    try {
      const db = getDb();
      const doc = await db.collection("organizations").findOneAndUpdate(
        { id: String(req.params.id) },
        { $set: { ...req.body, updated_at: new Date() } },
        { returnDocument: "after" }
      );
      if (!doc) throw new NotFoundError("Organization not found.");
      res.status(200).json(await formatOrganization(doc));
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/organizations/:id/archive/",
  requirePlatformPermission("platform.organizations.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const doc = await db.collection("organizations").findOneAndUpdate(
        { id: String(req.params.id) },
        { $set: { status: "archived", archived_at: new Date(), updated_at: new Date() } },
        { returnDocument: "after" }
      );
      if (!doc) throw new NotFoundError("Organization not found.");
      await recordAuditEvent({
        actor_id: req.authUser!.id,
        actor_email: req.authUser!.email,
        action: "organization_archived",
        resource_type: "organization",
        resource_id: String(req.params.id),
      });
      res.status(200).json(await formatOrganization(doc));
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/organizations/:id/branches/",
  requirePlatformPermission("platform.branches.manage"),
  validateBody(
    z.object({
      restaurant: z.string().min(1),
      name: z.string().min(2),
      city: z.string().optional().default(""),
      country: z.string().optional().default("India"),
      timezone: z.string().optional().default("UTC"),
      phone: z.string().optional().default(""),
      manager_name: z.string().optional().default(""),
      operating_hours: z.string().optional().default("09:00 - 23:00"),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const orgId = String(req.params.id);
      await enforceBranchLimit(orgId);
      const doc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: orgId,
        organization: orgId,
        restaurant_id: req.body.restaurant,
        restaurant: req.body.restaurant,
        name: req.body.name,
        code: `BR-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
        city: req.body.city,
        country: req.body.country,
        timezone: req.body.timezone,
        phone: req.body.phone,
        manager_name: req.body.manager_name || null,
        operating_hours: req.body.operating_hours,
        status: "active",
        created_at: new Date(),
      };
      await db.collection("branches").insertOne(doc);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/organizations/:id/subscription/",
  requirePlatformPermission("platform.subscriptions.manage"),
  validateBody(
    z.object({
      plan_code: z.string().min(2),
      status: z.enum(["active", "trial", "suspended", "expired"]),
      max_branches: z.number().int().positive(),
      max_users: z.number().int().positive(),
      duration_days: z.number().int().positive().optional().default(30),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const orgId = String(req.params.id);
      const now = new Date();
      const sub = await db.collection("organization_subscriptions").findOneAndUpdate(
        { organization_id: orgId },
        {
          $set: {
            plan_code: req.body.plan_code,
            plan_name: req.body.plan_code.charAt(0).toUpperCase() + req.body.plan_code.slice(1),
            status: req.body.status,
            max_branches: req.body.max_branches,
            max_users: req.body.max_users,
            expires_at: new Date(now.getTime() + req.body.duration_days * 24 * 60 * 60 * 1000),
            updated_at: now,
          },
          $setOnInsert: { _id: new ObjectId(), id: crypto.randomUUID(), organization_id: orgId, started_at: now },
        },
        { upsert: true, returnDocument: "after" }
      );
      res.status(200).json(sub);
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/organizations/:id/invitations/",
  requirePlatformPermission("platform.users.manage"),
  validateBody(z.object({ email: z.string().email(), full_name: z.string().min(2), is_owner: z.boolean().optional().default(false) })),
  async (req, res, next) => {
    try {
      const db = getDb();
      const orgId = String(req.params.id);
      await enforceUserLimit(orgId);
      const org = await db.collection("organizations").findOne({ id: orgId });
      if (!org) throw new NotFoundError("Organization not found.");
      const inv = await createInvitationRecord({
        organizationId: orgId,
        organizationName: String(org.name),
        email: req.body.email,
        fullName: req.body.full_name,
        isOwner: req.body.is_owner,
        invitedBy: req.authUser!.id,
      });
      res.status(201).json(inv.summary);
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/invitations/:id/revoke/",
  requirePlatformPermission("platform.users.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const inv = await db.collection("invitations").findOneAndUpdate(
        { id: String(req.params.id), status: "pending" },
        { $set: { status: "revoked", revoked_at: new Date() } },
        { returnDocument: "after" }
      );
      if (!inv) throw new NotFoundError("Pending invitation not found.");
      res.status(200).json({ id: inv.id, status: inv.status });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/organizations/",
  requirePlatformPermission("platform.organizations.manage"),
  validateBody(createOrganizationSchema),
  async (req, res, next) => {
    try {
      const org = await createOrganizationRecord(req.body, {
        id: req.authUser!.id,
        email: req.authUser!.email,
      });
      res.status(201).json(org);
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/organizations/:id/suspend/",
  requirePlatformPermission("platform.organizations.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const doc = await db.collection("organizations").findOneAndUpdate(
        { id: String(req.params.id) },
        { $set: { status: "suspended", updated_at: new Date() } },
        { returnDocument: "after" }
      );
      if (!doc) throw new NotFoundError("Organization not found.");
      await recordAuditEvent({
        actor_id: req.authUser!.id,
        actor_email: req.authUser!.email,
        action: "organization_suspended",
        resource_type: "organization",
        resource_id: String(req.params.id),
      });
      res.status(200).json(await formatOrganization(doc));
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/organizations/:id/activate/",
  requirePlatformPermission("platform.organizations.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const doc = await db.collection("organizations").findOneAndUpdate(
        { id: String(req.params.id) },
        { $set: { status: "active", updated_at: new Date() } },
        { returnDocument: "after" }
      );
      if (!doc) throw new NotFoundError("Organization not found.");
      res.status(200).json(await formatOrganization(doc));
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/restaurants/",
  requirePlatformPermission("platform.restaurants.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const filter: Record<string, unknown> = {};
      if (typeof req.query.organization === "string" && req.query.organization) {
        filter.organization_id = req.query.organization;
      }
      if (typeof req.query.status === "string" && req.query.status) {
        filter.status = req.query.status;
      }
      if (typeof req.query.search === "string" && req.query.search) {
        filter.name = { $regex: req.query.search, $options: "i" };
      }
      const rows = await db.collection("restaurants").find(filter).sort({ created_at: -1 }).toArray();
      res.status(200).json({ count: rows.length, next: null, previous: null, results: rows });
    } catch (err) {
      next(err);
    }
  }
);

const createOrgRestaurantSchema = z.object({
  idempotency_key: z.string().min(4).optional(),
  name: z.string().min(2).max(140),
  logo_url: z.string().optional().default(""),
  cuisine_type: z.string().optional().default("Multi-Cuisine"),
  business_type: z.string().optional().default("Dine-in & Takeout"),
  description: z.string().optional().default(""),
  contact_email: z.string().email().optional().or(z.literal("")).default(""),
  phone: z.string().optional().default(""),
  address: z.string().optional().default(""),
  currency: z.string().optional().default("USD"),
  timezone: z.string().optional().default("UTC"),
  tax_rate_percent: z.number().min(0).max(50).optional().default(5),
  tax_inclusive: z.boolean().optional().default(false),
  operating_hours: z.string().optional().default("09:00 - 23:00"),
  initial_branch: z
    .object({
      name: z.string().min(2),
      city: z.string().optional().default(""),
      phone: z.string().optional().default(""),
      manager_name: z.string().optional().default(""),
      operating_hours: z.string().optional().default("09:00 - 23:00"),
    })
    .optional(),
});

platformAdminRouter.post(
  "/organizations/:id/restaurants/",
  requirePlatformPermission("platform.restaurants.manage"),
  validateBody(createOrgRestaurantSchema),
  async (req, res, next) => {
    try {
      const db = getDb();
      const orgId = String(req.params.id);
      const org = await db.collection("organizations").findOne({ id: orgId });
      if (!org) throw new NotFoundError("Organization not found.");

      const idempKey = req.body.idempotency_key || `rst-${crypto.randomUUID()}`;
      const existing = await db
        .collection("restaurants")
        .findOne({ organization_id: orgId, idempotency_key: idempKey });
      if (existing) {
        res.status(200).json(existing);
        return;
      }

      if (req.body.initial_branch) {
        await enforceBranchLimit(orgId);
      }

      const restId = crypto.randomUUID();
      const now = new Date();
      const restDoc = {
        _id: new ObjectId(),
        id: restId,
        idempotency_key: idempKey,
        organization_id: orgId,
        organization: orgId,
        organization_name: String(org.name),
        name: req.body.name.trim(),
        slug: `${req.body.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${crypto.randomBytes(2).toString("hex")}`,
        restaurant_code: `RST-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
        logo_url: req.body.logo_url,
        cuisine_type: req.body.cuisine_type,
        business_type: req.body.business_type,
        description: req.body.description,
        contact_email: req.body.contact_email,
        phone: req.body.phone,
        address: req.body.address,
        currency: req.body.currency || String(org.default_currency || "USD"),
        timezone: req.body.timezone || String(org.timezone || "UTC"),
        tax_rate_percent: req.body.tax_rate_percent,
        tax_inclusive: req.body.tax_inclusive,
        operating_hours: req.body.operating_hours,
        status: "active",
        branches_count: req.body.initial_branch ? 1 : 0,
        created_at: now,
        updated_at: now,
      };
      await db.collection("restaurants").insertOne(restDoc);

      if (req.body.initial_branch) {
        const br = req.body.initial_branch;
        await db.collection("branches").insertOne({
          _id: new ObjectId(),
          id: crypto.randomUUID(),
          organization_id: orgId,
          organization: orgId,
          restaurant_id: restId,
          restaurant: restId,
          restaurant_name: restDoc.name,
          name: br.name.trim(),
          code: `BR-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
          city: br.city,
          country: String(org.country || ""),
          timezone: restDoc.timezone,
          phone: br.phone,
          manager_name: br.manager_name || null,
          operating_hours: br.operating_hours || restDoc.operating_hours,
          status: "active",
          created_at: now,
        });
      }

      await recordAuditEvent({
        actor_id: req.authUser!.id,
        actor_email: req.authUser!.email,
        action: "restaurant_created",
        resource_type: "restaurant",
        resource_id: restId,
        organization_id: orgId,
        metadata: { name: restDoc.name, has_initial_branch: Boolean(req.body.initial_branch) },
      });

      res.status(201).json(restDoc);
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/restaurants/:restId/",
  requirePlatformPermission("platform.restaurants.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const rest = await db.collection("restaurants").findOne({ id: String(req.params.restId) });
      if (!rest) throw new NotFoundError("Restaurant not found.");
      const branches = await db
        .collection("branches")
        .find({ $or: [{ restaurant_id: rest.id }, { restaurant: rest.id }] })
        .toArray();
      res.status(200).json({ ...rest, branches, branches_count: branches.length });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.patch(
  "/restaurants/:restId/",
  requirePlatformPermission("platform.restaurants.manage"),
  validateBody(createOrgRestaurantSchema.partial()),
  async (req, res, next) => {
    try {
      const db = getDb();
      const updated = await db.collection("restaurants").findOneAndUpdate(
        { id: String(req.params.restId) },
        { $set: { ...req.body, updated_at: new Date() } },
        { returnDocument: "after" }
      );
      if (!updated) throw new NotFoundError("Restaurant not found.");
      res.status(200).json(updated);
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/restaurants/:restId/activate/",
  requirePlatformPermission("platform.restaurants.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const updated = await db.collection("restaurants").findOneAndUpdate(
        { id: String(req.params.restId) },
        { $set: { status: "active", updated_at: new Date() } },
        { returnDocument: "after" }
      );
      if (!updated) throw new NotFoundError("Restaurant not found.");
      res.status(200).json(updated);
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/restaurants/:restId/suspend/",
  requirePlatformPermission("platform.restaurants.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const updated = await db.collection("restaurants").findOneAndUpdate(
        { id: String(req.params.restId) },
        { $set: { status: "suspended", updated_at: new Date() } },
        { returnDocument: "after" }
      );
      if (!updated) throw new NotFoundError("Restaurant not found.");
      res.status(200).json(updated);
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/restaurants/",
  requirePlatformPermission("platform.restaurants.manage"),
  validateBody(z.object({ organization: z.string().min(1), name: z.string().min(2), cuisine_type: z.string().optional().default("Multi-Cuisine") })),
  async (req, res, next) => {
    try {
      const db = getDb();
      const id = crypto.randomUUID();
      const doc = {
        _id: new ObjectId(),
        id,
        organization_id: req.body.organization,
        organization: req.body.organization,
        name: req.body.name,
        slug: `${req.body.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${crypto.randomBytes(2).toString("hex")}`,
        cuisine_type: req.body.cuisine_type,
        status: "active",
        branches_count: 0,
        created_at: new Date(),
      };
      await db.collection("restaurants").insertOne(doc);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/branches/",
  requirePlatformPermission("platform.branches.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.collection("branches").find({}).sort({ created_at: -1 }).toArray();
      res.status(200).json({ count: rows.length, next: null, previous: null, results: rows });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/users/",
  requirePlatformPermission("platform.users.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const docs = await db.collection("users").find({}).sort({ created_at: -1 }).limit(100).toArray();
      const results = await Promise.all(docs.map((u) => formatUserSummary(u)));
      res.status(200).json({ count: results.length, next: null, previous: null, results });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/users/:id/",
  requirePlatformPermission("platform.users.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const oid = new ObjectId(String(req.params.id));
      const user = await db.collection("users").findOne({ _id: oid });
      if (!user) throw new NotFoundError("User not found.");
      const [summary, sessions, loginHistory] = await Promise.all([
        formatUserSummary(user),
        db.collection("refresh_sessions").find({ user_id: String(req.params.id), is_active: true }).toArray(),
        db.collection("login_attempts").find({ email: user.email }).sort({ created_at: -1 }).limit(20).toArray(),
      ]);
      res.status(200).json({
        ...summary,
        sessions: sessions.map((s) => ({ ...s, id: s.family_id })),
        login_history: loginHistory.map((l) => ({ ...l, id: l._id.toString() })),
      });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/users/:id/activate/",
  requirePlatformPermission("platform.users.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const oid = new ObjectId(String(req.params.id));
      const user = await db.collection("users").findOneAndUpdate(
        { _id: oid },
        { $set: { is_active: true, status: "active", updated_at: new Date() } },
        { returnDocument: "after" }
      );
      if (!user) throw new NotFoundError("User not found.");
      res.status(200).json(await formatUserSummary(user));
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/users/:id/deactivate/",
  requirePlatformPermission("platform.users.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const oid = new ObjectId(String(req.params.id));
      const user = await db.collection("users").findOneAndUpdate(
        { _id: oid },
        { $set: { is_active: false, status: "deactivated", updated_at: new Date() } },
        { returnDocument: "after" }
      );
      if (!user) throw new NotFoundError("User not found.");
      await db.collection("refresh_sessions").updateMany(
        { user_id: String(req.params.id), is_active: true },
        { $set: { is_active: false, revoked_at: new Date(), revocation_reason: "user_deactivated" } }
      );
      res.status(200).json(await formatUserSummary(user));
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/users/:id/revoke-sessions/",
  requirePlatformPermission("platform.users.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const result = await db.collection("refresh_sessions").updateMany(
        { user_id: String(req.params.id), is_active: true },
        { $set: { is_active: false, revoked_at: new Date(), revocation_reason: "admin_revoked" } }
      );
      res.status(200).json({ revoked_count: result.modifiedCount });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/administrators/",
  requirePlatformPermission("platform.administrators.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const docs = await db.collection("users").find({ access_level: "platform_super_admin" }).toArray();
      const results = await Promise.all(docs.map((u) => formatUserSummary(u)));
      res.status(200).json({ count: results.length, next: null, previous: null, results });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/roles/",
  requirePlatformPermission("platform.roles.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const roles = await db.collection("roles").find({}).toArray();
      res.status(200).json({ count: roles.length, next: null, previous: null, results: roles });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/permissions/",
  requirePlatformPermission("platform.roles.manage"),
  (_req, res) => {
    res.status(200).json(
      DEFAULT_PLATFORM_PERMISSIONS.map((code) => ({
        code,
        scope: "platform",
        description: code,
      }))
    );
  }
);

platformAdminRouter.get(
  "/plans/",
  requirePlatformPermission("platform.subscriptions.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const plans = await db.collection("subscription_plans").find({}).toArray();
      res.status(200).json({ count: plans.length, next: null, previous: null, results: plans });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/subscriptions/",
  requirePlatformPermission("platform.subscriptions.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const subs = await db.collection("organization_subscriptions").find({}).toArray();
      res.status(200).json({ count: subs.length, next: null, previous: null, results: subs });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/billing-records/",
  requirePlatformPermission("platform.subscriptions.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const recs = await db.collection("billing_records").find({}).toArray();
      res.status(200).json({ count: recs.length, next: null, previous: null, results: recs });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/analytics/",
  requirePlatformPermission("platform.analytics.view"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const [totalOrgs, totalRestaurants, totalBranches, totalUsers] = await Promise.all([
        db.collection("organizations").countDocuments({}),
        db.collection("restaurants").countDocuments({}),
        db.collection("branches").countDocuments({}),
        db.collection("users").countDocuments({}),
      ]);
      res.status(200).json({
        metrics: {
          total_organizations: totalOrgs,
          suspended_organizations: 0,
          total_restaurants: totalRestaurants,
          total_branches: totalBranches,
          total_users: totalUsers,
          active_subscriptions: 0,
          trial_subscriptions: 0,
          monthly_recurring_revenue: 0,
          failed_login_attempts: 0,
          computed_at: new Date().toISOString(),
          source: "mongodb_live",
        },
        outbox_published: 0,
        outbox_pending: 0,
        plans_summary: [],
      });
    } catch (err) {
      next(err);
    }
  }
);

const liveOpsHandler = async (_req: unknown, res: { status: (c: number) => { json: (b: unknown) => void } }, next: (e: unknown) => void) => {
  try {
    const mongo = await checkMongoHealth();
    res.status(200).json({
      services: {
        api: { status: mongo.status === "healthy" ? "healthy" : "degraded" },
        mongodb: mongo,
        redis: { status: "offline" },
        celery: { status: "offline" },
      },
      outbox: { pending: 0, published: 0, failed: 0 },
      recent_failures: [],
      checked_at: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
};

platformAdminRouter.get("/live-operations/", requirePlatformPermission("platform.monitoring.view"), liveOpsHandler);
platformAdminRouter.get("/monitoring/health/", requirePlatformPermission("platform.monitoring.view"), liveOpsHandler);

platformAdminRouter.get(
  "/security/",
  requirePlatformPermission("platform.security.view"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const [activeSessions, failedAttempts, allAttempts, securityAudits] = await Promise.all([
        db.collection("refresh_sessions").find({ is_active: true }).sort({ created_at: -1 }).limit(50).toArray(),
        db.collection("login_attempts").find({ success: false }).sort({ created_at: -1 }).limit(50).toArray(),
        db.collection("login_attempts").find({}).sort({ created_at: -1 }).limit(50).toArray(),
        db.collection("audit_logs").find({}).sort({ created_at: -1 }).limit(50).toArray(),
      ]);
      res.status(200).json({
        summary: {
          active_sessions: activeSessions.length,
          failed_logins_24h: failedAttempts.length,
          locked_accounts: 0,
        },
        login_attempts: allAttempts.map((a) => ({ ...a, id: a._id.toString(), attempted_at: a.created_at })),
        failed_attempts: failedAttempts.map((a) => ({ ...a, id: a._id.toString(), attempted_at: a.created_at })),
        active_sessions: activeSessions.map((s) => ({ ...s, id: s.family_id })),
        security_audit_logs: securityAudits.map((l) => ({ ...l, id: l._id.toString() })),
      });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/security/sessions/:sessionId/revoke/",
  requirePlatformPermission("platform.security.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      await db.collection("refresh_sessions").updateMany(
        { family_id: String(req.params.sessionId), is_active: true },
        { $set: { is_active: false, revoked_at: new Date(), revocation_reason: "admin_revoked" } }
      );
      res.status(200).json({ detail: "Session revoked." });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/login-activity/",
  requirePlatformPermission("platform.security.view"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.collection("login_attempts").find({}).sort({ created_at: -1 }).limit(100).toArray();
      res.status(200).json({
        count: rows.length,
        next: null,
        previous: null,
        results: rows.map((r) => ({ ...r, id: r._id.toString(), attempted_at: r.created_at })),
      });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/audit-logs/",
  requirePlatformPermission("platform.audit.view"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const logs = await db.collection("audit_logs").find({}).sort({ created_at: -1 }).limit(100).toArray();
      res.status(200).json({
        count: logs.length,
        next: null,
        previous: null,
        results: logs.map((l) => ({
          id: l._id.toString(),
          actor_email: l.actor_email || null,
          action: String(l.action || ""),
          resource_type: String(l.resource_type || ""),
          resource_id: String(l.resource_id || ""),
          severity: String(l.severity || "info"),
          created_at: new Date(l.created_at).toISOString(),
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

const featureFlagSchema = z.object({
  key: z.string().min(2).max(80),
  name: z.string().min(2).max(140),
  enabled: z.boolean(),
});

platformAdminRouter.get(
  "/feature-flags/",
  requirePlatformPermission("platform.feature_flags.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const flags = await db.collection("feature_flags").find({}).toArray();
      res.status(200).json({ count: flags.length, next: null, previous: null, results: flags });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/feature-flags/",
  requirePlatformPermission("platform.feature_flags.manage"),
  validateBody(featureFlagSchema),
  async (req, res, next) => {
    try {
      const db = getDb();
      const doc = {
        id: crypto.randomUUID(),
        key: req.body.key,
        name: req.body.name,
        enabled: req.body.enabled,
        updated_by: req.authUser!.id,
        updated_at: new Date(),
      };
      await db.collection("feature_flags").updateOne({ key: req.body.key }, { $set: doc }, { upsert: true });
      res.status(200).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.post(
  "/feature-flags/:id/toggle/",
  requirePlatformPermission("platform.feature_flags.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const flag = await db.collection("feature_flags").findOne({ id: String(req.params.id) });
      if (!flag) throw new NotFoundError("Feature flag not found.");
      const updated = await db.collection("feature_flags").findOneAndUpdate(
        { id: String(req.params.id) },
        { $set: { enabled: !flag.enabled, updated_at: new Date() } },
        { returnDocument: "after" }
      );
      res.status(200).json(updated);
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/notifications/",
  requirePlatformPermission("platform.notifications.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.collection("platform_notifications").find({}).sort({ created_at: -1 }).toArray();
      res.status(200).json({ count: rows.length, next: null, previous: null, results: rows });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/announcements/",
  requirePlatformPermission("platform.announcements.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.collection("platform_announcements").find({}).sort({ created_at: -1 }).toArray();
      res.status(200).json({ count: rows.length, next: null, previous: null, results: rows });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/support-tickets/",
  requirePlatformPermission("platform.notifications.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.collection("support_tickets").find({}).sort({ created_at: -1 }).toArray();
      res.status(200).json({ count: rows.length, next: null, previous: null, results: rows });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/settings/",
  requirePlatformPermission("platform.settings.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.collection("system_settings").find({}).toArray();
      res.status(200).json({ count: rows.length, next: null, previous: null, results: rows });
    } catch (err) {
      next(err);
    }
  }
);

platformAdminRouter.get(
  "/maintenance/",
  requirePlatformPermission("platform.maintenance.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const setting = await db.collection("system_settings").findOne({ key: "maintenance_mode" });
      res.status(200).json(setting?.value || { enabled: false });
    } catch (err) {
      next(err);
    }
  }
);
