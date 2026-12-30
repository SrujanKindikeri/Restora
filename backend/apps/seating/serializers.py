from rest_framework import serializers
from .models import (
    DiningArea,
    DiningSession,
    DiningSessionTableAssignment,
    FloorPlan,
    Reservation,
    RestaurantTable,
    TableCombination,
)


class DiningAreaSerializer(serializers.ModelSerializer):
    class Meta:
        model = DiningArea
        fields = ["id", "name", "area_type", "is_active", "created_at"]


class FloorPlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = FloorPlan
        fields = ["id", "name", "version", "is_published", "is_active", "updated_at", "created_at"]


class RestaurantTableSerializer(serializers.ModelSerializer):
    dining_area_name = serializers.CharField(source="dining_area.name", read_only=True, default=None)
    active_session_id = serializers.SerializerMethodField()

    class Meta:
        model = RestaurantTable
        fields = [
            "id",
            "branch",
            "dining_area",
            "dining_area_name",
            "floor_plan",
            "table_number",
            "capacity",
            "shape",
            "pos_x",
            "pos_y",
            "width",
            "height",
            "rotation",
            "status",
            "description",
            "is_active",
            "active_session_id",
            "updated_at",
        ]
        read_only_fields = ["id", "branch", "updated_at"]

    def get_active_session_id(self, obj: RestaurantTable) -> str | None:
        assignment = obj.session_assignments.filter(is_active=True).first()
        return str(assignment.session_id) if assignment else None


class TableCombinationSerializer(serializers.ModelSerializer):
    table_numbers = serializers.SerializerMethodField()

    class Meta:
        model = TableCombination
        fields = ["id", "name", "combined_capacity", "is_active", "table_numbers", "created_at"]

    def get_table_numbers(self, obj: TableCombination) -> list[str]:
        return list(obj.tables.values_list("table_number", flat=True))


class ReservationSerializer(serializers.ModelSerializer):
    table_ids = serializers.SerializerMethodField()
    table_numbers = serializers.SerializerMethodField()

    class Meta:
        model = Reservation
        fields = [
            "id",
            "branch",
            "reservation_number",
            "customer_name",
            "customer_phone",
            "customer_email",
            "party_size",
            "start_at",
            "end_at",
            "duration_minutes",
            "status",
            "source",
            "special_requests",
            "internal_notes",
            "table_ids",
            "table_numbers",
            "created_at",
        ]

    def get_table_ids(self, obj: Reservation) -> list[str]:
        return [str(tid) for tid in obj.table_assignments.values_list("table_id", flat=True)]

    def get_table_numbers(self, obj: Reservation) -> list[str]:
        return list(obj.table_assignments.values_list("table__table_number", flat=True))


class DiningSessionSerializer(serializers.ModelSerializer):
    table_numbers = serializers.SerializerMethodField()
    table_ids = serializers.SerializerMethodField()
    orders_count = serializers.IntegerField(source="orders.count", read_only=True)

    class Meta:
        model = DiningSession
        fields = [
            "id",
            "branch",
            "reservation",
            "customer_name",
            "customer_phone",
            "guest_count",
            "status",
            "seated_at",
            "closed_at",
            "notes",
            "table_ids",
            "table_numbers",
            "orders_count",
        ]

    def get_table_ids(self, obj: DiningSession) -> list[str]:
        return [
            str(tid)
            for tid in obj.table_assignments.filter(is_active=True).values_list("table_id", flat=True)
        ]

    def get_table_numbers(self, obj: DiningSession) -> list[str]:
        return list(
            obj.table_assignments.filter(is_active=True).values_list("table__table_number", flat=True)
        )
