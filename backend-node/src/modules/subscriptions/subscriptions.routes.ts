import crypto from "crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDb } from "../../database/mongo.js";
import { requireAuth, requirePlatformPermission } from "../../middleware/auth.js";

export const subscriptionsRouter = Router();
subscriptionsRouter.use(requireAuth);

const DEFAULT_PLANS = [
  { code: "starter", name: "Starter", monthly_price: "49.00", max_restaurants: 1, max_branches: 2, max_users: 15 },
  { code: "growth", name: "Growth", monthly_price: "149.00", max_restaurants: 3, max_branches: 10, max_users: 75 },
  { code: "enterprise", name: "Enterprise", monthly_price: "399.00", max_restaurants: 25, max_branches: 100, max_users: 500 },
];

subscriptionsRouter.get("/plans/", async (_req, res, next) => {
  try {
    const db = getDb();
    let plans = await db.collection("subscription_plans").find({}).toArray();
    if (plans.length === 0) {
      for (const p of DEFAULT_PLANS) {
        await db.collection("subscription_plans").updateOne(
          { code: p.code },
          { $setOnInsert: { _id: new ObjectId(), id: crypto.randomUUID(), ...p, created_at: new Date() } },
          { upsert: true }
        );
      }
      plans = await db.collection("subscription_plans").find({}).toArray();
    }
    res.status(200).json(plans);
  } catch (err) {
    next(err);
  }
});

subscriptionsRouter.get(
  "/organizations/",
  requirePlatformPermission("platform.subscriptions.manage"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      res.status(200).json(await db.collection("organization_subscriptions").find({}).toArray());
    } catch (err) {
      next(err);
    }
  }
);
