from django.urls import path
from .views import (
    ApiKeyListCreateView,
    CustomRoleListCreateView,
    ImportExportView,
    IntegrationListCreateView,
    PlatformBackupListCreateView,
    PlatformBackupVerifyView,
    PlatformEntitlementListCreateView,
    PlatformHealthSummaryView,
    SavedReportListCreateView,
    ScheduledReportListCreateView,
    SystemConfigurationView,
    WebhookEndpointListCreateView,
    WorkflowListCreateView,
)

urlpatterns = [
    path("roles/", CustomRoleListCreateView.as_view(), name="ent-roles"),
    path("saved-reports/", SavedReportListCreateView.as_view(), name="ent-saved-reports"),
    path("scheduled-reports/", ScheduledReportListCreateView.as_view(), name="ent-scheduled-reports"),
    path("workflows/", WorkflowListCreateView.as_view(), name="ent-workflows"),
    path("integrations/", IntegrationListCreateView.as_view(), name="ent-integrations"),
    path("api-keys/", ApiKeyListCreateView.as_view(), name="ent-api-keys"),
    path("webhooks/", WebhookEndpointListCreateView.as_view(), name="ent-webhooks"),
    path("import-export/", ImportExportView.as_view(), name="ent-import-export"),
    path("system-config/", SystemConfigurationView.as_view(), name="ent-sys-config"),
    path("entitlements/", PlatformEntitlementListCreateView.as_view(), name="ent-entitlements"),
    path("backups/", PlatformBackupListCreateView.as_view(), name="ent-backups"),
    path("backups/<uuid:backup_id>/verify/", PlatformBackupVerifyView.as_view(), name="ent-backup-verify"),
    path("platform-health/", PlatformHealthSummaryView.as_view(), name="ent-platform-health"),
]
