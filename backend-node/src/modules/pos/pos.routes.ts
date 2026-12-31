import crypto from "crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "../../database/mongo.js";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { getRealtime } from "../../realtime/socket.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import {
  centsToDecimal128,
  centsToString,
  parseCents,
  resolveWorkspaceScope,
} from "../workspace/scope.js";

export const posRouter = Router();
export const ordersRouter = Router();

posRouter.use(requireAuth);
ordersRouter.use(requireAuth);

posRouter.get("/menu/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const [categories, items] = await Promise.all([
      db.collection("menu_categories").find({ organization_id: scope.orgId, is_active: true }).toArray(),
      db.collection("menu_items").find({ organization_id: scope.orgId, is_available: true }).toArray(),
    ]);
    res.status(200).json({
      categories,
      items: items.map((i) => ({
        ...i,
        category: i.category || i.category_id || "",
        base_price: i.base_price?.toString() || "0.00",
        variants: Array.isArray(i.variants) ? i.variants : [],
        customization_groups: Array.isArray(i.customization_groups) ? i.customization_groups : [],
        addons: Array.isArray(i.addons) ? i.addons : [],
      })),
    });
  } catch (err) {
    next(err);
  }
});

posRouter.get("/orders/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { organization_id: scope.orgId };
    if (scope.branchId) filter.branch_id = scope.branchId;
    const rows = await db.collection("pos_orders").find(filter).sort({ created_at: -1 }).limit(100).toArray();
    res.status(200).json(rows.map(formatOrder));
  } catch (err) {
    next(err);
  }
});

const createOrderSchema = z.object({
  idempotency_key: z.string().min(4).optional(),
  order_type: z.enum(["dine_in", "takeout", "delivery"]).optional().default("dine_in"),
  table_reference: z.string().optional().default(""),
  customer_name: z.string().optional().default(""),
  discount_amount: z.union([z.string(), z.number()]).optional().default("0.00"),
  tax_rate_percent: z.number().min(0).max(50).optional().default(5),
  place_immediately: z.boolean().optional().default(true),
  items: z
    .array(
      z.object({
        menu_item_id: z.string().min(1),
        quantity: z.number().int().positive(),
        variant_name: z.string().optional().default(""),
      })
    )
    .min(1),
});

