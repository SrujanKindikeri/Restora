from django.urls import path
from .views import (
    PlatformReconciliationView,
    PlatformUsageAnalyticsView,
    WorkspaceAnalyticsOverviewView,
    WorkspaceBranchComparisonView,
    WorkspaceCustomerAnalyticsView,
    WorkspaceEmployeeAnalyticsView,
    WorkspaceInventoryAnalyticsView,
    WorkspaceMenuAnalyticsView,
    WorkspaceSalesAnalyticsView,
)

urlpatterns = [
    path("workspace/overview/", WorkspaceAnalyticsOverviewView.as_view(), name="analytics-ws-overview"),
    path("workspace/sales/", WorkspaceSalesAnalyticsView.as_view(), name="analytics-ws-sales"),
    path("workspace/menu/", WorkspaceMenuAnalyticsView.as_view(), name="analytics-ws-menu"),
    path("workspace/customers/", WorkspaceCustomerAnalyticsView.as_view(), name="analytics-ws-customers"),
    path("workspace/inventory/", WorkspaceInventoryAnalyticsView.as_view(), name="analytics-ws-inventory"),
    path("workspace/employees/", WorkspaceEmployeeAnalyticsView.as_view(), name="analytics-ws-employees"),
    path("workspace/branches/", WorkspaceBranchComparisonView.as_view(), name="analytics-ws-branches"),
    path("platform/usage/", PlatformUsageAnalyticsView.as_view(), name="analytics-platform-usage"),
    path("platform/reconciliation/", PlatformReconciliationView.as_view(), name="analytics-platform-reconciliation"),
]
