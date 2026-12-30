from decimal import Decimal
from django.db import transaction
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.services import emit_outbox_event
from apps.organizations.models import Branch, Restaurant
from apps.pos.models import (
    CustomizationGroup,
    CustomizationOption,
    MenuCategory,
    MenuItem,
    MenuItemAddon,
    MenuItemVariant,
)
from apps.pos.serializers import (
    CustomizationGroupSerializer,
    MenuCategorySerializer,
    MenuItemSerializer,
    MenuItemVariantSerializer,
)
from apps.workspace.views import _resolve_workspace_scope
from .models import Ingredient, Menu, MenuSchedule, Recipe, RecipeIngredient
from .serializers import (
    IngredientSerializer,
    MenuScheduleSerializer,
    MenuSerializer,
    ProductAvailabilityHistorySerializer,
    RecipeSerializer,
    RecipeVersionSerializer,
)
from .services import (
    calculate_recipe_cost,
    convert_quantity,
    snapshot_recipe_version,
    update_product_availability,
    update_product_price,
)


def _resolve_restaurant(request):
    org, rest_id, _, _, _ = _resolve_workspace_scope(request)
    if rest_id:
        rest = Restaurant.objects.filter(id=rest_id, organization=org).first()
    else:
        rest = Restaurant.objects.filter(organization=org).first()
    if not rest:
        raise ValidationError("A valid restaurant is required.")
    return org, rest


class MenuListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, rest = _resolve_restaurant(request)
        menus = Menu.objects.filter(organization=org, restaurant=rest).prefetch_related(
            "branches", "categories"
        )
        return Response(MenuSerializer(menus, many=True).data)

    def post(self, request):
        org, rest = _resolve_restaurant(request)
        serializer = MenuSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        menu = serializer.save(organization=org, restaurant=rest, created_by=request.user)
        emit_outbox_event(
            event_type="menu.created",
            aggregate_type="menu",
            aggregate_id=str(menu.id),
            organization_id=org.id,
        )
        return Response(MenuSerializer(menu).data, status=status.HTTP_201_CREATED)


