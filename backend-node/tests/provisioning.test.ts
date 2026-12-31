import crypto from "crypto";
import { ObjectId } from "mongodb";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { resetConfigForTest } from "../src/config/env.js";
import { ensureMongoIndexes } from "../src/database/indexes.js";
import { closeMongo, connectMongo, getDb } from "../src/database/mongo.js";
import { DEFAULT_PLATFORM_PERMISSIONS } from "../src/modules/access-control/permissions.js";
import { createInvitationRecord } from "../src/modules/organizations/provisioning.service.js";
import { hashPassword } from "../src/utils/crypto.js";

const TEST_DB_NAME = "restora_db_test";

describe("Restora — Organization Provisioning, Subscriptions & Invitations", () => {
  let app: ReturnType<typeof createApp>;
  let superToken = "";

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

    const now = new Date();
    const superOid = new ObjectId();
    await db.collection("users").insertOne({
      _id: superOid,
      email: "superprov@restora.app",
      full_name: "Super Provisioner",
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

    const loginRes = await request(app).post("/api/v1/auth/login/").send({
      email: "superprov@restora.app",
      password: "SuperSecret!2026",
    });
    superToken = loginRes.body.access;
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

  it("provisions org + restaurant + multiple branches + subscription, enforces limits, accepts invite, and manages lifecycle", async () => {
    // 1. Provision org with 2 branches and max_branches = 2
    const prov = await request(app)
      .post("/api/v1/platform-admin/organizations/provision/")
      .set("Authorization", `Bearer ${superToken}`)
      .send({
        organization: { name: "Spice Route Group", contact_email: "ops@spiceroute.test", status: "active" },
        restaurant: { name: "Spice Route Bistro", cuisine_type: "Indian", tax_rate_percent: 5 },
        branches: [
          { name: "Indiranagar", city: "Bengaluru" },
          { name: "Koramangala", city: "Bengaluru" },
        ],
        subscription: { plan_code: "starter", status: "active", max_branches: 2, max_users: 3, duration_days: 30 },
        owner: { email: "owner@spiceroute.test", full_name: "Asha Rao", send_email: false },
      });
    expect(prov.status).toBe(201);
    const orgId = prov.body.organization.id as string;
    const restId = prov.body.restaurant.id as string;
    expect(prov.body.branches.length).toBe(2);

    // 2. Enforce branch limit (max_branches = 2 -> 3rd branch rejected with 403)
    const branchLimitRes = await request(app)
      .post(`/api/v1/platform-admin/organizations/${orgId}/branches/`)
      .set("Authorization", `Bearer ${superToken}`)
      .send({ restaurant: restId, name: "Whitefield", city: "Bengaluru" });
    expect(branchLimitRes.status).toBe(403);

    // 3. Create & accept invitation for owner -> Argon2id password -> immediate workspace access
    const inv = await createInvitationRecord({
      organizationId: orgId,
      organizationName: "Spice Route Group",
      email: "owner2@spiceroute.test",
      fullName: "Rohan Mehta",
      isOwner: true,
      invitedBy: "super",
      sendEmail: false,
    });

    const verifyInv = await request(app).get(`/api/v1/auth/invitations/verify/?token=${inv.rawToken}`);
    expect(verifyInv.status).toBe(200);
    expect(verifyInv.body.email).toBe("owner2@spiceroute.test");

    const acceptRes = await request(app).post("/api/v1/auth/invitations/accept/").send({
      token: inv.rawToken,
      password: "OwnerStrong!Pass2026",
    });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.access).toBeTruthy();
    const ownerToken = acceptRes.body.access as string;

    // Owner cannot access Platform Admin (403), CAN access own workspace (200)
    const forbiddenAdmin = await request(app)
      .get("/api/v1/platform-admin/overview/")
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(forbiddenAdmin.status).toBe(403);

    const wsRes = await request(app)
      .get(`/api/v1/workspace/context/?organization=${orgId}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(wsRes.status).toBe(200);
    expect(wsRes.body.branches.length).toBe(2);

    // 4. Revoked invitation rejected
    const invToRevoke = await createInvitationRecord({
      organizationId: orgId,
      organizationName: "Spice Route Group",
      email: "revoked@spiceroute.test",
      fullName: "Revoked User",
      invitedBy: "super",
      sendEmail: false,
    });
    const revokeRes = await request(app)
      .post(`/api/v1/platform-admin/invitations/${invToRevoke.summary.id}/revoke/`)
      .set("Authorization", `Bearer ${superToken}`);
    expect(revokeRes.status).toBe(200);

    const verifyRevoked = await request(app).get(
      `/api/v1/auth/invitations/verify/?token=${invToRevoke.rawToken}`
    );
    expect(verifyRevoked.status).toBe(400);

    // 5. Suspend -> Reactivate -> Archive
    const susp = await request(app)
      .post(`/api/v1/platform-admin/organizations/${orgId}/suspend/`)
      .set("Authorization", `Bearer ${superToken}`);
    expect(susp.status).toBe(200);
    expect(susp.body.status).toBe("suspended");

    const act = await request(app)
      .post(`/api/v1/platform-admin/organizations/${orgId}/activate/`)
      .set("Authorization", `Bearer ${superToken}`);
    expect(act.status).toBe(200);
    expect(act.body.status).toBe("active");

    const arch = await request(app)
      .post(`/api/v1/platform-admin/organizations/${orgId}/archive/`)
      .set("Authorization", `Bearer ${superToken}`);
    expect(arch.status).toBe(200);
    expect(arch.body.status).toBe("archived");

    // Upgrade subscription branch limit to 5 before adding a restaurant with an initial branch
    const subUpgrade = await request(app)
      .post(`/api/v1/platform-admin/organizations/${orgId}/subscription/`)
      .set("Authorization", `Bearer ${superToken}`)
      .send({ plan_code: "growth", status: "active", max_branches: 5, max_users: 50, duration_days: 30 });
    expect(subUpgrade.status).toBe(200);

    // 6. Add Restaurant under Organization with idempotency, initial branch, details, edit, suspend & activate
    const addRestPayload = {
      idempotency_key: "add-rest-idemp-1",
      name: "Spice Route Express",
      cuisine_type: "South Indian",
      business_type: "QSR",
      currency: "INR",
      timezone: "Asia/Kolkata",
      tax_rate_percent: 5,
      operating_hours: "08:00 - 22:00",
      initial_branch: { name: "HSR Layout", city: "Bengaluru" },
    };
    const addRest1 = await request(app)
      .post(`/api/v1/platform-admin/organizations/${orgId}/restaurants/`)
      .set("Authorization", `Bearer ${superToken}`)
      .send(addRestPayload);
    expect(addRest1.status).toBe(201);
    const addedRestId = addRest1.body.id as string;

    // Duplicate submission with same idempotency_key returns existing without creating a second restaurant
    const addRestDup = await request(app)
      .post(`/api/v1/platform-admin/organizations/${orgId}/restaurants/`)
      .set("Authorization", `Bearer ${superToken}`)
      .send(addRestPayload);
    expect(addRestDup.status).toBe(200);
    expect(addRestDup.body.id).toBe(addedRestId);

    const restDetail = await request(app)
      .get(`/api/v1/platform-admin/restaurants/${addedRestId}/`)
      .set("Authorization", `Bearer ${superToken}`);
    expect(restDetail.status).toBe(200);
    expect(restDetail.body.branches.length).toBe(1);

    const restSuspend = await request(app)
      .post(`/api/v1/platform-admin/restaurants/${addedRestId}/suspend/`)
      .set("Authorization", `Bearer ${superToken}`);
    expect(restSuspend.status).toBe(200);
    expect(restSuspend.body.status).toBe("suspended");

    const restActivate = await request(app)
      .post(`/api/v1/platform-admin/restaurants/${addedRestId}/activate/`)
      .set("Authorization", `Bearer ${superToken}`);
    expect(restActivate.status).toBe(200);
    expect(restActivate.body.status).toBe("active");
  });
});
