import crypto from "crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "../../database/mongo.js";
import { requireAuth, requirePlatformPermission } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { resolveWorkspaceScope } from "../workspace/scope.js";

export const enterpriseRouter = Router();
enterpriseRouter.use(requireAuth);

enterpriseRouter.get("/workflows/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    res.status(200).json(await db.collection("workflow_rules").find({ organization_id: scope.orgId }).toArray());
  } catch (err) {
    next(err);
  }
});

enterpriseRouter.post(
  "/workflows/",
  validateBody(z.object({ name: z.string().min(2), trigger_event: z.string().min(2), action_type: z.string().min(2) })),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      const doc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: scope.orgId,
        name: req.body.name,
        trigger_event: req.body.trigger_event,
        action_type: req.body.action_type,
        is_active: true,
        created_at: new Date(),
      };
      await db.collection("workflow_rules").insertOne(doc);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

enterpriseRouter.get("/saved-reports/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    res.status(200).json(await db.collection("saved_reports").find({ organization_id: scope.orgId }).toArray());
  } catch (err) {
    next(err);
  }
});

enterpriseRouter.get("/system-config/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const items = await db
      .collection("system_configurations")
      .find({ organization_id: scope.orgId })
      .toArray();
    res.status(200).json(
      items.map((c) => ({
        id: String(c.id || c._id),
        key: String(c.key || "default"),
        value: c.value ?? {},
        version: Number(c.version || 1),
        scope: String(c.scope || "organization"),
      }))
    );
  } catch (err) {
    next(err);
  }
});

enterpriseRouter.patch("/system-config/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const updated = await db.collection("system_configurations").findOneAndUpdate(
      { organization_id: scope.orgId },
      { $set: { ...(req.body || {}), organization_id: scope.orgId, updated_at: new Date() } },
      { upsert: true, returnDocument: "after" }
    );
    res.status(200).json(updated);
  } catch (err) {
    next(err);
  }
});

enterpriseRouter.get("/backups/", requirePlatformPermission("platform.settings.manage"), async (_req, res, next) => {
  try {
    const db = getDb();
    res.status(200).json(await db.collection("backup_records").find({}).sort({ created_at: -1 }).toArray());
  } catch (err) {
    next(err);
  }
});
