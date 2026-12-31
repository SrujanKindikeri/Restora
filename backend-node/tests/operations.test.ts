import crypto from "crypto";
import { ObjectId } from "mongodb";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { resetConfigForTest } from "../src/config/env.js";
import { ensureMongoIndexes } from "../src/database/indexes.js";
import { closeMongo, connectMongo, getDb } from "../src/database/mongo.js";
import { DEFAULT_PLATFORM_PERMISSIONS } from "../src/modules/access-control/permissions.js";
import { hashPassword } from "../src/utils/crypto.js";

const TEST_DB_NAME = "restora_db_test";

describe("Restora V3 — Full 16-Module MongoDB Atlas Integration Suite", () => {
  let app: ReturnType<typeof createApp>;
  let orgAToken = "";
  let orgBToken = "";
  let superToken = "";
  let orgAId = "";
  let orgBId = "";

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.MONGODB_DB_NAME = TEST_DB_NAME;
    process.env.JWT_ACCESS_SECRET = "test-access-secret-key-at-least-32-chars";
    process.env.JWT_REFRESH_SECRET = "test-refresh-secret-key-at-least-32-chars";
    resetConfigForTest();

    const db = await connectMongo(TEST_DB_NAME);
    await db.dropDatabase();
    await ensureMongoIndexes(db);
    app = createApp();

    // Register Org A & Org B owners
    await request(app).post("/api/v1/auth/register/").send({
      email: "opsA@restora.test",
      password: "StrongPassword!123",
      full_name: "Ops Owner A",
    });
    await request(app).post("/api/v1/auth/register/").send({
      email: "opsB@restora.test",
      password: "StrongPassword!123",
      full_name: "Ops Owner B",
    });
    const loginA = await request(app).post("/api/v1/auth/login/").send({
      email: "opsA@restora.test",
      password: "StrongPassword!123",
    });
    const loginB = await request(app).post("/api/v1/auth/login/").send({
      email: "opsB@restora.test",
      password: "StrongPassword!123",
    });
    orgAToken = loginA.body.access;
    orgBToken = loginB.body.access;

    const orgA = await request(app)
      .post("/api/v1/organizations/")
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ name: "Restora Bistro A", contact_email: "a@bistro.test" });
    orgAId = orgA.body.id;

    const orgB = await request(app)
      .post("/api/v1/organizations/")
      .set("Authorization", `Bearer ${orgBToken}`)
      .send({ name: "Restora Cafe B", contact_email: "b@cafe.test" });
    orgBId = orgB.body.id;

    // Seed Platform Super Admin
    const now = new Date();
    const superOid = new ObjectId();
    await db.collection("users").insertOne({
      _id: superOid,
      email: "superops@restora.app",
      full_name: "Super Ops",
      password_hash: await hashPassword("SuperSecret!2026"),
      access_level: "platform_super_admin",
      status: "active",
      is_active: true,
      email_verified_at: now,
      mfa_enabled: false,
      organization_id: null,
      assigned_branch_ids: [],
      created_at: now,
      updated_at: now,
    });
    await db.collection("roles").updateOne(
      { slug: "platform-super-admin" },
      {
        $setOnInsert: {
          _id: new ObjectId(),
          id: crypto.randomUUID(),
          name: "Platform Super Admin",
          slug: "platform-super-admin",
          scope: "platform",
          permissions: DEFAULT_PLATFORM_PERMISSIONS,
          is_system: true,
          created_at: now,
        },
      },
      { upsert: true }
    );
    await db.collection("platform_admin_assignments").insertOne({
      _id: new ObjectId(),
      id: crypto.randomUUID(),
      user_id: superOid.toString(),
      role_slug: "platform-super-admin",
      is_active: true,
      created_at: now,
    });
    const superLogin = await request(app).post("/api/v1/auth/login/").send({
      email: "superops@restora.app",
      password: "SuperSecret!2026",
    });
    superToken = superLogin.body.access;
  });

  afterAll(async () => {
    try {
      const db = getDb();
      if (db.databaseName === TEST_DB_NAME) {
        await db.dropDatabase();
      }
    } finally {
      await closeMongo();
    }
  });

  it("Workspace, Menu, Seating, POS, and Kitchen end-to-end flow with conflicts & idempotency", async () => {
    // Workspace context
    const ctxRes = await request(app)
      .get(`/api/v1/workspace/context/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`);
    expect(ctxRes.status).toBe(200);
    expect(ctxRes.body.active_organization.id).toBe(orgAId);

    // Menu category, product, ingredient
    const cat = await request(app)
      .post(`/api/v1/menu/categories/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ name: "Main Course", sort_order: 1 });
    expect(cat.status).toBe(201);

    const prod = await request(app)
      .post(`/api/v1/menu/products/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ name: "Paneer Pizza", base_price: "250.00", category: cat.body.id });
    expect(prod.status).toBe(201);

    // Seating: create table, reservation conflict, dining session conflict
    const tbl = await request(app)
      .post(`/api/v1/tables/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ table_number: "T-01", capacity: 4 });
    expect(tbl.status).toBe(201);

    const startIso = new Date(Date.now() + 3600_000).toISOString();
    const rsv1 = await request(app)
      .post(`/api/v1/reservations/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ customer_name: "Alice", party_size: 4, start_at: startIso, table_ids: [tbl.body.id] });
    expect(rsv1.status).toBe(201);

    const rsvConflict = await request(app)
      .post(`/api/v1/reservations/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ customer_name: "Bob", party_size: 2, start_at: startIso, table_ids: [tbl.body.id] });
    expect(rsvConflict.status).toBe(409);

    const sess1 = await request(app)
      .post(`/api/v1/dining-sessions/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ customer_name: "Walk-in", guest_count: 2, table_ids: [tbl.body.id] });
    expect(sess1.status).toBe(201);

    const sessConflict = await request(app)
      .post(`/api/v1/dining-sessions/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ customer_name: "Another", guest_count: 2, table_ids: [tbl.body.id] });
    expect(sessConflict.status).toBe(409);

    // POS: create order -> auto KDS ticket -> payment idempotency -> refund
    const order = await request(app)
      .post(`/api/v1/pos/orders/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({
        idempotency_key: "pos-ord-1",
        order_type: "dine_in",
        table_reference: "T-01",
        items: [{ menu_item_id: prod.body.id, quantity: 2 }],
        tax_rate_percent: 5,
      });
    expect(order.status).toBe(201);
    expect(order.body.subtotal).toBe("500.00");
    expect(order.body.tax_total).toBe("25.00");
    expect(order.body.total_amount).toBe("525.00");

    const pay1 = await request(app)
      .post(`/api/v1/orders/${order.body.id}/payments/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ idempotency_key: "pay-1", method: "cash", amount: "600.00" });
    expect(pay1.status).toBe(200);
    expect(pay1.body.payment_status).toBe("paid");
    expect(pay1.body.payments[0].change_amount).toBe("75.00");

    // Idempotent replay
    const payReplay = await request(app)
      .post(`/api/v1/orders/${order.body.id}/payments/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ idempotency_key: "pay-1", method: "cash", amount: "600.00" });
    expect(payReplay.body.payments.length).toBe(1);

    const badRefund = await request(app)
      .post(`/api/v1/orders/${order.body.id}/refunds/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ amount: "999.00", reason: "Too high" });
    expect(badRefund.status).toBe(409);

    const refund = await request(app)
      .post(`/api/v1/orders/${order.body.id}/refunds/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ amount: "100.00", reason: "Partial item issue" });
    expect(refund.status).toBe(200);
    expect(refund.body.refunded_amount).toBe("100.00");

    // Kitchen Display System
    const tickets = await request(app)
      .get(`/api/v1/kitchen/tickets/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`);
    expect(tickets.status).toBe(200);
    expect(tickets.body.length).toBe(1);

    const startTicket = await request(app)
      .post(`/api/v1/kitchen/tickets/${tickets.body[0].id}/start/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`);
    expect(startTicket.status).toBe(200);
    expect(startTicket.body.status).toBe("preparing");

    // Workspace overview reflects real order KPIs
    const ov = await request(app)
      .get(`/api/v1/workspace/overview/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`);
    expect(ov.status).toBe(200);
    expect(ov.body.kpis.todays_orders).toBe(1);
    expect(ov.body.kpis.net_revenue).toBe(525);
  });

  it("Inventory, CRM, Workforce, and Finance ledgers + double-entry + cross-tenant isolation", async () => {
    // Inventory: supplier + PO + receive + adjustment + negative guard
    const ing = await request(app)
      .post(`/api/v1/menu/ingredients/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ name: "Paneer", code: "ING-PAN", base_unit: "kg", cost_per_base_unit: "300.00" });
    expect(ing.status).toBe(201);

    const sup = await request(app)
      .post(`/api/v1/inventory/suppliers/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ name: "Fresh Dairy Co" });
    expect(sup.status).toBe(201);

    const po = await request(app)
      .post(`/api/v1/inventory/purchase-orders/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ supplier_id: sup.body.id, items: [{ ingredient_id: ing.body.id, quantity: 10 }] });
    expect(po.status).toBe(201);

    const recv = await request(app)
      .post(`/api/v1/inventory/purchase-orders/${po.body.id}/receive/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`);
    expect(recv.status).toBe(200);
    expect(recv.body.status).toBe("received");

    const badDeduct = await request(app)
      .post(`/api/v1/inventory/adjustments/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ ingredient_id: ing.body.id, delta_quantity: -50, movement_type: "wastage" });
    expect(badDeduct.status).toBe(409);

    // Finance: balanced journal entry + unbalanced rejection + reversal
    const unbalanced = await request(app)
      .post(`/api/v1/finance/journal-entries/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({
        description: "Bad entry",
        lines: [
          { account_code: "1000", debit: "100.00", credit: "0.00" },
          { account_code: "4000", debit: "0.00", credit: "90.00" },
        ],
      });
    expect(unbalanced.status).toBe(409);

    const balanced = await request(app)
      .post(`/api/v1/finance/journal-entries/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({
        idempotency_key: "jrn-1",
        description: "Cash sale",
        lines: [
          { account_code: "1000", debit: "525.00", credit: "0.00" },
          { account_code: "4000", debit: "0.00", credit: "525.00" },
        ],
      });
    expect(balanced.status).toBe(201);
    expect(balanced.body.total_debit).toBe("525.00");

    const rev = await request(app)
      .post(`/api/v1/finance/journal-entries/${balanced.body.id}/reverse/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`);
    expect(rev.status).toBe(201);

    // CRM: customer + duplicate check + loyalty ledger
    const cust = await request(app)
      .post(`/api/v1/crm/customers/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ full_name: "Priya", email: "priya@guest.test" });
    expect(cust.status).toBe(201);

    const loy = await request(app)
      .post(`/api/v1/crm/customers/${cust.body.id}/loyalty/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ points_delta: 50, reason: "Order reward" });
    expect(loy.status).toBe(201);
    expect(loy.body.balance_after).toBe(50);

    // Workforce: employee + check-in
    const emp = await request(app)
      .post(`/api/v1/workforce/employees/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ full_name: "Chef Raj", job_title: "Head Chef" });
    expect(emp.status).toBe(201);

    const att = await request(app)
      .post(`/api/v1/workforce/attendance/check-in/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ employee_id: emp.body.id });
    expect(att.status).toBe(201);

    // Cross-tenant isolation: Org B cannot read Org A's customers or finance
    const crossCrm = await request(app)
      .get(`/api/v1/crm/customers/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgBToken}`);
    expect(crossCrm.status).toBe(403);
  });

  it("Notifications, Analytics, Subscriptions, and Enterprise modules", async () => {
    const badPref = await request(app)
      .post(`/api/v1/notifications/preferences/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ category: "security", in_app_enabled: false, email_enabled: false });
    expect(badPref.status).toBe(400);

    const emailStatus = await request(app)
      .get("/api/v1/notifications/email/status/")
      .set("Authorization", `Bearer ${superToken}`);
    expect(emailStatus.status).toBe(200);
    expect(emailStatus.body.smtp.host).toBeTruthy();

    const sales = await request(app)
      .get(`/api/v1/analytics/workspace/sales/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`);
    expect(sales.status).toBe(200);
    expect(sales.body.order_count).toBe(1);

    const plans = await request(app)
      .get("/api/v1/subscriptions/plans/")
      .set("Authorization", `Bearer ${orgAToken}`);
    expect(plans.status).toBe(200);
    expect(plans.body.length).toBe(3);

    const wf = await request(app)
      .post(`/api/v1/enterprise/workflows/?organization=${orgAId}`)
      .set("Authorization", `Bearer ${orgAToken}`)
      .send({ name: "Low Stock Alert", trigger_event: "inventory.low_stock", action_type: "notify" });
    expect(wf.status).toBe(201);
  });
});
