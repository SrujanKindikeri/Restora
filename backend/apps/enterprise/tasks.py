from datetime import timedelta
from celery import shared_task
from django.utils import timezone
from apps.notifications.services import dispatch_notification
from .models import ScheduledReport


@shared_task
def run_due_scheduled_reports() -> dict:
    now = timezone.now()
    due = ScheduledReport.objects.filter(
        is_active=True, next_run_at__lte=now
    ).select_related("organization", "saved_report", "created_by")
    executed = 0
    for sched in due:
        for email in sched.recipients or []:
            dispatch_notification(
                event_type="enterprise.scheduled_report",
                category="system",
                idempotency_key=f"sched-rep:{sched.id}:{now.strftime('%Y%m%d%H')}:{email}",
                subject=f"Scheduled Report: {sched.saved_report.name}",
                body=f"Your {sched.frequency} {sched.saved_report.report_type} report is ready.",
                organization=sched.organization,
                recipient_email=email,
                channels=sched.delivery_channels or ["in_app"],
            )
        delta = (
            timedelta(days=1)
            if sched.frequency == ScheduledReport.Frequency.DAILY
            else timedelta(days=7 if sched.frequency == ScheduledReport.Frequency.WEEKLY else 30)
        )
        sched.last_run_at = now
        sched.next_run_at = now + delta
        sched.last_status = "succeeded"
        sched.save(update_fields=["last_run_at", "next_run_at", "last_status"])
        executed += 1
    return {"executed_scheduled_reports": executed}
