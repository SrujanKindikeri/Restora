import logging
import secrets
from datetime import timedelta
import pyotp
from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core import signing
from django.utils import timezone
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from apps.access_control.services import resolve_user_access
from apps.audit.models import AuditLog
from apps.audit.services import record_audit_event
from .crypto import (
    decrypt_mfa_secret,
    encrypt_mfa_secret,
    generate_secure_token,
    generate_totp_qr_svg_data_uri,
    hash_token,
)
from .models import (
    BackupCode,
    EmailVerification,
    LoginAttempt,
    MFAConfiguration,
    PasswordResetToken,
    SecurityEvent,
    User,
    UserSession,
)
from .serializers import (
    ChangePasswordSerializer,
    LoginAttemptHistorySerializer,
    LoginSerializer,
    MfaChallengeSerializer,
    MfaCodeSerializer,
    MfaDisableSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    SecurityEventSerializer,
    SessionTrackedTokenRefreshSerializer,
    UserSessionDetailSerializer,
    UserSummarySerializer,
    VerifyEmailSerializer,
)
from .services import (
    check_per_account_cooldown,
    clear_failed_login_counter,
    clear_refresh_cookie,
    create_authenticated_session,
    get_client_ip,
    record_security_event,
    register_failed_login,
    set_refresh_cookie,
)
from .throttles import LoginRateThrottle

logger = logging.getLogger(__name__)

MAX_FAILED_ATTEMPTS = 5
LOCKOUT_MINUTES = 15
MFA_CHALLENGE_SALT = "restora-mfa-challenge"


