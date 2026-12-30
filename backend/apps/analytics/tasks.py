from celery import shared_task
from django.db.models import Sum
from django.utils import timezone
from apps.accounts.models import LoginAttempt, User
from apps.events.mongo_client import get_mongo_database
from apps.organizations.models import Branch, Organization, Restaurant
from apps.subscriptions.models import OrganizationSubscription


def compute_platform_metrics() -> dict:
    total_orgs = Organization.objects.count()
    suspended_orgs = Organization.objects.filter(status=Organization.Status.SUSPENDED).count()
    total_restaurants = Restaurant.objects.count()
    total_branches = Branch.objects.count()
    total_users = User.objects.count()

    active_subs = OrganizationSubscription.objects.filter(
        status=OrganizationSubscription.Status.ACTIVE
    ).select_related("plan")
    trial_subs = OrganizationSubscription.objects.filter(
        status=OrganizationSubscription.Status.TRIAL
    ).count()

    mrr = 0.0
    for sub in active_subs:
        if sub.billing_cycle == OrganizationSubscription.BillingCycle.ANNUAL:
            mrr += float(sub.plan.annual_price) / 12.0
        else:
            mrr += float(sub.plan.monthly_price)

    recent_failed_logins = LoginAttempt.objects.filter(success=False).count()

    return {
        "total_organizations": total_orgs,
        "suspended_organizations": suspended_orgs,
        "total_restaurants": total_restaurants,
        "total_branches": total_branches,
        "total_users": total_users,
        "active_subscriptions": active_subs.count(),
        "trial_subscriptions": trial_subs,
        "monthly_recurring_revenue": round(mrr, 2),
        "failed_login_attempts": recent_failed_logins,
        "computed_at": timezone.now().isoformat(),
    }


@shared_task
def refresh_platform_analytics_projection() -> dict:
    metrics = compute_platform_metrics()
    db = get_mongo_database()
    if db is not None:
        try:
            db["platform_overview_projection"].update_one(
                {"_id": "current"},
                {"$set": metrics},
                upsert=True,
            )
            metrics["projection_source"] = "mongodb"
        except Exception:
            metrics["projection_source"] = "postgresql_fallback"
    else:
        metrics["projection_source"] = "postgresql_fallback"
    return metrics
