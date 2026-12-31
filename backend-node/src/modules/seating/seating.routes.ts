import crypto from "crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "../../database/mongo.js";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import { resolveWorkspaceScope } from "../workspace/scope.js";

export const tablesRouter = Router();
export const floorPlansRouter = Router();
export const reservationsRouter = Router();
export const diningSessionsRouter = Router();

tablesRouter.use(requireAuth);
floorPlansRouter.use(requireAuth);
reservationsRouter.use(requireAuth);
diningSessionsRouter.use(requireAuth);

tablesRouter.get("/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { organization_id: scope.orgId };
    if (scope.branchId) filter.branch_id = scope.branchId;
    const tables = await db.collection("tables").find(filter).toArray();
    res.status(200).json({ tables, combinations: [] });
  } catch (err) {
    next(err);
  }
});

tablesRouter.post(
  "/",
  validateBody(
    z.object({
      table_number: z.string().min(1),
      capacity: z.number().int().positive(),
      shape: z.enum(["square", "rectangle", "circle", "custom"]).optional().default("square"),
      branch: z.string().optional(),
      pos_x: z.number().optional().default(0),
      pos_y: z.number().optional().default(0),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      const doc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: scope.orgId,
        branch_id: req.body.branch || scope.branchId || "",
        branch: req.body.branch || scope.branchId || "",
        dining_area: null,
        dining_area_name: null,
        floor_plan: null,
        table_number: req.body.table_number,
        capacity: req.body.capacity,
        shape: req.body.shape,
        pos_x: req.body.pos_x,
        pos_y: req.body.pos_y,
        width: 80,
        height: 80,
        rotation: 0,
        status: "available",
        description: "",
        is_active: true,
        active_session_id: null,
        created_at: new Date(),
      };
      await db.collection("tables").insertOne(doc);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

tablesRouter.post("/:id/deactivate/", async (req, res, next) => {
  try {
    const db = getDb();
    const table = await db.collection("tables").findOne({ id: String(req.params.id) });
    if (!table) throw new NotFoundError("Table not found.");
    if (table.active_session_id) {
      throw new ConflictError("Cannot deactivate a table with an active dining session.");
    }
    const updated = await db
      .collection("tables")
      .findOneAndUpdate(
        { id: String(req.params.id) },
        { $set: { is_active: false, status: "out_of_service" } },
        { returnDocument: "after" }
      );
    res.status(200).json(updated);
  } catch (err) {
    next(err);
  }
});

floorPlansRouter.get("/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const [floor_plans, dining_areas] = await Promise.all([
      db.collection("floor_plans").find({ organization_id: scope.orgId }).toArray(),
      db.collection("dining_areas").find({ organization_id: scope.orgId }).toArray(),
    ]);
    res.status(200).json({ floor_plans, dining_areas });
  } catch (err) {
    next(err);
  }
});

reservationsRouter.get("/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { organization_id: scope.orgId };
    if (typeof req.query.status === "string" && req.query.status) {
      filter.status = req.query.status;
    }
    const rows = await db
      .collection("reservations")
      .find(filter)
      .sort({ start_at: 1 })
      .toArray();
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const filtered = search
      ? rows.filter(
          (r) =>
            String(r.customer_name || "").toLowerCase().includes(search) ||
            String(r.customer_phone || "").toLowerCase().includes(search) ||
            String(r.reservation_number || "").toLowerCase().includes(search)
        )
      : rows;
    res.status(200).json(
      filtered.map((r) => ({
        ...r,
        table_ids: Array.isArray(r.table_ids) ? r.table_ids : [],
        table_numbers: Array.isArray(r.table_numbers) ? r.table_numbers : [],
      }))
    );
  } catch (err) {
    next(err);
  }
});

