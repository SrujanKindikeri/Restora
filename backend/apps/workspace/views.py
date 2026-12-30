from datetime import timedelta
from decimal import Decimal
from django.core.cache import cache
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.access_control.services import resolve_user_access, user_has_org_permission
from apps.organizations.models import (
    Branch,
    Organization,
    OrganizationActivity,
    OrganizationMembership,
    Restaurant,
)
from apps.organizations.serializers import (
    OrganizationActivitySerializer,
    OrganizationMemberSerializer,
    TenantBranchSerializer,
    TenantOrganizationSerializer,
    TenantRestaurantSerializer,
)
from apps.organizations.services import (
    get_authorized_branch_ids,
    get_authorized_organization,
    invalidate_branch_cache,
    invalidate_organization_cache,
    record_organization_activity,
)
from .models import OperationalNotification, RestaurantOrder
from .serializers import OperationalNotificationSerializer, RestaurantOrderSerializer


def _resolve_workspace_scope(request):
    """Resolve and strictly authorize (organization, restaurant_id, branch_id, allowed_branch_ids)."""
    access = resolve_user_access(request.user)
    org_id = request.query_params.get("organization") or request.data.get("organization")
    if not org_id:
        if not access["organizations"]:
            raise PermissionDenied("You do not belong to any active organization.")
        org_id = access["organizations"][0]["id"]

    org = get_authorized_organization(request.user, str(org_id))
    allowed_branch_ids = get_authorized_branch_ids(request.user, org)

    rest_id = request.query_params.get("restaurant") or request.data.get("restaurant")
    if rest_id:
        if not Restaurant.objects.filter(id=rest_id, organization=org).exists():
            raise PermissionDenied("Restaurant not found in your authorized organization.")

    branch_id = request.query_params.get("branch") or request.data.get("branch")
    if branch_id:
        branch = Branch.objects.filter(id=branch_id, organization=org).first()
        if not branch:
            raise PermissionDenied("Branch not found in your authorized organization.")
        if allowed_branch_ids is not None and str(branch.id) not in allowed_branch_ids:
            raise PermissionDenied("You are not authorized to access this branch.")

    return org, rest_id, branch_id, allowed_branch_ids, access


def _scoped_orders_qs(org, rest_id, branch_id, allowed_branch_ids):
    qs = RestaurantOrder.objects.filter(organization=org)
    if rest_id:
        qs = qs.filter(restaurant_id=rest_id)
    if branch_id:
        qs = qs.filter(branch_id=branch_id)
    elif allowed_branch_ids is not None:
        qs = qs.filter(branch_id__in=allowed_branch_ids)
    return qs


def _date_window(range_param: str):
    now = timezone.now()
    if range_param == "today":
        start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        prev_start = start - timedelta(days=1)
        prev_end = start
    elif range_param == "yesterday":
        end = now.replace(hour=0, minute=0, second=0, microsecond=0)
        start = end - timedelta(days=1)
        prev_start = start - timedelta(days=1)
        prev_end = start
        return start, end, prev_start, prev_end
    elif range_param == "30d":
        start = now - timedelta(days=30)
        prev_start = start - timedelta(days=30)
        prev_end = start
    elif range_param == "month":
        start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        prev_start = (start - timedelta(days=1)).replace(day=1)
        prev_end = start
    else:  # 7d default
        start = now - timedelta(days=7)
        prev_start = start - timedelta(days=7)
        prev_end = start
    return start, now, prev_start, prev_end


class WorkspaceContextView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        access = resolve_user_access(request.user)
        org_ids = [o["id"] for o in access["organizations"]]
        orgs = Organization.objects.filter(id__in=org_ids)

        requested_org_id = request.query_params.get("organization")
        active_org = None
        if requested_org_id:
            active_org = get_authorized_organization(request.user, requested_org_id)
        elif orgs.exists():
            active_org = orgs.first()

        restaurants = []
        branches = []
        permissions = []
        if active_org:
            restaurants = TenantRestaurantSerializer(
                Restaurant.objects.filter(organization=active_org), many=True
            ).data
            allowed_branches = get_authorized_branch_ids(request.user, active_org)
            b_qs = Branch.objects.select_related("restaurant", "manager").filter(
                organization=active_org
            )
            if allowed_branches is not None:
                b_qs = b_qs.filter(id__in=allowed_branches)
            branches = TenantBranchSerializer(b_qs, many=True).data
            for o in access["organizations"]:
                if o["id"] == str(active_org.id):
                    permissions = o["permissions"]
                    break

        return Response(
            {
                "organizations": TenantOrganizationSerializer(orgs, many=True).data,
                "active_organization": (
                    TenantOrganizationSerializer(active_org).data if active_org else None
                ),
                "restaurants": restaurants,
                "branches": branches,
                "permissions": permissions,
            }
        )


