import { getConfig } from "../config/env.js";
import { logger } from "../config/logger.js";

/**
 * BullMQ integration seam (Redis optional for Milestone 1).
 * When REDIS_URL is configured and BullMQ workers are enabled in Milestone 2+,
 * queues will attach here without blocking Milestone 1 auth/RBAC startup.
 */
export function getQueueStatus(): { configured: boolean; mode: "redis_pending" | "disabled" } {
  const cfg = getConfig();
  if (cfg.redisUrl) {
    logger.debug("REDIS_URL detected; BullMQ workers deferred to Milestone 2");
    return { configured: true, mode: "redis_pending" };
  }
  return { configured: false, mode: "disabled" };
}
