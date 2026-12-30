# Restora — Microsoft Azure Production Deployment Guide

This guide deploys Restora using the shared container architecture (`docker-compose.cloud.yml`) on an Azure Ubuntu VM backed by managed Azure and MongoDB Atlas services.

## 1. Reference Architecture

- **Compute:** Azure Virtual Machine (Ubuntu 24.04 LTS, Docker Engine + Compose v2) in a VNet app subnet.
- **PostgreSQL:** Azure Database for PostgreSQL Flexible Server (Private Access / VNet Integration, `POSTGRES_SSLMODE=require`). **No public IP exposure.**
- **Redis:** Azure Cache for Redis (TLS port `6380`, `rediss://`, Private Endpoint).
- **MongoDB:** MongoDB Atlas (M10+ with Azure VNet Peering / Private Endpoint).
- **Reverse Proxy & TLS:** Nginx (`infrastructure/nginx/nginx.prod.conf`) terminating HTTPS (443) with Let's Encrypt certificates and redirecting HTTP (80) to HTTPS.
- **Secrets:** Azure Key Vault accessed via VM System-Assigned Managed Identity (`infrastructure/azure/fetch_keyvault_secrets.sh`).

## 2. Network & Firewall Security

1. **Network Security Group (NSG) for App VM:**
   - Allow inbound `80/tcp` and `443/tcp` from Internet / Azure Application Gateway.
   - Restrict inbound `22/tcp` (SSH) to your corporate VPN IP or use **Azure Bastion** (disable password SSH authentication).
   - Deny all other inbound traffic.
2. **PostgreSQL & Redis:**
   - Deploy inside private delegated/endpoint subnets with **public network access disabled**.
   - Allow `5432/tcp` (PostgreSQL) and `6380/tcp` (Redis TLS) **only** from the App VM subnet CIDR.

## 3. Initial Server Provisioning

```bash
# On the Azure Ubuntu VM
sudo mkdir -p /opt/restora
sudo chown "$USER":"$USER" /opt/restora
git clone https://github.com/SrujanKindikeri/Restora.git /opt/restora
cd /opt/restora

# Fetch secrets from Azure Key Vault via Managed Identity
export AZURE_KEY_VAULT_NAME="<your-key-vault-name>"
./infrastructure/azure/fetch_keyvault_secrets.sh /opt/restora/.env /opt/restora/.env.azure.example

# Obtain TLS certificate (first-time)
sudo certbot certonly --standalone -d app.restora.example.com

# Start production containers
docker compose -f docker-compose.cloud.yml up -d --build

# Verify database, seed baseline RBAC, and create Platform Super Admin
docker compose -f docker-compose.cloud.yml exec backend python manage.py check_db
docker compose -f docker-compose.cloud.yml exec backend python manage.py seed_platform_data
docker compose -f docker-compose.cloud.yml exec backend python manage.py create_platform_superadmin
```

## 4. Backups, Monitoring & Rollback

- **PostgreSQL Backups:** Enable Azure Flexible Server automated backups (7–35 day retention, geo-redundant if required) and run `infrastructure/scripts/backup.sh` + `infrastructure/scripts/restore_verify.sh` for periodic logical verification.
- **Health Checks:** `GET /api/v1/health/` (HTTP 200 when PostgreSQL is reachable, HTTP 503 when degraded) and `/api/v1/platform-admin/monitoring/` for platform administrators.
- **CI/CD & Rollback:** `.github/workflows/deploy-azure.yml` automatically rolls back to the previous Git commit and restarts containers if `docker compose up` or `/api/v1/health/` fails.
