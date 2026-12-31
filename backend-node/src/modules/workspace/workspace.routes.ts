import crypto from "crypto";
import { RequestHandler, Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "../../database/mongo.js";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { ForbiddenError } from "../../shared/errors.js";
import { formatOrganization } from "../organizations/org.service.js";
import { centsToString, parseCents, resolveWorkspaceScope } from "./scope.js";

export const workspaceRouter = Router();
workspaceRouter.use(requireAuth);

workspaceRouter.get("/context/", async (req, res, next) => {
  try {
    const db = getDb();
    const user = req.authUser!;
    const orgIds =
      user.access_level === "platform_super_admin"
        ? (await db.collection("organizations").find({}).limit(50).toArray()).map((o) => String(o.id))
        : user.access.organizations.map((o) => o.id);

    const orgDocs = orgIds.length
      ? await db.collection("organizations").find({ id: { $in: orgIds } }).toArray()
      : [];
    const organizations = await Promise.all(orgDocs.map((d) => formatOrganization(d)));

    const requestedOrg = typeof req.query.organization === "string" ? req.query.organization : "";
    const activeOrg =
      organizations.find((o) => o.id === requestedOrg) || organizations[0] || null;

    let restaurants: Record<string, unknown>[] = [];
    let branches: Record<string, unknown>[] = [];
    if (activeOrg) {
      restaurants = await db
        .collection("restaurants")
        .find({ organization_id: activeOrg.id })
        .toArray();
      branches = await db
        .collection("branches")
        .find({ organization_id: activeOrg.id })
        .toArray();
    }

    const activeMembership = user.access.organizations.find((o) => o.id === activeOrg?.id);
    const permissions =
      user.access_level === "platform_super_admin"
        ? user.access.platform_permissions
        : activeMembership?.permissions || [];

    res.status(200).json({
      organizations,
      active_organization: activeOrg,
      restaurants,
      branches,
      permissions,
    });
  } catch (err) {
    next(err);
  }
});

workspaceRouter.get("/overview/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { organization_id: scope.orgId };
    if (scope.branchId) filter.branch_id = scope.branchId;

    const orders = await db
      .collection("pos_orders")
      .find(filter)
      .sort({ created_at: -1 })
      .limit(50)
      .toArray();

    let grossCents = 0n;
    let netCents = 0n;
    let discountCents = 0n;
    let taxCents = 0n;
    let pendingOrders = 0;
    let cancelledOrders = 0;

    for (const o of orders) {
      if (o.status === "cancelled") {
        cancelledOrders++;
        continue;
      }
      if (o.status === "pending" || o.status === "placed" || o.status === "preparing") {
        pendingOrders++;
      }
      grossCents += parseCents(o.subtotal);
      discountCents += parseCents(o.discount_total);
      taxCents += parseCents(o.tax_total);
      netCents += parseCents(o.total_amount);
    }

    const count = Math.max(1, orders.length - cancelledOrders);
    const aovCents = orders.length - cancelledOrders > 0 ? netCents / BigInt(count) : 0n;

    const activity = await db
      .collection("audit_logs")
      .find({ organization_id: scope.orgId })
      .sort({ created_at: -1 })
      .limit(12)
      .toArray();

    res.status(200).json({
      currency: String(scope.org.default_currency || "USD"),
      timezone: String(scope.org.timezone || "UTC"),
      range: String(req.query.range || "30d"),
      kpis: {
        todays_sales: Number(centsToString(netCents)),
        todays_orders: orders.length,
        average_order_value: Number(centsToString(aovCents)),
        gross_revenue: Number(centsToString(grossCents)),
        net_revenue: Number(centsToString(netCents)),
        discounts: Number(centsToString(discountCents)),
        taxes: Number(centsToString(taxCents)),
        pending_orders: pendingOrders,
        cancelled_orders: cancelledOrders,
        sales_change_pct: null,
      },
      recent_orders: orders.slice(0, 10).map((o) => ({
        id: o.id,
        order_number: o.order_number,
        order_type: o.order_type,
        status: o.status,
        branch: o.branch_id,
        branch_name: o.branch_name || "",
        restaurant: o.restaurant_id || "",
        restaurant_name: o.restaurant_name || "",
        gross_amount: o.subtotal?.toString() || "0.00",
        discount_amount: o.discount_total?.toString() || "0.00",
        tax_amount: o.tax_total?.toString() || "0.00",
        net_amount: o.total_amount?.toString() || "0.00",
        payment_method: o.payment_status || "unpaid",
        responsible_name: o.created_by_name || null,
        created_at: new Date(o.created_at).toISOString(),
      })),
      recent_activity: activity.map((a) => ({
        id: a._id.toString(),
        actor_email: a.actor_email,
        event_type: a.action,
        resource_type: a.resource_type,
        resource_id: a.resource_id,
        description: a.action,
        timestamp: new Date(a.created_at).toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

workspaceRouter.get("/sales/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = {
      organization_id: scope.orgId,
      status: { $ne: "cancelled" },
    };
    if (scope.branchId) filter.branch_id = scope.branchId;

    const orders = await db.collection("pos_orders").find(filter).toArray();
    const byDate = new Map<string, { grossCents: bigint; netCents: bigint; orders: number }>();
    const byMethod = new Map<string, { amountCents: bigint; count: number }>();

    for (const o of orders) {
      const dateKey = new Date(o.created_at || Date.now()).toISOString().slice(0, 10);
      const cur = byDate.get(dateKey) || { grossCents: 0n, netCents: 0n, orders: 0 };
      cur.grossCents += parseCents(o.subtotal);
      cur.netCents += parseCents(o.total_amount);
      cur.orders += 1;
      byDate.set(dateKey, cur);

      const method = String(o.payment_method || o.payment_status || "unpaid");
      const mCur = byMethod.get(method) || { amountCents: 0n, count: 0 };
      mCur.amountCents += parseCents(o.total_amount);
      mCur.count += 1;
      byMethod.set(method, mCur);
    }

    const series = Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, val]) => ({
        date,
        gross_sales: Number(centsToString(val.grossCents)),
        net_revenue: Number(centsToString(val.netCents)),
        orders: val.orders,
      }));

    const payment_breakdown = Array.from(byMethod.entries()).map(([method, val]) => ({
      method,
      amount: Number(centsToString(val.amountCents)),
      count: val.count,
    }));

    res.status(200).json({
      currency: String(scope.org.default_currency || "USD"),
      range: String(req.query.range || "30d"),
      series,
      payment_breakdown,
    });
  } catch (err) {
    next(err);
  }
});

workspaceRouter.get("/orders-summary/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { organization_id: scope.orgId };
    if (scope.branchId) filter.branch_id = scope.branchId;

    const orders = await db
      .collection("pos_orders")
      .find(filter)
      .sort({ created_at: -1 })
      .limit(100)
      .toArray();

    const status_counts: Record<string, number> = {};
    for (const o of orders) {
      const st = String(o.status || "pending");
      status_counts[st] = (status_counts[st] || 0) + 1;
    }

    res.status(200).json({
      total: orders.length,
      status_counts,
      recent_orders: orders.slice(0, 25).map((o) => ({
        id: o.id,
        order_number: o.order_number,
        order_type: o.order_type || "dine_in",
        status: o.status || "pending",
        branch: o.branch_id || "",
        branch_name: o.branch_name || "",
        restaurant: o.restaurant_id || "",
        restaurant_name: o.restaurant_name || "",
        gross_amount: o.subtotal?.toString() || "0.00",
        discount_amount: o.discount_total?.toString() || "0.00",
        tax_amount: o.tax_total?.toString() || "0.00",
        net_amount: o.total_amount?.toString() || "0.00",
        payment_method: o.payment_status || "unpaid",
        responsible_name: o.created_by_name || null,
        created_at: new Date(o.created_at || Date.now()).toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

workspaceRouter.get("/staff-activity/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const activity = await db
      .collection("audit_logs")
      .find({ organization_id: scope.orgId })
      .sort({ created_at: -1 })
      .limit(50)
      .toArray();
    res.status(200).json(
      activity.map((a) => ({
        id: a._id.toString(),
        actor_email: a.actor_email || "System",
        event_type: a.action || "event",
        resource_type: a.resource_type || "system",
        resource_id: a.resource_id || "",
        description: a.action || "",
        timestamp: new Date(a.created_at || Date.now()).toISOString(),
      }))
    );
  } catch (err) {
    next(err);
  }
});

workspaceRouter.get("/notifications/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { organization_id: scope.orgId };
    if (typeof req.query.category === "string" && req.query.category) {
      filter.category = req.query.category;
    }
    const items = await db
      .collection("operational_notifications")
      .find(filter)
      .sort({ created_at: -1 })
      .limit(100)
      .toArray();
    res.status(200).json(items);
  } catch (err) {
    next(err);
  }
});

workspaceRouter.post("/notifications/:id/read/", async (req, res, next) => {
  try {
    const db = getDb();
    await db
      .collection("operational_notifications")
      .updateOne({ id: String(req.params.id) }, { $set: { is_read: true } });
    res.status(200).json({ status: "read" });
  } catch (err) {
    next(err);
  }
});

workspaceRouter.post("/notifications/read-all/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    await db
      .collection("operational_notifications")
      .updateMany({ organization_id: scope.orgId, is_read: { $ne: true } }, { $set: { is_read: true } });
    res.status(200).json({ status: "all_read" });
  } catch (err) {
    next(err);
  }
});

workspaceRouter.get("/settings/restaurant/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const rows = await db.collection("restaurants").find({ organization_id: scope.orgId }).toArray();
    res.status(200).json(rows);
  } catch (err) {
    next(err);
  }
});

