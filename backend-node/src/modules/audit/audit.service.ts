import { ObjectId } from "mongodb";
import { getDb } from "../../database/mongo.js";

export interface AuditEventInput {
  actor_id?: string | null;
  actor_email?: string | null;
  action: string;
  resource_type: string;
  resource_id: string;
  organization_id?: string | null;
  severity?: "info" | "warning" | "critical";
  ip_address?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAuditEvent(input: AuditEventInput): Promise<void> {
  const db = getDb();
  await db.collection("audit_logs").insertOne({
    _id: new ObjectId(),
    actor_id: input.actor_id ?? null,
    actor_email: input.actor_email ?? null,
    action: input.action,
    resource_type: input.resource_type,
    resource_id: input.resource_id,
    organization_id: input.organization_id ?? null,
    severity: input.severity ?? "info",
    ip_address: input.ip_address ?? null,
    metadata: input.metadata ?? {},
    created_at: new Date(),
  });
}
