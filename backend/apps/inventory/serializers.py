from rest_framework import serializers
from apps.menu.models import Ingredient
from .models import (
    GoodsReceivedItem,
    GoodsReceivedNote,
    InventoryAlert,
    InventoryBalance,
    InventoryBatch,
    InventoryConsumption,
    InventoryConsumptionItem,
    InventoryItemProfile,
    InventoryLocation,
    InventorySettings,
    InventoryValuationSnapshot,
    PurchaseOrder,
    PurchaseOrderItem,
    StockAdjustment,
    StockAdjustmentItem,
    StockMovement,
    StockTransfer,
    StockTransferItem,
    Supplier,
    SupplierIngredient,
    SupplierPriceHistory,
    WastageRecord,
)


class InventorySettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = InventorySettings
        fields = "__all__"
        read_only_fields = ["id", "organization", "updated_at"]


class InventoryLocationSerializer(serializers.ModelSerializer):
    branch_name = serializers.CharField(source="branch.name", read_only=True)

    class Meta:
        model = InventoryLocation
        fields = [
            "id",
            "organization",
            "restaurant",
            "branch",
            "branch_name",
            "name",
            "code",
            "location_type",
            "description",
            "is_default",
            "is_active",
            "created_at",
        ]
        read_only_fields = ["id", "organization", "restaurant", "created_at"]


class SupplierSerializer(serializers.ModelSerializer):
    class Meta:
        model = Supplier
        fields = "__all__"
        read_only_fields = ["id", "organization", "created_at", "updated_at"]


class SupplierIngredientSerializer(serializers.ModelSerializer):
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    ingredient_name = serializers.CharField(source="ingredient.name", read_only=True)

    class Meta:
        model = SupplierIngredient
        fields = "__all__"
        read_only_fields = ["id", "organization", "created_at"]


class SupplierPriceHistorySerializer(serializers.ModelSerializer):
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    ingredient_name = serializers.CharField(source="ingredient.name", read_only=True)

    class Meta:
        model = SupplierPriceHistory
        fields = "__all__"


class InventoryItemProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = InventoryItemProfile
        fields = "__all__"
        read_only_fields = ["id", "organization", "ingredient", "created_at", "updated_at"]


class InventoryIngredientDetailSerializer(serializers.ModelSerializer):
    profile = InventoryItemProfileSerializer(source="inventory_profile", read_only=True)

    class Meta:
        model = Ingredient
        fields = [
            "id",
            "name",
            "code",
            "base_unit",
            "category",
            "cost_per_base_unit",
            "allergen",
            "is_active",
            "created_at",
            "profile",
        ]


