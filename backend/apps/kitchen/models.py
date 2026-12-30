import uuid
from django.conf import settings
from django.db import models


class KitchenStation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="kitchen_stations"
    )
    restaurant = models.ForeignKey(
        "organizations.Restaurant", on_delete=models.CASCADE, related_name="kitchen_stations"
    )
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.CASCADE, related_name="kitchen_stations"
    )
    name = models.CharField(max_length=100)  # Grill, Fryer, Beverage, Dessert, Main Kitchen
    code = models.CharField(max_length=32)
    default_prep_minutes = models.PositiveSmallIntegerField(default=12)
    is_default = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]
        unique_together = [("branch", "code")]


class MenuItemStationAssignment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    menu_item = models.OneToOneField(
        "pos.MenuItem", on_delete=models.CASCADE, related_name="station_assignment"
    )
    station = models.ForeignKey(
        KitchenStation, on_delete=models.CASCADE, related_name="menu_items"
    )
    prep_time_minutes = models.PositiveSmallIntegerField(default=12)
    created_at = models.DateTimeField(auto_now_add=True)


class KitchenDisplayConfiguration(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.CASCADE, related_name="kitchen_displays"
    )
    station = models.ForeignKey(
        KitchenStation, on_delete=models.SET_NULL, null=True, blank=True
    )
    name = models.CharField(max_length=120)
    layout_mode = models.CharField(max_length=20, default="cards")  # cards | compact
    sound_enabled = models.BooleanField(default=True)
    text_size = models.CharField(max_length=16, default="normal")  # normal | large
    auto_refresh_seconds = models.PositiveSmallIntegerField(default=5)
    updated_at = models.DateTimeField(auto_now=True)


class KitchenTicket(models.Model):
    class Status(models.TextChoices):
        NEW = "new", "New"
        ACCEPTED = "accepted", "Accepted"
        PREPARING = "preparing", "Preparing"
        READY = "ready", "Ready"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    class Priority(models.TextChoices):
        NORMAL = "normal", "Normal"
        HIGH = "high", "High"
        URGENT = "urgent", "Urgent"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="kitchen_tickets"
    )
    restaurant = models.ForeignKey(
        "organizations.Restaurant", on_delete=models.CASCADE, related_name="kitchen_tickets"
    )
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.CASCADE, related_name="kitchen_tickets"
    )
    order = models.ForeignKey(
        "pos.Order", on_delete=models.CASCADE, related_name="kitchen_tickets"
    )
    station = models.ForeignKey(
        KitchenStation, on_delete=models.PROTECT, related_name="tickets"
    )
    ticket_number = models.CharField(max_length=48, unique=True)
    idempotency_key = models.CharField(max_length=160, unique=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.NEW, db_index=True)
    priority = models.CharField(max_length=16, choices=Priority.choices, default=Priority.NORMAL, db_index=True)
    priority_reason = models.CharField(max_length=255, blank=True, default="")
    priority_changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    target_prep_minutes = models.PositiveSmallIntegerField(default=12)
    is_delayed = models.BooleanField(default=False, db_index=True)
    accepted_at = models.DateTimeField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    ready_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]
        indexes = [models.Index(fields=["branch", "station", "status"])]


class KitchenTicketItem(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        ACCEPTED = "accepted", "Accepted"
        PREPARING = "preparing", "Preparing"
        READY = "ready", "Ready"
        SERVED = "served", "Served"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ticket = models.ForeignKey(KitchenTicket, on_delete=models.CASCADE, related_name="items")
    order_item = models.ForeignKey(
        "pos.OrderItem", on_delete=models.CASCADE, related_name="kitchen_items"
    )
    item_name_snapshot = models.CharField(max_length=200)
    variant_snapshot = models.CharField(max_length=100, blank=True, default="")
    quantity = models.PositiveIntegerField(default=1)
    customizations_snapshot = models.JSONField(default=list, blank=True)
    addons_snapshot = models.JSONField(default=list, blank=True)
    special_instructions = models.CharField(max_length=255, blank=True, default="")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, db_index=True)
    target_prep_minutes = models.PositiveSmallIntegerField(default=12)
    started_at = models.DateTimeField(null=True, blank=True)
    paused_at = models.DateTimeField(null=True, blank=True)
    accumulated_pause_seconds = models.PositiveIntegerField(default=0)
    ready_at = models.DateTimeField(null=True, blank=True)
    served_at = models.DateTimeField(null=True, blank=True)
    notes = models.CharField(max_length=255, blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)


class KitchenTicketStatusHistory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ticket = models.ForeignKey(
        KitchenTicket, on_delete=models.CASCADE, related_name="status_history"
    )
    from_status = models.CharField(max_length=20, blank=True, default="")
    to_status = models.CharField(max_length=20)
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    reason = models.CharField(max_length=255, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)


class KitchenPriorityHistory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ticket = models.ForeignKey(
        KitchenTicket, on_delete=models.CASCADE, related_name="priority_history"
    )
    from_priority = models.CharField(max_length=16)
    to_priority = models.CharField(max_length=16)
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    reason = models.CharField(max_length=255, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)


class KitchenOperationalAlert(models.Model):
    class AlertType(models.TextChoices):
        DELAYED = "delayed", "Delayed Preparation"
        MISSING_ROUTING = "missing_routing", "Missing Station Routing"
        ITEM_UNAVAILABLE = "item_unavailable", "Item Unavailable"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.CASCADE, related_name="kitchen_alerts"
    )
    ticket = models.ForeignKey(
        KitchenTicket, on_delete=models.CASCADE, null=True, blank=True, related_name="alerts"
    )
    station = models.ForeignKey(
        KitchenStation, on_delete=models.SET_NULL, null=True, blank=True
    )
    alert_type = models.CharField(max_length=24, choices=AlertType.choices)
    message = models.CharField(max_length=255)
    is_acknowledged = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
