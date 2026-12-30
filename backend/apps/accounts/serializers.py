from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers
from rest_framework_simplejwt.exceptions import InvalidToken
from rest_framework_simplejwt.serializers import TokenRefreshSerializer

from apps.access_control.services import resolve_user_access
from .models import LoginAttempt, SecurityEvent, User, UserSession


class UserSummarySerializer(serializers.ModelSerializer):
    organization_name = serializers.CharField(source="organization.name", read_only=True, default=None)
    mfa_enabled = serializers.SerializerMethodField()
    access = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "full_name",
            "access_level",
            "status",
            "is_email_verified",
            "mfa_enabled",
            "organization",
            "organization_name",
            "is_active",
            "last_login",
            "created_at",
            "access",
        ]
        read_only_fields = fields

    def get_mfa_enabled(self, obj: User) -> bool:
        cfg = getattr(obj, "mfa_config", None)
        return bool(cfg and cfg.is_enabled)

    def get_access(self, obj: User) -> dict:
        return resolve_user_access(obj)


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    remember_me = serializers.BooleanField(required=False, default=False)


class SessionTrackedTokenRefreshSerializer(TokenRefreshSerializer):
    def validate(self, attrs):
        data = super().validate(attrs)
        refresh = self.token_class(attrs["refresh"])
        session_id = refresh.get("session_id")
        if session_id:
            if not UserSession.objects.filter(id=session_id, is_active=True).exists():
                raise InvalidToken("Session has been revoked.")
        return data


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()


class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField(required=False, allow_blank=True)
    token = serializers.CharField()
    new_password = serializers.CharField(write_only=True, trim_whitespace=False)
    confirm_password = serializers.CharField(write_only=True, trim_whitespace=False, required=False)

    def validate_new_password(self, value: str) -> str:
        validate_password(value)
        return value

    def validate(self, attrs):
        if "confirm_password" in attrs and attrs["new_password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": "Passwords do not match."})
        return attrs


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate_new_password(self, value: str) -> str:
        validate_password(value)
        return value


class VerifyEmailSerializer(serializers.Serializer):
    token = serializers.CharField()


class MfaCodeSerializer(serializers.Serializer):
    code = serializers.CharField(min_length=6, max_length=12)


class MfaChallengeSerializer(serializers.Serializer):
    mfa_token = serializers.CharField()
    code = serializers.CharField(min_length=6, max_length=16)


class MfaDisableSerializer(serializers.Serializer):
    password = serializers.CharField(write_only=True, trim_whitespace=False)


class UserSessionDetailSerializer(serializers.ModelSerializer):
    class Meta:
        model = UserSession
        fields = [
            "id",
            "ip_address",
            "device_name",
            "location",
            "remember_me",
            "is_active",
            "last_activity_at",
            "created_at",
            "expires_at",
        ]


class SecurityEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = SecurityEvent
        fields = ["id", "event_type", "ip_address", "outcome", "metadata", "created_at"]


class LoginAttemptHistorySerializer(serializers.ModelSerializer):
    class Meta:
        model = LoginAttempt
        fields = ["id", "email", "ip_address", "user_agent", "success", "failure_reason", "created_at"]
