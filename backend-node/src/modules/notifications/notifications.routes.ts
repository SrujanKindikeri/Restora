import crypto from "crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "../../database/mongo.js";
import { requireAuth, requirePlatformPermission } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { AppError } from "../../shared/errors.js";
import { resolveWorkspaceScope } from "../workspace/scope.js";
import {
  getSanitizedSmtpStatus,
  sendRestoraEmail,
  verifySmtpConnection,
} from "./email.service.js";

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get("/preferences/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const prefs = await db
      .collection("notification_preferences")
      .find({ organization_id: scope.orgId, user_id: req.authUser!.id })
      .toArray();
    res.status(200).json(prefs);
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post(
  "/preferences/",
  validateBody(
    z.object({
      category: z.string().min(1),
      in_app_enabled: z.boolean().default(true),
      email_enabled: z.boolean().default(true),
      sms_enabled: z.boolean().default(false),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      if (req.body.category === "security" && (!req.body.in_app_enabled || !req.body.email_enabled)) {
        throw new AppError("Security-critical notifications cannot be disabled.", 400);
      }
      const doc = {
        organization_id: scope.orgId,
        user_id: req.authUser!.id,
        category: req.body.category,
        in_app_enabled: req.body.in_app_enabled,
        email_enabled: req.body.email_enabled,
        sms_enabled: req.body.sms_enabled,
        updated_at: new Date(),
      };
      await db.collection("notification_preferences").updateOne(
        { organization_id: scope.orgId, user_id: req.authUser!.id, category: req.body.category },
        { $set: doc, $setOnInsert: { _id: new ObjectId(), id: crypto.randomUUID() } },
        { upsert: true }
      );
      res.status(200).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.get("/history/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const rows = await db
      .collection("notification_deliveries")
      .find({ organization_id: scope.orgId })
      .sort({ created_at: -1 })
      .limit(100)
      .toArray();
    res.status(200).json(rows);
  } catch (err) {
    next(err);
  }
});

notificationsRouter.get(
  "/email/status/",
  requirePlatformPermission("platform.notifications.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const total = await db.collection("notification_deliveries").countDocuments({ channel: "email" });
      res.status(200).json({
        smtp: getSanitizedSmtpStatus(),
        stats: { total },
      });
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.post(
  "/email/verify/",
  requirePlatformPermission("platform.notifications.manage"),
  async (_req, res, next) => {
    try {
      const result = await verifySmtpConnection();
      res.status(result.authenticated ? 200 : 502).json(result);
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.post(
  "/email/test/",
  requirePlatformPermission("platform.notifications.manage"),
  validateBody(z.object({ recipient_email: z.string().email().optional() })),
  async (req, res, next) => {
    try {
      const to = req.body.recipient_email || process.env.EMAIL_TEST_RECIPIENT || "";
      if (!to) {
        throw new AppError("EMAIL_TEST_RECIPIENT is not configured and no recipient_email was provided.", 400);
      }
      const result = await sendRestoraEmail({
        type: "test_delivery",
        to,
        subject: "Restora V3 - Email Delivery Test",
        body: "Your Restora V3 email service is working. This is a test message sent through the Node.js backend using Gmail SMTP.",
      });
      res.status(result.status === "sent_to_provider" ? 200 : 502).json(result);
    } catch (err) {
      next(err);
    }
  }
);