class InventoryBalanceSerializer(serializers.ModelSerializer):
    ingredient_name = serializers.CharField(source="ingredient.name", read_only=True)
    ingredient_code = serializers.CharField(source="ingredient.code", read_only=True)
    ingredient_category = serializers.CharField(source="ingredient.category", read_only=True)
    stock_unit = serializers.SerializerMethodField()
    location_name = serializers.CharField(source="location.name", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    available_quantity = serializers.DecimalField(max_digits=14, decimal_places=4, read_only=True)
    min_stock_threshold = serializers.SerializerMethodField()
    reorder_quantity = serializers.SerializerMethodField()

    class Meta:
        model = InventoryBalance
        fields = [
            "id",
            "branch",
            "branch_name",
            "location",
            "location_name",
            "ingredient",
            "ingredient_name",
            "ingredient_code",
            "ingredient_category",
            "stock_unit",
            "on_hand_quantity",
            "reserved_quantity",
            "available_quantity",
            "incoming_quantity",
            "average_unit_cost",
            "total_value",
            "min_stock_threshold",
            "reorder_quantity",
            "updated_at",
        ]

    def get_stock_unit(self, obj):
        p = getattr(obj.ingredient, "inventory_profile", None)
        return p.stock_unit if p and p.stock_unit else obj.ingredient.base_unit

    def get_min_stock_threshold(self, obj):
        p = getattr(obj.ingredient, "inventory_profile", None)
        return str(p.min_stock_threshold) if p else "0.0000"

    def get_reorder_quantity(self, obj):
        p = getattr(obj.ingredient, "inventory_profile", None)
        return str(p.reorder_quantity) if p else "0.0000"


class StockMovementSerializer(serializers.ModelSerializer):
    ingredient_name = serializers.CharField(source="ingredient.name", read_only=True)
    location_name = serializers.CharField(source="location.name", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    created_by_email = serializers.EmailField(source="created_by.email", read_only=True, default="")

    class Meta:
        model = StockMovement
        fields = "__all__"


class StockAdjustmentItemSerializer(serializers.ModelSerializer):
    ingredient_name = serializers.CharField(source="ingredient.name", read_only=True)

    class Meta:
        model = StockAdjustmentItem
        fields = "__all__"


class StockAdjustmentSerializer(serializers.ModelSerializer):
    items = StockAdjustmentItemSerializer(many=True, read_only=True)
    location_name = serializers.CharField(source="location.name", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)

    class Meta:
        model = StockAdjustment
        fields = "__all__"


class PurchaseOrderItemSerializer(serializers.ModelSerializer):
    ingredient_name = serializers.CharField(source="ingredient.name", read_only=True)

    class Meta:
        model = PurchaseOrderItem
        fields = "__all__"


class PurchaseOrderSerializer(serializers.ModelSerializer):
    items = PurchaseOrderItemSerializer(many=True, read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    location_name = serializers.CharField(source="delivery_location.name", read_only=True)

    class Meta:
        model = PurchaseOrder
        fields = "__all__"


class GoodsReceivedItemSerializer(serializers.ModelSerializer):
    ingredient_name = serializers.CharField(source="ingredient.name", read_only=True)

    class Meta:
        model = GoodsReceivedItem
        fields = "__all__"


class GoodsReceivedNoteSerializer(serializers.ModelSerializer):
    items = GoodsReceivedItemSerializer(many=True, read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    location_name = serializers.CharField(source="location.name", read_only=True)
    po_number = serializers.CharField(source="purchase_order.po_number", read_only=True, default="")

    class Meta:
        model = GoodsReceivedNote
        fields = "__all__"


class InventoryBatchSerializer(serializers.ModelSerializer):
    ingredient_name = serializers.CharField(source="ingredient.name", read_only=True)
    location_name = serializers.CharField(source="location.name", read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True, default="")

    class Meta:
        model = InventoryBatch
        fields = "__all__"


class StockTransferItemSerializer(serializers.ModelSerializer):
    ingredient_name = serializers.CharField(source="ingredient.name", read_only=True)

    class Meta:
        model = StockTransferItem
        fields = "__all__"


class StockTransferSerializer(serializers.ModelSerializer):
    items = StockTransferItemSerializer(many=True, read_only=True)
    source_branch_name = serializers.CharField(source="source_branch.name", read_only=True)
    source_location_name = serializers.CharField(source="source_location.name", read_only=True)
    destination_branch_name = serializers.CharField(source="destination_branch.name", read_only=True)
    destination_location_name = serializers.CharField(source="destination_location.name", read_only=True)

    class Meta:
        model = StockTransfer
        fields = "__all__"


class WastageRecordSerializer(serializers.ModelSerializer):
    ingredient_name = serializers.CharField(source="ingredient.name", read_only=True)
    location_name = serializers.CharField(source="location.name", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)

    class Meta:
        model = WastageRecord
        fields = "__all__"


class InventoryConsumptionItemSerializer(serializers.ModelSerializer):
    ingredient_name = serializers.CharField(source="ingredient.name", read_only=True)

    class Meta:
        model = InventoryConsumptionItem
        fields = "__all__"


class InventoryConsumptionSerializer(serializers.ModelSerializer):
    items = InventoryConsumptionItemSerializer(many=True, read_only=True)
    order_number = serializers.CharField(source="order.order_number", read_only=True)

    class Meta:
        model = InventoryConsumption
        fields = "__all__"


class InventoryAlertSerializer(serializers.ModelSerializer):
    ingredient_name = serializers.CharField(source="ingredient.name", read_only=True)
    location_name = serializers.CharField(source="location.name", read_only=True, default="")
    branch_name = serializers.CharField(source="branch.name", read_only=True)

    class Meta:
        model = InventoryAlert
        fields = "__all__"


class InventoryValuationSnapshotSerializer(serializers.ModelSerializer):
    class Meta:
        model = InventoryValuationSnapshot
        fields = "__all__"
