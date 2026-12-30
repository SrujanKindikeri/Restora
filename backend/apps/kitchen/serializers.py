from django.utils import timezone
from rest_framework import serializers
from .models import (
    KitchenOperationalAlert,
    KitchenStation,
    KitchenTicket,
    KitchenTicketItem,
    MenuItemStationAssignment,
)


class KitchenStationSerializer(serializers.ModelSerializer):
    class Meta:
        model = KitchenStation
        fields = [
            "id",
            "branch",
            "name",
            "code",
            "default_prep_minutes",
            "is_default",
            "is_active",
            "created_at",
        ]
        read_only_fields = ["id", "branch", "created_at"]


class MenuItemStationAssignmentSerializer(serializers.ModelSerializer):
    menu_item_name = serializers.CharField(source="menu_item.name", read_only=True)
    station_name = serializers.CharField(source="station.name", read_only=True)

    class Meta:
        model = MenuItemStationAssignment
        fields = ["id", "menu_item", "menu_item_name", "station", "station_name", "prep_time_minutes"]


class KitchenTicketItemSerializer(serializers.ModelSerializer):
    elapsed_seconds = serializers.SerializerMethodField()

    class Meta:
        model = KitchenTicketItem
        fields = [
            "id",
            "item_name_snapshot",
            "variant_snapshot",
            "quantity",
            "customizations_snapshot",
            "addons_snapshot",
            "special_instructions",
            "status",
            "target_prep_minutes",
            "started_at",
            "paused_at",
            "ready_at",
            "served_at",
            "notes",
            "elapsed_seconds",
        ]

    def get_elapsed_seconds(self, obj: KitchenTicketItem) -> int:
        if not obj.started_at:
            return 0
        end = obj.ready_at or obj.paused_at or timezone.now()
        raw = int((end - obj.started_at).total_seconds()) - obj.accumulated_pause_seconds
        return max(0, raw)


class KitchenTicketSerializer(serializers.ModelSerializer):
    order_number = serializers.CharField(source="order.order_number", read_only=True)
    order_type = serializers.CharField(source="order.order_type", read_only=True)
    table_reference = serializers.CharField(source="order.table_reference", read_only=True)
    dining_session = serializers.UUIDField(source="order.dining_session_id", read_only=True, default=None)
    station_name = serializers.CharField(source="station.name", read_only=True)
    items = KitchenTicketItemSerializer(many=True, read_only=True)
    elapsed_seconds = serializers.SerializerMethodField()

    class Meta:
        model = KitchenTicket
        fields = [
            "id",
            "ticket_number",
            "order",
            "order_number",
            "order_type",
            "table_reference",
            "dining_session",
            "station",
            "station_name",
            "status",
            "priority",
            "priority_reason",
            "target_prep_minutes",
            "is_delayed",
            "accepted_at",
            "started_at",
            "ready_at",
            "completed_at",
            "created_at",
            "elapsed_seconds",
            "items",
        ]

    def get_elapsed_seconds(self, obj: KitchenTicket) -> int:
        ref = obj.started_at or obj.created_at
        end = obj.ready_at or obj.completed_at or timezone.now()
        return max(0, int((end - ref).total_seconds()))


class KitchenOperationalAlertSerializer(serializers.ModelSerializer):
    station_name = serializers.CharField(source="station.name", read_only=True, default=None)

    class Meta:
        model = KitchenOperationalAlert
        fields = [
            "id",
            "ticket",
            "station",
            "station_name",
            "alert_type",
            "message",
            "is_acknowledged",
            "created_at",
        ]
