import crypto from "crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDb } from "../../database/mongo.js";
import { requireAuth, requireOrgPermission } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { NotFoundError } from "../../shared/errors.js";
import { enforceBranchLimit, enforceUserLimit } from "../subscriptions/limits.js";
import { createInvitationRecord } from "./provisioning.service.js";
import {
  addMemberSchema,
  createBranchSchema,
  createOrganizationSchema,
  createRestaurantSchema,
  updateOrganizationSchema,
} from "./org.schema.js";
import { addOrganizationMember, createOrganizationRecord, formatOrganization } from "./org.service.js";

export const organizationsRouter = Router();

organizationsRouter.use(requireAuth);

organizationsRouter.post("/", validateBody(createOrganizationSchema), async (req, res, next) => {
  try {
    const org = await createOrganizationRecord(req.body, {
      id: req.authUser!.id,
      email: req.authUser!.email,
    });
    res.status(201).json(org);
  } catch (err) {
    next(err);
  }
});

organizationsRouter.get(
  "/:orgId/dashboard/",
  requireOrgPermission("organization.dashboard.view"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const org = await db.collection("organizations").findOne({ id: req.params.orgId });
      if (!org) throw new NotFoundError("Organization not found.");
      const formatted = await formatOrganization(org);
      const activity = await db
        .collection("audit_logs")
        .find({ organization_id: req.params.orgId })
        .sort({ created_at: -1 })
        .limit(15)
        .toArray();
      res.status(200).json({
        organization: formatted,
        metrics: {
          restaurants_count: formatted.restaurants_count,
          branches_count: formatted.branches_count,
          active_members_count: formatted.members_count,
          subscription_status: formatted.subscription_status,
          plan_name: formatted.plan_name,
        },
        recent_activity: activity.map((a) => ({
          id: a._id.toString(),
          actor_email: a.actor_email,
          event_type: a.action,
          resource_type: a.resource_type,
          resource_id: a.resource_id,
          description: a.action,
          timestamp: new Date(a.created_at).toISOString(),
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.patch(
  "/:orgId/",
  requireOrgPermission("organization.settings.manage"),
  validateBody(updateOrganizationSchema),
  async (req, res, next) => {
    try {
      const db = getDb();
      const updated = await db.collection("organizations").findOneAndUpdate(
        { id: req.params.orgId },
        { $set: { ...req.body, updated_at: new Date() } },
        { returnDocument: "after" }
      );
      if (!updated) throw new NotFoundError("Organization not found.");
      res.status(200).json(await formatOrganization(updated));
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.get(
  "/:orgId/restaurants/",
  requireOrgPermission("organization.dashboard.view"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const rows = await db
        .collection("restaurants")
        .find({ organization_id: req.params.orgId })
        .sort({ created_at: -1 })
        .toArray();
      res.status(200).json(
        rows.map((r) => ({
          id: r.id,
          organization: r.organization_id,
          name: r.name,
          slug: r.slug,
          restaurant_code: r.restaurant_code,
          cuisine_type: r.cuisine_type,
          contact_email: r.contact_email || "",
          status: r.status,
          branches_count: 0,
        }))
      );
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.post(
  "/:orgId/restaurants/",
  requireOrgPermission("organization.branches.manage"),
  validateBody(createRestaurantSchema),
  async (req, res, next) => {
    try {
      const db = getDb();
      const id = crypto.randomUUID();
      const now = new Date();
      const slug = `${req.body.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${crypto.randomBytes(2).toString("hex")}`;
      const doc = {
        _id: new ObjectId(),
        id,
        organization_id: req.params.orgId,
        name: req.body.name,
        slug,
        restaurant_code: `RST-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
        cuisine_type: req.body.cuisine_type,
        contact_email: req.body.contact_email,
        status: "active",
        created_at: now,
        updated_at: now,
      };
      await db.collection("restaurants").insertOne(doc);
      res.status(201).json({
        id,
        organization: doc.organization_id,
        name: doc.name,
        slug: doc.slug,
        restaurant_code: doc.restaurant_code,
        cuisine_type: doc.cuisine_type,
        contact_email: doc.contact_email,
        status: doc.status,
        branches_count: 0,
      });
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.get(
  "/:orgId/branches/",
  requireOrgPermission("organization.dashboard.view"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const rows = await db
        .collection("branches")
        .find({ organization_id: req.params.orgId })
        .sort({ created_at: -1 })
        .toArray();
      res.status(200).json(rows);
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.post(
  "/:orgId/branches/",
  requireOrgPermission("organization.branches.manage"),
  validateBody(createBranchSchema),
  async (req, res, next) => {
    try {
      const db = getDb();
      const orgId = String(req.params.orgId);
      await enforceBranchLimit(orgId);
      const id = crypto.randomUUID();
      const now = new Date();
      const doc = {
        _id: new ObjectId(),
        id,
        organization_id: orgId,
        restaurant_id: req.body.restaurant,
        name: req.body.name,
        code: req.body.code || `BR-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
        city: req.body.city,
        country: req.body.country,
        timezone: req.body.timezone,
        status: "active",
        created_at: now,
      };
      await db.collection("branches").insertOne(doc);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.get(
  "/:orgId/members/",
  requireOrgPermission("organization.users.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const members = await db
        .collection("organization_memberships")
        .find({ organization_id: req.params.orgId })
        .toArray();
      res.status(200).json(members);
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.post(
  "/:orgId/members/",
  requireOrgPermission("organization.users.manage"),
  validateBody(addMemberSchema),
  async (req, res, next) => {
    try {
      await enforceUserLimit(String(req.params.orgId));
      const member = await addOrganizationMember(String(req.params.orgId), req.body, {
        id: req.authUser!.id,
        email: req.authUser!.email,
      });
      res.status(201).json(member);
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.post(
  "/:orgId/invitations/",
  requireOrgPermission("organization.users.manage"),
  validateBody(addMemberSchema),
  async (req, res, next) => {
    try {
      const db = getDb();
      const orgId = String(req.params.orgId);
      await enforceUserLimit(orgId);
      const org = await db.collection("organizations").findOne({ id: orgId });
      if (!org) throw new NotFoundError("Organization not found.");
      const inv = await createInvitationRecord({
        organizationId: orgId,
        organizationName: String(org.name),
        email: req.body.email,
        fullName: req.body.full_name || req.body.email.split("@")[0],
        roleSlug: req.body.role_slug,
        isOwner: Boolean(req.body.is_owner),
        branchIds: req.body.branch_ids || [],
        invitedBy: req.authUser!.id,
        sendEmail: true,
      });
      res.status(201).json(inv.summary);
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.post(
  "/:orgId/context/",
  requireOrgPermission("organization.dashboard.view"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const org = await db.collection("organizations").findOne({ id: req.params.orgId });
      if (!org) throw new NotFoundError("Organization not found.");
      res.status(200).json({ status: "ok", organization_id: org.id });
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.post(
  "/:orgId/branches/:branchId/context/",
  requireOrgPermission("organization.dashboard.view"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const branch = await db
        .collection("branches")
        .findOne({ id: req.params.branchId, organization_id: req.params.orgId });
      if (!branch) throw new NotFoundError("Branch not found.");
      res.status(200).json({
        status: "ok",
        organization_id: req.params.orgId,
        branch_id: branch.id,
      });
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.get(
  "/:orgId/activity/",
  requireOrgPermission("organization.dashboard.view"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const activity = await db
        .collection("audit_logs")
        .find({ organization_id: req.params.orgId })
        .sort({ created_at: -1 })
        .limit(100)
        .toArray();
      res.status(200).json(
        activity.map((a) => ({
          id: a._id.toString(),
          actor_email: a.actor_email || "System",
          event_type: a.action || "event",
          resource_type: a.resource_type || "organization",
          resource_id: a.resource_id || "",
          description: a.action || "",
          timestamp: new Date(a.created_at || Date.now()).toISOString(),
        }))
      );
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.get(
  "/:orgId/roles/",
  requireOrgPermission("organization.dashboard.view"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const roles = await db
        .collection("roles")
        .find({ $or: [{ organization_id: req.params.orgId }, { scope: "organization" }] })
        .toArray();
      res.status(200).json(roles);
    } catch (err) {
      next(err);
    }
  }
);
