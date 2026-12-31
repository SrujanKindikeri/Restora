import path from "path";
import dotenv from "dotenv";
import { z } from "zod";

// Load root .env (two levels up from backend-node/src/config or one level from backend-node)
dotenv.config({ path: path.resolve(process.cwd(), "..", ".env") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  MONGODB_DB_NAME: z.string().min(1).default("restora_db"),
  JWT_ACCESS_SECRET: z.string().min(16).optional(),
  JWT_REFRESH_SECRET: z.string().min(16).optional(),
  DJANGO_SECRET_KEY: z.string().optional(),
  JWT_ACCESS_TOKEN_LIFETIME_MINUTES: z.coerce.number().int().positive().default(15),
  JWT_REFRESH_TOKEN_LIFETIME_DAYS: z.coerce.number().int().positive().default(7),
  CORS_ALLOWED_ORIGINS: z
    .string()
    .default("http://localhost:5173,http://127.0.0.1:5173"),
  REDIS_URL: z.string().optional(),
  EMAIL_HOST: z.string().default("smtp.gmail.com"),
  EMAIL_PORT: z.coerce.number().int().positive().default(587),
  EMAIL_USE_TLS: z.string().default("True"),
  EMAIL_USE_SSL: z.string().default("False"),
  EMAIL_HOST_USER: z.string().optional().default(""),
  EMAIL_HOST_PASSWORD: z.string().optional().default(""),
  DEFAULT_FROM_EMAIL: z.string().optional().default(""),
  EMAIL_TIMEOUT: z.coerce.number().int().positive().default(20),
  EMAIL_TEST_RECIPIENT: z.string().optional().default(""),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  port: number;
  mongodbUri: string;
  mongodbDbName: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  accessTtlMinutes: number;
  refreshTtlDays: number;
  corsAllowedOrigins: string[];
  redisUrl?: string;
  logLevel: string;
}

let cachedConfig: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (cachedConfig) return cachedConfig;

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  const raw = parsed.data;
  const fallbackSecret = raw.DJANGO_SECRET_KEY || "dev-only-node-jwt-secret-replace-in-production";
  const jwtAccessSecret = raw.JWT_ACCESS_SECRET || fallbackSecret;
  const jwtRefreshSecret = raw.JWT_REFRESH_SECRET || `${fallbackSecret}:refresh`;

  if (raw.NODE_ENV === "production") {
    if (jwtAccessSecret.includes("dev-only") || jwtAccessSecret.length < 32) {
      throw new Error("JWT_ACCESS_SECRET must be a strong secret (>= 32 chars) in production.");
    }
    if (!raw.EMAIL_HOST_USER || !raw.EMAIL_HOST_PASSWORD || raw.EMAIL_HOST_PASSWORD.includes("your-")) {
      throw new Error("EMAIL_HOST_USER and EMAIL_HOST_PASSWORD must be configured in production.");
    }
  }

  cachedConfig = {
    nodeEnv: raw.NODE_ENV,
    port: raw.PORT,
    mongodbUri: raw.MONGODB_URI,
    mongodbDbName: raw.MONGODB_DB_NAME,
    jwtAccessSecret,
    jwtRefreshSecret,
    accessTtlMinutes: raw.JWT_ACCESS_TOKEN_LIFETIME_MINUTES,
    refreshTtlDays: raw.JWT_REFRESH_TOKEN_LIFETIME_DAYS,
    corsAllowedOrigins: raw.CORS_ALLOWED_ORIGINS.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    redisUrl: raw.REDIS_URL,
    logLevel: raw.LOG_LEVEL,
  };
  return cachedConfig;
}

export function resetConfigForTest(): void {
  cachedConfig = null;
}