workspaceRouter.patch("/settings/restaurant/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const { id, name } = req.body || {};
    const updated = await db.collection("restaurants").findOneAndUpdate(
      { id: String(id), organization_id: scope.orgId },
      { $set: { name: String(name || "").trim(), updated_at: new Date() } },
      { returnDocument: "after" }
    );
    res.status(200).json(updated || {});
  } catch (err) {
    next(err);
  }
});

workspaceRouter.get("/settings/branches/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const rows = await db.collection("branches").find({ organization_id: scope.orgId }).toArray();
    res.status(200).json(rows);
  } catch (err) {
    next(err);
  }
});

workspaceRouter.patch("/settings/branches/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const { id, status } = req.body || {};
    const updated = await db.collection("branches").findOneAndUpdate(
      { id: String(id), organization_id: scope.orgId },
      { $set: { status: String(status || "active"), updated_at: new Date() } },
      { returnDocument: "after" }
    );
    res.status(200).json(updated || {});
  } catch (err) {
    next(err);
  }
});

workspaceRouter.get("/settings/users/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const memberships = await db
      .collection("organization_memberships")
      .find({ organization_id: scope.orgId })
      .toArray();
    const userIds = memberships.map((m) => String(m.user_id));
    const users = userIds.length
      ? await db.collection("users").find({ id: { $in: userIds } }).toArray()
      : [];
    const byId = new Map(users.map((u) => [String(u.id), u]));
    res.status(200).json(
      memberships.map((m) => {
        const u = byId.get(String(m.user_id));
        return {
          id: String(m.id || m._id),
          user_id: String(m.user_id),
          user_name: u ? String(u.full_name || u.email) : String(m.user_id),
          user_email: u ? String(u.email) : "",
          status: String(m.status || "active"),
          is_owner: Boolean(m.is_owner),
        };
      })
    );
  } catch (err) {
    next(err);
  }
});

