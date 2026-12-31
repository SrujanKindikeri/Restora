import crypto from "crypto";
import { ObjectId } from "mongodb";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { getConfig, resetConfigForTest } from "../src/config/env.js";
import { ensureMongoIndexes } from "../src/database/indexes.js";
import { closeMongo, connectMongo, getDb } from "../src/database/mongo.js";
import { DEFAULT_PLATFORM_PERMISSIONS } from "../src/modules/access-control/permissions.js";
import { hashPassword } from "../src/utils/crypto.js";

const TEST_DB_NAME = "restora_db_test";

describe("Restora V3 Milestone 1 — Node.js + MongoDB Atlas Integration", () => {
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.MONGODB_DB_NAME = TEST_DB_NAME;
    process.env.JWT_ACCESS_SECRET = "test-access-secret-key-at-least-32-chars";
    process.env.JWT_REFRESH_SECRET = "test-refresh-secret-key-at-least-32-chars";
    resetConfigForTest();

    const db = await connectMongo(TEST_DB_NAME);
    // Clean only the dedicated test database before suite
    await db.dropDatabase();
    await ensureMongoIndexes(db);
    app = createApp();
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

  it("14 & 15. Health check returns 200 when connected and OpenAPI spec is served", async () => {
    const res = await request(app).get("/api/v1/health/");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.mongodb.database).toBe(TEST_DB_NAME);

    const spec = await request(app).get("/api/v1/openapi.json");
    expect(spec.status).toBe(200);
    expect(spec.body.openapi).toBe("3.0.3");
  });

  it("1, 2, 3, 4, 5, 6, 7. Auth lifecycle: Argon2id hashing, login, invalid credentials, rotation, reuse detection, expiration, logout", async () => {
    const reg = await request(app).post("/api/v1/auth/register/").send({
      email: "owner1@restora.test",
      password: "StrongPassword!123",
      full_name: "Owner One",
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user.access_level).toBe("organization_admin");

    // 3. Verify Argon2id hash stored in MongoDB (never plaintext)
    const userDoc = await getDb().collection("users").findOne({ email: "owner1@restora.test" });
    expect(userDoc?.password_hash).toMatch(/^\$argon2id\$/);

    // 2. Invalid credentials
    const badLogin = await request(app).post("/api/v1/auth/login/").send({
      email: "owner1@restora.test",
      password: "WrongPassword!999",
    });
    expect(badLogin.status).toBe(401);

    // 1. Successful login
    const login = await request(app).post("/api/v1/auth/login/").send({
      email: "owner1@restora.test",
      password: "StrongPassword!123",
    });
    expect(login.status).toBe(200);
    expect(login.body.access).toBeTruthy();
    const initialRefresh = login.body.refresh as string;

    // 5. Refresh token rotation
    const rotated = await request(app).post("/api/v1/auth/refresh/").send({
      refresh: initialRefresh,
    });
    expect(rotated.status).toBe(200);
    expect(rotated.body.access).toBeTruthy();
    expect(rotated.body.refresh).not.toBe(initialRefresh);
    const secondRefresh = rotated.body.refresh as string;

    // 6. Refresh token reuse detection -> revokes entire family
    const reuse = await request(app).post("/api/v1/auth/refresh/").send({
      refresh: initialRefresh,
    });
    expect(reuse.status).toBe(401);

    // Second refresh in same revoked family must now fail too
    const afterReuse = await request(app).post("/api/v1/auth/refresh/").send({
      refresh: secondRefresh,
    });
    expect(afterReuse.status).toBe(401);

    // 4. Access token expiration check
    const jwt = await import("jsonwebtoken");
    const expiredToken = jwt.default.sign(
      { sub: userDoc!._id.toString(), family_id: "any", access_level: "organization_admin", type: "access" },
      getConfig().jwtAccessSecret,
      { expiresIn: -10 }
    );
    const expiredRes = await request(app)
      .get("/api/v1/auth/me/")
      .set("Authorization", `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);

    // 7. Fresh login -> logout -> access token immediately rejected
    const login2 = await request(app).post("/api/v1/auth/login/").send({
      email: "owner1@restora.test",
      password: "StrongPassword!123",
    });
    const access2 = login2.body.access as string;
    const logoutRes = await request(app)
      .post("/api/v1/auth/logout/")
      .set("Authorization", `Bearer ${access2}`);
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await request(app)
      .get("/api/v1/auth/me/")
      .set("Authorization", `Bearer ${access2}`);
    expect(meAfterLogout.status).toBe(401);

    // 7b. End-to-end password reset email dispatch -> confirm reset -> revoke sessions -> login with new password
    const { requestPasswordReset } = await import("../src/modules/auth/auth.service.js");
    let capturedText = "";
    const mockTransporter = {
      sendMail: async (mailOpts: { text?: string }) => {
        capturedText = mailOpts.text || "";
        return {
          messageId: "<pwd-reset-test@gmail.com>",
          accepted: ["owner1@restora.test"],
          rejected: [],
          pending: [],
          response: "250 2.0.0 OK",
        };
      },
    };
    const resetReq = await requestPasswordReset("OWNER1@restora.test", "127.0.0.1", {
      transporter: mockTransporter as never,
    });
    expect(resetReq.issued).toBe(true);
    expect(resetReq.emailStatus).toBe("sent_to_provider");
    expect(resetReq.messageId).toBe("<pwd-reset-test@gmail.com>");

    const match = capturedText.match(/token=([A-Za-z0-9_-]+)/);
    expect(match).toBeTruthy();
    const rawResetToken = match![1];

    const resetConfirm = await request(app).post("/api/v1/auth/reset-password/").send({
      token: rawResetToken,
      new_password: "BrandNew!Password2026",
      confirm_password: "BrandNew!Password2026",
    });
    expect(resetConfirm.status).toBe(200);

    // Reuse of same token must fail
    const resetReuse = await request(app).post("/api/v1/auth/reset-password/").send({
      token: rawResetToken,
      new_password: "Another!Password2026",
    });
    expect(resetReuse.status).toBe(400);

    // Login with new password succeeds
    const newLogin = await request(app).post("/api/v1/auth/login/").send({
      email: "owner1@restora.test",
      password: "BrandNew!Password2026",
    });
    expect(newLogin.status).toBe(200);
  });

  it("8, 9, 10, 11, 12. Organizations, membership, role assignment, permission enforcement, and cross-tenant isolation", async () => {
    await request(app).post("/api/v1/auth/register/").send({
      email: "orgA@restora.test",
      password: "StrongPassword!123",
      full_name: "Org A Owner",
    });
    await request(app).post("/api/v1/auth/register/").send({
      email: "orgB@restora.test",
      password: "StrongPassword!123",
      full_name: "Org B Owner",
    });

    const loginA = await request(app).post("/api/v1/auth/login/").send({
      email: "orgA@restora.test",
      password: "StrongPassword!123",
    });
    const loginB = await request(app).post("/api/v1/auth/login/").send({
      email: "orgB@restora.test",
      password: "StrongPassword!123",
    });

    // 8. Organization creation
    const orgARes = await request(app)
      .post("/api/v1/organizations/")
      .set("Authorization", `Bearer ${loginA.body.access}`)
      .send({ name: "Bistro Alpha", contact_email: "hello@bistroalpha.test" });
    expect(orgARes.status).toBe(201);
    const orgAId = orgARes.body.id as string;

    const orgBRes = await request(app)
      .post("/api/v1/organizations/")
      .set("Authorization", `Bearer ${loginB.body.access}`)
      .send({ name: "Cafe Beta", contact_email: "hello@cafebeta.test" });
    expect(orgBRes.status).toBe(201);
    const orgBId = orgBRes.body.id as string;

    // 9. Organization membership
    const memberRes = await request(app)
      .post(`/api/v1/organizations/${orgAId}/members/`)
      .set("Authorization", `Bearer ${loginA.body.access}`)
      .send({
        email: "staffA@restora.test",
        full_name: "Staff A",
        password: "StrongPassword!123",
        is_owner: false,
      });
    expect(memberRes.status).toBe(201);
    const staffUserId = memberRes.body.user as string;

    // 10. Custom role creation & assignment
    const roleRes = await request(app)
      .post(`/api/v1/access-control/organizations/${orgAId}/roles/`)
      .set("Authorization", `Bearer ${loginA.body.access}`)
      .send({ name: "Cashier", permissions: ["branch.orders.view", "branch.orders.create"] });
    expect(roleRes.status).toBe(201);

    // Org roles cannot grant platform.* permissions
    const badRole = await request(app)
      .post(`/api/v1/access-control/organizations/${orgAId}/roles/`)
      .set("Authorization", `Bearer ${loginA.body.access}`)
      .send({ name: "Escalated", permissions: ["platform.dashboard.view"] });
    expect(badRole.status).toBe(403);

    const assignRes = await request(app)
      .post(`/api/v1/access-control/organizations/${orgAId}/assign-role/`)
      .set("Authorization", `Bearer ${loginA.body.access}`)
      .send({ user_id: staffUserId, role_id: roleRes.body.id });
    expect(assignRes.status).toBe(201);

    // 11. Permission enforcement: Staff A cannot manage org users
    const staffLogin = await request(app).post("/api/v1/auth/login/").send({
      email: "staffA@restora.test",
      password: "StrongPassword!123",
    });
    const forbiddenMembers = await request(app)
      .get(`/api/v1/organizations/${orgAId}/members/`)
      .set("Authorization", `Bearer ${staffLogin.body.access}`);
    expect(forbiddenMembers.status).toBe(403);

    // 12. Cross-tenant access prevention: Org A owner cannot access Org B dashboard
    const crossTenant = await request(app)
      .get(`/api/v1/organizations/${orgBId}/dashboard/`)
      .set("Authorization", `Bearer ${loginA.body.access}`);
    expect(crossTenant.status).toBe(403);
  });

  it("13. Platform Super Admin authorization vs Org Admin", async () => {
    const db = getDb();
    const now = new Date();
    const adminOid = new ObjectId();
    await db.collection("users").insertOne({
      _id: adminOid,
      email: "super@restora.app",
      full_name: "Platform Owner",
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
      user_id: adminOid.toString(),
      role_slug: "platform-super-admin",
      is_active: true,
      created_at: now,
    });

    const superLogin = await request(app).post("/api/v1/auth/login/").send({
      email: "super@restora.app",
      password: "SuperSecret!2026",
    });
    expect(superLogin.status).toBe(200);
    expect(superLogin.body.user.access.platform_permissions).toContain("platform.dashboard.view");

    const overview = await request(app)
      .get("/api/v1/platform-admin/overview/")
      .set("Authorization", `Bearer ${superLogin.body.access}`);
    expect(overview.status).toBe(200);
    expect(overview.body.metrics.total_organizations).toBeGreaterThanOrEqual(2);

    // Org Admin must receive 403 on platform-admin endpoints
    const orgLogin = await request(app).post("/api/v1/auth/login/").send({
      email: "orgA@restora.test",
      password: "StrongPassword!123",
    });
    const forbiddenPlatform = await request(app)
      .get("/api/v1/platform-admin/overview/")
      .set("Authorization", `Bearer ${orgLogin.body.access}`);
    expect(forbiddenPlatform.status).toBe(403);
  });

  it("14b. MongoDB failure handling returns 503 on health check when disconnected", async () => {
    await closeMongo();
    const res = await request(app).get("/api/v1/health/");
    expect(res.status).toBe(503);
    expect(res.body.status).toBe("degraded");
    // Reconnect for clean afterAll dropDatabase
    await connectMongo(TEST_DB_NAME);
  });
});