class MenuDetailActionView(APIView):
    permission_classes = [IsAuthenticated]

    def _get_menu(self, request, menu_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        menu = Menu.objects.filter(id=menu_id, organization=org).first()
        if not menu:
            raise PermissionDenied("Menu not found.")
        return menu

    def get(self, request, menu_id):
        return Response(MenuSerializer(self._get_menu(request, menu_id)).data)

    def patch(self, request, menu_id):
        menu = self._get_menu(request, menu_id)
        serializer = MenuSerializer(menu, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def post(self, request, menu_id, action_name):
        menu = self._get_menu(request, menu_id)
        if action_name == "publish":
            menu.status = Menu.Status.PUBLISHED
            menu.save(update_fields=["status", "updated_at"])
            emit_outbox_event(
                event_type="menu.published",
                aggregate_type="menu",
                aggregate_id=str(menu.id),
                organization_id=menu.organization_id,
            )
        elif action_name == "assign-branches":
            branch_ids = request.data.get("branch_ids", [])
            branches = Branch.objects.filter(id__in=branch_ids, organization=menu.organization)
            menu.branches.set(branches)
        elif action_name == "archive":
            menu.status = Menu.Status.ARCHIVED
            menu.save(update_fields=["status", "updated_at"])
        else:
            return Response({"detail": "Unsupported action."}, status=400)
        return Response(MenuSerializer(menu).data)


class MenuCategoryListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, rest = _resolve_restaurant(request)
        cats = MenuCategory.objects.filter(organization=org, restaurant=rest)
        return Response(MenuCategorySerializer(cats, many=True).data)

    def post(self, request):
        org, rest = _resolve_restaurant(request)
        serializer = MenuCategorySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        cat = serializer.save(organization=org, restaurant=rest)
        return Response(MenuCategorySerializer(cat).data, status=status.HTTP_201_CREATED)


class MenuCategoryDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, cat_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        cat = MenuCategory.objects.filter(id=cat_id, organization=org).first()
        if not cat:
            raise PermissionDenied("Category not found.")
        serializer = MenuCategorySerializer(cat, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class MenuProductListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, rest = _resolve_restaurant(request)
        items = (
            MenuItem.objects.filter(organization=org, restaurant=rest)
            .select_related("category")
            .prefetch_related("variants", "customization_groups__options", "addons")
        )
        return Response(MenuItemSerializer(items, many=True).data)

    def post(self, request):
        org, rest = _resolve_restaurant(request)
        serializer = MenuItemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        item = serializer.save(organization=org, restaurant=rest)
        return Response(MenuItemSerializer(item).data, status=status.HTTP_201_CREATED)


class MenuProductDetailActionView(APIView):
    permission_classes = [IsAuthenticated]

    def _get_item(self, request, item_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        item = MenuItem.objects.filter(id=item_id, organization=org).first()
        if not item:
            raise PermissionDenied("Product not found.")
        return item

    def get(self, request, item_id):
        return Response(MenuItemSerializer(self._get_item(request, item_id)).data)

    def patch(self, request, item_id):
        item = self._get_item(request, item_id)
        serializer = MenuItemSerializer(item, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def post(self, request, item_id, action_name):
        item = self._get_item(request, item_id)
        branch_id = request.data.get("branch")
        branch = (
            Branch.objects.filter(id=branch_id, organization=item.organization).first()
            if branch_id
            else None
        )
        if action_name == "price":
            update_product_price(
                menu_item=item,
                new_price=Decimal(str(request.data.get("price", "0.00"))),
                user=request.user,
                branch=branch,
                reason=request.data.get("reason", ""),
            )
            return Response(MenuItemSerializer(item).data)
        if action_name == "availability":
            update_product_availability(
                menu_item=item,
                is_available=bool(request.data.get("is_available", True)),
                user=request.user,
                branch=branch,
                reason=request.data.get("reason", ""),
            )
            return Response(MenuItemSerializer(item).data)
        if action_name == "variants":
            v = MenuItemVariant.objects.create(
                menu_item=item,
                name=request.data["name"],
                price_delta=Decimal(str(request.data.get("price_delta", "0.00"))),
            )
            return Response(MenuItemVariantSerializer(v).data, status=201)
        if action_name == "duplicate":
            copy = MenuItem.objects.create(
                organization=item.organization,
                restaurant=item.restaurant,
                category=item.category,
                name=f"{item.name} (Copy)",
                description=item.description,
                base_price=item.base_price,
                is_tax_exempt=item.is_tax_exempt,
            )
            return Response(MenuItemSerializer(copy).data, status=201)
        return Response({"detail": "Unsupported action."}, status=400)


class ProductAvailabilityHistoryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, item_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        item = MenuItem.objects.filter(id=item_id, organization=org).first()
        if not item:
            raise PermissionDenied("Product not found.")
        return Response(
            ProductAvailabilityHistorySerializer(item.availability_history.all()[:30], many=True).data
        )


class CustomizationGroupsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, rest = _resolve_restaurant(request)
        groups = CustomizationGroup.objects.filter(menu_item__restaurant=rest).prefetch_related("options")
        return Response(CustomizationGroupSerializer(groups, many=True).data)

    def post(self, request):
        org, rest = _resolve_restaurant(request)
        item = MenuItem.objects.filter(id=request.data.get("menu_item"), restaurant=rest).first()
        if not item:
            raise ValidationError("Invalid menu_item.")
        grp = CustomizationGroup.objects.create(
            menu_item=item,
            name=request.data["name"],
            is_required=bool(request.data.get("is_required", False)),
            max_selections=int(request.data.get("max_selections", 3)),
        )
        for opt in request.data.get("options", []):
            CustomizationOption.objects.create(
                group=grp,
                name=opt["name"],
                price_delta=Decimal(str(opt.get("price_delta", "0.00"))),
            )
        return Response(CustomizationGroupSerializer(grp).data, status=201)


class IngredientsListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        ings = Ingredient.objects.filter(organization=org, is_active=True)
        return Response(IngredientSerializer(ings, many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        serializer = IngredientSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ing = serializer.save(organization=org)
        return Response(IngredientSerializer(ing).data, status=201)


class RecipesListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        recipes = Recipe.objects.filter(organization=org, is_active=True).select_related(
            "menu_item", "variant"
        ).prefetch_related("ingredients__ingredient", "versions")
        return Response(RecipeSerializer(recipes, many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        item = MenuItem.objects.filter(id=request.data.get("menu_item"), organization=org).first()
        if not item:
            raise ValidationError("Invalid menu item.")
        with transaction.atomic():
            recipe = Recipe.objects.create(
                organization=org,
                menu_item=item,
                name=request.data.get("name") or f"Recipe: {item.name}",
                description=request.data.get("description", ""),
                prep_minutes=int(request.data.get("prep_minutes", 10)),
                cook_minutes=int(request.data.get("cook_minutes", 10)),
                yield_quantity=Decimal(str(request.data.get("yield_quantity", "1.00"))),
                instructions=request.data.get("instructions", ""),
            )
            for ing_row in request.data.get("ingredients", []):
                ing = Ingredient.objects.filter(id=ing_row["ingredient"], organization=org).first()
                if not ing:
                    raise ValidationError("Invalid ingredient.")
                qty = Decimal(str(ing_row["quantity"]))
                unit = ing_row.get("unit", ing.base_unit)
                # Validate unit compatibility immediately
                convert_quantity(qty, unit, ing.base_unit)
                RecipeIngredient.objects.create(recipe=recipe, ingredient=ing, quantity=qty, unit=unit)
        return Response(RecipeSerializer(recipe).data, status=201)


class RecipeDetailCostingView(APIView):
    permission_classes = [IsAuthenticated]

    def _get(self, request, recipe_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        recipe = Recipe.objects.filter(id=recipe_id, organization=org).first()
        if not recipe:
            raise PermissionDenied("Recipe not found.")
        return recipe

    def get(self, request, recipe_id):
        return Response(RecipeSerializer(self._get(request, recipe_id)).data)

    def post(self, request, recipe_id):
        recipe = self._get(request, recipe_id)
        ver = snapshot_recipe_version(recipe, request.user, notes=request.data.get("notes", ""))
        return Response(RecipeVersionSerializer(ver).data, status=201)


class RecipeCostingView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, recipe_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        recipe = Recipe.objects.filter(id=recipe_id, organization=org).select_related(
            "menu_item", "variant"
        ).first()
        if not recipe:
            raise PermissionDenied("Recipe not found.")
        return Response(calculate_recipe_cost(recipe))


class MenuSchedulesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        schedules = MenuSchedule.objects.filter(organization=org)
        return Response(MenuScheduleSerializer(schedules, many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        serializer = MenuScheduleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        sched = serializer.save(organization=org)
        return Response(MenuScheduleSerializer(sched).data, status=201)