posRouter.post("/orders/", validateBody(createOrderSchema), async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const idempKey = req.body.idempotency_key || `ord-${crypto.randomUUID()}`;

    const existing = await db
      .collection("pos_orders")
      .findOne({ organization_id: scope.orgId, idempotency_key: idempKey });
    if (existing) {
      res.status(200).json(formatOrder(existing));
      return;
    }

    let subtotalCents = 0n;
    const snapshotItems = [];
    for (const reqItem of req.body.items) {
      const product = await db
        .collection("menu_items")
        .findOne({ id: reqItem.menu_item_id, organization_id: scope.orgId });
      if (!product) throw new NotFoundError(`Menu item ${reqItem.menu_item_id} not found.`);
      if (!product.is_available) {
        throw new ConflictError(`Menu item '${product.name}' is currently out of stock.`);
      }
      const unitCents = parseCents(product.base_price);
      const lineCents = unitCents * BigInt(reqItem.quantity);
      subtotalCents += lineCents;
      snapshotItems.push({
        id: crypto.randomUUID(),
        menu_item_id: product.id,
        product_name_snapshot: String(product.name),
        variant_name_snapshot: reqItem.variant_name || "",
        unit_price: centsToDecimal128(unitCents),
        quantity: reqItem.quantity,
        line_total: centsToDecimal128(lineCents),
        customizations: [],
        addons: [],
      });
    }

    const discountCents = parseCents(req.body.discount_amount);
    const taxableCents = subtotalCents > discountCents ? subtotalCents - discountCents : 0n;
    const taxCents = (taxableCents * BigInt(Math.round(req.body.tax_rate_percent * 100))) / 10000n;
    const totalCents = taxableCents + taxCents;

    const orderId = crypto.randomUUID();
    const orderNumber = `ORD-${Date.now().toString().slice(-6)}`;
    const now = new Date();
    const statusVal = req.body.place_immediately ? "placed" : "draft";

    const orderDoc = {
      _id: new ObjectId(),
      id: orderId,
      idempotency_key: idempKey,
      organization_id: scope.orgId,
      restaurant_id: scope.restaurantId || "",
      branch_id: scope.branchId || "",
      branch_name: "",
      restaurant_name: "",
      order_number: orderNumber,
      order_type: req.body.order_type,
      status: statusVal,
      payment_status: "unpaid",
      table_reference: req.body.table_reference,
      customer_name: req.body.customer_name,
      subtotal: centsToDecimal128(subtotalCents),
      discount_total: centsToDecimal128(discountCents),
      tax_total: centsToDecimal128(taxCents),
      total_amount: centsToDecimal128(totalCents),
      paid_amount: centsToDecimal128(0n),
      refunded_amount: centsToDecimal128(0n),
      balance_due: centsToDecimal128(totalCents),
      created_by_id: req.authUser!.id,
      created_by_name: req.authUser!.full_name,
      items: snapshotItems,
      tax_lines: [
        {
          id: crypto.randomUUID(),
          component_name: "Tax",
          rate_percent: String(req.body.tax_rate_percent),
          tax_amount: centsToDecimal128(taxCents),
          is_inclusive: false,
        },
      ],
      payments: [],
      refunds: [],
      created_at: now,
      updated_at: now,
    };

    await db.collection("pos_orders").insertOne(orderDoc);

    // Idempotent Kitchen Ticket generation when order is placed
    if (req.body.place_immediately) {
      const ticketDoc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: scope.orgId,
        branch_id: scope.branchId || "",
        ticket_number: `KDS-${orderNumber}`,
        order: orderId,
        order_number: orderNumber,
        order_type: orderDoc.order_type,
        table_reference: orderDoc.table_reference,
        dining_session: null,
        station: "main-kitchen",
        station_name: "Main Kitchen",
        status: "new",
        priority: "normal",
        priority_reason: "",
        target_prep_minutes: 15,
        is_delayed: false,
        created_at: now,
        items: snapshotItems.map((it) => ({
          id: crypto.randomUUID(),
          item_name_snapshot: it.product_name_snapshot,
          variant_snapshot: it.variant_name_snapshot,
          quantity: it.quantity,
          customizations_snapshot: [],
          addons_snapshot: [],
          special_instructions: "",
          status: "pending",
          target_prep_minutes: 15,
          elapsed_seconds: 0,
          notes: "",
        })),
      };
      await db.collection("kitchen_tickets").updateOne(
        { order: orderId, station: "main-kitchen" },
        { $setOnInsert: ticketDoc },
        { upsert: true }
      );
      getRealtime()?.emit("kitchen:ticket_created", { order_id: orderId, ticket_number: ticketDoc.ticket_number });
    }

    res.status(201).json(formatOrder(orderDoc));
  } catch (err) {
    next(err);
  }
});

