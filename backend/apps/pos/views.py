from decimal import Decimal
from django.db.models import Q
from django.http import HttpResponse
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.access_control.services import user_has_org_permission
from apps.organizations.models import Branch, Restaurant
from apps.organizations.services import get_authorized_branch_ids, get_authorized_organization
from apps.workspace.views import _resolve_workspace_scope
from .models import Discount, MenuCategory, MenuItem, Order, Payment, Receipt, Refund
from .serializers import (
    DiscountSerializer,
    MenuCategorySerializer,
    MenuItemSerializer,
    OrderSerializer,
    OrderStatusHistorySerializer,
    PaymentSerializer,
    ReceiptSerializer,
    RefundSerializer,
)
from .services import (
    _generate_receipt_snapshot,
    create_pos_order,
    process_order_refund,
    record_order_payments,
    transition_order_status,
)


def _ip(request) -> str | None:
    xff = request.META.get("HTTP_X_FORWARDED_FOR")
    return xff.split(",")[0].strip() if xff else request.META.get("REMOTE_ADDR")


def _get_authorized_order(request, order_id) -> Order:
    order = Order.objects.select_related("organization", "restaurant", "branch", "created_by").filter(
        id=order_id
    ).first()
    if not order:
        raise PermissionDenied("Order not found or access denied.")

    get_authorized_organization(request.user, str(order.organization_id))
    allowed_branches = get_authorized_branch_ids(request.user, order.organization)
    if allowed_branches is not None and str(order.branch_id) not in allowed_branches:
        raise PermissionDenied("You do not have access to this branch's orders.")
    return order


class PosMenuView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, rest_id, _, _, _ = _resolve_workspace_scope(request)
        if not rest_id:
            rest = Restaurant.objects.filter(organization=org).first()
            rest_id = str(rest.id) if rest else None

        if not rest_id:
            return Response({"categories": [], "items": [], "discounts": []})

        categories = MenuCategory.objects.filter(
            organization=org, restaurant_id=rest_id, is_active=True
        )
        items = (
            MenuItem.objects.filter(organization=org, restaurant_id=rest_id)
            .select_related("category")
            .prefetch_related("variants", "customization_groups__options", "addons")
        )
        q = request.query_params.get("search", "").strip()
        cat = request.query_params.get("category", "").strip()
        if q:
            items = items.filter(Q(name__icontains=q) | Q(description__icontains=q))
        if cat:
            items = items.filter(category_id=cat)

        discounts = Discount.objects.filter(organization=org, is_active=True)
        branch_id = request.query_params.get("branch")
        branch = Branch.objects.filter(id=branch_id, organization=org).first() if branch_id else None
        items_data = MenuItemSerializer(items, many=True).data
        if branch:
            from apps.menu.services import resolve_effective_item_price_and_availability

            item_map = {str(it.id): it for it in items}
            for row in items_data:
                m_obj = item_map.get(str(row["id"]))
                if m_obj:
                    eff_price, eff_avail = resolve_effective_item_price_and_availability(m_obj, branch=branch)
                    row["base_price"] = str(eff_price)
                    row["is_available"] = eff_avail

        return Response(
            {
                "categories": MenuCategorySerializer(categories, many=True).data,
                "items": items_data,
                "discounts": DiscountSerializer(discounts, many=True).data,
            }
        )


class PosOrdersListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, rest_id, branch_id, allowed_branches, _ = _resolve_workspace_scope(request)
        qs = (
            Order.objects.filter(organization=org)
            .select_related("branch", "restaurant", "created_by")
            .prefetch_related("items__customizations", "items__addons", "tax_lines", "payments", "refunds")
        )
        if rest_id:
            qs = qs.filter(restaurant_id=rest_id)
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branches is not None:
            qs = qs.filter(branch_id__in=allowed_branches)

        status_f = request.query_params.get("status", "").strip()
        pay_f = request.query_params.get("payment_status", "").strip()
        type_f = request.query_params.get("order_type", "").strip()
        q = request.query_params.get("search", "").strip()
        if status_f:
            qs = qs.filter(status=status_f)
        if pay_f:
            qs = qs.filter(payment_status=pay_f)
        if type_f:
            qs = qs.filter(order_type=type_f)
        if q:
            qs = qs.filter(
                Q(order_number__icontains=q)
                | Q(customer_name__icontains=q)
                | Q(customer_phone__icontains=q)
            )

        return Response(OrderSerializer(qs[:100], many=True).data)

    def post(self, request):
        org, rest_id, branch_id, allowed_branches, _ = _resolve_workspace_scope(request)
        if not branch_id:
            if allowed_branches is not None and allowed_branches:
                branch_id = allowed_branches[0]
            else:
                br = Branch.objects.filter(organization=org).first()
                branch_id = str(br.id) if br else None
        if not branch_id:
            return Response({"detail": "Branch is required to create an order."}, status=400)

        branch = Branch.objects.select_related("restaurant").filter(id=branch_id, organization=org).first()
        if not branch:
            raise PermissionDenied("Invalid branch.")
        restaurant = branch.restaurant
        if rest_id and str(restaurant.id) != str(rest_id):
            raise PermissionDenied("Branch does not belong to selected restaurant.")

        order, replayed = create_pos_order(
            org=org,
            restaurant=restaurant,
            branch=branch,
            user=request.user,
            data=request.data,
            ip_address=_ip(request),
        )
        return Response(
            OrderSerializer(order).data,
            status=status.HTTP_200_OK if replayed else status.HTTP_201_CREATED,
        )


class PosOrderDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, order_id):
        order = _get_authorized_order(request, order_id)
        return Response(OrderSerializer(order).data)


class PosOrderStatusView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, order_id):
        order = _get_authorized_order(request, order_id)
        new_status = request.data.get("status", "")
        reason = request.data.get("reason", "")
        updated = transition_order_status(
            order=order, new_status=new_status, user=request.user, reason=reason
        )
        return Response(OrderSerializer(updated).data)


class PosOrderCancelView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, order_id):
        order = _get_authorized_order(request, order_id)
        reason = str(request.data.get("reason", "Cancelled by staff")).strip()
        updated = transition_order_status(
            order=order, new_status=Order.Status.CANCELLED, user=request.user, reason=reason
        )
        return Response(OrderSerializer(updated).data)


class PosOrderHistoryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, order_id):
        order = _get_authorized_order(request, order_id)
        return Response(OrderStatusHistorySerializer(order.status_history.all(), many=True).data)


class PosOrderPaymentsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, order_id):
        order = _get_authorized_order(request, order_id)
        return Response(PaymentSerializer(order.payments.all(), many=True).data)

    def post(self, request, order_id):
        order = _get_authorized_order(request, order_id)
        payments_data = request.data.get("payments")
        if payments_data is None:
            payments_data = [request.data]
        idem = request.data.get("idempotency_key")
        updated_order, _ = record_order_payments(
            order=order,
            payments_data=payments_data,
            user=request.user,
            idempotency_key=idem,
        )
        return Response(OrderSerializer(updated_order).data, status=status.HTTP_201_CREATED)


class PosOrderRefundsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, order_id):
        order = _get_authorized_order(request, order_id)
        return Response(RefundSerializer(order.refunds.all(), many=True).data)

    def post(self, request, order_id):
        order = _get_authorized_order(request, order_id)
        if not (
            request.user.is_platform_super_admin
            or user_has_org_permission(request.user, str(order.organization_id), "organization.branches.manage")
            or user_has_org_permission(request.user, str(order.organization_id), "refunds.approve")
        ):
            raise PermissionDenied("You do not have permission to process refunds.")

        amount = Decimal(str(request.data.get("amount", "0.00")))
        reason = str(request.data.get("reason", "Customer refund")).strip()
        refund = process_order_refund(
            order=order,
            amount=amount,
            reason=reason,
            user=request.user,
            payment_id=request.data.get("payment_id"),
        )
        return Response(RefundSerializer(refund).data, status=status.HTTP_201_CREATED)


class PosOrderReceiptView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, order_id):
        order = _get_authorized_order(request, order_id)
        receipt = getattr(order, "receipt", None) or _generate_receipt_snapshot(order)
        return Response(ReceiptSerializer(receipt).data)


class PosOrderReceiptPrintableView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, order_id):
        order = _get_authorized_order(request, order_id)
        receipt = getattr(order, "receipt", None) or _generate_receipt_snapshot(order)
        snap = receipt.snapshot
        items_html = "".join(
            f"<tr><td>{i['qty']}x {i['name']} {i['variant']}</td><td style='text-align:right'>{i['line_total']}</td></tr>"
            for i in snap.get("items", [])
        )
        html = f"""<!doctype html><html><body style="font-family:monospace;max-width:320px;margin:auto;padding:16px">
        <h3 style="margin:0">{snap.get('restaurant_name')}</h3>
        <p style="margin:2px 0">{snap.get('branch_name')}</p>
        <hr/><p>Order: {snap.get('order_number')}<br/>Receipt: {receipt.receipt_number}</p><hr/>
        <table style="width:100%">{items_html}</table><hr/>
        <p>Subtotal: {snap.get('subtotal')}<br/>Discount: -{snap.get('discount_total')}<br/>Tax: {snap.get('tax_total')}<br/><strong>Total: {snap.get('total_amount')}</strong><br/>Paid: {snap.get('paid_amount')}</p>
        </body></html>"""
        return HttpResponse(html, content_type="text/html")
