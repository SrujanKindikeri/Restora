import { Router } from "express";
import { getDb } from "../../database/mongo.js";
import { requireAuth } from "../../middleware/auth.js";
import { getRealtime } from "../../realtime/socket.js";
import { NotFoundError } from "../../shared/errors.js";
import { resolveWorkspaceScope } from "../workspace/scope.js";

export const kitchenRouter = Router();
kitchenRouter.use(requireAuth);

kitchenRouter.get("/tickets/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { organization_id: scope.orgId };
    if (scope.branchId) filter.branch_id = scope.branchId;
    if (typeof req.query.status === "string" && req.query.status) {
      filter.status = req.query.status;
    }
    const tickets = await db
      .collection("kitchen_tickets")
      .find(filter)
      .sort({ created_at: 1 })
      .toArray();
    res.status(200).json(tickets);
  } catch (err) {
    next(err);
  }
});

kitchenRouter.post("/tickets/:ticketId/:action/", async (req, res, next) => {
  try {
    const db = getDb();
    const actionMap: Record<string, string> = {
      accept: "accepted",
      start: "preparing",
      complete: "ready",
    };
    const update: Record<string, unknown> = { updated_at: new Date() };
    const action = String(req.params.action);
    if (action === "priority" && req.body?.priority) {
      update.priority = req.body.priority;
    } else if (actionMap[action]) {
      update.status = actionMap[action];
    }

    const updated = await db
      .collection("kitchen_tickets")
      .findOneAndUpdate(
        { id: String(req.params.ticketId) },
        { $set: update },
        { returnDocument: "after" }
      );
    if (!updated) throw new NotFoundError("Kitchen ticket not found.");
    getRealtime()?.emit("kitchen:ticket_updated", { id: updated.id, status: updated.status });
    res.status(200).json(updated);
  } catch (err) {
    next(err);
  }
});

kitchenRouter.post("/items/:itemId/:action/", async (req, res, next) => {
  try {
    const db = getDb();
    const actionMap: Record<string, string> = {
      accept: "accepted",
      start: "preparing",
      pause: "paused",
      ready: "ready",
      served: "served",
      cancel: "cancelled",
    };
    const nextStatus = actionMap[String(req.params.action)] || "preparing";
    const updated = await db.collection("kitchen_tickets").findOneAndUpdate(
      { "items.id": String(req.params.itemId) },
      { $set: { "items.$.status": nextStatus, updated_at: new Date() } },
      { returnDocument: "after" }
    );
    if (!updated) throw new NotFoundError("Kitchen ticket item not found.");
    const item = (updated.items as Array<Record<string, unknown>>).find(
      (i) => i.id === String(req.params.itemId)
    );
    res.status(200).json(item);
  } catch (err) {
    next(err);
  }
});

kitchenRouter.get("/stations/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const stations = await db
      .collection("kitchen_stations")
      .find({ organization_id: scope.orgId })
      .toArray();
    res.status(200).json({ stations, assignments: [] });
  } catch (err) {
    next(err);
  }
});
