import uuid
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models


class RestaurantOrder(models.Model):
    """Authoritative order record scoped to Organization -> Restaurant -> Branch."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        CONFIRMED = "confirmed", "Confirmed"
        PREPARING = "preparing", "Preparing"
        READY = "ready", "Ready"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    class OrderType(models.TextChoices):
        DINE_IN = "dine_in", "Dine In"
        TAKEOUT = "takeout", "Takeout"
        DELIVERY = "delivery", "Delivery"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="orders"
    )
    restaurant = models.ForeignKey(
        "organizations.Restaurant", on_delete=models.CASCADE, related_name="orders"
    )
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.CASCADE, related_name="orders"
    )
    order_number = models.CharField(max_length=40)
    order_type = models.CharField(max_length=20, choices=OrderType.choices, default=OrderType.DINE_IN)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, db_index=True)

    gross_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    discount_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    tax_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    net_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    payment_method = models.CharField(max_length=32, blank=True, default="card")

    responsible_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="handled_orders",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        unique_together = [("branch", "order_number")]
        indexes = [
            models.Index(fields=["organization", "created_at"]),
            models.Index(fields=["branch", "status"]),
        ]

    def clean(self):
        if self.restaurant_id and self.organization_id:
            if self.restaurant.organization_id != self.organization_id:
                raise ValidationError("Order restaurant must belong to order organization.")
        if self.branch_id and self.restaurant_id:
            if self.branch.restaurant_id != self.restaurant_id:
                raise ValidationError("Order branch must belong to order restaurant.")

    def save(self, *args, **kwargs):
        self.full_clean()
        super().save(*args, **kwargs)


class OperationalNotification(models.Model):
    class Category(models.TextChoices):
        ORDERS = "orders", "Orders"
        STAFF = "staff", "Staff"
        INVENTORY = "inventory", "Inventory"
        RESERVATIONS = "reservations", "Reservations"
        PAYMENTS = "payments", "Payments"
        SYSTEM = "system", "System"
        SECURITY = "security", "Security"
        SUBSCRIPTION = "subscription", "Subscription"

    class Priority(models.TextChoices):
        LOW = "low", "Low"
        MEDIUM = "medium", "Medium"
        HIGH = "high", "High"
        URGENT = "urgent", "Urgent"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="operational_notifications"
    )
    branch = models.ForeignKey(
        "organizations.Branch",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="operational_notifications",
    )
    category = models.CharField(max_length=24, choices=Category.choices, default=Category.SYSTEM)
    priority = models.CharField(max_length=16, choices=Priority.choices, default=Priority.MEDIUM)
    title = models.CharField(max_length=180)
    message = models.TextField()
    resource_type = models.CharField(max_length=64, blank=True, default="")
    resource_id = models.CharField(max_length=120, blank=True, default="")
    is_read = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["organization", "is_read"])]
