import crypto from "crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "../../database/mongo.js";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { NotFoundError } from "../../shared/errors.js";
import { resolveWorkspaceScope } from "../workspace/scope.js";

export const workforceRouter = Router();
workforceRouter.use(requireAuth);

workforceRouter.get("/employees/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const rows = await db.collection("employees").find({ organization_id: scope.orgId }).toArray();
    res.status(200).json(rows);
  } catch (err) {
    next(err);
  }
});

workforceRouter.post(
  "/employees/",
  validateBody(
    z.object({
      full_name: z.string().min(2),
      job_title: z.string().min(2),
      employment_type: z.enum(["full_time", "part_time", "contract", "casual"]).optional().default("full_time"),
      email: z.string().optional().default(""),
      phone: z.string().optional().default(""),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      const doc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        employee_code: `EMP-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
        organization_id: scope.orgId,
        branch_id: scope.branchId || "",
        full_name: req.body.full_name,
        job_title: req.body.job_title,
        employment_type: req.body.employment_type,
        email: req.body.email,
        phone: req.body.phone,
        status: "active",
        created_at: new Date(),
      };
      await db.collection("employees").insertOne(doc);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

workforceRouter.get("/attendance/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    res.status(200).json(
      await db.collection("attendance_records").find({ organization_id: scope.orgId }).sort({ check_in_at: -1 }).toArray()
    );
  } catch (err) {
    next(err);
  }
});

workforceRouter.post(
  "/attendance/check-in/",
  validateBody(z.object({ employee_id: z.string().min(1) })),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      const emp = await db.collection("employees").findOne({
        id: req.body.employee_id,
        organization_id: scope.orgId,
      });
      if (!emp) throw new NotFoundError("Employee not found.");
      const doc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: scope.orgId,
        branch_id: scope.branchId || "",
        employee_id: emp.id,
        employee_name: emp.full_name,
        check_in_at: new Date(),
        check_out_at: null,
        status: "checked_in",
      };
      await db.collection("attendance_records").insertOne(doc);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

workforceRouter.get("/leave-requests/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    res.status(200).json(await db.collection("leave_requests").find({ organization_id: scope.orgId }).toArray());
  } catch (err) {
    next(err);
  }
});
