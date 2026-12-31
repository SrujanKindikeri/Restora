import crypto from "crypto";
import readline from "readline";
import { ObjectId } from "mongodb";
import { ensureMongoIndexes } from "../database/indexes.js";
import { closeMongo, connectMongo } from "../database/mongo.js";
import { DEFAULT_PLATFORM_PERMISSIONS } from "../modules/access-control/permissions.js";
import { recordAuditEvent } from "../modules/audit/audit.service.js";
import { hashPassword } from "../utils/crypto.js";

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const onData = (char: Buffer) => {
      const str = char.toString("utf8");
      if (str === "\n" || str === "\r" || str === "\u0004") {
        process.stdin.off("data", onData);
      }
    };
    process.stdin.on("data", onData);
    rl.question(question, (ans) => {
      rl.close();
      resolve(ans);
    });
  });
}

async function main() {
  const db = await connectMongo();
  await ensureMongoIndexes(db);

  const email = (process.env.RESTORA_SUPERADMIN_EMAIL || "").trim().toLowerCase()
    || (await promptHidden("Platform Super Admin email: ")).trim().toLowerCase();
  if (!email || !email.includes("@")) {
    throw new Error("A valid email address is required.");
  }

  const fullName = process.env.RESTORA_SUPERADMIN_NAME || "Restora Platform Super Admin";
  const now = new Date();

  const existing = await db.collection("users").findOne({ email });
  let userId: string;

  if (existing) {
    if (existing.access_level !== "platform_super_admin") {
      throw new Error(`Account '${email}' exists with non-platform scope (${existing.access_level}). Refusing escalation.`);
    }
    userId = existing._id.toString();
    await db.collection("users").updateOne(
      { _id: existing._id },
      { $set: { is_active: true, status: "active", updated_at: now } }
    );
  } else {
    const password = process.env.RESTORA_SUPERADMIN_PASSWORD || (await promptHidden("Password: "));
    if (password.length < 10) {
      throw new Error("Password must be at least 10 characters.");
    }
    const passwordHash = await hashPassword(password);
    const doc = {
      _id: new ObjectId(),
      email,
      full_name: fullName,
      password_hash: passwordHash,
      access_level: "platform_super_admin",
      status: "active",
      is_active: true,
      email_verified_at: now,
      mfa_enabled: false,
      organization_id: null,
      assigned_branch_ids: [],
      failed_login_attempts: 0,
      locked_until: null,
      last_login: null,
      created_at: now,
      updated_at: now,
    };
    await db.collection("users").insertOne(doc);
    userId = doc._id.toString();
  }

  const roleId = crypto.randomUUID();
  await db.collection("roles").updateOne(
    { slug: "platform-super-admin" },
    {
      $setOnInsert: {
        _id: new ObjectId(),
        id: roleId,
        name: "Platform Super Admin",
        slug: "platform-super-admin",
        scope: "platform",
        organization_id: null,
        permissions: DEFAULT_PLATFORM_PERMISSIONS,
        is_system: true,
        created_at: now,
      },
    },
    { upsert: true }
  );

  await db.collection("platform_admin_assignments").updateOne(
    { user_id: userId },
    {
      $set: {
        role_slug: "platform-super-admin",
        is_active: true,
        updated_at: now,
      },
      $setOnInsert: {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        user_id: userId,
        created_at: now,
      },
    },
    { upsert: true }
  );

  await recordAuditEvent({
    actor_id: userId,
    actor_email: email,
    action: existing ? "platform_superadmin_verified" : "platform_superadmin_created",
    resource_type: "user",
    resource_id: userId,
  });

  console.log(`Platform Super Admin ready for '${email}' in database '${db.databaseName}'.`);
  await closeMongo();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : String(err));
  await closeMongo();
  process.exit(1);
});
