from django.utils.text import slugify
from rest_framework import serializers
from apps.access_control.models import Permission, Role as RbacRole, RolePermission
from apps.accounts.models import LoginAttempt, SecurityEvent, User, UserSession
from apps.audit.models import AuditLog
from apps.events.models import OutboxEvent
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
from apps.subscriptions.models import BillingRecord, OrganizationSubscription, SubscriptionPlan
from .models import (
    FeatureFlag,
    PlatformAdminAssignment,
    PlatformAnnouncement,
    PlatformNotification,
    SupportTicket,
    SystemSetting,
)


class OrganizationSerializer(serializers.ModelSerializer):
    restaurants_count = serializers.IntegerField(source="restaurants.count", read_only=True)
    branches_count = serializers.IntegerField(source="branches.count", read_only=True)
    users_count = serializers.IntegerField(source="users.count", read_only=True)
    subscription_status = serializers.CharField(source="subscription.status", read_only=True, default=None)
    plan_name = serializers.CharField(source="subscription.plan.name", read_only=True, default=None)

    class Meta:
        model = Organization
        fields = [
            "id",
            "name",
            "slug",
            "status",
            "contact_email",
            "phone",
            "country",
            "timezone",
            "restaurants_count",
            "branches_count",
            "users_count",
            "subscription_status",
            "plan_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "slug", "created_at", "updated_at"]

    def create(self, validated_data):
        base_slug = slugify(validated_data["name"])[:180] or "org"
        slug = base_slug
        counter = 1
        while Organization.objects.filter(slug=slug).exists():
            slug = f"{base_slug}-{counter}"
            counter += 1
        validated_data["slug"] = slug
        return super().create(validated_data)


class RestaurantSerializer(serializers.ModelSerializer):
    organization_name = serializers.CharField(source="organization.name", read_only=True)
    branches_count = serializers.IntegerField(source="branches.count", read_only=True)

    class Meta:
        model = Restaurant
        fields = [
            "id",
            "organization",
            "organization_name",
            "name",
            "slug",
            "cuisine_type",
            "status",
            "branches_count",
            "created_at",
        ]
        read_only_fields = ["id", "slug", "created_at"]

    def create(self, validated_data):
        org = validated_data["organization"]
        base_slug = slugify(validated_data["name"])[:180] or "restaurant"
        slug = base_slug
        counter = 1
        while Restaurant.objects.filter(organization=org, slug=slug).exists():
            slug = f"{base_slug}-{counter}"
            counter += 1
        validated_data["slug"] = slug
        return super().create(validated_data)


class BranchSerializer(serializers.ModelSerializer):
    organization_name = serializers.CharField(source="organization.name", read_only=True)
    restaurant_name = serializers.CharField(source="restaurant.name", read_only=True)

    class Meta:
        model = Branch
        fields = [
            "id",
            "organization",
            "organization_name",
            "restaurant",
            "restaurant_name",
            "name",
            "code",
            "address",
            "city",
            "country",
            "status",
            "created_at",
        ]
        read_only_fields = ["id", "organization", "created_at"]

    def create(self, validated_data):
        validated_data["organization"] = validated_data["restaurant"].organization
        return super().create(validated_data)


class PlatformUserSerializer(serializers.ModelSerializer):
    organization_name = serializers.CharField(source="organization.name", read_only=True, default=None)
    active_sessions_count = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "full_name",
            "access_level",
            "organization",
            "organization_name",
            "is_active",
            "is_locked",
            "failed_login_attempts",
            "last_login",
            "last_login_ip",
            "active_sessions_count",
            "created_at",
        ]
        read_only_fields = ["id", "is_locked", "failed_login_attempts", "last_login", "last_login_ip", "created_at"]

    def get_active_sessions_count(self, obj) -> int:
        return obj.sessions.filter(is_active=True).count()


class UserSessionSerializer(serializers.ModelSerializer):
    user_email = serializers.EmailField(source="user.email", read_only=True)
    user_name = serializers.CharField(source="user.full_name", read_only=True)

    class Meta:
        model = UserSession
        fields = [
            "id",
            "user",
            "user_email",
            "user_name",
            "ip_address",
            "user_agent",
            "remember_me",
            "is_active",
            "revoked_at",
            "created_at",
            "expires_at",
        ]


class LoginAttemptSerializer(serializers.ModelSerializer):
    class Meta:
        model = LoginAttempt
        fields = ["id", "email", "ip_address", "user_agent", "success", "failure_reason", "created_at"]


class SubscriptionPlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = SubscriptionPlan
        fields = [
            "id",
            "name",
            "code",
            "monthly_price",
            "annual_price",
            "max_restaurants",
            "max_branches",
            "max_users",
            "features",
            "is_active",
            "created_at",
        ]


