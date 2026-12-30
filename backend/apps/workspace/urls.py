from django.urls import path
from .views import (
    WorkspaceBranchSettingsView,
    WorkspaceContextView,
    WorkspaceNotificationReadView,
    WorkspaceNotificationsView,
    WorkspaceOrdersSummaryView,
    WorkspaceOverviewView,
    WorkspaceRestaurantSettingsView,
    WorkspaceSalesView,
    WorkspaceStaffActivityView,
    WorkspaceUsersSettingsView,
)

urlpatterns = [
    path("context/", WorkspaceContextView.as_view(), name="workspace-context"),
    path("overview/", WorkspaceOverviewView.as_view(), name="workspace-overview"),
    path("sales/", WorkspaceSalesView.as_view(), name="workspace-sales"),
    path("orders-summary/", WorkspaceOrdersSummaryView.as_view(), name="workspace-orders-summary"),
    path("staff-activity/", WorkspaceStaffActivityView.as_view(), name="workspace-staff-activity"),
    path("notifications/", WorkspaceNotificationsView.as_view(), name="workspace-notifications"),
    path(
        "notifications/read-all/",
        WorkspaceNotificationReadView.as_view(),
        name="workspace-notifications-read-all",
    ),
    path(
        "notifications/<uuid:notif_id>/read/",
        WorkspaceNotificationReadView.as_view(),
        name="workspace-notification-read",
    ),
    path("settings/restaurant/", WorkspaceRestaurantSettingsView.as_view(), name="workspace-settings-restaurant"),
    path("settings/branches/", WorkspaceBranchSettingsView.as_view(), name="workspace-settings-branches"),
    path("settings/users/", WorkspaceUsersSettingsView.as_view(), name="workspace-settings-users"),
]
