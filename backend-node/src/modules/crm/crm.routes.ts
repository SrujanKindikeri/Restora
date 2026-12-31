import crypto from "crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "../../database/mongo.js";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import { resolveWorkspaceScope } from "../workspace/scope.js";

export const crmRouter = Router();
crmRouter.use(requireAuth);

crmRouter.get("/customers/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const rows = await db
      .collection("customers")
      .find({ organization_id: scope.orgId })
      .sort({ created_at: -1 })
      .toArray();
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const filtered = search
      ? rows.filter(
          (r) =>
            String(r.full_name || "").toLowerCase().includes(search) ||
            String(r.email || "").toLowerCase().includes(search) ||
            String(r.phone || "").toLowerCase().includes(search)
        )
      : rows;
    res.status(200).json(
      filtered.map((r) => ({
        ...r,
        tier_name: r.tier_name || r.loyalty_tier || "Standard",
        points_balance: Number(r.points_balance ?? r.loyalty_points ?? 0),
      }))
    );
  } catch (err) {
    next(err);
  }
});

crmRouter.post(
  "/customers/",
  validateBody(
    z.object({
      full_name: z.string().min(2),
      email: z.string().email().optional().or(z.literal("")),
      phone: z.string().optional().default(""),
      marketing_consent: z.boolean().optional().default(false),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      const email = (req.body.email || "").trim().toLowerCase();
      if (email) {
        const dup = await db
          .collection("customers")
          .findOne({ organization_id: scope.orgId, email });
        if (dup) throw new ConflictError("A customer with this email already exists.");
      }

      const doc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: scope.orgId,
        full_name: req.body.full_name,
        email,
        phone: req.body.phone.trim(),
        marketing_consent: Boolean(req.body.marketing_consent),
        loyalty_points: 0,
        loyalty_tier: "Standard",
        status: "active",
        created_at: new Date(),
      };
      await db.collection("customers").insertOne(doc);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

crmRouter.get("/customers/:customerId/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const customer = await db.collection("customers").findOne({
      id: String(req.params.customerId),
      organization_id: scope.orgId,
    });
    if (!customer) throw new NotFoundError("Customer not found.");
    const [loyaltyTxns, orders] = await Promise.all([
      db
        .collection("loyalty_transactions")
        .find({ organization_id: scope.orgId, customer_id: customer.id })
        .sort({ created_at: -1 })
        .toArray(),
      db
        .collection("pos_orders")
        .find({ organization_id: scope.orgId, customer_id: customer.id })
        .sort({ created_at: -1 })
        .limit(20)
        .toArray(),
    ]);
    const netSpend = orders.reduce((acc, o) => acc + Number(o.total_amount || 0), 0);
    const avgOrder = orders.length ? netSpend / orders.length : 0;
    res.status(200).json({
      ...customer,
      customer,
      analytics: {
        net_spend: netSpend.toFixed(2),
        completed_orders: orders.length,
        average_order_value: avgOrder.toFixed(2),
      },
      loyalty: {
        points_balance: Number(customer.points_balance ?? customer.loyalty_points ?? 0),
        tier_name: customer.tier_name || customer.loyalty_tier || "Standard",
      },
      consents: Array.isArray(customer.consents) ? customer.consents : [],
      orders,
      loyalty_transactions: loyaltyTxns,
    });
  } catch (err) {
    next(err);
  }
});

crmRouter.post(
  "/customers/:customerId/loyalty/",
  validateBody(z.object({ points_delta: z.number().int(), reason: z.string().min(2) })),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      const customer = await db.collection("customers").findOne({
        id: String(req.params.customerId),
        organization_id: scope.orgId,
      });
      if (!customer) throw new NotFoundError("Customer not found.");
      const nextPoints = Number(customer.loyalty_points || 0) + req.body.points_delta;
      if (nextPoints < 0) throw new ConflictError("Insufficient loyalty points.");

      await db
        .collection("customers")
        .updateOne({ id: customer.id }, { $set: { loyalty_points: nextPoints } });
      const txn = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: scope.orgId,
        customer_id: customer.id,
        points_delta: req.body.points_delta,
        balance_after: nextPoints,
        reason: req.body.reason,
        created_at: new Date(),
      };
      await db.collection("loyalty_transactions").insertOne(txn);
      res.status(201).json(txn);
    } catch (err) {
      next(err);
    }
  }
);

crmRouter.get("/segments/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    res.status(200).json(await db.collection("customer_segments").find({ organization_id: scope.orgId }).toArray());
  } catch (err) {
    next(err);
  }
});

crmRouter.get("/loyalty/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const [program, tiers, rewards] = await Promise.all([
      db.collection("loyalty_programs").findOne({ organization_id: scope.orgId }),
      db.collection("loyalty_tiers").find({ organization_id: scope.orgId }).toArray(),
      db.collection("loyalty_rewards").find({ organization_id: scope.orgId }).toArray(),
    ]);
    res.status(200).json({
      program: program || { name: "Restora Rewards", points_per_unit: 1, is_active: true },
      tiers,
      rewards,
    });
  } catch (err) {
    next(err);
  }
});

crmRouter.get("/coupons/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    res.status(200).json(await db.collection("coupons").find({ organization_id: scope.orgId }).toArray());
  } catch (err) {
    next(err);
  }
});

crmRouter.get("/offers/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    res.status(200).json(await db.collection("promotional_offers").find({ organization_id: scope.orgId }).toArray());
  } catch (err) {
    next(err);
  }
});

crmRouter.get("/feedback/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    res.status(200).json(await db.collection("customer_feedback").find({ organization_id: scope.orgId }).toArray());
  } catch (err) {
    next(err);
  }
});

crmRouter.get("/complaints/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    res.status(200).json(await db.collection("customer_complaints").find({ organization_id: scope.orgId }).toArray());
  } catch (err) {
    next(err);
  }
});

crmRouter.get("/campaigns/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    res.status(200).json(await db.collection("marketing_campaigns").find({ organization_id: scope.orgId }).toArray());
  } catch (err) {
    next(err);
  }
});

crmRouter.get("/analytics/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const [customers, campaigns, feedback] = await Promise.all([
      db.collection("customers").countDocuments({ organization_id: scope.orgId }),
      db.collection("marketing_campaigns").countDocuments({ organization_id: scope.orgId }),
      db.collection("customer_feedback").countDocuments({ organization_id: scope.orgId }),
    ]);
    res.status(200).json({ total_customers: customers, total_campaigns: campaigns, total_feedback: feedback });
  } catch (err) {
    next(err);
  }
});