class OrganizationSubscriptionSerializer(serializers.ModelSerializer):
    organization_name = serializers.CharField(source="organization.name", read_only=True)
    plan_name = serializers.CharField(source="plan.name", read_only=True)
    plan_code = serializers.CharField(source="plan.code", read_only=True)
    monthly_price = serializers.DecimalField(source="plan.monthly_price", max_digits=10, decimal_places=2, read_only=True)
    max_branches = serializers.IntegerField(source="plan.max_branches", read_only=True)
    max_users = serializers.IntegerField(source="plan.max_users", read_only=True)

    class Meta:
        model = OrganizationSubscription
        fields = [
            "id",
            "organization",
            "organization_name",
            "plan",
            "plan_name",
            "plan_code",
            "monthly_price",
            "max_branches",
            "max_users",
            "status",
            "billing_cycle",
            "trial_ends_at",
            "current_period_start",
            "current_period_end",
            "auto_renew",
            "created_at",
        ]


class BillingRecordSerializer(serializers.ModelSerializer):
    organization_name = serializers.CharField(source="organization.name", read_only=True)

    class Meta:
        model = BillingRecord
        fields = [
            "id",
            "organization",
            "organization_name",
            "subscription",
            "invoice_number",
            "amount",
            "currency",
            "status",
            "billed_at",
            "notes",
        ]


class AuditLogSerializer(serializers.ModelSerializer):
    organization_name = serializers.CharField(source="organization.name", read_only=True, default=None)

    class Meta:
        model = AuditLog
        fields = [
            "id",
            "actor_email",
            "action",
            "resource_type",
            "resource_id",
            "organization",
            "organization_name",
            "severity",
            "outcome",
            "correlation_id",
            "ip_address",
            "metadata",
            "created_at",
        ]


class FeatureFlagSerializer(serializers.ModelSerializer):
    class Meta:
        model = FeatureFlag
        fields = [
            "id",
            "key",
            "name",
            "description",
            "enabled",
            "rollout_percentage",
            "environment",
            "updated_at",
        ]


class SupportTicketSerializer(serializers.ModelSerializer):
    organization_name = serializers.CharField(source="organization.name", read_only=True, default=None)

    class Meta:
        model = SupportTicket
        fields = [
            "id",
            "organization",
            "organization_name",
            "subject",
            "description",
            "priority",
            "status",
            "created_at",
            "updated_at",
        ]


class PlatformNotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlatformNotification
        fields = ["id", "title", "message", "category", "is_read", "created_at"]


class SystemSettingSerializer(serializers.ModelSerializer):
    class Meta:
        model = SystemSetting
        fields = ["key", "value", "description", "updated_at"]


class PlatformPermissionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Permission
        fields = ["id", "code", "scope", "description"]


class PlatformRoleSerializer(serializers.ModelSerializer):
    permissions = serializers.SerializerMethodField()
    permission_codes = serializers.ListField(
        child=serializers.CharField(), write_only=True, required=False
    )

    class Meta:
        model = RbacRole
        fields = ["id", "name", "slug", "scope", "is_system", "permissions", "permission_codes", "created_at"]
        read_only_fields = ["id", "slug", "is_system", "created_at"]

    def get_permissions(self, obj: RbacRole) -> list[str]:
        return list(
            RolePermission.objects.filter(role=obj).values_list("permission__code", flat=True)
        )


class PlatformAdminAssignmentSerializer(serializers.ModelSerializer):
    user_email = serializers.EmailField(source="user.email", read_only=True)
    user_name = serializers.CharField(source="user.full_name", read_only=True)
    user_status = serializers.CharField(source="user.status", read_only=True)
    mfa_enabled = serializers.SerializerMethodField()
    role_name = serializers.CharField(source="role.name", read_only=True)
    role_slug = serializers.CharField(source="role.slug", read_only=True)
    last_login = serializers.DateTimeField(source="user.last_login", read_only=True)

    class Meta:
        model = PlatformAdminAssignment
        fields = [
            "id",
            "user",
            "user_email",
            "user_name",
            "user_status",
            "mfa_enabled",
            "role",
            "role_name",
            "role_slug",
            "is_active",
            "last_login",
            "created_at",
        ]

    def get_mfa_enabled(self, obj: PlatformAdminAssignment) -> bool:
        cfg = getattr(obj.user, "mfa_config", None)
        return bool(cfg and cfg.is_enabled)


class SecurityEventAdminSerializer(serializers.ModelSerializer):
    user_email = serializers.EmailField(source="user.email", read_only=True, default=None)

    class Meta:
        model = SecurityEvent
        fields = [
            "id",
            "user",
            "user_email",
            "event_type",
            "severity",
            "ip_address",
            "user_agent",
            "outcome",
            "metadata",
            "is_reviewed",
            "investigation_notes",
            "created_at",
        ]


class PlatformAnnouncementSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlatformAnnouncement
        fields = [
            "id",
            "title",
            "message",
            "audience",
            "status",
            "scheduled_at",
            "expires_at",
            "created_at",
            "updated_at",
        ]


class OutboxJobSerializer(serializers.ModelSerializer):
    class Meta:
        model = OutboxEvent
        fields = [
            "id",
            "event_type",
            "aggregate_type",
            "aggregate_id",
            "status",
            "attempts",
            "last_error",
            "created_at",
            "published_at",
        ]
