import uuid
from decimal import Decimal
from django.conf import settings
from django.db import models


class ReconciliationRecord(models.Model):
    class Status(models.TextChoices):
        MATCHED = "matched", "Matched"
        DISCREPANCY = "discrepancy", "Discrepancy Detected"
        MONGO_UNAVAILABLE = "mongo_unavailable", "MongoDB Unavailable"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="reconciliations"
    )
    period_start = models.DateField()
    period_end = models.DateField()
    status = models.CharField(max_length=24, choices=Status.choices, db_index=True)
    pg_order_count = models.PositiveIntegerField(default=0)
    mongo_order_count = models.PositiveIntegerField(null=True, blank=True)
    pg_net_sales = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0.00"))
    mongo_net_sales = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    discrepancies = models.JSONField(default=list, blank=True)
    triggered_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