const dayHoursSchema = z.object({
  open: z.string().default("09:00"),
  close: z.string().default("22:00"),
  closed: z.boolean().default(false),
});

const restaurantProfileSchema = z.object({
  restaurant_id: z.string().optional(),
  name: z.string().min(2, "Restaurant name must be at least 2 characters").max(120),
  legal_business_name: z.string().max(160).optional().default(""),
  logo_url: z.string().max(1_600_000).optional().default(""),
  cover_image_url: z.string().max(1_600_000).optional().default(""),
  description: z.string().max(1000).optional().default(""),
  cuisine_type: z.string().max(100).optional().default(""),
  restaurant_category: z.string().max(100).optional().default(""),
  business_registration_number: z.string().max(100).optional().default(""),
  primary_contact_person: z.string().max(120).optional().default(""),
  business_email: z.string().email("Invalid business email").or(z.literal("")).optional().default(""),
  phone_number: z.string().max(40).optional().default(""),
  alternative_phone: z.string().max(40).optional().default(""),
  website: z.string().max(255).optional().default(""),
  address_line_1: z.string().max(200).optional().default(""),
  address_line_2: z.string().max(200).optional().default(""),
  city: z.string().max(100).optional().default(""),
  state: z.string().max(100).optional().default(""),
  postal_code: z.string().max(30).optional().default(""),
  country: z.string().max(100).optional().default(""),
  default_currency: z.string().min(2).max(10).optional().default("USD"),
  timezone: z.string().max(80).optional().default("UTC"),
  date_format: z.string().max(30).optional().default("YYYY-MM-DD"),
  operating_hours: z.record(dayHoursSchema).optional(),
  weekly_closing_days: z.array(z.string()).optional().default([]),
  gstin: z.string().max(40).optional().default(""),
  tax_registration_details: z.string().max(250).optional().default(""),
  invoice_business_name: z.string().max(160).optional().default(""),
  invoice_address: z.string().max(300).optional().default(""),
  tax_configuration: z
    .object({
      tax_label: z.string().max(40).default("GST"),
      default_rate_percent: z.number().min(0).max(50).default(5),
      tax_inclusive: z.boolean().default(false),
    })
    .optional(),
  social_links: z
    .object({
      instagram: z.string().max(255).default(""),
      facebook: z.string().max(255).default(""),
      website: z.string().max(255).default(""),
      other: z.string().max(255).default(""),
    })
    .optional(),
});

