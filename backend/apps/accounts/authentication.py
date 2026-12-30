from datetime import timedelta
from django.utils import timezone
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import InvalidToken
from .models import User, UserSession

SESSION_IDLE_TIMEOUT_MINUTES = 120


class SessionTrackedJWTAuthentication(JWTAuthentication):
    """Validates JWT, account lifecycle status, and active server-tracked session."""

    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        if not user.is_active or user.status != User.AccountStatus.ACTIVE:
            raise InvalidToken("Account is inactive or suspended.")

        session_id = validated_token.get("session_id")
        if session_id:
            session = UserSession.objects.filter(
                id=session_id, user=user, is_active=True
            ).first()
            if not session:
                raise InvalidToken("Session has been revoked or expired.")
            if session.expires_at <= timezone.now():
                session.is_active = False
                session.revoked_at = timezone.now()
                session.save(update_fields=["is_active", "revoked_at"])
                raise InvalidToken("Session has expired.")
            if session.last_activity_at < timezone.now() - timedelta(
                minutes=SESSION_IDLE_TIMEOUT_MINUTES
            ):
                session.is_active = False
                session.revoked_at = timezone.now()
                session.save(update_fields=["is_active", "revoked_at"])
                raise InvalidToken("Session timed out due to inactivity.")
            session.save(update_fields=["last_activity_at"])
        return user
