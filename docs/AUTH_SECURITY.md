# Restora Authentication & Identity Security Architecture

## 1. Identity & Multi-Tenant Isolation
- **Custom User Model (`apps.accounts.models.User`):** UUID primary keys, email-based authentication, account lifecycle states (`pending_verification`, `active`, `suspended`, `disabled`, `pending_invitation`, `deactivated`), and temporary brute-force cooldowns.
- **Platform vs. Organization Isolation:** Platform permissions (`PlatformAdminAssignment` + `platform.*` codes) are strictly separated from organization memberships (`OrganizationMembership`) and branch access (`BranchAccessAssignment`). Restaurant-level roles never inherit platform privileges.

## 2. Session & Token Security
- **In-Memory Access Tokens + HttpOnly Refresh Cookies:** Short-lived JWT access tokens (15 min) are held strictly in browser memory on the frontend; long-lived refresh tokens are stored in `HttpOnly`, `SameSite=Lax` (`Secure` in production) cookies scoped to `/api/v1/auth/`.
- **Server-Tracked Sessions (`UserSession`):** Every authenticated session is persisted with `jti`, device metadata, IP address, and `last_activity_at`. Idle timeout (120 min), user revocation, admin revocation, password reset, and account suspension immediately invalidate active sessions.

## 3. MFA, Verification & Password Recovery
- **TOTP MFA (`MFAConfiguration`):** Secrets are encrypted at rest with Fernet (`apps.accounts.crypto`). Setup returns a base64 SVG QR code.
- **Backup Codes (`BackupCode`):** 8 single-use recovery codes stored as SHA-256 hashes.
- **Reset & Verification Tokens (`PasswordResetToken`, `EmailVerification`):** Cryptographically random tokens stored only as SHA-256 hashes with strict expiry and single-use enforcement. Forgot-password and resend-verification endpoints return generic responses to prevent account enumeration.

## 4. Rate Limiting & Security Auditing
- **Per-IP & Per-Account Protection:** `LoginRateThrottle` (10/min) plus Redis-backed progressive per-account cooldowns (`check_per_account_cooldown`, `register_failed_login`) and temporary 15-minute lockouts after 5 consecutive failures.
- **Immutable Event Trail:** `LoginAttempt`, `SecurityEvent`, and `AuditLog` record authentication and privilege changes in PostgreSQL without storing passwords, raw tokens, or MFA secrets.
