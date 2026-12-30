from django.urls import path
from .views import (
    KitchenAlertsView,
    KitchenAnalyticsView,
    KitchenItemActionView,
    KitchenStationDetailView,
    KitchenStationsView,
    KitchenTicketActionView,
    KitchenTicketDetailView,
    KitchenTicketsListView,
)

urlpatterns = [
    path("tickets/", KitchenTicketsListView.as_view(), name="kitchen-tickets"),
    path("tickets/<uuid:ticket_id>/", KitchenTicketDetailView.as_view(), name="kitchen-ticket-detail"),
    path(
        "tickets/<uuid:ticket_id>/<str:action_name>/",
        KitchenTicketActionView.as_view(),
        name="kitchen-ticket-action",
    ),
    path(
        "items/<uuid:item_id>/<str:action_name>/",
        KitchenItemActionView.as_view(),
        name="kitchen-item-action",
    ),
    path("stations/", KitchenStationsView.as_view(), name="kitchen-stations"),
    path("stations/<uuid:station_id>/", KitchenStationDetailView.as_view(), name="kitchen-station-detail"),
    path("alerts/", KitchenAlertsView.as_view(), name="kitchen-alerts"),
    path("analytics/overview/", KitchenAnalyticsView.as_view(), name="kitchen-analytics"),
]
