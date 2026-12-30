from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path
from apps.menu.urls import menu_catalog_urls, menus_urls, recipe_urls
from apps.platform_admin.health import check_postgres_health
from apps.seating.urls import floor_plan_urls, reservation_urls, session_urls, table_urls


def api_health_view(_request):
    pg = check_postgres_health()
    healthy = pg.get("status") == "healthy"
    return JsonResponse(
        {"status": "ok" if healthy else "degraded", "database": pg.get("status")},
        status=200 if healthy else 503,
    )


urlpatterns = [
    path("api/v1/health/", api_health_view, name="api-health"),
    path("django-admin/", admin.site.urls),
    path("api/v1/auth/", include("apps.accounts.urls")),
    path("api/v1/platform-admin/", include("apps.platform_admin.urls")),
    path("api/v1/platform/", include("apps.platform_admin.urls")),
    path("api/v1/organizations/", include("apps.organizations.urls")),
    path("api/v1/workspace/", include("apps.workspace.urls")),
    path("api/v1/pos/", include("apps.pos.urls")),
    path("api/v1/orders/", include("apps.pos.order_urls")),
    path("api/v1/floor-plans/", include(floor_plan_urls)),
    path("api/v1/tables/", include(table_urls)),
    path("api/v1/reservations/", include(reservation_urls)),
    path("api/v1/dining-sessions/", include(session_urls)),
    path("api/v1/kitchen/", include("apps.kitchen.urls")),
    path("api/v1/menus/", include(menus_urls)),
    path("api/v1/menu/", include(menu_catalog_urls)),
    path("api/v1/recipes/", include(recipe_urls)),
    path("api/v1/inventory/", include("apps.inventory.urls")),
    path("api/v1/crm/", include("apps.crm.urls")),
    path("api/v1/workforce/", include("apps.workforce.urls")),
    path("api/v1/finance/", include("apps.finance.urls")),
    path("api/v1/notifications/", include("apps.notifications.urls")),
    path("api/v1/enterprise/", include("apps.enterprise.urls")),
    path("api/v1/subscriptions/", include("apps.subscriptions.urls")),
    path("api/v1/audit/", include("apps.audit.urls")),
    path("api/v1/analytics/", include("apps.analytics.urls")),
]