def _issue_login_response(user: User, remember_me: bool, ip_address: str | None, user_agent: str):
    refresh, session = create_authenticated_session(
        user=user,
        remember_me=remember_me,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    record_security_event(
        event_type="user_login",
        user=user,
        ip_address=ip_address,
        user_agent=user_agent,
        outcome=SecurityEvent.Outcome.SUCCESS,
        metadata={"session_id": str(session.id), "remember_me": remember_me},
    )
    record_audit_event(
        actor=user,
        action="user_login",
        resource_type="session",
        resource_id=str(session.id),
        organization=user.organization,
        severity=AuditLog.Severity.INFO,
        ip_address=ip_address,
        metadata={"remember_me": remember_me},
    )
    resp = Response(
        {
            "access": str(refresh.access_token),
            "refresh": str(refresh),
            "session_id": str(session.id),
            "user": UserSummarySerializer(user).data,
        },
        status=status.HTTP_200_OK,
    )
    set_refresh_cookie(resp, str(refresh), remember_me=remember_me)
    return resp


class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [LoginRateThrottle]

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        email = serializer.validated_data["email"].strip().lower()
        password = serializer.validated_data["password"]
        remember_me = serializer.validated_data["remember_me"]
        ip_address = get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")[:512]

        cooldown_blocked, retry_after = check_per_account_cooldown(email)
        if cooldown_blocked:
            return Response(
                {
                    "detail": "Too many failed login attempts. Please wait before trying again.",
                    "retry_after": retry_after,
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        user = User.objects.filter(email=email).first()

        if user and user.is_locked:
            LoginAttempt.objects.create(
                email=email,
                user=user,
                ip_address=ip_address,
                user_agent=user_agent,
                success=False,
                failure_reason="account_locked",
            )
            record_security_event(
                event_type="login_blocked_lockout",
                user=user,
                ip_address=ip_address,
                user_agent=user_agent,
                outcome=SecurityEvent.Outcome.BLOCKED,
            )
            return Response(
                {
                    "detail": "Account temporarily locked due to multiple failed attempts. Please try again later."
                },
                status=status.HTTP_423_LOCKED,
            )

        if not user or not user.check_password(password):
            register_failed_login(email)
            if user:
                user.failed_login_attempts += 1
                update_fields = ["failed_login_attempts"]
                if user.failed_login_attempts >= MAX_FAILED_ATTEMPTS:
                    user.locked_until = timezone.now() + timedelta(minutes=LOCKOUT_MINUTES)
                    update_fields.append("locked_until")
                    record_audit_event(
                        actor=user,
                        actor_email=user.email,
                        action="account_locked",
                        resource_type="user",
                        resource_id=str(user.id),
                        organization=user.organization,
                        severity=AuditLog.Severity.WARNING,
                        ip_address=ip_address,
                        metadata={"reason": "max_failed_login_attempts"},
                    )
                user.save(update_fields=update_fields)

            LoginAttempt.objects.create(
                email=email,
                user=user,
                ip_address=ip_address,
                user_agent=user_agent,
                success=False,
                failure_reason="invalid_credentials",
            )
            record_security_event(
                event_type="login_failed",
                user=user,
                ip_address=ip_address,
                user_agent=user_agent,
                outcome=SecurityEvent.Outcome.FAILURE,
                metadata={"email": email},
            )
            return Response(
                {"detail": "Invalid email or password."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        if not user.is_active or user.status != User.AccountStatus.ACTIVE:
            reason = f"account_{user.status}"
            LoginAttempt.objects.create(
                email=email,
                user=user,
                ip_address=ip_address,
                user_agent=user_agent,
                success=False,
                failure_reason=reason,
            )
            record_security_event(
                event_type="login_blocked_status",
                user=user,
                ip_address=ip_address,
                user_agent=user_agent,
                outcome=SecurityEvent.Outcome.BLOCKED,
                metadata={"status": user.status},
            )
            return Response(
                {"detail": "This account is inactive or suspended. Contact your administrator."},
                status=status.HTTP_403_FORBIDDEN,
            )

        # Check organization suspension for non-platform users
        if not user.is_platform_super_admin and user.organization_id:
            if user.organization.status == "suspended":
                access = resolve_user_access(user)
                if not access["organizations"]:
                    return Response(
                        {"detail": "Your organization is currently suspended."},
                        status=status.HTTP_403_FORBIDDEN,
                    )

        clear_failed_login_counter(email)
        user.failed_login_attempts = 0
        user.locked_until = None
        user.last_login = timezone.now()
        user.last_login_ip = ip_address
        user.save(
            update_fields=["failed_login_attempts", "locked_until", "last_login", "last_login_ip"]
        )

        # Check MFA requirement
        mfa_cfg = getattr(user, "mfa_config", None)
        if mfa_cfg and mfa_cfg.is_enabled:
            mfa_token = signing.dumps(
                {"uid": str(user.id), "remember_me": remember_me},
                salt=MFA_CHALLENGE_SALT,
            )
            return Response(
                {"mfa_required": True, "mfa_token": mfa_token},
                status=status.HTTP_200_OK,
            )

        LoginAttempt.objects.create(
            email=email,
            user=user,
            ip_address=ip_address,
            user_agent=user_agent,
            success=True,
        )
        return _issue_login_response(user, remember_me, ip_address, user_agent)


class SessionTrackedTokenRefreshView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        raw_refresh = request.data.get("refresh") or request.COOKIES.get(
            getattr(settings, "REFRESH_COOKIE_NAME", "restora_refresh")
        )
        if not raw_refresh:
            return Response(
                {"detail": "Refresh token is required."},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        serializer = SessionTrackedTokenRefreshSerializer(data={"refresh": raw_refresh})
        serializer.is_valid(raise_exception=True)
        resp = Response(serializer.validated_data, status=status.HTTP_200_OK)
        if "refresh" in serializer.validated_data:
            set_refresh_cookie(resp, serializer.validated_data["refresh"])
        return resp


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        session_id = request.auth.get("session_id") if request.auth else None
        if session_id:
            UserSession.objects.filter(id=session_id, user=request.user, is_active=True).update(
                is_active=False,
                revoked_at=timezone.now(),
                revoked_by=request.user,
            )

        refresh_token = request.data.get("refresh") or request.COOKIES.get(
            getattr(settings, "REFRESH_COOKIE_NAME", "restora_refresh")
        )
        if refresh_token:
            try:
                token = RefreshToken(refresh_token)
                token.blacklist()
            except Exception:
                pass

        record_security_event(
            event_type="user_logout",
            user=request.user,
            ip_address=get_client_ip(request),
            outcome=SecurityEvent.Outcome.SUCCESS,
        )
        record_audit_event(
            actor=request.user,
            action="user_logout",
            resource_type="session",
            resource_id=str(session_id or ""),
            organization=request.user.organization,
            ip_address=get_client_ip(request),
        )
        resp = Response({"detail": "Signed out successfully."}, status=status.HTTP_200_OK)
        clear_refresh_cookie(resp)
        return resp


class CurrentUserView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(UserSummarySerializer(request.user).data, status=status.HTTP_200_OK)


class PasswordResetRequestView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [LoginRateThrottle]

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"].strip().lower()
        user = User.objects.filter(email=email, is_active=True).first()
        if user:
            raw_token, token_hash = generate_secure_token()
            PasswordResetToken.objects.create(
                user=user,
                token_hash=token_hash,
                expires_at=timezone.now() + timedelta(minutes=30),
            )
            logger.info("Password reset token issued for user=%s", user.id)
            record_security_event(
                event_type="password_reset_requested",
                user=user,
                ip_address=get_client_ip(request),
                outcome=SecurityEvent.Outcome.SUCCESS,
            )
            record_audit_event(
                actor=user,
                action="password_reset_requested",
                resource_type="user",
                resource_id=str(user.id),
                ip_address=get_client_ip(request),
            )
            # Dispatch expiring single-use reset link via centralized email service (never returned in API response)
            reset_url = f"{settings.FRONTEND_URL}/reset-password?token={raw_token}"
            from apps.notifications.services import dispatch_notification

            dispatch_notification(
                event_type="password_reset",
                category="security",
                idempotency_key=f"password-reset:{user.id}:{token_hash[:16]}",
                subject="Reset your Restora password",
                body="Use the button below to reset your Restora password. This link expires in 30 minutes and can only be used once.",
                organization=user.organization,
                recipient_user=user,
                recipient_email=user.email,
                channels=["email"],
                context={"action_url": reset_url, "cta_label": "Reset Password"},
                deliver_sync=getattr(settings, "RUNNING_TESTS", False),
            )
        return Response(
            {
                "detail": "If an account with that email exists, password reset instructions have been sent."
            },
            status=status.HTTP_200_OK,
        )


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [LoginRateThrottle]

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        raw_token = serializer.validated_data["token"]
        uid = serializer.validated_data.get("uid", "").strip()

        user = None
        reset_record = None

        if uid:
            try:
                decoded_uid = force_str(urlsafe_base64_decode(uid))
                candidate = User.objects.get(pk=decoded_uid, is_active=True)
                if default_token_generator.check_token(candidate, raw_token):
                    user = candidate
            except Exception:
                user = None
        else:
            token_hash = hash_token(raw_token)
            reset_record = PasswordResetToken.objects.filter(
                token_hash=token_hash,
                used_at__isnull=True,
                expires_at__gt=timezone.now(),
            ).select_related("user").first()
            if reset_record and reset_record.user.is_active:
                user = reset_record.user

        if not user:
            return Response(
                {"detail": "Invalid or expired reset link."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.set_password(serializer.validated_data["new_password"])
        user.failed_login_attempts = 0
        user.locked_until = None
        user.save(update_fields=["password", "failed_login_attempts", "locked_until"])

        if reset_record:
            reset_record.used_at = timezone.now()
            reset_record.save(update_fields=["used_at"])

        UserSession.objects.filter(user=user, is_active=True).update(
            is_active=False, revoked_at=timezone.now(), revoked_by=user
        )
        record_security_event(
            event_type="password_reset_completed",
            user=user,
            ip_address=get_client_ip(request),
            outcome=SecurityEvent.Outcome.SUCCESS,
        )
        record_audit_event(
            actor=user,
            action="password_reset_completed",
            resource_type="user",
            resource_id=str(user.id),
            severity=AuditLog.Severity.INFO,
            ip_address=get_client_ip(request),
        )
        return Response(
            {"detail": "Password has been reset successfully."},
            status=status.HTTP_200_OK,
        )


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not request.user.check_password(serializer.validated_data["current_password"]):
            return Response(
                {"detail": "Current password is incorrect."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        request.user.set_password(serializer.validated_data["new_password"])
        request.user.save(update_fields=["password"])
        record_security_event(
            event_type="password_changed",
            user=request.user,
            ip_address=get_client_ip(request),
            outcome=SecurityEvent.Outcome.SUCCESS,
        )
        return Response({"detail": "Password updated successfully."}, status=status.HTTP_200_OK)


class VerifyEmailView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = VerifyEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        token_hash = hash_token(serializer.validated_data["token"])
        record = (
            EmailVerification.objects.filter(
                token_hash=token_hash,
                used_at__isnull=True,
                expires_at__gt=timezone.now(),
            )
            .select_related("user")
            .first()
        )
        if not record:
            return Response(
                {"detail": "Invalid or expired verification token."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        now = timezone.now()
        record.used_at = now
        record.save(update_fields=["used_at"])

        user = record.user
        user.email_verified_at = now
        if user.status == User.AccountStatus.PENDING_VERIFICATION:
            user.status = User.AccountStatus.ACTIVE
            user.is_active = True
        user.save(update_fields=["email_verified_at", "status", "is_active"])

        record_security_event(
            event_type="email_verified",
            user=user,
            ip_address=get_client_ip(request),
            outcome=SecurityEvent.Outcome.SUCCESS,
        )
        return Response({"detail": "Email verified successfully."}, status=status.HTTP_200_OK)


class ResendVerificationView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [LoginRateThrottle]

    def post(self, request):
        email = str(request.data.get("email", "")).strip().lower()
        user = User.objects.filter(email=email).first() if email else None
        if user and not user.is_email_verified:
            raw_token, token_hash = generate_secure_token()
            EmailVerification.objects.create(
                user=user,
                token_hash=token_hash,
                expires_at=timezone.now() + timedelta(hours=24),
            )
            record_security_event(
                event_type="email_verification_sent",
                user=user,
                ip_address=get_client_ip(request),
                outcome=SecurityEvent.Outcome.SUCCESS,
            )
            verify_url = f"{settings.FRONTEND_URL}/verify-email?token={raw_token}"
            from apps.notifications.services import dispatch_notification

            dispatch_notification(
                event_type="email_verification",
                category="security",
                idempotency_key=f"email-verify:{user.id}:{token_hash[:16]}",
                subject="Verify your Restora email address",
                body="Please verify your email address using the button below. This link expires in 24 hours.",
                organization=user.organization,
                recipient_user=user,
                recipient_email=user.email,
                channels=["email"],
                context={"action_url": verify_url, "cta_label": "Verify Email"},
                deliver_sync=getattr(settings, "RUNNING_TESTS", False),
            )
        return Response(
            {"detail": "If your account requires verification, a new link has been sent."},
            status=status.HTTP_200_OK,
        )


class MfaSetupView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        secret = pyotp.random_base32()
        cfg, _ = MFAConfiguration.objects.get_or_create(user=request.user)
        cfg.encrypted_secret = encrypt_mfa_secret(secret)
        cfg.is_enabled = False
        cfg.save(update_fields=["encrypted_secret", "is_enabled", "updated_at"])

        uri = pyotp.TOTP(secret).provisioning_uri(
            name=request.user.email, issuer_name="Restora"
        )
        qr_svg = generate_totp_qr_svg_data_uri(uri)
        return Response(
            {"provisioning_uri": uri, "qr_svg": qr_svg, "manual_secret": secret},
            status=status.HTTP_200_OK,
        )


class MfaVerifySetupView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = MfaCodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        cfg = getattr(request.user, "mfa_config", None)
        if not cfg or not cfg.encrypted_secret:
            return Response(
                {"detail": "MFA setup has not been initiated."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        secret = decrypt_mfa_secret(cfg.encrypted_secret)
        if not pyotp.TOTP(secret).verify(serializer.validated_data["code"], valid_window=1):
            return Response(
                {"detail": "Invalid authenticator code."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        cfg.is_enabled = True
        cfg.verified_at = timezone.now()
        cfg.save(update_fields=["is_enabled", "verified_at", "updated_at"])

        # Generate 8 single-use backup codes
        BackupCode.objects.filter(user=request.user).delete()
        raw_codes = []
        for _ in range(8):
            code = f"{secrets.token_hex(2).upper()}-{secrets.token_hex(2).upper()}"
            raw_codes.append(code)
            BackupCode.objects.create(user=request.user, code_hash=hash_token(code))

        record_security_event(
            event_type="mfa_enabled",
            user=request.user,
            ip_address=get_client_ip(request),
            outcome=SecurityEvent.Outcome.SUCCESS,
        )
        return Response({"enabled": True, "backup_codes": raw_codes}, status=status.HTTP_200_OK)


class MfaChallengeView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [LoginRateThrottle]

    def post(self, request):
        serializer = MfaChallengeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            payload = signing.loads(
                serializer.validated_data["mfa_token"],
                salt=MFA_CHALLENGE_SALT,
                max_age=300,
            )
            user = User.objects.get(pk=payload["uid"], is_active=True)
        except Exception:
            return Response(
                {"detail": "MFA challenge expired or invalid."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        cfg = getattr(user, "mfa_config", None)
        if not cfg or not cfg.is_enabled:
            return Response(
                {"detail": "MFA is not enabled on this account."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        secret = decrypt_mfa_secret(cfg.encrypted_secret)
        ip_address = get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")[:512]
        if not pyotp.TOTP(secret).verify(serializer.validated_data["code"], valid_window=1):
            record_security_event(
                event_type="mfa_challenge_failed",
                user=user,
                ip_address=ip_address,
                user_agent=user_agent,
                outcome=SecurityEvent.Outcome.FAILURE,
            )
            return Response(
                {"detail": "Invalid authenticator code."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        LoginAttempt.objects.create(
            email=user.email,
            user=user,
            ip_address=ip_address,
            user_agent=user_agent,
            success=True,
        )
        return _issue_login_response(
            user, bool(payload.get("remember_me")), ip_address, user_agent
        )


class MfaRecoveryView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [LoginRateThrottle]

    def post(self, request):
        serializer = MfaChallengeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            payload = signing.loads(
                serializer.validated_data["mfa_token"],
                salt=MFA_CHALLENGE_SALT,
                max_age=300,
            )
            user = User.objects.get(pk=payload["uid"], is_active=True)
        except Exception:
            return Response(
                {"detail": "MFA challenge expired or invalid."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        code_hash = hash_token(serializer.validated_data["code"].strip().upper())
        backup = BackupCode.objects.filter(
            user=user, code_hash=code_hash, used_at__isnull=True
        ).first()
        if not backup:
            record_security_event(
                event_type="mfa_recovery_failed",
                user=user,
                ip_address=get_client_ip(request),
                outcome=SecurityEvent.Outcome.FAILURE,
            )
            return Response(
                {"detail": "Invalid or already used recovery code."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        backup.used_at = timezone.now()
        backup.save(update_fields=["used_at"])
        ip_address = get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")[:512]
        record_security_event(
            event_type="mfa_recovery_used",
            user=user,
            ip_address=ip_address,
            outcome=SecurityEvent.Outcome.SUCCESS,
        )
        return _issue_login_response(
            user, bool(payload.get("remember_me")), ip_address, user_agent
        )


class MfaDisableView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = MfaDisableSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not request.user.check_password(serializer.validated_data["password"]):
            return Response(
                {"detail": "Password verification failed."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        MFAConfiguration.objects.filter(user=request.user).update(
            is_enabled=False, encrypted_secret=""
        )
        BackupCode.objects.filter(user=request.user).delete()
        record_security_event(
            event_type="mfa_disabled",
            user=request.user,
            ip_address=get_client_ip(request),
            outcome=SecurityEvent.Outcome.SUCCESS,
        )
        return Response({"enabled": False}, status=status.HTTP_200_OK)


class UserSessionsListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        sessions = UserSession.objects.filter(user=request.user, is_active=True)
        current_sid = str(request.auth.get("session_id")) if request.auth else ""
        data = UserSessionDetailSerializer(sessions, many=True).data
        for item in data:
            item["is_current"] = str(item["id"]) == current_sid
        return Response(data, status=status.HTTP_200_OK)


class UserSessionDetailDeleteView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, session_id):
        updated = UserSession.objects.filter(
            id=session_id, user=request.user, is_active=True
        ).update(is_active=False, revoked_at=timezone.now(), revoked_by=request.user)
        if not updated:
            return Response({"detail": "Session not found."}, status=status.HTTP_404_NOT_FOUND)
        record_security_event(
            event_type="session_revoked_by_user",
            user=request.user,
            ip_address=get_client_ip(request),
            metadata={"session_id": str(session_id)},
        )
        return Response({"detail": "Session revoked."}, status=status.HTTP_200_OK)


class RevokeAllOtherSessionsView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        current_sid = request.auth.get("session_id") if request.auth else None
        qs = UserSession.objects.filter(user=request.user, is_active=True)
        if current_sid:
            qs = qs.exclude(id=current_sid)
        count = qs.update(is_active=False, revoked_at=timezone.now(), revoked_by=request.user)
        record_security_event(
            event_type="all_other_sessions_revoked",
            user=request.user,
            ip_address=get_client_ip(request),
            metadata={"revoked_count": count},
        )
        return Response({"revoked_count": count}, status=status.HTTP_200_OK)


class UserLoginHistoryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        attempts = LoginAttempt.objects.filter(user=request.user)[:30]
        return Response(LoginAttemptHistorySerializer(attempts, many=True).data)


class UserSecurityEventsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        events = SecurityEvent.objects.filter(user=request.user)[:30]
        return Response(SecurityEventSerializer(events, many=True).data)
