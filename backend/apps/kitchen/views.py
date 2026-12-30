from datetime import timedelta
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.pos.models import MenuItem
from apps.seating.views import _authorize_object_branch, _resolve_branch
from .models import (
    KitchenOperationalAlert,
    KitchenStation,
    KitchenTicket,
    KitchenTicketItem,
    KitchenTicketStatusHistory,
    MenuItemStationAssignment,
)
from .serializers import (
    KitchenOperationalAlertSerializer,
    KitchenStationSerializer,
    KitchenTicketItemSerializer,
    KitchenTicketSerializer,
    MenuItemStationAssignmentSerializer,
)
from .services import evaluate_delayed_tickets, set_ticket_priority, update_kitchen_item_status


class KitchenTicketsListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _, _, branch = _resolve_branch(request)
        evaluate_delayed_tickets(branch=branch)

        qs = (
            KitchenTicket.objects.filter(branch=branch)
            .select_related("order", "station")
            .prefetch_related("items")
        )
        st = request.query_params.get("status", "").strip()
        station_id = request.query_params.get("station", "").strip()
        delayed = request.query_params.get("delayed", "").strip()
        q = request.query_params.get("search", "").strip()

        if st:
            qs = qs.filter(status=st)
        if station_id:
            qs = qs.filter(station_id=station_id)
        if delayed == "true":
            qs = qs.filter(is_delayed=True)
        if q:
            qs = qs.filter(Q(order__order_number__icontains=q) | Q(ticket_number__icontains=q))

        sort = request.query_params.get("sort", "chronological")
        if sort == "priority":
            qs = qs.order_by("-priority", "created_at")

        return Response(KitchenTicketSerializer(qs[:100], many=True).data)


class KitchenTicketDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, ticket_id):
        ticket = KitchenTicket.objects.select_related("organization", "order", "station").prefetch_related("items").filter(id=ticket_id).first()
        if not ticket:
            return Response({"detail": "Ticket not found."}, status=404)
        _authorize_object_branch(request, ticket)
        return Response(KitchenTicketSerializer(ticket).data)


class KitchenTicketActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, ticket_id, action_name):
        ticket = KitchenTicket.objects.select_related("organization", "order", "station").filter(id=ticket_id).first()
        if not ticket:
            return Response({"detail": "Ticket not found."}, status=404)
        _authorize_object_branch(request, ticket)

        now = timezone.now()
        old = ticket.status
        if action_name == "accept":
            ticket.status = KitchenTicket.Status.ACCEPTED
            ticket.accepted_at = ticket.accepted_at or now
            ticket.items.filter(status=KitchenTicketItem.Status.PENDING).update(status=KitchenTicketItem.Status.ACCEPTED)
        elif action_name == "start":
            ticket.status = KitchenTicket.Status.PREPARING
            ticket.started_at = ticket.started_at or now
            ticket.items.filter(status__in=[KitchenTicketItem.Status.PENDING, KitchenTicketItem.Status.ACCEPTED]).update(
                status=KitchenTicketItem.Status.PREPARING, started_at=now
            )
        elif action_name == "complete":
            ticket.status = KitchenTicket.Status.COMPLETED
            ticket.completed_at = now
        elif action_name == "priority":
            updated = set_ticket_priority(
                ticket=ticket,
                priority=request.data.get("priority", "normal"),
                user=request.user,
                reason=request.data.get("reason", ""),
            )
            return Response(KitchenTicketSerializer(updated).data)
        else:
            return Response({"detail": "Unsupported action."}, status=400)

        ticket.save()
        if ticket.status != old:
            KitchenTicketStatusHistory.objects.create(
                ticket=ticket, from_status=old, to_status=ticket.status, changed_by=request.user
            )
        return Response(KitchenTicketSerializer(ticket).data)


class KitchenItemActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, item_id, action_name):
        item = (
            KitchenTicketItem.objects.select_related("ticket__organization", "ticket")
            .filter(id=item_id)
            .first()
        )
        if not item:
            return Response({"detail": "Kitchen item not found."}, status=404)
        _authorize_object_branch(request, item.ticket)

        updated = update_kitchen_item_status(
            item=item,
            action=action_name,
            user=request.user,
            notes=request.data.get("notes", ""),
        )
        return Response(KitchenTicketItemSerializer(updated).data)


class KitchenStationsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _, _, branch = _resolve_branch(request)
        stations = KitchenStation.objects.filter(branch=branch, is_active=True)
        assignments = MenuItemStationAssignment.objects.filter(station__branch=branch).select_related(
            "menu_item", "station"
        )
        return Response(
            {
                "stations": KitchenStationSerializer(stations, many=True).data,
                "assignments": MenuItemStationAssignmentSerializer(assignments, many=True).data,
            }
        )

    def post(self, request):
        org, rest, branch = _resolve_branch(request)
        if request.data.get("menu_item"):
            menu_item = MenuItem.objects.filter(id=request.data["menu_item"], organization=org).first()
            station = KitchenStation.objects.filter(id=request.data["station"], branch=branch).first()
            if not menu_item or not station:
                raise ValidationError("Invalid menu item or station.")
            assignment, _ = MenuItemStationAssignment.objects.update_or_create(
                menu_item=menu_item,
                defaults={
                    "organization": org,
                    "station": station,
                    "prep_time_minutes": int(request.data.get("prep_time_minutes", station.default_prep_minutes)),
                },
            )
            return Response(MenuItemStationAssignmentSerializer(assignment).data, status=201)

        serializer = KitchenStationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        station = serializer.save(organization=org, restaurant=rest, branch=branch)
        return Response(KitchenStationSerializer(station).data, status=status.HTTP_201_CREATED)


class KitchenStationDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, station_id):
        station = KitchenStation.objects.select_related("organization").filter(id=station_id).first()
        if not station:
            return Response({"detail": "Station not found."}, status=404)
        _authorize_object_branch(request, station)
        serializer = KitchenStationSerializer(station, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class KitchenAlertsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _, _, branch = _resolve_branch(request)
        evaluate_delayed_tickets(branch=branch)
        alerts = KitchenOperationalAlert.objects.filter(branch=branch).select_related("station")[:50]
        return Response(KitchenOperationalAlertSerializer(alerts, many=True).data)


class KitchenAnalyticsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _, _, branch = _resolve_branch(request)
        tickets = KitchenTicket.objects.filter(branch=branch).select_related("station")
        total = tickets.count()
        delayed = tickets.filter(is_delayed=True).count()
        ready_or_done = tickets.filter(
            status__in=[KitchenTicket.Status.READY, KitchenTicket.Status.COMPLETED]
        )

        prep_durations = []
        for t in ready_or_done:
            ref = t.started_at or t.created_at
            end = t.ready_at or t.completed_at
            if end:
                prep_durations.append(max(0.0, (end - ref).total_seconds() / 60.0))

        avg_prep = round(sum(prep_durations) / len(prep_durations), 2) if prep_durations else 0.0
        sorted_d = sorted(prep_durations)
        median_prep = (
            round(sorted_d[len(sorted_d) // 2], 2) if sorted_d else 0.0
        )
        delayed_pct = round((delayed / total) * 100, 1) if total > 0 else 0.0

        by_station = list(
            tickets.values("station__name").annotate(
                total=Count("id"),
                delayed=Count("id", filter=Q(is_delayed=True)),
            )
        )

        return Response(
            {
                "total_tickets": total,
                "delayed_tickets": delayed,
                "delayed_percentage": delayed_pct,
                "on_time_percentage": round(100.0 - delayed_pct, 1) if total > 0 else 100.0,
                "avg_prep_minutes": avg_prep,
                "median_prep_minutes": median_prep,
                "by_station": by_station,
            }
        )