ordersRouter.post(
  "/:orderId/payments/",
  validateBody(
    z.object({
      idempotency_key: z.string().min(4),
      method: z.enum(["cash", "card", "upi", "wallet", "other"]),
      amount: z.union([z.string(), z.number()]),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const order = await db.collection("pos_orders").findOne({ id: String(req.params.orderId) });
      if (!order) throw new NotFoundError("Order not found.");

      const existingPay = (order.payments || []).find(
        (p: Record<string, unknown>) => p.idempotency_key === req.body.idempotency_key
      );
      if (existingPay) {
        res.status(200).json(formatOrder(order));
        return;
      }

      const tenderedCents = parseCents(req.body.amount);
      const dueCents = parseCents(order.balance_due);
      const appliedCents = tenderedCents > dueCents ? dueCents : tenderedCents;
      const changeCents = tenderedCents > dueCents ? tenderedCents - dueCents : 0n;
      const newPaidCents = parseCents(order.paid_amount) + appliedCents;
      const totalCents = parseCents(order.total_amount);
      const newDueCents = totalCents > newPaidCents ? totalCents - newPaidCents : 0n;
      const payStatus = newDueCents === 0n ? "paid" : "partial";

      const paymentRecord = {
        id: crypto.randomUUID(),
        idempotency_key: req.body.idempotency_key,
        transaction_id: `TXN-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
        method: req.body.method,
        amount: centsToDecimal128(appliedCents),
        change_amount: centsToDecimal128(changeCents),
        created_at: new Date(),
      };

      const updated = await db.collection("pos_orders").findOneAndUpdate(
        { id: String(req.params.orderId) },
        {
          $push: { payments: paymentRecord as never },
          $set: {
            paid_amount: centsToDecimal128(newPaidCents),
            balance_due: centsToDecimal128(newDueCents),
            payment_status: payStatus,
            updated_at: new Date(),
          },
        },
        { returnDocument: "after" }
      );
      res.status(200).json(formatOrder(updated!));
    } catch (err) {
      next(err);
    }
  }
);

ordersRouter.post(
  "/:orderId/refunds/",
  validateBody(
    z.object({
      amount: z.union([z.string(), z.number()]),
      reason: z.string().min(2),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const order = await db.collection("pos_orders").findOne({ id: String(req.params.orderId) });
      if (!order) throw new NotFoundError("Order not found.");

      const refundCents = parseCents(req.body.amount);
      const paidCents = parseCents(order.paid_amount);
      const alreadyRefunded = parseCents(order.refunded_amount);
      if (refundCents <= 0n || alreadyRefunded + refundCents > paidCents) {
        throw new ConflictError("Refund amount exceeds refundable paid balance.");
      }

      const refundRecord = {
        id: crypto.randomUUID(),
        refund_number: `RFD-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
        amount: centsToDecimal128(refundCents),
        reason: req.body.reason,
        status: "completed",
        created_at: new Date(),
      };

      const newRefunded = alreadyRefunded + refundCents;
      const updated = await db.collection("pos_orders").findOneAndUpdate(
        { id: String(req.params.orderId) },
        {
          $push: { refunds: refundRecord as never },
          $set: {
            refunded_amount: centsToDecimal128(newRefunded),
            payment_status: newRefunded === paidCents ? "refunded" : "partially_refunded",
            updated_at: new Date(),
          },
        },
        { returnDocument: "after" }
      );
      res.status(200).json(formatOrder(updated!));
    } catch (err) {
      next(err);
    }
  }
);

function formatOrder(o: Record<string, unknown>) {
  return {
    ...o,
    branch: o.branch_id,
    subtotal: centsToString(parseCents(o.subtotal as never)),
    discount_total: centsToString(parseCents(o.discount_total as never)),
    tax_total: centsToString(parseCents(o.tax_total as never)),
    total_amount: centsToString(parseCents(o.total_amount as never)),
    paid_amount: centsToString(parseCents(o.paid_amount as never)),
    refunded_amount: centsToString(parseCents(o.refunded_amount as never)),
    balance_due: centsToString(parseCents(o.balance_due as never)),
    items: ((o.items as Array<Record<string, unknown>>) || []).map((i) => ({
      ...i,
      unit_price: centsToString(parseCents(i.unit_price as never)),
      line_total: centsToString(parseCents(i.line_total as never)),
    })),
    payments: ((o.payments as Array<Record<string, unknown>>) || []).map((p) => ({
      ...p,
      amount: centsToString(parseCents(p.amount as never)),
      change_amount: centsToString(parseCents(p.change_amount as never)),
    })),
    refunds: ((o.refunds as Array<Record<string, unknown>>) || []).map((r) => ({
      ...r,
      amount: centsToString(parseCents(r.amount as never)),
    })),
  };
}