reservationsRouter.post("/:id/:action/", async (req, res, next) => {
  try {
    const db = getDb();
    const statusMap: Record<string, string> = {
      confirm: "confirmed",
      cancel: "cancelled",
      seat: "seated",
      "no-show": "no_show",
    };
    const nextStatus = statusMap[String(req.params.action)];
    if (!nextStatus) throw new NotFoundError("Reservation action not found.");
    const updated = await db
      .collection("reservations")
      .findOneAndUpdate(
        { id: String(req.params.id) },
        { $set: { status: nextStatus, updated_at: new Date() } },
        { returnDocument: "after" }
      );
    if (!updated) throw new NotFoundError("Reservation not found.");
    res.status(200).json(updated);
  } catch (err) {
    next(err);
  }
});

reservationsRouter.post(
  "/",
  validateBody(
    z.object({
      customer_name: z.string().min(1),
      customer_phone: z.string().optional().default(""),
      customer_email: z.string().optional().default(""),
      party_size: z.number().int().positive(),
      start_at: z.string().min(1),
      duration_minutes: z.number().int().positive().optional().default(90),
      table_ids: z.array(z.string()).min(1),
      special_requests: z.string().optional().default(""),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      const startAt = new Date(req.body.start_at);
      const endAt = new Date(startAt.getTime() + req.body.duration_minutes * 60 * 1000);

      // Overlap conflict check for any requested table
      const conflict = await db.collection("reservations").findOne({
        organization_id: scope.orgId,
        status: { $in: ["pending", "confirmed", "seated"] },
        table_ids: { $in: req.body.table_ids },
        start_at: { $lt: endAt },
        end_at: { $gt: startAt },
      });
      if (conflict) {
        throw new ConflictError("One or more selected tables are already reserved for this time window.");
      }

      const doc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: scope.orgId,
        branch_id: scope.branchId || "",
        reservation_number: `RSV-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
        customer_name: req.body.customer_name,
        customer_phone: req.body.customer_phone,
        customer_email: req.body.customer_email,
        party_size: req.body.party_size,
        start_at: startAt,
        end_at: endAt,
        duration_minutes: req.body.duration_minutes,
        status: "confirmed",
        source: "staff",
        special_requests: req.body.special_requests,
        table_ids: req.body.table_ids,
        table_numbers: [],
        created_at: new Date(),
      };
      await db.collection("reservations").insertOne(doc);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

diningSessionsRouter.get("/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const sessions = await db
      .collection("dining_sessions")
      .find({ organization_id: scope.orgId })
      .sort({ seated_at: -1 })
      .toArray();
    res.status(200).json(sessions);
  } catch (err) {
    next(err);
  }
});

diningSessionsRouter.post(
  "/",
  validateBody(
    z.object({
      customer_name: z.string().min(1),
      guest_count: z.number().int().positive(),
      table_ids: z.array(z.string()).min(1),
      reservation: z.string().nullable().optional(),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      const busyTable = await db.collection("tables").findOne({
        id: { $in: req.body.table_ids },
        status: { $in: ["occupied", "seated", "cleaning", "out_of_service"] },
      });
      if (busyTable) {
        throw new ConflictError(`Table ${busyTable.table_number} is currently unavailable.`);
      }

      const id = crypto.randomUUID();
      const now = new Date();
      const sessionDoc = {
        _id: new ObjectId(),
        id,
        organization_id: scope.orgId,
        branch_id: scope.branchId || "",
        reservation: req.body.reservation || null,
        customer_name: req.body.customer_name,
        customer_phone: "",
        guest_count: req.body.guest_count,
        status: "active",
        seated_at: now,
        closed_at: null,
        table_ids: req.body.table_ids,
        table_numbers: [],
        orders_count: 0,
      };
      await db.collection("dining_sessions").insertOne(sessionDoc);
      await db
        .collection("tables")
        .updateMany(
          { id: { $in: req.body.table_ids } },
          { $set: { status: "occupied", active_session_id: id } }
        );
      res.status(201).json(sessionDoc);
    } catch (err) {
      next(err);
    }
  }
);
