from rest_framework.permissions import BasePermission
from .models import User


class IsPlatformSuperAdmin(BasePermission):
    """Strictly allows only active Platform Super Admins."""

    message = "Platform Super Admin privileges are required."

    def has_permission(self, request, view) -> bool:
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.access_level == User.AccessLevel.PLATFORM_SUPER_ADMIN
        )


class IsOrganizationAdminOrPlatform(BasePermission):
    """Allows Platform Super Admins or Organization Admins scoped to their own organization."""

    def has_permission(self, request, view) -> bool:
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.access_level
            in (
                User.AccessLevel.PLATFORM_SUPER_ADMIN,
                User.AccessLevel.ORGANIZATION_ADMIN,
            )
        )

    def has_object_permission(self, request, view, obj) -> bool:
        user = request.user
        if user.access_level == User.AccessLevel.PLATFORM_SUPER_ADMIN:
            return True
        org_id = getattr(obj, "organization_id", getattr(obj, "id", None))
        return bool(user.organization_id and org_id == user.organization_id)


class IsBranchUserOrAbove(BasePermission):
    """Validates branch-level access server-side."""

    def has_permission(self, request, view) -> bool:
        return bool(request.user and request.user.is_authenticated and request.user.is_active)

    def has_object_permission(self, request, view, obj) -> bool:
        user = request.user
        if user.access_level == User.AccessLevel.PLATFORM_SUPER_ADMIN:
            return True
        if user.access_level == User.AccessLevel.ORGANIZATION_ADMIN:
            org_id = getattr(obj, "organization_id", None)
            return bool(user.organization_id and org_id == user.organization_id)
        branch_id = getattr(obj, "branch_id", getattr(obj, "id", None))
        return user.assigned_branches.filter(id=branch_id).exists()
