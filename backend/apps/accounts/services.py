import uuid
from datetime import timedelta
from django.conf import settings
from django.core.cache import cache
from django.utils import timezone
from rest_framework_simplejwt.tokens import RefreshToken

from apps.audit.models import AuditLog
from apps.audit.services import record_audit_event
from .models import SecurityEvent, User, UserSession


def get_client_ip(request) -> str | None:
    xff = request.META.get("HTTP_X_FORWARDED_FOR")
    if xff:
        return xff.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR")


def parse_device_name(user_agent: str) -> str:
    ua = user_agent.lower()
    if "iphone" in ua or "ipad" in ua:
        return "Apple iOS Device"
    if "android" in ua:
        return "Android Device"
    if "mac os" in ua or "macintosh" in ua:
        return "macOS Browser"
    if "windows" in ua:
        return "Windows Browser"
    if "linux" in ua:
        return "Linux Browser"
    return "Web Browser"


def record_security_event(
    *,
    event_type: str,
    user: User | None = None,
    ip_address: str | None = None,
    user_agent: str = "",
    outcome: str = SecurityEvent.Outcome.SUCCESS,
    metadata: dict | None = None,
) -> SecurityEvent:
    return SecurityEvent.objects.create(
        user=user,
        event_type=event_type,
        ip_address=ip_address,
        user_agent=user_agent[:512],
        outcome=outcome,
        metadata=metadata or {},
    )


def create_authenticated_session(
    *,
    user: User,
    remember_me: bool,
    ip_address: str | None,
    user_agent: str,
) -> tuple[RefreshToken, UserSession]:
    session_id = uuid.uuid4()
    lifetime = timedelta(days=30) if remember_me else timedelta(days=7)
    refresh = RefreshToken.for_user(user)
    refresh.set_exp(lifetime=lifetime)
    refresh["session_id"] = str(session_id)
    refresh["access_level"] = user.access_level

    session = UserSession.objects.create(
        id=session_id,
        user=user,
        jti=str(refresh["jti"]),
        ip_address=ip_address,
        user_agent=user_agent[:512],
        device_name=parse_device_name(user_agent),
        remember_me=remember_me,
        expires_at=timezone.now() + lifetime,
    )
    return refresh, session


def suspend_user_account(
    *,
    user: User,
    reason: str,
    actor: User | None,
    ip_address: str | None = None,
) -> int:
    user.status = User.AccountStatus.SUSPENDED
    user.is_active = False
    user.suspension_reason = reason[:255]
    user.suspended_at = timezone.now()
    user.save(update_fields=["status", "is_active", "suspension_reason", "suspended_at"])

    revoked_count = UserSession.objects.filter(user=user, is_active=True).update(
        is_active=False, revoked_at=timezone.now(), revoked_by=actor
    )
    record_security_event(
        event_type="account_suspended",
        user=user,
        ip_address=ip_address,
        outcome=SecurityEvent.Outcome.SUCCESS,
        metadata={"reason": reason, "revoked_sessions": revoked_count},
    )
    record_audit_event(
        actor=actor,
        action="user_suspended",
        resource_type="user",
        resource_id=str(user.id),
        organization=user.organization,
        severity=AuditLog.Severity.WARNING,
        ip_address=ip_address,
        metadata={"reason": reason},
    )
    return revoked_count


def check_per_account_cooldown(email: str) -> tuple[bool, int]:
    """Return (is_blocked, retry_after_seconds) using Redis/cache."""
    key = f"restora:login_fail:{email.lower()}"
    data = cache.get(key)
    if not data:
        return False, 0
    count, blocked_until_ts = data
    now_ts = timezone.now().timestamp()
    if blocked_until_ts and blocked_until_ts > now_ts:
        return True, int(blocked_until_ts - now_ts)
    return False, 0


def register_failed_login(email: str) -> int:
    key = f"restora:login_fail:{email.lower()}"
    data = cache.get(key) or (0, 0)
    count = data[0] + 1
    blocked_until_ts = 0.0
    if count >= 5:
        # Progressive cooldown: 60s at 5, 300s at 8+
        cooldown = 300 if count >= 8 else 60
        blocked_until_ts = timezone.now().timestamp() + cooldown
    cache.set(key, (count, blocked_until_ts), timeout=900)
    return count


def clear_failed_login_counter(email: str) -> None:
    cache.delete(f"restora:login_fail:{email.lower()}")


def set_refresh_cookie(response, refresh_token: str, remember_me: bool = False) -> None:
    max_age = (30 if remember_me else 7) * 24 * 60 * 60
    response.set_cookie(
        key=getattr(settings, "REFRESH_COOKIE_NAME", "restora_refresh"),
        value=refresh_token,
        max_age=max_age,
        httponly=True,
        secure=not settings.DEBUG,
        samesite="Lax",
        path="/api/v1/auth/",
    )


def clear_refresh_cookie(response) -> None:
    response.delete_cookie(
        key=getattr(settings, "REFRESH_COOKIE_NAME", "restora_refresh"),
        path="/api/v1/auth/",
    )
