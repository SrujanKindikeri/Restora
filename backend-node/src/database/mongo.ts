import { ClientSession, Db, MongoClient } from "mongodb";
import { getConfig } from "../config/env.js";
import { logger } from "../config/logger.js";
import { ServiceUnavailableError } from "../shared/errors.js";

let client: MongoClient | null = null;
let dbInstance: Db | null = null;
let activeDbName: string | null = null;

export async function connectMongo(dbNameOverride?: string): Promise<Db> {
  const cfg = getConfig();
  const targetDb = dbNameOverride || cfg.mongodbDbName;

  if (client && dbInstance && activeDbName === targetDb) {
    return dbInstance;
  }

  if (client) {
    await client.close().catch(() => {});
    client = null;
    dbInstance = null;
  }

  client = new MongoClient(cfg.mongodbUri, {
    maxPoolSize: 20,
    minPoolSize: 2,
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 5000,
    socketTimeoutMS: 15000,
  });

  await client.connect();
  dbInstance = client.db(targetDb);
  activeDbName = targetDb;
  await dbInstance.command({ ping: 1 });
  logger.info({ db: targetDb }, "Connected to MongoDB Atlas");
  return dbInstance;
}

export function getDb(): Db {
  if (!dbInstance) {
    throw new ServiceUnavailableError("Database connection is not initialized.");
  }
  return dbInstance;
}

export function getMongoClient(): MongoClient {
  if (!client) {
    throw new ServiceUnavailableError("Database client is not initialized.");
  }
  return client;
}

export async function withMongoTransaction<T>(
  fn: (session: ClientSession) => Promise<T>
): Promise<T> {
  const mongoClient = getMongoClient();
  const session = mongoClient.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export async function checkMongoHealth(): Promise<{
  status: "healthy" | "unhealthy";
  database?: string;
  latency_ms?: number;
  detail?: string;
}> {
  const start = Date.now();
  try {
    const db = getDb();
    await db.command({ ping: 1 });
    return {
      status: "healthy",
      database: db.databaseName,
      latency_ms: Date.now() - start,
    };
  } catch (err) {
    logger.warn({ errType: err instanceof Error ? err.name : "Unknown" }, "MongoDB health check failed");
    return {
      status: "unhealthy",
      detail: "MongoDB connection unavailable",
    };
  }
}

export async function closeMongo(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    dbInstance = null;
    activeDbName = null;
    logger.info("MongoDB Atlas connection closed");
  }
}
