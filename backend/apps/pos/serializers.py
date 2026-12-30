from rest_framework import serializers
from .models import (
    CustomizationGroup,
    CustomizationOption,
    Discount,
    MenuCategory,
    MenuItem,
    MenuItemAddon,
    MenuItemVariant,
    Order,
    OrderDiscount,
    OrderItem,
    OrderItemAddon,
    OrderItemCustomization,
    OrderStatusHistory,
    OrderTaxLine,
    Payment,
    Receipt,
    Refund,
)


class CustomizationOptionSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomizationOption
        fields = ["id", "name", "price_delta", "is_available"]


class CustomizationGroupSerializer(serializers.ModelSerializer):
    options = CustomizationOptionSerializer(many=True, read_only=True)

    class Meta:
        model = CustomizationGroup
        fields = ["id", "name", "is_required", "max_selections", "options"]


class MenuItemVariantSerializer(serializers.ModelSerializer):
    class Meta:
        model = MenuItemVariant
        fields = ["id", "name", "price_delta", "is_default", "is_available"]


class MenuItemAddonSerializer(serializers.ModelSerializer):
    class Meta:
        model = MenuItemAddon
        fields = ["id", "name", "price", "is_available"]


class MenuItemSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)
    variants = MenuItemVariantSerializer(many=True, read_only=True)
    customization_groups = CustomizationGroupSerializer(many=True, read_only=True)
    addons = MenuItemAddonSerializer(many=True, read_only=True)

    class Meta:
        model = MenuItem
        fields = [
            "id",
            "category",
            "category_name",
            "name",
            "description",
            "image_url",
            "base_price",
            "is_tax_exempt",
            "is_available",
            "is_popular",
            "variants",
            "customization_groups",
            "addons",
        ]


class MenuCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = MenuCategory
        fields = ["id", "name", "sort_order", "is_active"]


class DiscountSerializer(serializers.ModelSerializer):
    class Meta:
        model = Discount
        fields = ["id", "name", "discount_type", "scope", "value", "min_order_amount", "max_discount_amount"]


class OrderItemCustomizationSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderItemCustomization
        fields = ["id", "name_snapshot", "price_delta"]


class OrderItemAddonSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderItemAddon
        fields = ["id", "name_snapshot", "price", "quantity"]


class OrderItemSerializer(serializers.ModelSerializer):
    customizations = OrderItemCustomizationSerializer(many=True, read_only=True)
    addons = OrderItemAddonSerializer(many=True, read_only=True)

    class Meta:
        model = OrderItem
        fields = [
            "id",
            "menu_item",
            "product_name_snapshot",
            "variant_name_snapshot",
            "unit_price",
            "quantity",
            "discount_amount",
            "tax_amount",
            "line_total",
            "special_instructions",
            "customizations",
            "addons",
        ]


class OrderTaxLineSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderTaxLine
        fields = ["id", "component_name", "rate_percent", "is_inclusive", "taxable_amount", "tax_amount"]


class OrderDiscountSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderDiscount
        fields = ["id", "name_snapshot", "amount", "created_at"]


class OrderStatusHistorySerializer(serializers.ModelSerializer):
    changed_by_email = serializers.EmailField(source="changed_by.email", read_only=True, default=None)

    class Meta:
        model = OrderStatusHistory
        fields = ["id", "from_status", "to_status", "changed_by_email", "reason", "created_at"]


class PaymentSerializer(serializers.ModelSerializer):
    recorded_by_email = serializers.EmailField(source="recorded_by.email", read_only=True, default=None)

    class Meta:
        model = Payment
        fields = [
            "id",
            "transaction_id",
            "method",
            "amount",
            "tendered_amount",
            "change_amount",
            "status",
            "external_reference",
            "recorded_by_email",
            "created_at",
        ]


class RefundSerializer(serializers.ModelSerializer):
    approved_by_email = serializers.EmailField(source="approved_by.email", read_only=True, default=None)

    class Meta:
        model = Refund
        fields = [
            "id",
            "refund_number",
            "amount",
            "reason",
            "status",
            "approved_by_email",
            "created_at",
        ]


class OrderSerializer(serializers.ModelSerializer):
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    restaurant_name = serializers.CharField(source="restaurant.name", read_only=True)
    created_by_name = serializers.CharField(source="created_by.full_name", read_only=True, default=None)
    balance_due = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    items = OrderItemSerializer(many=True, read_only=True)
    tax_lines = OrderTaxLineSerializer(many=True, read_only=True)
    applied_discounts = OrderDiscountSerializer(many=True, read_only=True)
    payments = PaymentSerializer(many=True, read_only=True)
    refunds = RefundSerializer(many=True, read_only=True)

    class Meta:
        model = Order
        fields = [
            "id",
            "organization",
            "restaurant",
            "restaurant_name",
            "branch",
            "branch_name",
            "order_number",
            "order_type",
            "status",
            "payment_status",
            "table_reference",
            "guest_count",
            "customer_name",
            "customer_phone",
            "delivery_address",
            "delivery_charge",
            "service_charge",
            "notes",
            "cancellation_reason",
            "subtotal",
            "discount_total",
            "tax_total",
            "total_amount",
            "paid_amount",
            "refunded_amount",
            "balance_due",
            "created_by_name",
            "created_at",
            "updated_at",
            "items",
            "tax_lines",
            "applied_discounts",
            "payments",
            "refunds",
        ]


class ReceiptSerializer(serializers.ModelSerializer):
    class Meta:
        model = Receipt
        fields = ["id", "receipt_number", "snapshot", "created_at"]