const DEFAULT_HOURS: Record<string, { open: string; close: string; closed: boolean }> = {
  monday: { open: "09:00", close: "22:00", closed: false },
  tuesday: { open: "09:00", close: "22:00", closed: false },
  wednesday: { open: "09:00", close: "22:00", closed: false },
  thursday: { open: "09:00", close: "22:00", closed: false },
  friday: { open: "09:00", close: "23:00", closed: false },
  saturday: { open: "09:00", close: "23:00", closed: false },
  sunday: { open: "10:00", close: "22:00", closed: false },
};

function canEditRestaurantProfile(
  authUser: NonNullable<Express.Request["authUser"]>,
  orgId: string
): boolean {
  if (authUser.access_level === "platform_super_admin") {
    return (
      authUser.access.platform_permissions.includes("platform.organizations.manage") ||
      authUser.access.platform_permissions.includes("platform.dashboard.view")
    );
  }
  const membership = authUser.access.organizations.find((o) => o.id === orgId);
  if (!membership) return false;
  if (membership.is_owner) return true;
  return (
    membership.permissions.includes("organization.settings.manage") ||
    membership.permissions.includes("restaurant.profile.manage") ||
    membership.permissions.includes("restaurant.manage")
  );
}

function normalizeRestaurantProfile(doc: Record<string, unknown>, org: Record<string, unknown>) {
  return {
    id: String(doc.id || ""),
    organization_id: String(doc.organization_id || org.id || ""),
    restaurant_code: String(doc.restaurant_code || ""),
    status: String(doc.status || "active"),
    name: String(doc.name || ""),
    legal_business_name: String(doc.legal_business_name || ""),
    logo_url: String(doc.logo_url || ""),
    cover_image_url: String(doc.cover_image_url || ""),
    description: String(doc.description || ""),
    cuisine_type: String(doc.cuisine_type || ""),
    restaurant_category: String(doc.restaurant_category || doc.business_category || ""),
    business_registration_number: String(doc.business_registration_number || ""),
    primary_contact_person: String(doc.primary_contact_person || ""),
    business_email: String(doc.business_email || org.contact_email || ""),
    phone_number: String(doc.phone_number || ""),
    alternative_phone: String(doc.alternative_phone || ""),
    website: String(doc.website || ""),
    address_line_1: String(doc.address_line_1 || ""),
    address_line_2: String(doc.address_line_2 || ""),
    city: String(doc.city || ""),
    state: String(doc.state || ""),
    postal_code: String(doc.postal_code || ""),
    country: String(doc.country || org.country || ""),
    default_currency: String(doc.default_currency || org.default_currency || "USD"),
    timezone: String(doc.timezone || org.timezone || "UTC"),
    date_format: String(doc.date_format || "YYYY-MM-DD"),
    operating_hours: (doc.operating_hours as Record<string, unknown>) || DEFAULT_HOURS,
    weekly_closing_days: Array.isArray(doc.weekly_closing_days) ? doc.weekly_closing_days : [],
    gstin: String(doc.gstin || ""),
    tax_registration_details: String(doc.tax_registration_details || ""),
    invoice_business_name: String(doc.invoice_business_name || doc.legal_business_name || doc.name || ""),
    invoice_address: String(doc.invoice_address || ""),
    tax_configuration: (doc.tax_configuration as Record<string, unknown>) || {
      tax_label: "GST",
      default_rate_percent: 5,
      tax_inclusive: false,
    },
    social_links: (doc.social_links as Record<string, unknown>) || {
      instagram: "",
      facebook: "",
      website: String(doc.website || ""),
      other: "",
    },
    updated_at: doc.updated_at ? new Date(String(doc.updated_at)).toISOString() : null,
  };
}

