from datetime import date
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.access_control.permissions import HasPlatformPermission
from apps.access_control.services import user_has_org_permission
from apps.finance.reporting_services import build_branch_financial_summary
from apps.organizations.models import Organization
from apps.workspace.views import _resolve_workspace_scope
from .models import ReconciliationRecord
from .projection_services import (
    build_customer_analytics,
    build_employee_analytics,
    build_inventory_analytics,
    build_menu_analytics,
    build_platform_usage_analytics,
    build_sales_analytics,
)
from .reconciliation_services import rebuild_organization_projections, run_reconciliation


def _parse_dates(request):
    s = request.query_params.get("start_date")
    e = request.query_params.get("end_date")
    return (date.fromisoformat(s) if s else None), (date.fromisoformat(e) if e else None)


def _require_analytics_perm(user, org):
    if not (
        user_has_org_permission(user, str(org.id), "branch.reports.view")
        or user_has_org_permission(user, str(org.id), "organization.dashboard.view")
    ):
        raise PermissionDenied("Missing required analytics permission.")


class WorkspaceAnalyticsOverviewView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_analytics_perm(request.user, org)
        start_d, end_d = _parse_dates(request)
        return Response(
            {
                "sales": build_sales_analytics(
                    org=org, branch_id=branch_id, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
                ),
                "customers": build_customer_analytics(org=org, start_date=start_d, end_date=end_d),
                "inventory": build_inventory_analytics(
                    org=org, branch_id=branch_id, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
                ),
                "employees": build_employee_analytics(
                    org=org, branch_id=branch_id, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
                ),
            }
        )


class WorkspaceSalesAnalyticsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_analytics_perm(request.user, org)
        start_d, end_d = _parse_dates(request)
        return Response(
            build_sales_analytics(
                org=org, branch_id=branch_id, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
            )
        )


class WorkspaceMenuAnalyticsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_analytics_perm(request.user, org)
        start_d, end_d = _parse_dates(request)
        return Response(
            build_menu_analytics(
                org=org, branch_id=branch_id, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
            )
        )


class WorkspaceCustomerAnalyticsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_analytics_perm(request.user, org)
        start_d, end_d = _parse_dates(request)
        return Response(build_customer_analytics(org=org, start_date=start_d, end_date=end_d))


class WorkspaceInventoryAnalyticsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_analytics_perm(request.user, org)
        start_d, end_d = _parse_dates(request)
        return Response(
            build_inventory_analytics(
                org=org, branch_id=branch_id, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
            )
        )


class WorkspaceEmployeeAnalyticsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_analytics_perm(request.user, org)
        start_d, end_d = _parse_dates(request)
        return Response(
            build_employee_analytics(
                org=org, branch_id=branch_id, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
            )
        )


class WorkspaceBranchComparisonView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_analytics_perm(request.user, org)
        start_d, end_d = _parse_dates(request)
        return Response(
            build_branch_financial_summary(
                org=org, allowed_branch_ids=allowed_branch_ids, start_date=start_d, end_date=end_d
            )
        )


class PlatformUsageAnalyticsView(APIView):
    permission_classes = [IsAuthenticated, HasPlatformPermission("platform.analytics.view")]

    def get(self, request):
        return Response(build_platform_usage_analytics())


class PlatformReconciliationView(APIView):
    permission_classes = [IsAuthenticated, HasPlatformPermission("platform.analytics.view")]

    def get(self, request):
        recs = ReconciliationRecord.objects.select_related("organization")[:50]
        return Response(
            [
                {
                    "id": str(r.id),
                    "organization_id": str(r.organization_id),
                    "organization_name": r.organization.name,
                    "period_start": r.period_start,
                    "period_end": r.period_end,
                    "status": r.status,
                    "pg_order_count": r.pg_order_count,
                    "mongo_order_count": r.mongo_order_count,
                    "pg_net_sales": str(r.pg_net_sales),
                    "mongo_net_sales": str(r.mongo_net_sales) if r.mongo_net_sales is not None else None,
                    "discrepancies": r.discrepancies,
                    "created_at": r.created_at,
                }
                for r in recs
            ]
        )

    def post(self, request):
        org_id = request.data.get("organization_id")
        org = Organization.objects.filter(id=org_id).first() if org_id else Organization.objects.first()
        if not org:
            raise ValidationError("Valid organization is required.")
        if request.data.get("rebuild"):
            rebuild_organization_projections(org=org)
        rec = run_reconciliation(org=org, user=request.user)
        return Response({"id": str(rec.id), "status": rec.status, "discrepancies": rec.discrepancies}, status=status.HTTP_201_CREATED)
