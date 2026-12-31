export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "Restora V3 API (Milestone 1)",
    version: "3.0.0",
    description: "Node.js + Express + TypeScript + MongoDB Atlas backend for Restora.",
  },
  servers: [{ url: "/api/v1" }],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
  },
  paths: {
    "/health/": {
      get: { summary: "API and MongoDB Atlas health check", responses: { "200": { description: "Healthy" }, "503": { description: "Degraded" } } },
    },
    "/auth/register/": {
      post: { summary: "Register organization owner account", responses: { "201": { description: "Created" } } },
    },
    "/auth/login/": {
      post: { summary: "Login with email and Argon2id password", responses: { "200": { description: "Authenticated" }, "401": { description: "Invalid credentials" } } },
    },
    "/auth/refresh/": {
      post: { summary: "Rotate refresh token (with reuse detection)", responses: { "200": { description: "Rotated" }, "401": { description: "Revoked or reused" } } },
    },
    "/auth/logout/": {
      post: { summary: "Revoke current session family", security: [{ bearerAuth: [] }], responses: { "200": { description: "Logged out" } } },
    },
    "/auth/me/": {
      get: { summary: "Get authenticated user and resolved RBAC access", security: [{ bearerAuth: [] }], responses: { "200": { description: "User summary" } } },
    },
    "/organizations/": {
      post: { summary: "Create organization", security: [{ bearerAuth: [] }], responses: { "201": { description: "Organization created" } } },
    },
    "/organizations/{orgId}/dashboard/": {
      get: { summary: "Tenant-isolated organization dashboard", security: [{ bearerAuth: [] }], responses: { "200": { description: "Dashboard" }, "403": { description: "Cross-tenant forbidden" } } },
    },
    "/platform-admin/overview/": {
      get: { summary: "Platform Super Admin command center overview", security: [{ bearerAuth: [] }], responses: { "200": { description: "Overview" }, "403": { description: "Platform Admin required" } } },
    },
  },
};
