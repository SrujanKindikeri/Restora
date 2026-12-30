import uuid
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models


class DiningArea(models.Model):
    class AreaType(models.TextChoices):
        INDOOR = "indoor", "Indoor"
        OUTDOOR = "outdoor", "Outdoor"
        PRIVATE = "private", "Private Dining"
        PATIO = "patio", "Patio"
        BAR = "bar", "Bar"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="dining_areas"
    )
    restaurant = models.ForeignKey(
        "organizations.Restaurant", on_delete=models.CASCADE, related_name="dining_areas"
    )
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.CASCADE, related_name="dining_areas"
    )
    name = models.CharField(max_length=120)
    area_type = models.CharField(max_length=24, choices=AreaType.choices, default=AreaType.INDOOR)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]
        unique_together = [("branch", "name")]


class FloorPlan(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="floor_plans"
    )
    restaurant = models.ForeignKey(
        "organizations.Restaurant", on_delete=models.CASCADE, related_name="floor_plans"
    )
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.CASCADE, related_name="floor_plans"
    )
    name = models.CharField(max_length=140)
    version = models.PositiveIntegerField(default=1)
    is_published = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]


class RestaurantTable(models.Model):
    class Shape(models.TextChoices):
        SQUARE = "square", "Square"
        RECTANGLE = "rectangle", "Rectangle"
        CIRCLE = "circle", "Circle"
        CUSTOM = "custom", "Custom"

    class Status(models.TextChoices):
        AVAILABLE = "available", "Available"
        RESERVED = "reserved", "Reserved"
        SEATED = "seated", "Seated"
        OCCUPIED = "occupied", "Occupied"
        CLEANING = "cleaning", "Cleaning"
        BLOCKED = "blocked", "Blocked"
        OUT_OF_SERVICE = "out_of_service", "Out of Service"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="tables"
    )
    restaurant = models.ForeignKey(
        "organizations.Restaurant", on_delete=models.CASCADE, related_name="tables"
    )
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.CASCADE, related_name="tables"
    )
    dining_area = models.ForeignKey(
        DiningArea, on_delete=models.SET_NULL, null=True, blank=True, related_name="tables"
    )
    floor_plan = models.ForeignKey(
        FloorPlan, on_delete=models.SET_NULL, null=True, blank=True, related_name="tables"
    )
    table_number = models.CharField(max_length=40)
    capacity = models.PositiveSmallIntegerField(default=4)
    shape = models.CharField(max_length=20, choices=Shape.choices, default=Shape.SQUARE)
    pos_x = models.IntegerField(default=40)
    pos_y = models.IntegerField(default=40)
    width = models.PositiveSmallIntegerField(default=96)
    height = models.PositiveSmallIntegerField(default=96)
    rotation = models.SmallIntegerField(default=0)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.AVAILABLE, db_index=True)
    description = models.CharField(max_length=255, blank=True, default="")
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["table_number"]
        unique_together = [("branch", "table_number")]
        indexes = [models.Index(fields=["branch", "status", "is_active"])]

    def clean(self):
        if self.branch_id and self.organization_id:
            if self.branch.organization_id != self.organization_id:
                raise ValidationError("Table organization must match branch organization.")


class TableCombination(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    branch = models.ForeignKey("organizations.Branch", on_delete=models.CASCADE, related_name="combinations")
    name = models.CharField(max_length=120)
    tables = models.ManyToManyField(RestaurantTable, related_name="combinations")
    combined_capacity = models.PositiveSmallIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)


