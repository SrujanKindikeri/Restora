import logging
import time
from django.core.cache import cache
from django.db import connection
from django.utils import timezone
from apps.events.mongo_client import check_mongo_health

logger = logging.getLogger(__name__)


def check_postgres_health() -> dict:
    start = time.monotonic()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
        latency_ms = round((time.monotonic() - start) * 1000, 2)
        return {
            "status": "healthy",
            "engine": connection.vendor,
            "latency_ms": latency_ms,
            "checked_at": timezone.now().isoformat(),
        }
    except Exception as exc:
        logger.warning("PostgreSQL health check failed: %s", exc)
        return {
            "status": "unhealthy",
            "detail": "Database connection unavailable",
            "checked_at": timezone.now().isoformat(),
        }


def check_redis_health() -> dict:
    start = time.monotonic()
    try:
        cache.set("restora_health_ping", "ok", timeout=5)
        val = cache.get("restora_health_ping")
        latency_ms = round((time.monotonic() - start) * 1000, 2)
        if val == "ok":
            return {
                "status": "healthy",
                "latency_ms": latency_ms,
                "checked_at": timezone.now().isoformat(),
            }
        return {"status": "degraded", "checked_at": timezone.now().isoformat()}
    except Exception as exc:
        logger.warning("Redis health check failed: %s", exc)
        return {
            "status": "unhealthy",
            "detail": "Cache unavailable",
            "checked_at": timezone.now().isoformat(),
        }


def check_celery_health() -> dict:
    start = time.monotonic()
    try:
        from config.celery import app as celery_app

        inspector = celery_app.control.inspect(timeout=0.8)
        ping = inspector.ping()
        latency_ms = round((time.monotonic() - start) * 1000, 2)
        if ping:
            return {
                "status": "healthy",
                "workers": len(ping),
                "latency_ms": latency_ms,
                "checked_at": timezone.now().isoformat(),
            }
        return {
            "status": "offline",
            "workers": 0,
            "detail": "No active Celery workers responding",
            "checked_at": timezone.now().isoformat(),
        }
    except Exception:
        return {
            "status": "offline",
            "workers": 0,
            "detail": "Worker broker unreachable",
            "checked_at": timezone.now().isoformat(),
        }


def get_system_health_snapshot() -> dict:
    pg = check_postgres_health()
    mongo = check_mongo_health()
    redis = check_redis_health()
    celery = check_celery_health()
    api_status = "healthy" if pg["status"] == "healthy" else "degraded"
    return {
        "api": {"status": api_status, "checked_at": timezone.now().isoformat()},
        "postgresql": pg,
        "mongodb": mongo,
        "redis": redis,
        "celery": celery,
    }
