from django.urls import path
from .views import (
    DiningSessionCloseView,
    DiningSessionListCreateView,
    FloorPlanDetailPublishView,
    FloorPlanListCreateView,
    ReservationDetailActionView,
    ReservationListCreateView,
    TableAvailabilityView,
    TableDeactivateView,
    TableDetailView,
    TableListCreateView,
    TableMergeView,
    TableSplitView,
    TableTransferView,
)

floor_plan_urls = [
    path("", FloorPlanListCreateView.as_view(), name="floor-plans-list"),
    path("<uuid:fp_id>/", FloorPlanDetailPublishView.as_view(), name="floor-plan-detail"),
    path("<uuid:fp_id>/publish/", FloorPlanDetailPublishView.as_view(), name="floor-plan-publish"),
]

table_urls = [
    path("", TableListCreateView.as_view(), name="tables-list"),
    path("availability/", TableAvailabilityView.as_view(), name="tables-availability"),
    path("transfer/", TableTransferView.as_view(), name="tables-transfer"),
    path("merge/", TableMergeView.as_view(), name="tables-merge"),
    path("split/", TableSplitView.as_view(), name="tables-split"),
    path("<uuid:table_id>/", TableDetailView.as_view(), name="table-detail"),
    path("<uuid:table_id>/deactivate/", TableDeactivateView.as_view(), name="table-deactivate"),
]

reservation_urls = [
    path("", ReservationListCreateView.as_view(), name="reservations-list"),
    path("<uuid:resv_id>/", ReservationDetailActionView.as_view(), name="reservation-detail"),
    path(
        "<uuid:resv_id>/<str:action_name>/",
        ReservationDetailActionView.as_view(),
        name="reservation-action",
    ),
]

session_urls = [
    path("", DiningSessionListCreateView.as_view(), name="sessions-list"),
    path("<uuid:session_id>/close/", DiningSessionCloseView.as_view(), name="session-close"),
]
