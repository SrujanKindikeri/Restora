from rest_framework import serializers
from apps.access_control.models import Role
from .models import (
    ApiKey,
    BackupRecord,
    ExportJob,
    FeatureEntitlement,
    ImportJob,
    Integration,
    SavedReport,
    ScheduledReport,
    SystemConfiguration,
    WebhookDelivery,
    WebhookEndpoint,
    Workflow,
    WorkflowExecution,
)


class CustomRoleSerializer(serializers.ModelSerializer):
    permissions = serializers.SerializerMethodField()

    class Meta:
        model = Role
        fields = ["id", "name", "slug", "scope", "is_system", "permissions", "created_at"]

    def get_permissions(self, obj):
        return list(obj.role_permissions.values_list("permission__code", flat=True))


class SavedReportSerializer(serializers.ModelSerializer):
    class Meta:
        model = SavedReport
        fields = "__all__"
        read_only_fields = ["id", "organization", "created_by", "created_at"]


class ScheduledReportSerializer(serializers.ModelSerializer):
    report_name = serializers.CharField(source="saved_report.name", read_only=True)

    class Meta:
        model = ScheduledReport
        fields = "__all__"
        read_only_fields = ["id", "organization", "created_by", "last_run_at", "last_status", "last_error", "created_at"]


class WorkflowExecutionSerializer(serializers.ModelSerializer):
    class Meta:
        model = WorkflowExecution
        fields = "__all__"


class WorkflowSerializer(serializers.ModelSerializer):
    executions = WorkflowExecutionSerializer(many=True, read_only=True)

    class Meta:
        model = Workflow
        fields = "__all__"
        read_only_fields = ["id", "organization", "version", "created_by", "created_at", "updated_at"]


class IntegrationSerializer(serializers.ModelSerializer):
    """Never exposes encrypted_secret in API responses."""

    has_secret = serializers.SerializerMethodField()

    class Meta:
        model = Integration
        fields = ["id", "organization", "name", "category", "provider_key", "is_active", "config_public", "has_secret", "last_synced_at", "last_error", "created_at"]
        read_only_fields = ["id", "organization", "created_at"]

    def get_has_secret(self, obj):
        return bool(obj.encrypted_secret)


class ApiKeySerializer(serializers.ModelSerializer):
    """Never exposes key_hash."""

    class Meta:
        model = ApiKey
        fields = ["id", "name", "key_prefix", "scopes", "is_active", "last_used_at", "expires_at", "created_at"]


class WebhookDeliverySerializer(serializers.ModelSerializer):
    class Meta:
        model = WebhookDelivery
        fields = "__all__"


class WebhookEndpointSerializer(serializers.ModelSerializer):
    deliveries = WebhookDeliverySerializer(many=True, read_only=True)

    class Meta:
        model = WebhookEndpoint
        fields = ["id", "organization", "url", "description", "events", "is_active", "deliveries", "created_at"]


class ImportJobSerializer(serializers.ModelSerializer):
    class Meta:
        model = ImportJob
        fields = "__all__"


class ExportJobSerializer(serializers.ModelSerializer):
    class Meta:
        model = ExportJob
        fields = "__all__"


class SystemConfigurationSerializer(serializers.ModelSerializer):
    class Meta:
        model = SystemConfiguration
        fields = "__all__"
        read_only_fields = ["id", "version", "updated_by", "updated_at"]


class FeatureEntitlementSerializer(serializers.ModelSerializer):
    organization_name = serializers.CharField(source="organization.name", read_only=True)

    class Meta:
        model = FeatureEntitlement
        fields = "__all__"


class BackupRecordSerializer(serializers.ModelSerializer):
    class Meta:
        model = BackupRecord
        fields = "__all__"
