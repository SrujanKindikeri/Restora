from django.urls import path
from .views import (
    PosOrderCancelView,
    PosOrderDetailView,
    PosOrderHistoryView,
    PosOrderPaymentsView,
    PosOrderReceiptPrintableView,
    PosOrderReceiptView,
    PosOrderRefundsView,
    PosOrderStatusView,
    PosOrdersListCreateView,
)

urlpatterns = [
    path("", PosOrdersListCreateView.as_view(), name="orders-list"),
    path("<uuid:order_id>/", PosOrderDetailView.as_view(), name="orders-detail"),
    path("<uuid:order_id>/status/", PosOrderStatusView.as_view(), name="orders-status"),
    path("<uuid:order_id>/cancel/", PosOrderCancelView.as_view(), name="orders-cancel"),
    path("<uuid:order_id>/history/", PosOrderHistoryView.as_view(), name="orders-history"),
    path("<uuid:order_id>/payments/", PosOrderPaymentsView.as_view(), name="orders-payments"),
    path("<uuid:order_id>/checkout/", PosOrderPaymentsView.as_view(), name="orders-checkout"),
    path("<uuid:order_id>/refunds/", PosOrderRefundsView.as_view(), name="orders-refunds"),
    path("<uuid:order_id>/receipt/", PosOrderReceiptView.as_view(), name="orders-receipt"),
    path(
        "<uuid:order_id>/receipt/printable/",
        PosOrderReceiptPrintableView.as_view(),
        name="orders-receipt-printable",
    ),
]
