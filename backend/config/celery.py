import os
from celery import Celery

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

app = Celery("restora")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()

app.conf.beat_schedule = {
    "publish-outbox-events-every-10-seconds": {
        "task": "apps.events.tasks.publish_pending_outbox_events",
        "schedule": 10.0,
    },
    "refresh-analytics-projections-every-minute": {
        "task": "apps.analytics.tasks.refresh_platform_analytics_projection",
        "schedule": 60.0,
    },
    "check-expiring-inventory-batches-hourly": {
        "task": "apps.inventory.tasks.check_expiring_inventory_batches",
        "schedule": 3600.0,
    },
    "snapshot-daily-inventory-valuation": {
        "task": "apps.inventory.tasks.snapshot_daily_inventory_valuation",
        "schedule": 86400.0,
    },
    "refresh-dynamic-customer-segments-hourly": {
        "task": "apps.crm.tasks.refresh_dynamic_customer_segments",
        "schedule": 3600.0,
    },
    "expire-loyalty-points-daily": {
        "task": "apps.crm.tasks.expire_loyalty_points",
        "schedule": 86400.0,
    },
    "flag-missed-checkouts-hourly": {
        "task": "apps.workforce.tasks.flag_missed_checkouts",
        "schedule": 3600.0,
    },
    "retry-failed-notifications-every-minute": {
        "task": "apps.notifications.tasks.retry_failed_notifications",
        "schedule": 60.0,
    },
    "run-scheduled-reports-hourly": {
        "task": "apps.enterprise.tasks.run_due_scheduled_reports",
        "schedule": 3600.0,
    },
}
