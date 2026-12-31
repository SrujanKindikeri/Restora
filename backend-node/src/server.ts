import http from "http";
import { createApp } from "./app.js";
import { getConfig } from "./config/env.js";
import { logger } from "./config/logger.js";
import { ensureMongoIndexes } from "./database/indexes.js";
import { closeMongo, connectMongo } from "./database/mongo.js";
import { initRealtime } from "./realtime/socket.js";

async function start() {
  const cfg = getConfig();
  const db = await connectMongo();
  await ensureMongoIndexes(db);

  const app = createApp();
  const server = http.createServer(app);
  initRealtime(server);

  server.listen(cfg.port, () => {
    logger.info({ port: cfg.port, db: db.databaseName }, "Restora Node.js backend started");
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Graceful shutdown initiated");
    server.close(async () => {
      await closeMongo();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

start().catch((err) => {
  const errName = err instanceof Error ? err.name : "Unknown";
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes("tlsv1 alert internal error") || errName === "MongoServerSelectionError") {
    logger.fatal(
      { errName },
      "MongoDB Atlas connection failed. Verify your current public IP is allowlisted in MongoDB Atlas -> Network Access and that the cluster is active."
    );
  } else {
    logger.fatal({ errName, message }, "Failed to start server");
  }
  process.exit(1);
});
