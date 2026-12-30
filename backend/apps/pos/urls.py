from django.urls import path
from .views import (
    PosMenuView,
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
    path("menu/", PosMenuView.as_view(), name="pos-menu"),
    path("orders/", PosOrdersListCreateView.as_view(), name="pos-orders"),
    path("orders/<uuid:order_id>/", PosOrderDetailView.as_view(), name="pos-order-detail"),
    path("orders/<uuid:order_id>/status/", PosOrderStatusView.as_view(), name="pos-order-status"),
    path("orders/<uuid:order_id>/cancel/", PosOrderCancelView.as_view(), name="pos-order-cancel"),
    path("orders/<uuid:order_id>/history/", PosOrderHistoryView.as_view(), name="pos-order-history"),
    path("orders/<uuid:order_id>/payments/", PosOrderPaymentsView.as_view(), name="pos-order-payments"),
    path("orders/<uuid:order_id>/checkout/", PosOrderPaymentsView.as_view(), name="pos-order-checkout"),
    path("orders/<uuid:order_id>/refunds/", PosOrderRefundsView.as_view(), name="pos-order-refunds"),
    path("orders/<uuid:order_id>/receipt/", PosOrderReceiptView.as_view(), name="pos-order-receipt"),
    path(
        "orders/<uuid:order_id>/receipt/printable/",
        PosOrderReceiptPrintableView.as_view(),
        name="pos-order-receipt-printable",
    ),
]
