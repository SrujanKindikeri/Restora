from datetime import timedelta
from celery import shared_task
from django.utils import timezone
from apps.workspace.models import OperationalNotification
from .models import AttendanceRecord


@shared_task
def flag_missed_checkouts() -> dict:
    cutoff = timezone.now() - timedelta(hours=16)
    stale = AttendanceRecord.objects.filter(
        check_out_at__isnull=True, check_in_at__lt=cutoff
    ).select_related("employee", "branch", "organization")
    flagged = 0
    for rec in stale:
        rec.status = AttendanceRecord.Status.INCOMPLETE
        rec.save(update_fields=["status", "updated_at"])
        OperationalNotification.objects.get_or_create(
            organization=rec.organization,
            branch=rec.branch,
            resource_type="missed_checkout",
            resource_id=str(rec.id),
            defaults={
                "category": OperationalNotification.Category.STAFF,
                "priority": OperationalNotification.Priority.MEDIUM,
                "title": f"Missed Checkout: {rec.employee.full_name}",
                "message": f"Check-in on {rec.attendance_date} has no checkout after 16h.",
            },
        )
        flagged += 1
    return {"flagged_incomplete_attendance": flagged}
