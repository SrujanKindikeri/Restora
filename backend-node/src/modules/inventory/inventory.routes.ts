import crypto from "crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb, withMongoTransaction } from "../../database/mongo.js";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import { resolveWorkspaceScope } from "../workspace/scope.js";

export const inventoryRouter = Router();
inventoryRouter.use(requireAuth);

inventoryRouter.get("/dashboard/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const [balances, movements, pos, alerts] = await Promise.all([
      db.collection("stock_balances").find({ organization_id: scope.orgId }).toArray(),
      db.collection("stock_movements").find({ organization_id: scope.orgId }).sort({ created_at: -1 }).limit(20).toArray(),
      db.collection("purchase_orders").countDocuments({ organization_id: scope.orgId, status: { $ne: "received" } }),
      db.collection("inventory_alerts").find({ organization_id: scope.orgId, status: { $ne: "acknowledged" } }).toArray(),
    ]);
    const lowStock = balances.filter((b) => Number(b.quantity_on_hand || 0) <= Number(b.min_threshold || 5));
    const outOfStock = balances.filter((b) => Number(b.quantity_on_hand || 0) <= 0);
    const totalValuation = balances.reduce((acc, b) => acc + Number(b.total_value || 0), 0);
    const wastageValue = movements
      .filter((m) => m.movement_type === "wastage")
      .reduce((acc, m) => acc + Number(m.total_value || 0), 0);

    res.status(200).json({
      total_items: balances.length,
      total_inventory_value: totalValuation.toFixed(2),
      low_stock_count: lowStock.length,
      out_of_stock_count: outOfStock.length,
      open_purchase_orders: pos,
      pending_purchase_orders: pos,
      wastage_value: wastageValue.toFixed(2),
      active_alerts: alerts,
      recent_movements: movements,
    });
  } catch (err) {
    next(err);
  }
});

inventoryRouter.get("/locations/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const rows = await db.collection("inventory_locations").find({ organization_id: scope.orgId }).toArray();
    res.status(200).json(rows);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post("/locations/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const doc = {
      _id: new ObjectId(),
      id: crypto.randomUUID(),
      organization_id: scope.orgId,
      branch: req.body?.branch || scope.branchId || "",
      branch_name: "",
      name: String(req.body?.name || "Main Store"),
      code: String(req.body?.code || "MAIN"),
      location_type: String(req.body?.location_type || "main"),
      description: String(req.body?.description || ""),
      is_default: Boolean(req.body?.is_default),
      is_active: true,
      created_at: new Date(),
    };
    await db.collection("inventory_locations").insertOne(doc);
    res.status(201).json(doc);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post("/alerts/:id/acknowledge/", async (req, res, next) => {
  try {
    const db = getDb();
    await db
      .collection("inventory_alerts")
      .updateOne({ id: String(req.params.id) }, { $set: { status: "acknowledged", updated_at: new Date() } });
    res.status(200).json({ status: "acknowledged" });
  } catch (err) {
    next(err);
  }
});

inventoryRouter.get("/balances/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const rows = await db.collection("stock_balances").find({ organization_id: scope.orgId }).toArray();
    res.status(200).json(rows);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.get("/movements/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const rows = await db
      .collection("stock_movements")
      .find({ organization_id: scope.orgId })
      .sort({ created_at: -1 })
      .limit(100)
      .toArray();
    res.status(200).json(rows);
  } catch (err) {
    next(err);
  }
});

const stockAdjustSchema = z.object({
  idempotency_key: z.string().min(4).optional(),
  ingredient_id: z.string().min(1),
  ingredient_name: z.string().optional().default(""),
  location_id: z.string().optional().default("main"),
  delta_quantity: z.number().refine((v) => v !== 0, "Delta cannot be zero"),
  movement_type: z.enum(["adjustment", "wastage", "receipt", "recipe_deduction", "transfer"]).default("adjustment"),
  reason: z.string().optional().default("Manual stock adjustment"),
});