class WorkspaceOverviewView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, rest_id, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        range_param = request.query_params.get("range", "today")
        cache_key = f"workspace:{org.id}:{rest_id or 'all'}:{branch_id or 'all'}:overview:{range_param}"
        cached = cache.get(cache_key)
        if cached:
            return Response(cached)

        start, end, prev_start, prev_end = _date_window(range_param)
        base_qs = _scoped_orders_qs(org, rest_id, branch_id, allowed_branch_ids)

        period_qs = base_qs.filter(created_at__gte=start, created_at__lte=end)
        non_cancelled = period_qs.exclude(status=RestaurantOrder.Status.CANCELLED)

        aggs = non_cancelled.aggregate(
            gross=Sum("gross_amount"),
            discounts=Sum("discount_amount"),
            taxes=Sum("tax_amount"),
            net=Sum("net_amount"),
            count=Count("id"),
        )
        # Include Phase 8 POS Orders in real-time workspace metrics
        from apps.pos.models import Order as PosOrder

        pos_qs = PosOrder.objects.filter(organization=org, created_at__gte=start, created_at__lte=end)
        if rest_id:
            pos_qs = pos_qs.filter(restaurant_id=rest_id)
        if branch_id:
            pos_qs = pos_qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            pos_qs = pos_qs.filter(branch_id__in=allowed_branch_ids)

        pos_non_cancelled = pos_qs.exclude(status=PosOrder.Status.CANCELLED)
        pos_aggs = pos_non_cancelled.aggregate(
            gross=Sum("total_amount"),
            discounts=Sum("discount_total"),
            taxes=Sum("tax_total"),
            refunds=Sum("refunded_amount"),
            count=Count("id"),
        )

        gross_sales = float((aggs["gross"] or Decimal("0.00")) + (pos_aggs["gross"] or Decimal("0.00")))
        discounts = float((aggs["discounts"] or Decimal("0.00")) + (pos_aggs["discounts"] or Decimal("0.00")))
        taxes = float((aggs["taxes"] or Decimal("0.00")) + (pos_aggs["taxes"] or Decimal("0.00")))
        pos_net = (pos_aggs["gross"] or Decimal("0.00")) - (pos_aggs["taxes"] or Decimal("0.00")) - (pos_aggs["refunds"] or Decimal("0.00"))
        net_revenue = float((aggs["net"] or Decimal("0.00")) + pos_net)
        order_count = int((aggs["count"] or 0) + (pos_aggs["count"] or 0))
        avg_order_value = round(gross_sales / order_count, 2) if order_count > 0 else 0.0

        prev_aggs = (
            base_qs.filter(created_at__gte=prev_start, created_at__lt=prev_end)
            .exclude(status=RestaurantOrder.Status.CANCELLED)
            .aggregate(gross=Sum("gross_amount"), count=Count("id"))
        )
        prev_sales = float(prev_aggs["gross"] or Decimal("0.00"))
        sales_change_pct = (
            round(((gross_sales - prev_sales) / prev_sales) * 100, 1) if prev_sales > 0 else None
        )

        payload = {
            "currency": org.default_currency,
            "timezone": org.timezone,
            "range": range_param,
            "kpis": {
                "todays_sales": round(gross_sales, 2),
                "todays_orders": order_count,
                "average_order_value": avg_order_value,
                "gross_revenue": round(gross_sales, 2),
                "net_revenue": round(net_revenue, 2),
                "discounts": round(discounts, 2),
                "taxes": round(taxes, 2),
                "pending_orders": period_qs.filter(status=RestaurantOrder.Status.PENDING).count(),
                "cancelled_orders": period_qs.filter(status=RestaurantOrder.Status.CANCELLED).count(),
                "sales_change_pct": sales_change_pct,
            },
            "recent_orders": RestaurantOrderSerializer(period_qs[:10], many=True).data,
            "recent_activity": OrganizationActivitySerializer(
                OrganizationActivity.objects.filter(organization=org)[:8], many=True
            ).data,
        }
        cache.set(cache_key, payload, timeout=30)
        return Response(payload)


class WorkspaceSalesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, rest_id, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        range_param = request.query_params.get("range", "7d")
        start, end, _, _ = _date_window(range_param)

        qs = (
            _scoped_orders_qs(org, rest_id, branch_id, allowed_branch_ids)
            .filter(created_at__gte=start, created_at__lte=end)
            .exclude(status=RestaurantOrder.Status.CANCELLED)
        )

        daily_series = [
            {
                "date": str(row["day"]),
                "gross_sales": float(row["gross"] or 0),
                "net_revenue": float(row["net"] or 0),
                "orders": row["orders"],
            }
            for row in qs.annotate(day=TruncDate("created_at"))
            .values("day")
            .annotate(gross=Sum("gross_amount"), net=Sum("net_amount"), orders=Count("id"))
            .order_by("day")
        ]

        payment_breakdown = [
            {
                "method": row["payment_method"] or "other",
                "amount": float(row["total"] or 0),
                "count": row["count"],
            }
            for row in qs.values("payment_method").annotate(
                total=Sum("gross_amount"), count=Count("id")
            )
        ]

        return Response(
            {
                "currency": org.default_currency,
                "range": range_param,
                "series": daily_series,
                "payment_breakdown": payment_breakdown,
            }
        )


class WorkspaceOrdersSummaryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, rest_id, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        qs = _scoped_orders_qs(org, rest_id, branch_id, allowed_branch_ids)
        counts = {
            st: qs.filter(status=st).count()
            for st in [
                RestaurantOrder.Status.PENDING,
                RestaurantOrder.Status.CONFIRMED,
                RestaurantOrder.Status.PREPARING,
                RestaurantOrder.Status.READY,
                RestaurantOrder.Status.COMPLETED,
                RestaurantOrder.Status.CANCELLED,
            ]
        }
        return Response(
            {
                "total": qs.count(),
                "status_counts": counts,
                "recent_orders": RestaurantOrderSerializer(qs[:20], many=True).data,
            }
        )


class WorkspaceStaffActivityView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        activities = OrganizationActivity.objects.select_related("actor").filter(organization=org)[:30]
        return Response(OrganizationActivitySerializer(activities, many=True).data)


class WorkspaceNotificationsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        qs = OperationalNotification.objects.select_related("branch").filter(organization=org)
        if branch_id:
            qs = qs.filter(Q(branch_id=branch_id) | Q(branch__isnull=True))
        elif allowed_branch_ids is not None:
            qs = qs.filter(Q(branch_id__in=allowed_branch_ids) | Q(branch__isnull=True))

        category = request.query_params.get("category", "").strip()
        if category:
            qs = qs.filter(category=category)
        return Response(OperationalNotificationSerializer(qs[:50], many=True).data)


class WorkspaceNotificationReadView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, notif_id=None):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        if notif_id:
            notif = OperationalNotification.objects.filter(id=notif_id, organization=org).first()
            if not notif:
                return Response({"detail": "Notification not found."}, status=status.HTTP_404_NOT_FOUND)
            notif.is_read = True
            notif.save(update_fields=["is_read"])
            return Response(OperationalNotificationSerializer(notif).data)
        updated = OperationalNotification.objects.filter(organization=org, is_read=False).update(
            is_read=True
        )
        return Response({"marked_read": updated})


class WorkspaceRestaurantSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, rest_id, _, _, _ = _resolve_workspace_scope(request)
        qs = Restaurant.objects.filter(organization=org)
        if rest_id:
            qs = qs.filter(id=rest_id)
        return Response(TenantRestaurantSerializer(qs, many=True).data)

    def patch(self, request):
        org, rest_id, _, _, _ = _resolve_workspace_scope(request)
        if not user_has_org_permission(request.user, str(org.id), "organization.settings.manage"):
            raise PermissionDenied("You do not have permission to update restaurant settings.")
        target_id = rest_id or request.data.get("id")
        rest = Restaurant.objects.filter(id=target_id, organization=org).first()
        if not rest:
            return Response({"detail": "Restaurant not found."}, status=status.HTTP_404_NOT_FOUND)
        serializer = TenantRestaurantSerializer(rest, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        invalidate_organization_cache(str(org.id))
        record_organization_activity(
            organization=org,
            actor=request.user,
            event_type="restaurant_settings_updated",
            resource_type="restaurant",
            resource_id=str(rest.id),
            description=f"Updated settings for {rest.name}",
        )
        return Response(serializer.data)


class WorkspaceBranchSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, rest_id, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        qs = Branch.objects.select_related("restaurant", "manager").filter(organization=org)
        if rest_id:
            qs = qs.filter(restaurant_id=rest_id)
        if branch_id:
            qs = qs.filter(id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(id__in=allowed_branch_ids)
        return Response(TenantBranchSerializer(qs, many=True).data)

    def patch(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        target_id = request.data.get("id") or request.query_params.get("branch")
        branch = Branch.objects.filter(id=target_id, organization=org).first()
        if not branch:
            return Response({"detail": "Branch not found."}, status=status.HTTP_404_NOT_FOUND)
        if allowed_branch_ids is not None and str(branch.id) not in allowed_branch_ids:
            raise PermissionDenied("You cannot modify settings for an unassigned branch.")
        if not user_has_org_permission(request.user, str(org.id), "organization.branches.manage"):
            raise PermissionDenied("Missing branch management permission.")

        serializer = TenantBranchSerializer(branch, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        invalidate_organization_cache(str(org.id))
        invalidate_branch_cache(str(branch.id))
        record_organization_activity(
            organization=org,
            actor=request.user,
            event_type="branch_settings_updated",
            resource_type="branch",
            resource_id=str(branch.id),
            description=f"Updated branch {branch.name}",
        )
        return Response(serializer.data)


class WorkspaceUsersSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        if not user_has_org_permission(request.user, str(org.id), "organization.users.manage"):
            raise PermissionDenied("You do not have permission to view organization users.")
        members = OrganizationMembership.objects.select_related("user").filter(
            organization=org
        ).exclude(status=OrganizationMembership.Status.REMOVED)
        return Response(OrganizationMemberSerializer(members, many=True).data)
