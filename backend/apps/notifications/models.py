import uuid
from decimal import Decimal
from django.conf import settings
from django.db import models


class NotificationProviderConfiguration(models.Model):
    class Channel(models.TextChoices):
        EMAIL = "email", "Email"
        SMS = "sms", "SMS"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="notification_providers",
    )
    channel = models.CharField(max_length=16, choices=Channel.choices)
    provider_name = models.CharField(max_length=64)  # smtp | twilio | msg91 | webhook
    sender_id = models.CharField(max_length=64, blank=True, default="")
    dlt_template_id = models.CharField(max_length=64, blank=True, default="")
    is_active = models.BooleanField(default=True)
    config_metadata = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)


class NotificationPreference(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="notification_preferences",
    )
    category = models.CharField(max_length=32)  # orders | kitchen | inventory | payments | security | staff | subscription
    in_app_enabled = models.BooleanField(default=True)
    email_enabled = models.BooleanField(default=True)
    sms_enabled = models.BooleanField(default=False)
    is_security_mandatory = models.BooleanField(default=False)
    quiet_hours_start = models.TimeField(null=True, blank=True)
    quiet_hours_end = models.TimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("organization", "user", "category")]


class NotificationTemplate(models.Model):
    class Channel(models.TextChoices):
        IN_APP = "in_app", "In-App"
        EMAIL = "email", "Email"
        SMS = "sms", "SMS"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="notification_templates",
    )
    name = models.CharField(max_length=140)
    event_type = models.CharField(max_length=80, db_index=True)
    channel = models.CharField(max_length=16, choices=Channel.choices)
    subject_template = models.CharField(max_length=255, blank=True, default="")
    body_template = models.TextField()
    variables = models.JSONField(default=list, blank=True)
    language = models.CharField(max_length=16, default="en")
    is_system_critical = models.BooleanField(default=False)
    version = models.PositiveIntegerField(default=1)
    is_active = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)


class NotificationEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, null=True, blank=True
    )
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.SET_NULL, null=True, blank=True
    )
    event_type = models.CharField(max_length=80, db_index=True)
    category = models.CharField(max_length=32, default="system")
    idempotency_key = models.CharField(max_length=180, unique=True)
    payload = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class NotificationDelivery(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        PROCESSING = "processing", "Processing"
        SENT = "sent_to_provider", "Sent to Provider"
        DELIVERED = "delivered", "Delivered"
        READ = "read", "Read"
        FAILED = "failed", "Failed"
        RETRY_SCHEDULED = "retry_scheduled", "Retry Scheduled"
        PERMANENTLY_FAILED = "permanently_failed", "Permanently Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        NotificationEvent, on_delete=models.CASCADE, related_name="deliveries"
    )
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, null=True, blank=True
    )
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.SET_NULL, null=True, blank=True
    )
    recipient_user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    recipient_email = models.EmailField(blank=True, default="")
    recipient_phone = models.CharField(max_length=32, blank=True, default="")
    channel = models.CharField(max_length=16, db_index=True)
    subject = models.CharField(max_length=255, blank=True, default="")
    body = models.TextField()
    status = models.CharField(
        max_length=24, choices=Status.choices, default=Status.PENDING, db_index=True
    )
    retry_count = models.PositiveSmallIntegerField(default=0)
    max_retries = models.PositiveSmallIntegerField(default=3)
    next_retry_at = models.DateTimeField(null=True, blank=True)
    provider_message_id = models.CharField(max_length=160, blank=True, default="")
    error_message = models.CharField(max_length=255, blank=True, default="")
    cost_amount = models.DecimalField(max_digits=10, decimal_places=4, default=Decimal("0.0000"))
    sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]


class NotificationAttempt(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    delivery = models.ForeignKey(
        NotificationDelivery, on_delete=models.CASCADE, related_name="attempts"
    )
    attempt_number = models.PositiveSmallIntegerField()
    status = models.CharField(max_length=24)
    provider_response = models.CharField(max_length=255, blank=True, default="")
    error_message = models.CharField(max_length=255, blank=True, default="")
    attempted_at = models.DateTimeField(auto_now_add=True)


class NotificationAnnouncement(models.Model):
    class Scope(models.TextChoices):
        PLATFORM = "platform", "Platform-Wide"
        ORGANIZATION = "organization", "Organization"

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PUBLISHED = "published", "Published"
        ARCHIVED = "archived", "Archived"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    scope = models.CharField(max_length=20, choices=Scope.choices, default=Scope.ORGANIZATION)
    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="notification_announcements",
    )
    target_organizations = models.ManyToManyField(
        "organizations.Organization", blank=True, related_name="targeted_announcements"
    )
    target_branches = models.ManyToManyField(
        "organizations.Branch", blank=True, related_name="targeted_announcements"
    )
    title = models.CharField(max_length=180)
    message = models.TextField()
    priority = models.CharField(max_length=16, default="medium")
    status = models.CharField(
        max_length=16, choices=Status.choices, default=Status.DRAFT, db_index=True
    )
    published_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
