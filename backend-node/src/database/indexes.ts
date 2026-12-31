import { Db } from "mongodb";
import { logger } from "../config/logger.js";

/**
 * Idempotently ensures required collections, unique constraints, compound indexes,
 * and TTL indexes exist in `restora_db`. Never drops existing collections or data.
 */
export async function ensureMongoIndexes(db: Db): Promise<void> {
  // Users
  await db.collection("users").createIndexes([
    { key: { email: 1 }, unique: true, name: "uniq_user_email" },
    { key: { access_level: 1, status: 1 }, name: "idx_user_access_status" },
    { key: { organization_id: 1 }, name: "idx_user_org" },
  ]);

  // Refresh Sessions (rotating refresh tokens + reuse detection + TTL expiry)
  await db.collection("refresh_sessions").createIndexes([
    { key: { token_hash: 1 }, unique: true, name: "uniq_refresh_token_hash" },
    { key: { family_id: 1 }, name: "idx_refresh_family" },
    { key: { user_id: 1, is_active: 1 }, name: "idx_refresh_user_active" },
    { key: { expires_at: 1 }, expireAfterSeconds: 0, name: "ttl_refresh_expires" },
  ]);

  // Password Reset Tokens (single-use + TTL)
  await db.collection("password_reset_tokens").createIndexes([
    { key: { token_hash: 1 }, unique: true, name: "uniq_reset_token_hash" },
    { key: { user_id: 1 }, name: "idx_reset_user" },
    { key: { expires_at: 1 }, expireAfterSeconds: 0, name: "ttl_reset_expires" },
  ]);

  // Organizations
  await db.collection("organizations").createIndexes([
    { key: { slug: 1 }, unique: true, name: "uniq_org_slug" },
    { key: { organization_code: 1 }, unique: true, name: "uniq_org_code" },
    { key: { status: 1, created_at: -1 }, name: "idx_org_status_created" },
  ]);

  // Organization Memberships
  await db.collection("organization_memberships").createIndexes([
    { key: { organization_id: 1, user_id: 1 }, unique: true, name: "uniq_org_member" },
    { key: { user_id: 1, status: 1 }, name: "idx_member_user_status" },
  ]);

  // Restaurants & Branches
  await db.collection("restaurants").createIndexes([
    { key: { organization_id: 1, slug: 1 }, unique: true, name: "uniq_restaurant_org_slug" },
    {
      key: { organization_id: 1, idempotency_key: 1 },
      unique: true,
      sparse: true,
      name: "uniq_restaurant_org_idemp",
    },
  ]);
  await db.collection("branches").createIndexes([
    { key: { organization_id: 1, code: 1 }, unique: true, name: "uniq_branch_org_code" },
    { key: { restaurant_id: 1 }, name: "idx_branch_restaurant" },
  ]);

  // RBAC Roles & Assignments
  await db.collection("roles").createIndexes([
    { key: { slug: 1 }, unique: true, name: "uniq_role_slug" },
    { key: { scope: 1, organization_id: 1 }, name: "idx_role_scope_org" },
  ]);
  await db.collection("user_role_assignments").createIndexes([
    {
      key: { user_id: 1, role_id: 1, organization_id: 1 },
      unique: true,
      name: "uniq_user_role_org",
    },
  ]);

  // Platform Admin Assignments (strictly separate from org roles)
  await db.collection("platform_admin_assignments").createIndexes([
    { key: { user_id: 1 }, unique: true, name: "uniq_platform_admin_user" },
  ]);

  // Audit Logs & Login Attempts
  await db.collection("audit_logs").createIndexes([
    { key: { created_at: -1 }, name: "idx_audit_created" },
    { key: { organization_id: 1, created_at: -1 }, name: "idx_audit_org_created" },
    { key: { actor_id: 1, created_at: -1 }, name: "idx_audit_actor_created" },
  ]);
  await db.collection("login_attempts").createIndexes([
    { key: { email: 1, created_at: -1 }, name: "idx_login_email_created" },
  ]);

  // System Settings & Feature Flags (Platform Admin)
  await db.collection("feature_flags").createIndexes([
    { key: { key: 1 }, unique: true, name: "uniq_feature_flag_key" },
  ]);
  await db.collection("system_settings").createIndexes([
    { key: { key: 1 }, unique: true, name: "uniq_system_setting_key" },
  ]);

  // Operational & Ledger Collections (Tenant-aware & Idempotent)
  await db.collection("pos_orders").createIndexes([
    { key: { organization_id: 1, idempotency_key: 1 }, unique: true, name: "uniq_pos_order_idemp" },
    { key: { organization_id: 1, created_at: -1 }, name: "idx_pos_order_org_created" },
  ]);
  await db.collection("kitchen_tickets").createIndexes([
    { key: { order: 1, station: 1 }, unique: true, name: "uniq_kds_order_station" },
    { key: { organization_id: 1, status: 1 }, name: "idx_kds_org_status" },
  ]);
  await db.collection("stock_balances").createIndexes([
    { key: { organization_id: 1, ingredient_id: 1, location_id: 1 }, unique: true, name: "uniq_stock_bal" },
  ]);
  await db.collection("stock_movements").createIndexes([
    { key: { organization_id: 1, idempotency_key: 1 }, unique: true, name: "uniq_stock_mov_idemp" },
    { key: { organization_id: 1, created_at: -1 }, name: "idx_stock_mov_org_created" },
  ]);
  await db.collection("journal_entries").createIndexes([
    { key: { organization_id: 1, idempotency_key: 1 }, unique: true, name: "uniq_journal_idemp" },
    { key: { organization_id: 1, created_at: -1 }, name: "idx_journal_org_created" },
  ]);
  await db.collection("reservations").createIndexes([
    { key: { organization_id: 1, start_at: 1, end_at: 1 }, name: "idx_reservation_window" },
  ]);
  await db.collection("customers").createIndexes([
    { key: { organization_id: 1, created_at: -1 }, name: "idx_customer_org_created" },
  ]);
  await db.collection("invitations").createIndexes([
    { key: { token_hash: 1 }, unique: true, name: "uniq_invite_token_hash" },
    { key: { organization_id: 1, email: 1 }, name: "idx_invite_org_email" },
    { key: { expires_at: 1 }, expireAfterSeconds: 0, name: "ttl_invite_expires" },
  ]);
  await db.collection("organization_subscriptions").createIndexes([
    { key: { organization_id: 1 }, unique: true, name: "uniq_org_subscription" },
  ]);
  await db.collection("subscription_plans").createIndexes([
    { key: { code: 1 }, unique: true, name: "uniq_plan_code" },
  ]);

  logger.info({ db: db.databaseName }, "MongoDB indexes verified");
}
