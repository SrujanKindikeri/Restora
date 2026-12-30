from datetime import timedelta
from django.db import transaction
from django.db.models import Q
from django.utils.dateparse import parse_datetime
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.organizations.models import Branch
from apps.organizations.services import get_authorized_branch_ids, get_authorized_organization
from apps.workspace.views import _resolve_workspace_scope
from .models import (
    DiningArea,
    DiningSession,
    DiningSessionTableAssignment,
    FloorPlan,
    Reservation,
    ReservationTableAssignment,
    RestaurantTable,
    TableCombination,
)
from .serializers import (
    DiningAreaSerializer,
    DiningSessionSerializer,
    FloorPlanSerializer,
    ReservationSerializer,
    RestaurantTableSerializer,
    TableCombinationSerializer,
)
from .services import (
    _check_reservation_conflicts,
    _set_table_status,
    close_dining_session,
    create_reservation,
    dispatch_reservation_notification,
    merge_tables,
    split_table_combination,
    start_dining_session,
    transfer_dining_session,
)


def _resolve_branch(request) -> tuple:
    org, rest_id, branch_id, allowed_branches, _ = _resolve_workspace_scope(request)
    if not branch_id:
        if allowed_branches is not None and allowed_branches:
            branch_id = allowed_branches[0]
        else:
            qs = Branch.objects.filter(organization=org)
            if rest_id:
                qs = qs.filter(restaurant_id=rest_id)
            br = qs.first()
            branch_id = str(br.id) if br else None
    if not branch_id:
        raise ValidationError("A valid branch is required.")
    branch = Branch.objects.select_related("restaurant", "organization").filter(
        id=branch_id, organization=org
    ).first()
    if not branch:
        raise PermissionDenied("Branch not found.")
    return org, branch.restaurant, branch


def _authorize_object_branch(request, obj):
    get_authorized_organization(request.user, str(obj.organization_id))
    allowed = get_authorized_branch_ids(request.user, obj.organization)
    if allowed is not None and str(obj.branch_id) not in allowed:
        raise PermissionDenied("You do not have access to this branch.")


class FloorPlanListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _, _, branch = _resolve_branch(request)
        plans = FloorPlan.objects.filter(branch=branch, is_active=True)
        areas = DiningArea.objects.filter(branch=branch, is_active=True)
        return Response(
            {
                "floor_plans": FloorPlanSerializer(plans, many=True).data,
                "dining_areas": DiningAreaSerializer(areas, many=True).data,
            }
        )

    def post(self, request):
        org, rest, branch = _resolve_branch(request)
        if request.data.get("type") == "dining_area":
            area = DiningArea.objects.create(
                organization=org,
                restaurant=rest,
                branch=branch,
                name=request.data["name"],
                area_type=request.data.get("area_type", DiningArea.AreaType.INDOOR),
            )
            return Response(DiningAreaSerializer(area).data, status=status.HTTP_201_CREATED)

        fp = FloorPlan.objects.create(
            organization=org,
            restaurant=rest,
            branch=branch,
            name=request.data.get("name", "Main Floor Plan"),
        )
        return Response(FloorPlanSerializer(fp).data, status=status.HTTP_201_CREATED)


class FloorPlanDetailPublishView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, fp_id):
        fp = FloorPlan.objects.select_related("organization").filter(id=fp_id).first()
        if not fp:
            return Response({"detail": "Floor plan not found."}, status=404)
        _authorize_object_branch(request, fp)
        tables = RestaurantTable.objects.filter(branch=fp.branch, is_active=True)
        return Response(
            {
                "floor_plan": FloorPlanSerializer(fp).data,
                "tables": RestaurantTableSerializer(tables, many=True).data,
            }
        )

    def patch(self, request, fp_id):
        fp = FloorPlan.objects.select_related("organization").filter(id=fp_id).first()
        if not fp:
            return Response({"detail": "Floor plan not found."}, status=404)
        _authorize_object_branch(request, fp)
        with transaction.atomic():
            if "name" in request.data:
                fp.name = request.data["name"]
            for t_patch in request.data.get("tables", []):
                RestaurantTable.objects.filter(id=t_patch["id"], branch=fp.branch).update(
                    pos_x=int(t_patch.get("pos_x", 40)),
                    pos_y=int(t_patch.get("pos_y", 40)),
                    width=int(t_patch.get("width", 96)),
                    height=int(t_patch.get("height", 96)),
                    rotation=int(t_patch.get("rotation", 0)),
                )
            fp.version += 1
            fp.save(update_fields=["name", "version", "updated_at"])
        return Response(FloorPlanSerializer(fp).data)

    def post(self, request, fp_id):
        fp = FloorPlan.objects.select_related("organization").filter(id=fp_id).first()
        if not fp:
            return Response({"detail": "Floor plan not found."}, status=404)
        _authorize_object_branch(request, fp)
        fp.is_published = True
        fp.save(update_fields=["is_published", "updated_at"])
        return Response(FloorPlanSerializer(fp).data)


class TableListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _, _, branch = _resolve_branch(request)
        tables = RestaurantTable.objects.filter(branch=branch, is_active=True).select_related(
            "dining_area"
        )
        combos = TableCombination.objects.filter(branch=branch, is_active=True).prefetch_related(
            "tables"
        )
        return Response(
            {
                "tables": RestaurantTableSerializer(tables, many=True).data,
                "combinations": TableCombinationSerializer(combos, many=True).data,
            }
        )

    def post(self, request):
        org, rest, branch = _resolve_branch(request)
        serializer = RestaurantTableSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        table = serializer.save(organization=org, restaurant=rest, branch=branch)
        return Response(RestaurantTableSerializer(table).data, status=status.HTTP_201_CREATED)


class TableDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def _get(self, request, table_id):
        t = RestaurantTable.objects.select_related("organization").filter(id=table_id).first()
        if not t:
            raise PermissionDenied("Table not found.")
        _authorize_object_branch(request, t)
        return t

    def get(self, request, table_id):
        return Response(RestaurantTableSerializer(self._get(request, table_id)).data)

    def patch(self, request, table_id):
        t = self._get(request, table_id)
        new_status = request.data.get("status")
        serializer = RestaurantTableSerializer(t, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        table = serializer.save()
        if new_status:
            _set_table_status(table, new_status, request.user, "Manual status update")
        return Response(RestaurantTableSerializer(table).data)


class TableDeactivateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, table_id):
        t = RestaurantTable.objects.select_related("organization").filter(id=table_id).first()
        if not t:
            return Response({"detail": "Table not found."}, status=404)
        _authorize_object_branch(request, t)
        if DiningSessionTableAssignment.objects.filter(table=t, is_active=True).exists():
            return Response(
                {"detail": "Cannot deactivate a table with an active dining session."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        t.is_active = False
        t.save(update_fields=["is_active", "updated_at"])
        return Response({"detail": "Table deactivated."})


class TableAvailabilityView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _, _, branch = _resolve_branch(request)
        tables = RestaurantTable.objects.filter(branch=branch, is_active=True).select_related(
            "dining_area"
        )
        return Response(RestaurantTableSerializer(tables, many=True).data)


class ReservationListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _, _, branch = _resolve_branch(request)
        qs = Reservation.objects.filter(branch=branch).prefetch_related("table_assignments__table")
        st = request.query_params.get("status", "").strip()
        q = request.query_params.get("search", "").strip()
        if st:
            qs = qs.filter(status=st)
        if q:
            qs = qs.filter(
                Q(customer_name__icontains=q)
                | Q(customer_phone__icontains=q)
                | Q(reservation_number__icontains=q)
            )
        return Response(ReservationSerializer(qs[:100], many=True).data)

    def post(self, request):
        org, rest, branch = _resolve_branch(request)
        start_raw = request.data.get("start_at")
        start_at = parse_datetime(str(start_raw)) if start_raw else None
        if not start_at:
            raise ValidationError("Valid ISO start_at timestamp is required.")
        data = {**request.data, "start_at": start_at}
        resv = create_reservation(org=org, restaurant=rest, branch=branch, user=request.user, data=data)
        return Response(ReservationSerializer(resv).data, status=status.HTTP_201_CREATED)


class ReservationDetailActionView(APIView):
    permission_classes = [IsAuthenticated]

    def _get(self, request, resv_id):
        resv = Reservation.objects.select_related("organization", "restaurant", "branch").filter(
            id=resv_id
        ).first()
        if not resv:
            raise PermissionDenied("Reservation not found.")
        _authorize_object_branch(request, resv)
        return resv

    def get(self, request, resv_id):
        return Response(ReservationSerializer(self._get(request, resv_id)).data)

    def patch(self, request, resv_id):
        resv = self._get(request, resv_id)
        for field in ("customer_name", "customer_phone", "special_requests", "internal_notes"):
            if field in request.data:
                setattr(resv, field, request.data[field])
        resv.save()
        return Response(ReservationSerializer(resv).data)

    def post(self, request, resv_id, action_name):
        resv = self._get(request, resv_id)
        if action_name == "confirm":
            resv.status = Reservation.Status.CONFIRMED
            resv.save(update_fields=["status", "updated_at"])
            dispatch_reservation_notification(
                reservation=resv,
                event_type="reservation_confirmed",
                title=f"Reservation {resv.reservation_number} Confirmed",
                message=f"{resv.customer_name} confirmed for {resv.party_size} guests.",
            )
        elif action_name == "cancel":
            resv.status = Reservation.Status.CANCELLED
            resv.save(update_fields=["status", "updated_at"])
            dispatch_reservation_notification(
                reservation=resv,
                event_type="reservation_cancelled",
                title=f"Reservation {resv.reservation_number} Cancelled",
                message=f"{resv.customer_name}'s reservation was cancelled.",
            )
        elif action_name == "no-show":
            resv.status = Reservation.Status.NO_SHOW
            resv.save(update_fields=["status", "updated_at"])
        elif action_name == "reschedule":
            start_at = parse_datetime(str(request.data.get("start_at", "")))
            if not start_at:
                raise ValidationError("Valid start_at is required.")
            duration = int(request.data.get("duration_minutes", resv.duration_minutes))
            end_at = start_at + timedelta(minutes=duration)
            tables = [a.table for a in resv.table_assignments.select_related("table").all()]
            if tables:
                _check_reservation_conflicts(
                    branch=resv.branch,
                    tables=tables,
                    start_at=start_at,
                    end_at=end_at,
                    exclude_resv_id=resv.id,
                )
            resv.start_at = start_at
            resv.end_at = end_at
            resv.duration_minutes = duration
            resv.save(update_fields=["start_at", "end_at", "duration_minutes", "updated_at"])
        elif action_name == "seat":
            table_ids = request.data.get("table_ids") or [
                str(tid) for tid in resv.table_assignments.values_list("table_id", flat=True)
            ]
            session = start_dining_session(
                org=resv.organization,
                restaurant=resv.restaurant,
                branch=resv.branch,
                user=request.user,
                table_ids=table_ids,
                guest_count=resv.party_size,
                customer_name=resv.customer_name,
                customer_phone=resv.customer_phone,
                reservation=resv,
                notes=resv.special_requests,
            )
            return Response(DiningSessionSerializer(session).data, status=status.HTTP_201_CREATED)
        else:
            return Response({"detail": "Unsupported action."}, status=400)

        return Response(ReservationSerializer(resv).data)


class DiningSessionListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _, _, branch = _resolve_branch(request)
        qs = DiningSession.objects.filter(branch=branch).prefetch_related(
            "table_assignments__table", "orders"
        )
        st = request.query_params.get("status", "").strip()
        if st:
            qs = qs.filter(status=st)
        return Response(DiningSessionSerializer(qs[:50], many=True).data)

    def post(self, request):
        org, rest, branch = _resolve_branch(request)
        session = start_dining_session(
            org=org,
            restaurant=rest,
            branch=branch,
            user=request.user,
            table_ids=request.data.get("table_ids", []),
            guest_count=int(request.data.get("guest_count", 1)),
            customer_name=request.data.get("customer_name", "Walk-in Guest"),
            customer_phone=request.data.get("customer_phone", ""),
            notes=request.data.get("notes", ""),
        )
        return Response(DiningSessionSerializer(session).data, status=status.HTTP_201_CREATED)


class DiningSessionCloseView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, session_id):
        session = DiningSession.objects.select_related("organization").filter(id=session_id).first()
        if not session:
            return Response({"detail": "Dining session not found."}, status=404)
        _authorize_object_branch(request, session)
        closed = close_dining_session(session=session, user=request.user)
        return Response(DiningSessionSerializer(closed).data)


class TableTransferView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        session = DiningSession.objects.select_related("organization", "branch").filter(
            id=request.data.get("session_id")
        ).first()
        if not session:
            return Response({"detail": "Dining session not found."}, status=404)
        _authorize_object_branch(request, session)
        updated = transfer_dining_session(
            session=session,
            target_table_ids=request.data.get("target_table_ids", []),
            user=request.user,
            reason=request.data.get("reason", ""),
        )
        return Response(DiningSessionSerializer(updated).data)


class TableMergeView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        _, _, branch = _resolve_branch(request)
        combo = merge_tables(
            branch=branch,
            table_ids=request.data.get("table_ids", []),
            name=request.data.get("name", ""),
        )
        return Response(TableCombinationSerializer(combo).data, status=status.HTTP_201_CREATED)


class TableSplitView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        _, _, branch = _resolve_branch(request)
        split_table_combination(
            combination_id=request.data.get("combination_id", ""), branch=branch
        )
        return Response({"detail": "Table combination split."})