workspaceRouter.get("/restaurant-profile/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const canEdit = canEditRestaurantProfile(req.authUser!, scope.orgId);

    const requestedRestId = typeof req.query.restaurant === "string" ? req.query.restaurant : "";
    const restaurant = requestedRestId
      ? await db
          .collection("restaurants")
          .findOne({ organization_id: scope.orgId, id: requestedRestId })
      : await db.collection("restaurants").findOne({ organization_id: scope.orgId });

    if (!restaurant) {
      res.status(200).json({
        setup_required: true,
        can_edit: canEdit,
        organization: { id: scope.orgId, name: scope.org.name },
        profile: null,
      });
      return;
    }

    res.status(200).json({
      setup_required: false,
      can_edit: canEdit,
      organization: { id: scope.orgId, name: scope.org.name },
      profile: normalizeRestaurantProfile(restaurant as Record<string, unknown>, scope.org),
    });
  } catch (err) {
    next(err);
  }
});

const upsertRestaurantProfileHandler: RequestHandler = async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    if (!canEditRestaurantProfile(req.authUser!, scope.orgId)) {
      throw new ForbiddenError("You do not have permission to edit the restaurant profile.");
    }

    const payload = req.body as z.infer<typeof restaurantProfileSchema>;
    const now = new Date();
    const requestedRestId =
      payload.restaurant_id ||
      (typeof req.query.restaurant === "string" ? req.query.restaurant : "");

    const existing = requestedRestId
      ? await db.collection("restaurants").findOne({ organization_id: scope.orgId, id: requestedRestId })
      : await db.collection("restaurants").findOne({ organization_id: scope.orgId });

    const fieldsToSave = {
      name: payload.name.trim(),
      legal_business_name: payload.legal_business_name,
      logo_url: payload.logo_url,
      cover_image_url: payload.cover_image_url,
      description: payload.description,
      cuisine_type: payload.cuisine_type,
      restaurant_category: payload.restaurant_category,
      business_registration_number: payload.business_registration_number,
      primary_contact_person: payload.primary_contact_person,
      business_email: payload.business_email,
      phone_number: payload.phone_number,
      alternative_phone: payload.alternative_phone,
      website: payload.website,
      address_line_1: payload.address_line_1,
      address_line_2: payload.address_line_2,
      city: payload.city,
      state: payload.state,
      postal_code: payload.postal_code,
      country: payload.country,
      default_currency: payload.default_currency,
      timezone: payload.timezone,
      date_format: payload.date_format,
      operating_hours: payload.operating_hours || DEFAULT_HOURS,
      weekly_closing_days: payload.weekly_closing_days || [],
      gstin: payload.gstin,
      tax_registration_details: payload.tax_registration_details,
      invoice_business_name: payload.invoice_business_name,
      invoice_address: payload.invoice_address,
      tax_configuration: payload.tax_configuration || {
        tax_label: "GST",
        default_rate_percent: 5,
        tax_inclusive: false,
      },
      social_links: payload.social_links || {
        instagram: "",
        facebook: "",
        website: payload.website || "",
        other: "",
      },
      updated_at: now,
    };

    let saved: Record<string, unknown>;
    if (existing) {
      const updated = await db
        .collection("restaurants")
        .findOneAndUpdate(
          { _id: existing._id, organization_id: scope.orgId },
          { $set: fieldsToSave },
          { returnDocument: "after" }
        );
      saved = (updated || existing) as Record<string, unknown>;
    } else {
      const newDoc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: scope.orgId,
        restaurant_code: `RST-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
        status: "active",
        created_at: now,
        ...fieldsToSave,
      };
      await db.collection("restaurants").insertOne(newDoc);
      saved = newDoc;
    }

    await db.collection("audit_logs").insertOne({
      _id: new ObjectId(),
      organization_id: scope.orgId,
      actor_id: req.authUser!.id,
      actor_email: req.authUser!.email,
      action: existing ? "restaurant_profile_updated" : "restaurant_profile_created",
      resource_type: "restaurant",
      resource_id: String(saved.id),
      metadata: { name: saved.name },
      created_at: now,
    });

    res.status(existing ? 200 : 201).json({
      setup_required: false,
      can_edit: true,
      organization: { id: scope.orgId, name: scope.org.name },
      profile: normalizeRestaurantProfile(saved, scope.org),
    });
  } catch (err) {
    next(err);
  }
};

workspaceRouter.patch(
  "/restaurant-profile/",
  validateBody(restaurantProfileSchema),
  upsertRestaurantProfileHandler
);
workspaceRouter.post(
  "/restaurant-profile/",
  validateBody(restaurantProfileSchema),
  upsertRestaurantProfileHandler
);

const mediaUploadSchema = z.object({
  kind: z.enum(["logo", "cover"]),
  data_url: z
    .string()
    .min(10)
    .max(1_600_000)
    .refine(
      (val) =>
        /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/i.test(val) ||
        /^https?:\/\//i.test(val),
      "Invalid image format. Provide a PNG, JPEG, WEBP, SVG data URL or HTTPS image URL."
    ),
  restaurant_id: z.string().optional(),
});

workspaceRouter.post(
  "/restaurant-profile/media/",
  validateBody(mediaUploadSchema),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      if (!canEditRestaurantProfile(req.authUser!, scope.orgId)) {
        throw new ForbiddenError("You do not have permission to upload restaurant media.");
      }

      const { kind, data_url, restaurant_id } = req.body as z.infer<typeof mediaUploadSchema>;
      const filter = restaurant_id
        ? { organization_id: scope.orgId, id: restaurant_id }
        : { organization_id: scope.orgId };
      const field = kind === "logo" ? "logo_url" : "cover_image_url";
      const now = new Date();
      const updated = await db
        .collection("restaurants")
        .findOneAndUpdate(filter, { $set: { [field]: data_url, updated_at: now } }, { returnDocument: "after" });

      if (!updated) {
        res.status(200).json({ [field]: data_url, persisted: false });
        return;
      }

      await db.collection("audit_logs").insertOne({
        _id: new ObjectId(),
        organization_id: scope.orgId,
        actor_id: req.authUser!.id,
        actor_email: req.authUser!.email,
        action: `restaurant_${kind}_updated`,
        resource_type: "restaurant",
        resource_id: String(updated.id),
        created_at: now,
      });

      res.status(200).json({
        [field]: data_url,
        persisted: true,
        profile: normalizeRestaurantProfile(updated as Record<string, unknown>, scope.org),
      });
    } catch (err) {
      next(err);
    }
  }
);
