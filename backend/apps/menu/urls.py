from django.urls import path
from .views import (
    CustomizationGroupsView,
    IngredientsListCreateView,
    MenuCategoryDetailView,
    MenuCategoryListCreateView,
    MenuDetailActionView,
    MenuListCreateView,
    MenuProductDetailActionView,
    MenuProductListCreateView,
    MenuSchedulesView,
    ProductAvailabilityHistoryView,
    RecipeCostingView,
    RecipeDetailCostingView,
    RecipesListCreateView,
)

menus_urls = [
    path("", MenuListCreateView.as_view(), name="menus-list"),
    path("<uuid:menu_id>/", MenuDetailActionView.as_view(), name="menu-detail"),
    path("<uuid:menu_id>/<str:action_name>/", MenuDetailActionView.as_view(), name="menu-action"),
]

menu_catalog_urls = [
    path("categories/", MenuCategoryListCreateView.as_view(), name="menu-categories"),
    path("categories/<uuid:cat_id>/", MenuCategoryDetailView.as_view(), name="menu-category-detail"),
    path("products/", MenuProductListCreateView.as_view(), name="menu-products"),
    path("products/<uuid:item_id>/", MenuProductDetailActionView.as_view(), name="menu-product-detail"),
    path(
        "products/<uuid:item_id>/availability-history/",
        ProductAvailabilityHistoryView.as_view(),
        name="menu-product-availability-history",
    ),
    path(
        "products/<uuid:item_id>/<str:action_name>/",
        MenuProductDetailActionView.as_view(),
        name="menu-product-action",
    ),
    path("customization-groups/", CustomizationGroupsView.as_view(), name="menu-customization-groups"),
    path("ingredients/", IngredientsListCreateView.as_view(), name="menu-ingredients"),
    path("schedules/", MenuSchedulesView.as_view(), name="menu-schedules"),
]

recipe_urls = [
    path("", RecipesListCreateView.as_view(), name="recipes-list"),
    path("<uuid:recipe_id>/", RecipeDetailCostingView.as_view(), name="recipe-detail"),
    path("<uuid:recipe_id>/versions/", RecipeDetailCostingView.as_view(), name="recipe-versions"),
    path("<uuid:recipe_id>/costing/", RecipeCostingView.as_view(), name="recipe-costing"),
]
