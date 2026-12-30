import secrets
from datetime import timedelta
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.access_control.models import Role
from apps.access_control.permissions import HasPlatformPermission
from apps.access_control.services import user_has_org_permission
from apps.events.mongo_client import check_mongo_health
from apps.organizations.models import Organization
from apps.workspace.views import _resolve_workspace_scope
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
    WebhookEndpoint,
    Workflow,
)
from .serializers import (
    ApiKeySerializer,
    BackupRecordSerializer,
    CustomRoleSerializer,
    ExportJobSerializer,
    FeatureEntitlementSerializer,
    ImportJobSerializer,
    IntegrationSerializer,
    SavedReportSerializer,
    ScheduledReportSerializer,
    SystemConfigurationSerializer,
    WebhookEndpointSerializer,
    WorkflowSerializer,
)
from .services import (
    create_backup_record,
    create_custom_role,
    encrypt_secret,
    evaluate_entitlement,
    generate_api_key,
    process_csv_import,
    resolve_effective_config,
    validate_webhook_url,
    verify_backup_record,
)


def _require_org_admin(user, org, perm="organization.settings.manage"):
    if not user_has_org_permission(user, str(org.id), perm):
        raise PermissionDenied(f"Missing required permission: {perm}")


class CustomRoleListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_org_admin(request.user, org, "organization.users.manage")
        roles = Role.objects.filter(organization=org).prefetch_related("role_permissions__permission")
        return Response(CustomRoleSerializer(roles, many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_org_admin(request.user, org, "organization.users.manage")
        role = create_custom_role(
            organization=org,
            name=request.data["name"],
            scope=request.data.get("scope", Role.Scope.ORGANIZATION),
            permission_codes=request.data.get("permissions", []),
            user=request.user,
        )
        return Response(CustomRoleSerializer(role).data, status=status.HTTP_201_CREATED)


class SavedReportListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        return Response(SavedReportSerializer(SavedReport.objects.filter(organization=org), many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        ser = SavedReportSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        rep = ser.save(organization=org, created_by=request.user)
        return Response(SavedReportSerializer(rep).data, status=status.HTTP_201_CREATED)


class ScheduledReportListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        return Response(
            ScheduledReportSerializer(
                ScheduledReport.objects.filter(organization=org).select_related("saved_report"), many=True
            ).data
        )

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_org_admin(request.user, org)
        ser = ScheduledReportSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        sched = ser.save(
            organization=org,
            created_by=request.user,
            next_run_at=timezone.now() + timedelta(days=1),
        )
        return Response(ScheduledReportSerializer(sched).data, status=status.HTTP_201_CREATED)


class WorkflowListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if request.user.is_platform_super_admin and not request.query_params.get("organization"):
            qs = Workflow.objects.all()
        else:
            org, _, _, _, _ = _resolve_workspace_scope(request)
            qs = Workflow.objects.filter(organization=org)
        return Response(WorkflowSerializer(qs.prefetch_related("executions"), many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_org_admin(request.user, org)
        ser = WorkflowSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        wf = ser.save(organization=org, created_by=request.user)
        return Response(WorkflowSerializer(wf).data, status=status.HTTP_201_CREATED)


class IntegrationListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if request.user.is_platform_super_admin and not request.query_params.get("organization"):
            qs = Integration.objects.all()
        else:
            org, _, _, _, _ = _resolve_workspace_scope(request)
            qs = Integration.objects.filter(organization=org)
        return Response(IntegrationSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_org_admin(request.user, org)
        raw_secret = request.data.get("secret", "")
        integ = Integration.objects.create(
            organization=org,
            name=request.data["name"],
            category=request.data.get("category", "payment"),
            provider_key=request.data.get("provider_key", "custom"),
            config_public=request.data.get("config_public", {}),
            encrypted_secret=encrypt_secret(raw_secret),
            created_by=request.user,
        )
        return Response(IntegrationSerializer(integ).data, status=status.HTTP_201_CREATED)


class ApiKeyListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_org_admin(request.user, org)
        return Response(ApiKeySerializer(ApiKey.objects.filter(organization=org), many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_org_admin(request.user, org)
        obj, raw_key = generate_api_key(
            organization=org,
            name=request.data["name"],
            scopes=request.data.get("scopes", []),
            user=request.user,
        )
        return Response(
            {**ApiKeySerializer(obj).data, "raw_key": raw_key},
            status=status.HTTP_201_CREATED,
        )


class WebhookEndpointListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if request.user.is_platform_super_admin and not request.query_params.get("organization"):
            qs = WebhookEndpoint.objects.all()
        else:
            org, _, _, _, _ = _resolve_workspace_scope(request)
            qs = WebhookEndpoint.objects.filter(organization=org)
        return Response(WebhookEndpointSerializer(qs.prefetch_related("deliveries"), many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_org_admin(request.user, org)
        url = request.data["url"]
        validate_webhook_url(url)
        ep = WebhookEndpoint.objects.create(
            organization=org,
            url=url,
            description=request.data.get("description", ""),
            events=request.data.get("events", []),
            signing_secret=secrets.token_hex(24),
            created_by=request.user,
        )
        return Response(WebhookEndpointSerializer(ep).data, status=status.HTTP_201_CREATED)


class ImportExportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        return Response(
            {
                "imports": ImportJobSerializer(ImportJob.objects.filter(organization=org)[:50], many=True).data,
                "exports": ExportJobSerializer(ExportJob.objects.filter(organization=org)[:50], many=True).data,
            }
        )

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_org_admin(request.user, org)
        job = process_csv_import(
            organization=org,
            entity_type=request.data["entity_type"],
            csv_text=request.data["csv_text"],
            file_name=request.data.get("file_name", "upload.csv"),
            user=request.user,
        )
        return Response(ImportJobSerializer(job).data, status=status.HTTP_201_CREATED)


class SystemConfigurationView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        key = request.query_params.get("key")
        if request.user.is_platform_super_admin and not request.query_params.get("organization"):
            qs = SystemConfiguration.objects.all()
            return Response(SystemConfigurationSerializer(qs, many=True).data)
        org, _, _, _, _ = _resolve_workspace_scope(request)
        if key:
            return Response({"key": key, "effective_value": resolve_effective_config(key=key, organization=org)})
        qs = SystemConfiguration.objects.filter(organization=org)
        return Response(SystemConfigurationSerializer(qs, many=True).data)

    def post(self, request):
        scope = request.data.get("scope", SystemConfiguration.Scope.ORGANIZATION)
        if scope == SystemConfiguration.Scope.PLATFORM:
            if not request.user.is_platform_super_admin:
                raise PermissionDenied("Only platform administrators can modify platform configuration.")
            cfg, created = SystemConfiguration.objects.update_or_create(
                scope=scope,
                organization=None,
                key=request.data["key"],
                defaults={"value": request.data.get("value", {}), "updated_by": request.user},
            )
            if not created:
                cfg.version += 1
                cfg.save(update_fields=["version"])
            return Response(SystemConfigurationSerializer(cfg).data, status=status.HTTP_201_CREATED)

        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_org_admin(request.user, org)
        cfg, created = SystemConfiguration.objects.update_or_create(
            scope=scope,
            organization=org,
            key=request.data["key"],
            defaults={"value": request.data.get("value", {}), "updated_by": request.user},
        )
        if not created:
            cfg.version += 1
            cfg.save(update_fields=["version"])
        return Response(SystemConfigurationSerializer(cfg).data, status=status.HTTP_201_CREATED)


class PlatformEntitlementListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if request.user.is_platform_super_admin and not request.query_params.get("organization"):
            return Response(
                FeatureEntitlementSerializer(
                    FeatureEntitlement.objects.select_related("organization").all(), many=True
                ).data
            )
        org, _, _, _, _ = _resolve_workspace_scope(request)
        fkey = request.query_params.get("feature_key")
        if fkey:
            return Response(evaluate_entitlement(organization=org, feature_key=fkey))
        return Response(
            FeatureEntitlementSerializer(FeatureEntitlement.objects.filter(organization=org), many=True).data
        )

    def post(self, request):
        if not request.user.is_platform_super_admin:
            raise PermissionDenied("Only platform administrators can manage feature entitlements.")
        org = Organization.objects.filter(id=request.data.get("organization")).first()
        if not org:
            raise ValidationError("Valid organization is required.")
        ent, _ = FeatureEntitlement.objects.update_or_create(
            organization=org,
            feature_key=request.data["feature_key"],
            defaults={
                "is_enabled": bool(request.data.get("is_enabled", True)),
                "usage_limit": request.data.get("usage_limit") or None,
                "source": request.data.get("source", "enterprise_override"),
            },
        )
        return Response(FeatureEntitlementSerializer(ent).data, status=status.HTTP_201_CREATED)


class PlatformBackupListCreateView(APIView):
    permission_classes = [IsAuthenticated, HasPlatformPermission("platform.settings.manage")]

    def get(self, request):
        return Response(BackupRecordSerializer(BackupRecord.objects.all()[:50], many=True).data)

    def post(self, request):
        rec = create_backup_record(
            scope=request.data.get("scope", "postgresql"),
            user=request.user,
            notes=request.data.get("notes", ""),
        )
        return Response(BackupRecordSerializer(rec).data, status=status.HTTP_201_CREATED)


class PlatformBackupVerifyView(APIView):
    permission_classes = [IsAuthenticated, HasPlatformPermission("platform.settings.manage")]

    def post(self, request, backup_id):
        b = BackupRecord.objects.filter(id=backup_id).first()
        if not b:
            raise PermissionDenied("Backup record not found.")
        return Response(BackupRecordSerializer(verify_backup_record(backup=b, user=request.user)).data)


class PlatformHealthSummaryView(APIView):
    permission_classes = [IsAuthenticated, HasPlatformPermission("platform.monitoring.view")]

    def get(self, request):
        return Response(
            {
                "api_status": "healthy",
                "postgresql": "healthy",
                "mongodb": check_mongo_health(),
                "backups_total": BackupRecord.objects.count(),
                "active_webhooks": WebhookEndpoint.objects.filter(is_active=True).count(),
                "active_workflows": Workflow.objects.filter(is_active=True).count(),
            }
        )