inventoryRouter.post("/adjustments/", validateBody(stockAdjustSchema), async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const idempKey = req.body.idempotency_key || `stk-${crypto.randomUUID()}`;

    const existing = await db.collection("stock_movements").findOne({
      organization_id: scope.orgId,
      idempotency_key: idempKey,
    });
    if (existing) {
      res.status(200).json(existing);
      return;
    }

    const result = await withMongoTransaction(async (session) => {
      const balFilter = {
        organization_id: scope.orgId,
        ingredient_id: req.body.ingredient_id,
        location_id: req.body.location_id,
      };
      const current = await db.collection("stock_balances").findOne(balFilter, { session });
      const currentQty = Number(current?.quantity_on_hand || 0);
      const nextQty = currentQty + req.body.delta_quantity;
      if (nextQty < 0) {
        throw new ConflictError("Insufficient stock balance for this deduction.");
      }

      await db.collection("stock_balances").updateOne(
        balFilter,
        {
          $set: {
            ingredient_name: req.body.ingredient_name || current?.ingredient_name || "",
            quantity_on_hand: nextQty,
            min_threshold: current?.min_threshold ?? 5,
            updated_at: new Date(),
          },
          $setOnInsert: {
            _id: new ObjectId(),
            id: crypto.randomUUID(),
            organization_id: scope.orgId,
            branch_id: scope.branchId || "",
            ingredient_id: req.body.ingredient_id,
            location_id: req.body.location_id,
            created_at: new Date(),
          },
        },
        { upsert: true, session }
      );

      const movement = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        idempotency_key: idempKey,
        organization_id: scope.orgId,
        branch_id: scope.branchId || "",
        ingredient_id: req.body.ingredient_id,
        location_id: req.body.location_id,
        movement_type: req.body.movement_type,
        quantity_delta: req.body.delta_quantity,
        balance_before: currentQty,
        balance_after: nextQty,
        reason: req.body.reason,
        actor_id: req.authUser!.id,
        created_at: new Date(),
      };
      await db.collection("stock_movements").insertOne(movement, { session });
      return movement;
    });

    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.get("/suppliers/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    res.status(200).json(await db.collection("suppliers").find({ organization_id: scope.orgId }).toArray());
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post(
  "/suppliers/",
  validateBody(z.object({ name: z.string().min(1), email: z.string().optional().default(""), phone: z.string().optional().default("") })),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      const doc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: scope.orgId,
        name: req.body.name,
        email: req.body.email,
        phone: req.body.phone,
        is_active: true,
        created_at: new Date(),
      };
      await db.collection("suppliers").insertOne(doc);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

inventoryRouter.get("/purchase-orders/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    res.status(200).json(await db.collection("purchase_orders").find({ organization_id: scope.orgId }).toArray());
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post(
  "/purchase-orders/",
  validateBody(
    z.object({
      supplier_id: z.string().min(1),
      items: z.array(z.object({ ingredient_id: z.string(), quantity: z.number().positive() })).min(1),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      const doc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        po_number: `PO-${Date.now().toString().slice(-6)}`,
        organization_id: scope.orgId,
        branch_id: scope.branchId || "",
        supplier_id: req.body.supplier_id,
        items: req.body.items,
        status: "ordered",
        created_at: new Date(),
      };
      await db.collection("purchase_orders").insertOne(doc);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

inventoryRouter.post("/purchase-orders/:poId/receive/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const po = await db.collection("purchase_orders").findOne({
      id: String(req.params.poId),
      organization_id: scope.orgId,
    });
    if (!po) throw new NotFoundError("Purchase order not found.");
    if (po.status === "received") {
      res.status(200).json(po);
      return;
    }

    const updatedPo = await withMongoTransaction(async (session) => {
      for (const item of po.items as Array<{ ingredient_id: string; quantity: number }>) {
        const balFilter = {
          organization_id: scope.orgId,
          ingredient_id: item.ingredient_id,
          location_id: "main",
        };
        const current = await db.collection("stock_balances").findOne(balFilter, { session });
        const before = Number(current?.quantity_on_hand || 0);
        const after = before + Number(item.quantity);
        await db.collection("stock_balances").updateOne(
          balFilter,
          {
            $set: { quantity_on_hand: after, updated_at: new Date() },
            $setOnInsert: {
              _id: new ObjectId(),
              id: crypto.randomUUID(),
              organization_id: scope.orgId,
              ingredient_id: item.ingredient_id,
              location_id: "main",
              created_at: new Date(),
            },
          },
          { upsert: true, session }
        );
        await db.collection("stock_movements").insertOne(
          {
            _id: new ObjectId(),
            id: crypto.randomUUID(),
            idempotency_key: `po-recv:${po.id}:${item.ingredient_id}`,
            organization_id: scope.orgId,
            ingredient_id: item.ingredient_id,
            location_id: "main",
            movement_type: "receipt",
            quantity_delta: item.quantity,
            balance_before: before,
            balance_after: after,
            reason: `Goods received for ${po.po_number}`,
            actor_id: req.authUser!.id,
            created_at: new Date(),
          },
          { session }
        );
      }

      return db.collection("purchase_orders").findOneAndUpdate(
        { id: po.id },
        { $set: { status: "received", received_at: new Date() } },
        { returnDocument: "after", session }
      );
    });

    res.status(200).json(updatedPo);
  } catch (err) {
    next(err);
  }
});
