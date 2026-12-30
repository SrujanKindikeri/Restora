from rest_framework import serializers
from apps.pos.models import (
    CustomizationGroup,
    CustomizationOption,
    MenuCategory,
    MenuItem,
    MenuItemAddon,
    MenuItemVariant,
)
from .models import (
    Ingredient,
    Menu,
    MenuSchedule,
    ProductAvailabilityHistory,
    ProductPriceHistory,
    Recipe,
    RecipeIngredient,
    RecipeVersion,
)


class MenuSerializer(serializers.ModelSerializer):
    branch_ids = serializers.PrimaryKeyRelatedField(
        many=True, read_only=True, source="branches"
    )
    category_ids = serializers.PrimaryKeyRelatedField(
        many=True, read_only=True, source="categories"
    )

    class Meta:
        model = Menu
        fields = [
            "id",
            "restaurant",
            "name",
            "description",
            "status",
            "is_default",
            "branch_ids",
            "category_ids",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "restaurant", "created_at", "updated_at"]


class MenuScheduleSerializer(serializers.ModelSerializer):
    class Meta:
        model = MenuSchedule
        fields = [
            "id",
            "menu",
            "menu_item",
            "branch",
            "name",
            "days_of_week",
            "start_time",
            "end_time",
            "start_date",
            "end_date",
            "is_active",
        ]


class IngredientSerializer(serializers.ModelSerializer):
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
        ]


class RecipeIngredientSerializer(serializers.ModelSerializer):
    ingredient_name = serializers.CharField(source="ingredient.name", read_only=True)

    class Meta:
        model = RecipeIngredient
        fields = ["id", "ingredient", "ingredient_name", "quantity", "unit"]


class RecipeVersionSerializer(serializers.ModelSerializer):
    class Meta:
        model = RecipeVersion
        fields = ["id", "version_number", "notes", "snapshot", "created_at"]


class RecipeSerializer(serializers.ModelSerializer):
    menu_item_name = serializers.CharField(source="menu_item.name", read_only=True)
    ingredients = RecipeIngredientSerializer(many=True, read_only=True)
    versions = RecipeVersionSerializer(many=True, read_only=True)

    class Meta:
        model = Recipe
        fields = [
            "id",
            "menu_item",
            "menu_item_name",
            "variant",
            "name",
            "description",
            "current_version",
            "prep_minutes",
            "cook_minutes",
            "yield_quantity",
            "instructions",
            "is_active",
            "ingredients",
            "versions",
            "created_at",
        ]


class ProductAvailabilityHistorySerializer(serializers.ModelSerializer):
    changed_by_email = serializers.EmailField(source="changed_by.email", read_only=True, default=None)

    class Meta:
        model = ProductAvailabilityHistory
        fields = ["id", "branch", "is_available", "reason", "changed_by_email", "created_at"]


class ProductPriceHistorySerializer(serializers.ModelSerializer):
    changed_by_email = serializers.EmailField(source="changed_by.email", read_only=True, default=None)

    class Meta:
        model = ProductPriceHistory
        fields = ["id", "branch", "old_price", "new_price", "reason", "changed_by_email", "effective_at"]
