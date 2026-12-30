from celery import shared_task
from .services import evaluate_delayed_tickets


@shared_task
def check_delayed_kitchen_tickets() -> dict:
    flagged = evaluate_delayed_tickets()
    return {"flagged_delayed_tickets": flagged}
