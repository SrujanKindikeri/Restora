import uuid
from decimal import Decimal
from django.conf import settings
from django.db import models


class Menu(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PUBLISHED = "published", "Published"
        SCHEDULED = "scheduled", "Scheduled"
        INACTIVE = "inactive", "Inactive"
        ARCHIVED = "archived", "Archived"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="menus"
    )
    restaurant = models.ForeignKey(
        "organizations.Restaurant", on_delete=models.CASCADE, related_name="menus"
    )
    name = models.CharField(max_length=140)
    description = models.TextField(blank=True, default="")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT, db_index=True)
    is_default = models.BooleanField(default=False)
    branches = models.ManyToManyField("organizations.Branch", blank=True, related_name="menus")
    categories = models.ManyToManyField("pos.MenuCategory", blank=True, related_name="menus")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]


class MenuSchedule(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    menu = models.ForeignKey(
        Menu, on_delete=models.CASCADE, null=True, blank=True, related_name="schedules"
    )
    menu_item = models.ForeignKey(
        "pos.MenuItem", on_delete=models.CASCADE, null=True, blank=True, related_name="schedules"
    )
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.CASCADE, null=True, blank=True, related_name="menu_schedules"
    )
    name = models.CharField(max_length=120)
    days_of_week = models.JSONField(default=list, blank=True)  # 0=Mon .. 6=Sun
    start_time = models.TimeField()
    end_time = models.TimeField()
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)


class BranchProductOverride(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.CASCADE, related_name="product_overrides"
    )
    menu_item = models.ForeignKey(
        "pos.MenuItem", on_delete=models.CASCADE, related_name="branch_overrides"
    )
    price_override = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    is_available = models.BooleanField(null=True, blank=True)
    unavailable_reason = models.CharField(max_length=255, blank=True, default="")
    expected_available_at = models.DateTimeField(null=True, blank=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("branch", "menu_item")]


class ProductPriceHistory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    menu_item = models.ForeignKey(
        "pos.MenuItem", on_delete=models.CASCADE, related_name="price_history"
    )
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.SET_NULL, null=True, blank=True
    )
    old_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    new_price = models.DecimalField(max_digits=10, decimal_places=2)
    reason = models.CharField(max_length=255, blank=True, default="")
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    effective_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-effective_at"]


class ProductAvailabilityHistory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    menu_item = models.ForeignKey(
        "pos.MenuItem", on_delete=models.CASCADE, related_name="availability_history"
    )
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.SET_NULL, null=True, blank=True
    )
    is_available = models.BooleanField()
    reason = models.CharField(max_length=255, blank=True, default="")
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class Ingredient(models.Model):
    class Unit(models.TextChoices):
        KG = "kg", "Kilograms"
        G = "g", "Grams"
        L = "l", "Litres"
        ML = "ml", "Millilitres"
        PCS = "pcs", "Pieces"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="ingredients"
    )
    name = models.CharField(max_length=140)
    code = models.CharField(max_length=40)
    base_unit = models.CharField(max_length=12, choices=Unit.choices, default=Unit.G)
    category = models.CharField(max_length=80, blank=True, default="")
    cost_per_base_unit = models.DecimalField(
        max_digits=12, decimal_places=4, null=True, blank=True
    )
    allergen = models.CharField(max_length=100, blank=True, default="")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]
        unique_together = [("organization", "code")]


class Recipe(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="recipes"
    )
    menu_item = models.ForeignKey(
        "pos.MenuItem", on_delete=models.CASCADE, related_name="recipes"
    )
    variant = models.ForeignKey(
        "pos.MenuItemVariant", on_delete=models.SET_NULL, null=True, blank=True, related_name="recipes"
    )
    name = models.CharField(max_length=180)
    description = models.TextField(blank=True, default="")
    current_version = models.PositiveIntegerField(default=1)
    prep_minutes = models.PositiveSmallIntegerField(default=10)
    cook_minutes = models.PositiveSmallIntegerField(default=10)
    yield_quantity = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal("1.00"))
    instructions = models.TextField(blank=True, default="")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]


class RecipeVersion(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    recipe = models.ForeignKey(Recipe, on_delete=models.CASCADE, related_name="versions")
    version_number = models.PositiveIntegerField()
    notes = models.CharField(max_length=255, blank=True, default="")
    snapshot = models.JSONField(default=dict, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-version_number"]
        unique_together = [("recipe", "version_number")]


class RecipeIngredient(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    recipe = models.ForeignKey(Recipe, on_delete=models.CASCADE, related_name="ingredients")
    ingredient = models.ForeignKey(
        Ingredient, on_delete=models.PROTECT, related_name="recipe_usages"
    )
    quantity = models.DecimalField(max_digits=10, decimal_places=3)
    unit = models.CharField(max_length=12, choices=Ingredient.Unit.choices)

    class Meta:
        unique_together = [("recipe", "ingredient")]
