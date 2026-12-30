from rest_framework import serializers
from .models import OperationalNotification, RestaurantOrder


class RestaurantOrderSerializer(serializers.ModelSerializer):
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    restaurant_name = serializers.CharField(source="restaurant.name", read_only=True)
    responsible_name = serializers.CharField(
        source="responsible_user.full_name", read_only=True, default=None
    )

    class Meta:
        model = RestaurantOrder
        fields = [
            "id",
            "order_number",
            "order_type",
            "status",
            "branch",
            "branch_name",
            "restaurant",
            "restaurant_name",
            "gross_amount",
            "discount_amount",
            "tax_amount",
            "net_amount",
            "payment_method",
            "responsible_name",
            "created_at",
        ]


class OperationalNotificationSerializer(serializers.ModelSerializer):
    branch_name = serializers.CharField(source="branch.name", read_only=True, default=None)

    class Meta:
        model = OperationalNotification
        fields = [
            "id",
            "organization",
            "branch",
            "branch_name",
            "category",
            "priority",
            "title",
            "message",
            "resource_type",
            "resource_id",
            "is_read",
            "created_at",
        ]