class Reservation(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        CONFIRMED = "confirmed", "Confirmed"
        SEATED = "seated", "Seated"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"
        NO_SHOW = "no_show", "No-show"

    class Source(models.TextChoices):
        PHONE = "phone", "Phone"
        WALK_IN = "walk_in", "Walk-in"
        WEB = "web", "Web"
        INTERNAL = "internal", "Internal"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="reservations"
    )
    restaurant = models.ForeignKey(
        "organizations.Restaurant", on_delete=models.CASCADE, related_name="reservations"
    )
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.CASCADE, related_name="reservations"
    )
    reservation_number = models.CharField(max_length=40, unique=True)
    customer_name = models.CharField(max_length=140)
    customer_phone = models.CharField(max_length=40)
    customer_email = models.EmailField(blank=True, default="")
    party_size = models.PositiveSmallIntegerField(default=2)
    start_at = models.DateTimeField(db_index=True)
    end_at = models.DateTimeField(db_index=True)
    duration_minutes = models.PositiveSmallIntegerField(default=90)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, db_index=True)
    source = models.CharField(max_length=20, choices=Source.choices, default=Source.PHONE)
    special_requests = models.TextField(blank=True, default="")
    internal_notes = models.TextField(blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["start_at"]
        indexes = [models.Index(fields=["branch", "start_at", "status"])]


class ReservationTableAssignment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reservation = models.ForeignKey(
        Reservation, on_delete=models.CASCADE, related_name="table_assignments"
    )
    table = models.ForeignKey(
        RestaurantTable, on_delete=models.CASCADE, related_name="reservation_assignments"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("reservation", "table")]


class DiningSession(models.Model):
    class Status(models.TextChoices):
        SEATED = "seated", "Seated"
        ORDERING = "ordering", "Ordering"
        SERVING = "serving", "Serving"
        AWAITING_BILL = "awaiting_bill", "Awaiting Bill"
        PAYMENT_PENDING = "payment_pending", "Payment Pending"
        COMPLETED = "completed", "Completed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="dining_sessions"
    )
    restaurant = models.ForeignKey(
        "organizations.Restaurant", on_delete=models.CASCADE, related_name="dining_sessions"
    )
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.CASCADE, related_name="dining_sessions"
    )
    reservation = models.ForeignKey(
        Reservation, on_delete=models.SET_NULL, null=True, blank=True, related_name="dining_sessions"
    )
    customer_name = models.CharField(max_length=140, blank=True, default="Walk-in Guest")
    customer_phone = models.CharField(max_length=40, blank=True, default="")
    guest_count = models.PositiveSmallIntegerField(default=1)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.SEATED, db_index=True)
    seated_at = models.DateTimeField(auto_now_add=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    responsible_user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-seated_at"]


class DiningSessionTableAssignment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    session = models.ForeignKey(
        DiningSession, on_delete=models.CASCADE, related_name="table_assignments"
    )
    table = models.ForeignKey(
        RestaurantTable, on_delete=models.CASCADE, related_name="session_assignments"
    )
    is_active = models.BooleanField(default=True, db_index=True)
    assigned_at = models.DateTimeField(auto_now_add=True)
    released_at = models.DateTimeField(null=True, blank=True)


class TableStatusHistory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    table = models.ForeignKey(
        RestaurantTable, on_delete=models.CASCADE, related_name="status_history"
    )
    from_status = models.CharField(max_length=24, blank=True, default="")
    to_status = models.CharField(max_length=24)
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    reason = models.CharField(max_length=255, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)


class TableTransferHistory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    session = models.ForeignKey(
        DiningSession, on_delete=models.CASCADE, related_name="transfer_history"
    )
    from_table = models.ForeignKey(
        RestaurantTable, on_delete=models.CASCADE, related_name="transfers_out"
    )
    to_table = models.ForeignKey(
        RestaurantTable, on_delete=models.CASCADE, related_name="transfers_in"
    )
    reason = models.CharField(max_length=255, blank=True, default="")
    transferred_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)


class ReservationNotificationLog(models.Model):
    class Channel(models.TextChoices):
        IN_APP = "in_app", "In-App"
        EMAIL = "email", "Email"
        SMS = "sms", "SMS"

    class Status(models.TextChoices):
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"
        SKIPPED = "skipped", "Skipped (No Provider)"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    reservation = models.ForeignKey(
        Reservation, on_delete=models.CASCADE, related_name="notification_logs"
    )
    event_type = models.CharField(max_length=64)
    channel = models.CharField(max_length=20, choices=Channel.choices, default=Channel.IN_APP)
    idempotency_key = models.CharField(max_length=120, unique=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.SENT)
    error_message = models.CharField(max_length=255, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
