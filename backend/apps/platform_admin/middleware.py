import uuid
from django.http import JsonResponse
from django.utils.deprecation import MiddlewareMixin


class CorrelationIdMiddleware(MiddlewareMixin):
    def process_request(self, request):
        request.correlation_id = request.META.get("HTTP_X_CORRELATION_ID") or str(uuid.uuid4())

    def process_response(self, request, response):
        cid = getattr(request, "correlation_id", None)
        if cid:
            response["X-Correlation-ID"] = cid
        return response


class MaintenanceModeMiddleware(MiddlewareMixin):
    """Enforce server-side platform maintenance mode while keeping health, auth, and platform-admin routes accessible."""

    EXEMPT_PREFIXES = (
        "/api/v1/auth/",
        "/api/v1/platform-admin/",
        "/api/v1/platform/",
        "/django-admin/",
    )

    def process_request(self, request):
        if any(request.path.startswith(p) for p in self.EXEMPT_PREFIXES):
            return None

        try:
            from apps.platform_admin.models import SystemSetting

            setting = SystemSetting.objects.filter(key="maintenance_mode").first()
            if setting and isinstance(setting.value, dict) and setting.value.get("enabled"):
                message = setting.value.get(
                    "message", "Restora is undergoing scheduled maintenance. Please check back shortly."
                )
                return JsonResponse(
                    {"detail": message, "maintenance_mode": True},
                    status=503,
                )
        except Exception:
            # Never block requests if settings table is not yet migrated
            return None
        return None
