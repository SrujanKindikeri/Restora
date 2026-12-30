from django.urls import include, path
from rest_framework.routers import DefaultRouter
from .views import (
    AuditLogViewSet,
    BillingRecordViewSet,
    BranchViewSet,
    FeatureFlagViewSet,
    LiveOperationsView,
    LoginActivityListView,
    MaintenanceModeView,
    OrganizationSubscriptionViewSet,
    OrganizationViewSet,
    PlatformAdministratorViewSet,
    PlatformAnalyticsView,
    PlatformAnnouncementViewSet,
    PlatformNotificationViewSet,
    PlatformOverviewView,
    PlatformPermissionListView,
    PlatformRoleViewSet,
    PlatformUserViewSet,
    RestaurantViewSet,
    RetryOutboxJobView,
    RevokeSessionView,
    SecurityCenterView,
    SecurityEventReviewView,
    SubscriptionPlanViewSet,
    SupportTicketViewSet,
    SystemSettingViewSet,
)

router = DefaultRouter()
router.register("organizations", OrganizationViewSet, basename="platform-organizations")
router.register("restaurants", RestaurantViewSet, basename="platform-restaurants")
router.register("branches", BranchViewSet, basename="platform-branches")
router.register("users", PlatformUserViewSet, basename="platform-users")
router.register("administrators", PlatformAdministratorViewSet, basename="platform-administrators")
router.register("roles", PlatformRoleViewSet, basename="platform-roles")
router.register("plans", SubscriptionPlanViewSet, basename="platform-plans")
router.register("subscriptions", OrganizationSubscriptionViewSet, basename="platform-subscriptions")
router.register("billing-records", BillingRecordViewSet, basename="platform-billing")
router.register("audit-logs", AuditLogViewSet, basename="platform-audit-logs")
router.register("feature-flags", FeatureFlagViewSet, basename="platform-feature-flags")
router.register("announcements", PlatformAnnouncementViewSet, basename="platform-announcements")
router.register("support-tickets", SupportTicketViewSet, basename="platform-support-tickets")
router.register("notifications", PlatformNotificationViewSet, basename="platform-notifications")
router.register("settings", SystemSettingViewSet, basename="platform-settings")
router.register("configuration", SystemSettingViewSet, basename="platform-configuration")

urlpatterns = [
    path("overview/", PlatformOverviewView.as_view(), name="platform-overview"),
    path("dashboard/", PlatformOverviewView.as_view(), name="platform-dashboard"),
    path("analytics/", PlatformAnalyticsView.as_view(), name="platform-analytics"),
    path("permissions/", PlatformPermissionListView.as_view(), name="platform-permissions"),
    path("security/", SecurityCenterView.as_view(), name="platform-security"),
    path("security/events/<uuid:event_id>/review/", SecurityEventReviewView.as_view(), name="platform-security-review"),
    path("security/sessions/<uuid:session_id>/revoke/", RevokeSessionView.as_view(), name="platform-revoke-session"),
    path("login-activity/", LoginActivityListView.as_view(), name="platform-login-activity"),
    path("live-operations/", LiveOperationsView.as_view(), name="platform-live-operations"),
    path("monitoring/health/", LiveOperationsView.as_view(), name="platform-monitoring-health"),
    path("monitoring/jobs/<uuid:job_id>/retry/", RetryOutboxJobView.as_view(), name="platform-monitoring-job-retry"),
    path("maintenance/", MaintenanceModeView.as_view(), name="platform-maintenance"),
    path("", include(router.urls)),
]
