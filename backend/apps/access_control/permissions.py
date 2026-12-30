from rest_framework.permissions import BasePermission
from apps.access_control.services import user_has_platform_permission


def HasPlatformPermission(permission_code: str):
    """Factory returning a DRF permission class enforcing a specific platform.* permission."""

    class _PlatformPermission(BasePermission):
        message = f"Missing required platform permission: {permission_code}"

        def has_permission(self, request, view) -> bool:
            return user_has_platform_permission(request.user, permission_code)

    _PlatformPermission.__name__ = f"HasPlatformPermission_{permission_code.replace('.', '_')}"
    return _PlatformPermission
