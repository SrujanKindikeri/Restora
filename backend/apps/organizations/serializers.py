from rest_framework import serializers
from apps.access_control.models import BranchAccessAssignment, Permission, Role, RolePermission, UserRoleAssignment
from .models import (
    Branch,
    Organization,
    OrganizationActivity,
    OrganizationInvitation,
    OrganizationMembership,
    OrganizationSettings,
    Restaurant,
)


class TenantOrganizationSerializer(serializers.ModelSerializer):
    restaurants_count = serializers.IntegerField(source="restaurants.count", read_only=True)
    branches_count = serializers.IntegerField(source="branches.count", read_only=True)
    members_count = serializers.IntegerField(source="memberships.count", read_only=True)
    plan_name = serializers.CharField(source="subscription.plan.name", read_only=True, default=None)
    subscription_status = serializers.CharField(
        source="subscription.status", read_only=True, default=None
    )

    class Meta:
        model = Organization
        fields = [
            "id",
            "name",
            "slug",
            "legal_name",
            "organization_code",
            "contact_email",
            "phone",
            "website",
            "industry",
            "country",
            "state",
            "city",
            "postal_code",
            "address",
            "timezone",
            "default_currency",
            "status",
            "require_mfa",
            "restaurants_count",
            "branches_count",
            "members_count",
            "plan_name",
            "subscription_status",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "slug", "organization_code", "status", "created_at", "updated_at"]


class OrganizationOnboardingSerializer(serializers.Serializer):
    idempotency_key = serializers.CharField(required=False, allow_blank=True, max_length=120)
    organization = serializers.DictField()
    restaurant = serializers.DictField()
    branch = serializers.DictField()

    def validate(self, attrs):
        org = attrs["organization"]
        rest = attrs["restaurant"]
        branch = attrs["branch"]
        if not org.get("name") or not org.get("contact_email"):
            raise serializers.ValidationError("Organization name and contact_email are required.")
        if not rest.get("name"):
            raise serializers.ValidationError("Restaurant name is required.")
        if not branch.get("name"):
            raise serializers.ValidationError("First branch name is required.")
        return attrs


class TenantRestaurantSerializer(serializers.ModelSerializer):
    branches_count = serializers.IntegerField(source="branches.count", read_only=True)

    class Meta:
        model = Restaurant
        fields = [
            "id",
            "organization",
            "name",
            "slug",
            "restaurant_code",
            "description",
            "cuisine_type",
            "contact_email",
            "contact_phone",
            "website",
            "status",
            "branches_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "organization", "slug", "restaurant_code", "created_at", "updated_at"]


class TenantBranchSerializer(serializers.ModelSerializer):
    restaurant_name = serializers.CharField(source="restaurant.name", read_only=True)
    manager_name = serializers.CharField(source="manager.full_name", read_only=True, default=None)

    class Meta:
        model = Branch
        fields = [
            "id",
            "organization",
            "restaurant",
            "restaurant_name",
            "name",
            "code",
            "address",
            "country",
            "state",
            "city",
            "postal_code",
            "timezone",
            "contact_phone",
            "email",
            "manager",
            "manager_name",
            "status",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "organization", "created_at", "updated_at"]


class OrganizationSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrganizationSettings
        fields = [
            "default_currency",
            "timezone",
            "date_format",
            "language",
            "notification_preferences",
            "operational_preferences",
            "branding_settings",
            "updated_at",
        ]


class OrganizationMemberSerializer(serializers.ModelSerializer):
    user_email = serializers.EmailField(source="user.email", read_only=True)
    user_name = serializers.CharField(source="user.full_name", read_only=True)
    roles = serializers.SerializerMethodField()
    branch_ids = serializers.SerializerMethodField()

    class Meta:
        model = OrganizationMembership
        fields = [
            "id",
            "user",
            "user_email",
            "user_name",
            "status",
            "is_owner",
            "roles",
            "branch_ids",
            "joined_at",
        ]

    def get_roles(self, obj: OrganizationMembership) -> list[str]:
        return list(
            UserRoleAssignment.objects.filter(
                user=obj.user, organization=obj.organization
            ).values_list("role__name", flat=True)
        )

    def get_branch_ids(self, obj: OrganizationMembership) -> list[str]:
        return [
            str(bid)
            for bid in BranchAccessAssignment.objects.filter(
                user=obj.user, organization=obj.organization
            ).values_list("branch_id", flat=True)
        ]


class OrganizationInvitationSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrganizationInvitation
        fields = ["id", "email", "role_slug", "status", "expires_at", "accepted_at", "created_at"]
        read_only_fields = ["id", "status", "expires_at", "accepted_at", "created_at"]


class OrganizationRoleSerializer(serializers.ModelSerializer):
    permissions = serializers.SerializerMethodField()
    permission_codes = serializers.ListField(
        child=serializers.CharField(), write_only=True, required=False
    )

    class Meta:
        model = Role
        fields = ["id", "name", "slug", "scope", "is_system", "permissions", "permission_codes"]
        read_only_fields = ["id", "slug", "is_system"]

    def get_permissions(self, obj: Role) -> list[str]:
        return list(
            RolePermission.objects.filter(role=obj).values_list("permission__code", flat=True)
        )


class OrganizationActivitySerializer(serializers.ModelSerializer):
    actor_email = serializers.EmailField(source="actor.email", read_only=True, default=None)

    class Meta:
        model = OrganizationActivity
        fields = [
            "id",
            "actor_email",
            "event_type",
            "resource_type",
            "resource_id",
            "description",
            "metadata",
            "request_id",
            "timestamp",
        ]
