import { Router } from "express";
import { getDb } from "../../database/mongo.js";
import { requireAuth, requirePlatformPermission } from "../../middleware/auth.js";
import { centsToString, parseCents, resolveWorkspaceScope } from "../workspace/scope.js";

export const analyticsRouter = Router();
analyticsRouter.use(requireAuth);

analyticsRouter.get("/workspace/overview/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const [orders, balances, movements, employees] = await Promise.all([
      db.collection("pos_orders").find({ organization_id: scope.orgId, status: { $ne: "cancelled" } }).toArray(),
      db.collection("stock_balances").find({ organization_id: scope.orgId }).toArray(),
      db.collection("stock_movements").find({ organization_id: scope.orgId }).toArray(),
      db.collection("employees").countDocuments({ organization_id: scope.orgId, status: "active" }),
    ]);

    let totalCents = 0n;
    const byDate = new Map<string, { cents: bigint; orders: number }>();
    for (const o of orders) {
      const c = parseCents(o.total_amount);
      totalCents += c;
      const d = new Date(o.created_at || Date.now()).toISOString().slice(0, 10);
      const cur = byDate.get(d) || { cents: 0n, orders: 0 };
      cur.cents += c;
      cur.orders += 1;
      byDate.set(d, cur);
    }

    const daily_trend = Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, val]) => ({
        date,
        revenue: centsToString(val.cents),
        orders: val.orders,
      }));

    const invValue = balances.reduce((acc, b) => acc + Number(b.total_value || 0), 0);
    const consumptionCost = movements
      .filter((m) => m.movement_type === "recipe_deduction")
      .reduce((acc, m) => acc + Number(m.total_value || 0), 0);
    const wastageCost = movements
      .filter((m) => m.movement_type === "wastage")
      .reduce((acc, m) => acc + Number(m.total_value || 0), 0);

    res.status(200).json({
      sales: {
        projection_source: "mongodb",
        net_sales: centsToString(totalCents),
        order_count: orders.length,
        daily_trend,
      },
      customers: {
        repeat_purchase_rate: 0,
      },
      inventory: {
        current_inventory_value: invValue.toFixed(2),
        consumption_cost: consumptionCost.toFixed(2),
        wastage_cost: wastageCost.toFixed(2),
      },
      employees: {
        active_employees: employees,
        total_worked_hours: 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get("/workspace/menu/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const items = await db.collection("menu_items").find({ organization_id: scope.orgId }).limit(20).toArray();
    res.status(200).json({
      top_products: items.map((i) => ({
        product_name: i.name,
        quantity_sold: 0,
        revenue: i.base_price?.toString() || "0.00",
        gross_margin_percentage: null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get("/workspace/branches/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const branches = await db.collection("branches").find({ organization_id: scope.orgId }).toArray();
    res.status(200).json(
      branches.map((b) => ({
        branch_id: b.id,
        branch_name: b.name,
        net_sales: "0.00",
        net_profit: "0.00",
      }))
    );
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get("/workspace/sales/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const orders = await db
      .collection("pos_orders")
      .find({ organization_id: scope.orgId, status: { $ne: "cancelled" } })
      .toArray();

    let totalCents = 0n;
    for (const o of orders) totalCents += parseCents(o.total_amount);

    res.status(200).json({
      source: "mongodb_live",
      order_count: orders.length,
      net_sales: centsToString(totalCents),
      currency: String(scope.org.default_currency || "USD"),
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get(
  "/platform/usage/",
  requirePlatformPermission("platform.analytics.view"),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const [orgs, users, orders] = await Promise.all([
        db.collection("organizations").countDocuments({}),
        db.collection("users").countDocuments({}),
        db.collection("pos_orders").countDocuments({}),
      ]);
      res.status(200).json({
        source: "mongodb_live",
        organizations: orgs,
        users,
        orders,
      });
    } catch (err) {
      next(err);
    }
  }
);
