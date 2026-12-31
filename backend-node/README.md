# Restora V3 — Node.js + Express + TypeScript + MongoDB Atlas Backend

Built alongside the existing Django backend for **Milestone 1** (Core Foundation, Authentication, RBAC, Organizations, Platform Super Admin).

## Prerequisites
- Node.js `20+` (verified on `v24.21.0`)
- Root `.env` with `MONGODB_URI`, `MONGODB_DB_NAME=restora_db`, `PORT=5000`, and `VITE_API_BASE_URL=http://localhost:5000/api/v1`

## Installation & Local Startup (Windows PowerShell)

```powershell
cd E:\Documents\Restora-Main
npm install
npm install --prefix backend-node
npm install --prefix frontend

# 1. Create or verify your Platform Super Admin in MongoDB Atlas (restora_db)
npm run create-superadmin

# 2. Start BOTH backend (http://localhost:5000) and frontend (http://localhost:5173) together
npm run dev
```

- **Frontend:** `http://localhost:5173` (Login: `http://localhost:5173/login`, Platform Admin: `http://localhost:5173/platform-admin`)
- **Backend API:** `http://localhost:5000/api/v1`
- **Health Check:** `http://localhost:5000/health`
- **Swagger / OpenAPI Docs:** `http://localhost:5000/api/docs`

## Running Automated Tests

```powershell
cd E:\Documents\Restora-Main\backend-node
npm run typecheck
npm run build
npm test
```
