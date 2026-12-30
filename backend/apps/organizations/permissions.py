from rest_framework.permissions import BasePermission
from apps.access_control.services import user_has_org_permission
from .services import get_authorized_organization


def HasOrganizationPermission(permission_code: str):
    """Verify the user has an active membership in the target org AND the required permission."""

    class _OrgPermission(BasePermission):
        message = f"Missing required organization permission: {permission_code}"

        def has_permission(self, request, view) -> bool:
            org_id = view.kwargs.get("org_id") or view.kwargs.get("pk")
            if not org_id:
                return bool(request.user and request.user.is_authenticated)
            org = get_authorized_organization(request.user, str(org_id))
            request.authorized_organization = org
            if request.user.is_platform_super_admin:
                return True
            if permission_code == "organization.view":
                return True
            return user_has_org_permission(request.user, str(org.id), permission_code)

    _OrgPermission.__name__ = f"HasOrgPerm_{permission_code.replace('.', '_')}"
    return _OrgPermission
