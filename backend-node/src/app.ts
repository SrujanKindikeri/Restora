import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { getConfig } from "./config/env.js";
import { openApiSpec } from "./config/openapi.js";
import { checkMongoHealth } from "./database/mongo.js";
import { getQueueStatus } from "./jobs/bullmq.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { rbacRouter } from "./modules/access-control/rbac.routes.js";
import { analyticsRouter } from "./modules/analytics/analytics.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { crmRouter } from "./modules/crm/crm.routes.js";
import { enterpriseRouter } from "./modules/enterprise/enterprise.routes.js";
import { financeRouter } from "./modules/finance/finance.routes.js";
import { inventoryRouter } from "./modules/inventory/inventory.routes.js";
import { kitchenRouter } from "./modules/kitchen/kitchen.routes.js";
import { menuCatalogRouter, menusRouter, recipesRouter } from "./modules/menu/menu.routes.js";
import { notificationsRouter } from "./modules/notifications/notifications.routes.js";
import { organizationsRouter } from "./modules/organizations/org.routes.js";
import { platformAdminRouter } from "./modules/platform-admin/platformAdmin.routes.js";
import { ordersRouter, posRouter } from "./modules/pos/pos.routes.js";
import {
  diningSessionsRouter,
  floorPlansRouter,
  reservationsRouter,
  tablesRouter,
} from "./modules/seating/seating.routes.js";
import { subscriptionsRouter } from "./modules/subscriptions/subscriptions.routes.js";
import { workforceRouter } from "./modules/workforce/workforce.routes.js";
import { workspaceRouter } from "./modules/workspace/workspace.routes.js";

export function createApp() {
  const cfg = getConfig();
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: cfg.corsAllowedOrigins,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  const healthHandler = async (_req: express.Request, res: express.Response) => {
    const mongo = await checkMongoHealth();
    const queue = getQueueStatus();
    const healthy = mongo.status === "healthy";
    res.status(healthy ? 200 : 503).json({
      status: healthy ? "ok" : "degraded",
      database: mongo.status,
      mongodb: mongo,
      queue,
    });
  };

  app.get("/health", healthHandler);
  app.get("/api/v1/health/", healthHandler);

  app.get("/api/v1/openapi.json", (_req, res) => {
    res.status(200).json(openApiSpec);
  });
  app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));
  app.use("/api/v1/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));

  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/organizations", organizationsRouter);
  app.use("/api/v1/access-control", rbacRouter);
  app.use("/api/v1/platform-admin", platformAdminRouter);
  app.use("/api/v1/platform", platformAdminRouter);
  app.use("/api/v1/workspace", workspaceRouter);
  app.use("/api/v1/menus", menusRouter);
  app.use("/api/v1/menu", menuCatalogRouter);
  app.use("/api/v1/recipes", recipesRouter);
  app.use("/api/v1/tables", tablesRouter);
  app.use("/api/v1/floor-plans", floorPlansRouter);
  app.use("/api/v1/reservations", reservationsRouter);
  app.use("/api/v1/dining-sessions", diningSessionsRouter);
  app.use("/api/v1/pos", posRouter);
  app.use("/api/v1/orders", ordersRouter);
  app.use("/api/v1/kitchen", kitchenRouter);
  app.use("/api/v1/inventory", inventoryRouter);
  app.use("/api/v1/crm", crmRouter);
  app.use("/api/v1/workforce", workforceRouter);
  app.use("/api/v1/finance", financeRouter);
  app.use("/api/v1/notifications", notificationsRouter);
  app.use("/api/v1/analytics", analyticsRouter);
  app.use("/api/v1/subscriptions", subscriptionsRouter);
  app.use("/api/v1/enterprise", enterpriseRouter);

  app.use(errorHandler);
  return app;
}
