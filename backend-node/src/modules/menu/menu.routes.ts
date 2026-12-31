import crypto from "crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "../../database/mongo.js";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { NotFoundError } from "../../shared/errors.js";
import { centsToDecimal128, parseCents, resolveWorkspaceScope } from "../workspace/scope.js";

export const menusRouter = Router();
export const menuCatalogRouter = Router();
export const recipesRouter = Router();

menusRouter.use(requireAuth);
menuCatalogRouter.use(requireAuth);
recipesRouter.use(requireAuth);

const createMenuSchema = z.object({
  name: z.string().min(2).max(140),
  description: z.string().optional().default(""),
  is_default: z.boolean().optional().default(false),
});

menusRouter.get("/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const items = await db.collection("menus").find({ organization_id: scope.orgId }).toArray();
    res.status(200).json(items);
  } catch (err) {
    next(err);
  }
});

menusRouter.post("/", validateBody(createMenuSchema), async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const doc = {
      _id: new ObjectId(),
      id: crypto.randomUUID(),
      organization_id: scope.orgId,
      restaurant_id: scope.restaurantId,
      name: req.body.name,
      description: req.body.description,
      status: "draft",
      is_default: req.body.is_default,
      branch_ids: [],
      category_ids: [],
      created_at: new Date(),
    };
    await db.collection("menus").insertOne(doc);
    res.status(201).json(doc);
  } catch (err) {
    next(err);
  }
});

menusRouter.post("/:id/publish/", async (req, res, next) => {
  try {
    const db = getDb();
    const doc = await db
      .collection("menus")
      .findOneAndUpdate(
        { id: String(req.params.id) },
        { $set: { status: "published", updated_at: new Date() } },
        { returnDocument: "after" }
      );
    if (!doc) throw new NotFoundError("Menu not found.");
    res.status(200).json(doc);
  } catch (err) {
    next(err);
  }
});

menuCatalogRouter.get("/categories/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const cats = await db
      .collection("menu_categories")
      .find({ organization_id: scope.orgId })
      .sort({ sort_order: 1 })
      .toArray();
    res.status(200).json(cats);
  } catch (err) {
    next(err);
  }
});

menuCatalogRouter.post(
  "/categories/",
  validateBody(z.object({ name: z.string().min(1), sort_order: z.number().int().optional().default(0) })),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      const doc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: scope.orgId,
        restaurant_id: scope.restaurantId,
        name: req.body.name,
        sort_order: req.body.sort_order,
        is_active: true,
        created_at: new Date(),
      };
      await db.collection("menu_categories").insertOne(doc);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

menuCatalogRouter.get("/products/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const items = await db
      .collection("menu_items")
      .find({ organization_id: scope.orgId })
      .toArray();
    res.status(200).json(
      items.map((p) => ({
        ...p,
        base_price: p.base_price?.toString() || "0.00",
      }))
    );
  } catch (err) {
    next(err);
  }
});

menuCatalogRouter.post(
  "/products/",
  validateBody(
    z.object({
      name: z.string().min(1),
      base_price: z.union([z.string(), z.number()]),
      category: z.string().nullable().optional(),
      description: z.string().optional().default(""),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      const cents = parseCents(req.body.base_price);
      const doc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: scope.orgId,
        restaurant_id: scope.restaurantId,
        category: req.body.category ?? null,
        category_name: null,
        name: req.body.name,
        description: req.body.description,
        image_url: "",
        base_price: centsToDecimal128(cents),
        is_available: true,
        is_popular: false,
        variants: [],
        customization_groups: [],
        addons: [],
        created_at: new Date(),
      };
      await db.collection("menu_items").insertOne(doc);
      res.status(201).json({ ...doc, base_price: doc.base_price.toString() });
    } catch (err) {
      next(err);
    }
  }
);

menuCatalogRouter.post("/products/:id/availability/", async (req, res, next) => {
  try {
    const db = getDb();
    const doc = await db
      .collection("menu_items")
      .findOneAndUpdate(
        { id: String(req.params.id) },
        { $set: { is_available: Boolean(req.body.is_available), updated_at: new Date() } },
        { returnDocument: "after" }
      );
    if (!doc) throw new NotFoundError("Product not found.");
    res.status(200).json({ ...doc, base_price: doc.base_price?.toString() || "0.00" });
  } catch (err) {
    next(err);
  }
});

menuCatalogRouter.get("/ingredients/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const rows = await db
      .collection("ingredients")
      .find({ organization_id: scope.orgId })
      .toArray();
    res.status(200).json(
      rows.map((r) => ({
        ...r,
        cost_per_base_unit: r.cost_per_base_unit ? r.cost_per_base_unit.toString() : null,
      }))
    );
  } catch (err) {
    next(err);
  }
});

menuCatalogRouter.post(
  "/ingredients/",
  validateBody(
    z.object({
      name: z.string().min(1),
      code: z.string().min(1),
      base_unit: z.string().min(1),
      cost_per_base_unit: z.union([z.string(), z.number()]).optional(),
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
        name: req.body.name,
        code: req.body.code,
        base_unit: req.body.base_unit,
        category: "general",
        cost_per_base_unit:
          req.body.cost_per_base_unit !== undefined
            ? centsToDecimal128(parseCents(req.body.cost_per_base_unit))
            : null,
        allergen: "",
        created_at: new Date(),
      };
      await db.collection("ingredients").insertOne(doc);
      res.status(201).json({
        ...doc,
        cost_per_base_unit: doc.cost_per_base_unit ? doc.cost_per_base_unit.toString() : null,
      });
    } catch (err) {
      next(err);
    }
  }
);

recipesRouter.get("/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const rows = await db.collection("recipes").find({ organization_id: scope.orgId }).toArray();
    res.status(200).json(rows);
  } catch (err) {
    next(err);
  }
});
