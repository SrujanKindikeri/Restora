import pino from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL || "info",
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "*.password",
      "*.passwordHash",
      "*.password_hash",
      "*.refreshToken",
      "*.refresh_token",
      "*.access",
      "*.token",
      "*.mongodbUri",
      "*.MONGODB_URI",
    ],
    censor: "[REDACTED]",
  },
});
