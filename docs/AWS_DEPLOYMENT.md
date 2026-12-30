# Restora — AWS Production Deployment Guide

This guide deploys Restora using the exact same shared container architecture (`docker-compose.cloud.yml`) on AWS EC2 (Ubuntu) backed by managed AWS and MongoDB Atlas services.

## 1. Reference Architecture

- **Compute:** Amazon EC2 (Ubuntu 24.04 LTS, Docker Engine + Compose v2) in a VPC public/ALB-fronted subnet with an attached IAM Instance Profile.
- **PostgreSQL:** Amazon RDS for PostgreSQL in **private subnets** (`POSTGRES_SSLMODE=require`). **Publicly Accessible = No.**
- **Redis:** Amazon ElastiCache for Redis in **private subnets** (In-transit encryption TLS `rediss://`, auth token enabled).
- **MongoDB:** MongoDB Atlas (AWS PrivateLink or VPC Peering).
- **Reverse Proxy & TLS:** Nginx (`infrastructure/nginx/nginx.prod.conf`) terminating HTTPS (443) or sitting behind an AWS Application Load Balancer with ACM.
- **Secrets:** AWS Secrets Manager (`restora/production`) fetched via IAM Instance Profile (`infrastructure/aws/fetch_secrets_manager.sh`).

## 2. VPC, Security Groups & IAM Least Privilege

1. **App EC2 Security Group:**
   - Inbound: `80/tcp`, `443/tcp` from ALB or Internet.
   - SSH: Disable public `22/tcp`; use **AWS Systems Manager Session Manager** or restrict `22/tcp` strictly to a bastion/VPN IP with key-only auth.
2. **RDS & ElastiCache Security Groups:**
   - Inbound `5432/tcp` (RDS) and `6379/tcp` (ElastiCache) **only** from the App EC2 Security Group ID.
3. **IAM Instance Profile Policy:**
   - Grant `secretsmanager:GetSecretValue` strictly on `arn:aws:secretsmanager:<region>:<account>:secret:restora/production*`.

## 3. Initial Server Provisioning

```bash
# On the AWS EC2 Ubuntu instance
sudo mkdir -p /opt/restora
sudo chown "$USER":"$USER" /opt/restora
git clone https://github.com/SrujanKindikeri/Restora.git /opt/restora
cd /opt/restora

# Fetch secrets from AWS Secrets Manager via EC2 IAM Role
export AWS_SECRET_ID="restora/production"
export AWS_REGION="us-east-1"
./infrastructure/aws/fetch_secrets_manager.sh /opt/restora/.env /opt/restora/.env.aws.example

# Obtain TLS certificate (if terminating TLS on Nginx)
sudo certbot certonly --standalone -d app.restora.example.com

# Start production containers
docker compose -f docker-compose.cloud.yml up -d --build

# Verify database, seed baseline RBAC, and create Platform Super Admin
docker compose -f docker-compose.cloud.yml exec backend python manage.py check_db
docker compose -f docker-compose.cloud.yml exec backend python manage.py seed_platform_data
docker compose -f docker-compose.cloud.yml exec backend python manage.py create_platform_superadmin
```

## 4. Backups, Monitoring & Rollback

- **PostgreSQL Backups:** Enable Amazon RDS automated daily snapshots (7–35 day retention) + Multi-AZ for HA, plus `infrastructure/scripts/backup.sh` and `infrastructure/scripts/restore_verify.sh` for logical restore drills.
- **Health Checks & Logging:** Monitor `GET /api/v1/health/`, forward container stdout logs to Amazon CloudWatch Logs, and use `/api/v1/platform-admin/monitoring/` for platform-level telemetry.
- **CI/CD & Rollback:** `.github/workflows/deploy-aws.yml` automatically rolls back to the previous Git commit if deployment or `/api/v1/health/` fails.
