# Restora

**Run Your Restaurant Smarter.**

Enterprise-grade restaurant management SaaS platform built with React, TypeScript, Tailwind CSS, Django REST Framework, PostgreSQL, MongoDB, Redis, and Celery.

## Architecture Overview

- **PostgreSQL (Source of Truth):** Users, Organizations, Restaurants, Branches, Roles, Subscriptions, Billing Records, and Audit Logs.
- **MongoDB (Events & Analytics):** Platform event history and aggregated dashboard projections.
- **Transactional Outbox:** `apps.events.models.OutboxEvent` + Celery worker (`publish_pending_outbox_events`) ensures MongoDB unavailability never fails a committed PostgreSQL transaction.
- **Access Control:** Three distinct access levels (`platform_super_admin`, `organization_admin`, `branch_user`) enforced server-side with session-bound JWT authentication.

## Quick Start (Docker Compose)

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Start all services (PostgreSQL, MongoDB, Redis, Django, Celery, React, Nginx):
   ```bash
   docker compose up --build -d
   ```
3. Seed baseline plans, feature flags, and create your Platform Super Admin:
   ```bash
   docker compose exec backend python manage.py seed_platform_data
   docker compose exec backend python manage.py createsuperuser
   ```
4. Open `http://localhost` (or `http://localhost:5173`) and sign in at `/login`.

## Local Development (Without Docker)

### Backend
```powershell
cd backend
.\.venv\Scripts\activate
$env:USE_SQLITE_FALLBACK="True"
python manage.py migrate
python manage.py seed_platform_data
python manage.py createsuperuser
python manage.py runserver
```

### Frontend
```powershell
cd frontend
npm install
npm run dev
```

## Running Tests

### Backend
```powershell
cd backend
$env:USE_SQLITE_FALLBACK="True"
.\.venv\Scripts\python.exe manage.py check
.\.venv\Scripts\python.exe manage.py test
```

### Frontend
```powershell
cd frontend
npx tsc --noEmit
npm run build
```
