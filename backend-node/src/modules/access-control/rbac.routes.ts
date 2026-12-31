import crypto from "crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "../../database/mongo.js";
import { requireAuth, requireOrgPermission } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../shared/errors.js";
import { recordAuditEvent } from "../audit/audit.service.js";
import {
  DEFAULT_BRANCH_USER_PERMISSIONS,
  DEFAULT_ORG_ADMIN_PERMISSIONS,
} from "./permissions.js";

const createRoleSchema = z.object({
  name: z.string().min(2).max(120),
  permissions: z.array(z.string()).min(1),
});

const assignRoleSchema = z.object({
  user_id: z.string().min(1),
  role_id: z.string().min(1),
});

export const rbacRouter = Router();
rbacRouter.use(requireAuth);

rbacRouter.get(
  "/organizations/:orgId/roles/",
  requireOrgPermission("organization.users.manage"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const roles = await db
        .collection("roles")
        .find({
          $or: [{ organization_id: req.params.orgId }, { scope: "organization", is_system: true }],
        })
        .toArray();
      res.status(200).json(roles);
    } catch (err) {
      next(err);
    }
  }
);

rbacRouter.post(
  "/organizations/:orgId/roles/",
  requireOrgPermission("organization.users.manage"),
  validateBody(createRoleSchema),
  async (req, res, next) => {
    try {
      const db = getDb();
      const disallowed = (req.body.permissions as string[]).filter((p) => p.startsWith("platform."));
      if (disallowed.length > 0) {
        throw new ForbiddenError("Organization roles cannot grant platform-level permissions.");
      }

      const id = crypto.randomUUID();
      const slug = `${req.body.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${crypto.randomBytes(2).toString("hex")}`;
      const doc = {
        _id: new ObjectId(),
        id,
        name: req.body.name,
        slug,
        scope: "organization",
        organization_id: String(req.params.orgId),
        permissions: req.body.permissions,
        is_system: false,
        created_at: new Date(),
      };
      await db.collection("roles").insertOne(doc);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

rbacRouter.post(
  "/organizations/:orgId/assign-role/",
  requireOrgPermission("organization.users.manage"),
  validateBody(assignRoleSchema),
  async (req, res, next) => {
    try {
      const db = getDb();
      const role = await db.collection("roles").findOne({ id: req.body.role_id });
      if (!role) throw new NotFoundError("Role not found.");
      if (role.scope === "platform") {
        throw new ForbiddenError("Cannot assign platform-level roles inside an organization.");
      }
      if (role.organization_id && role.organization_id !== req.params.orgId) {
        throw new ForbiddenError("Role belongs to another organization.");
      }

      const membership = await db.collection("organization_memberships").findOne({
        organization_id: String(req.params.orgId),
        user_id: req.body.user_id,
      });
      if (!membership) {
        throw new ConflictError("User must be an organization member before role assignment.");
      }

      const assignmentId = crypto.randomUUID();
      await db.collection("user_role_assignments").updateOne(
        {
          user_id: req.body.user_id,
          role_id: String(role.id),
          organization_id: String(req.params.orgId),
        },
        {
          $setOnInsert: {
            _id: new ObjectId(),
            id: assignmentId,
            user_id: req.body.user_id,
            role_id: String(role.id),
            organization_id: String(req.params.orgId),
            assigned_at: new Date(),
          },
        },
        { upsert: true }
      );

      await recordAuditEvent({
        actor_id: req.authUser!.id,
        actor_email: req.authUser!.email,
        action: "role_assigned",
        resource_type: "user_role_assignment",
        resource_id: assignmentId,
        organization_id: String(req.params.orgId),
        metadata: { target_user_id: req.body.user_id, role_id: role.id },
      });

      res.status(201).json({
        id: assignmentId,
        user_id: req.body.user_id,
        role_id: role.id,
        organization_id: String(req.params.orgId),
      });
    } catch (err) {
      next(err);
    }
  }
);

export { DEFAULT_BRANCH_USER_PERMISSIONS, DEFAULT_ORG_ADMIN_PERMISSIONS };
