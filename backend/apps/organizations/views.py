import uuid
from datetime import timedelta
from django.core.cache import cache
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.text import slugify
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.access_control.models import (
    BranchAccessAssignment,
    Permission,
    Role,
    RolePermission,
    UserRoleAssignment,
)
from apps.access_control.services import resolve_user_access
from apps.accounts.crypto import generate_secure_token, hash_token
from apps.accounts.models import User
from .models import (
    Branch,
    Organization,
    OrganizationActivity,
    OrganizationInvitation,
    OrganizationMembership,
    OrganizationSettings,
    Restaurant,
)
from .permissions import HasOrganizationPermission
from .serializers import (
    OrganizationActivitySerializer,
    OrganizationInvitationSerializer,
    OrganizationMemberSerializer,
    OrganizationOnboardingSerializer,
    OrganizationRoleSerializer,
    OrganizationSettingsSerializer,
    TenantBranchSerializer,
    TenantOrganizationSerializer,
    TenantRestaurantSerializer,
)
from .services import (
    get_authorized_branch_ids,
    get_authorized_organization,
    invalidate_branch_cache,
    invalidate_organization_cache,
    onboard_organization,
    record_organization_activity,
)


def _ip(request) -> str | None:
    xff = request.META.get("HTTP_X_FORWARDED_FOR")
    return xff.split(",")[0].strip() if xff else request.META.get("REMOTE_ADDR")


def _cid(request) -> str:
    return getattr(request, "correlation_id", "")


class MyOrganizationsListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        access = resolve_user_access(request.user)
        org_ids = [o["id"] for o in access["organizations"]]
        orgs = Organization.objects.filter(id__in=org_ids)
        return Response(TenantOrganizationSerializer(orgs, many=True).data)


class OrganizationOnboardingView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = OrganizationOnboardingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = onboard_organization(
            owner=request.user,
            org_data=serializer.validated_data["organization"],
            restaurant_data=serializer.validated_data["restaurant"],
            branch_data=serializer.validated_data["branch"],
            idempotency_key=serializer.validated_data.get("idempotency_key"),
            ip_address=_ip(request),
            request_id=_cid(request),
        )
        return Response(
            {
                "organization": TenantOrganizationSerializer(result["organization"]).data,
                "idempotent_replay": result["idempotent_replay"],
            },
            status=status.HTTP_200_OK if result["idempotent_replay"] else status.HTTP_201_CREATED,
        )


class OrganizationDetailView(APIView):
    def get_permissions(self):
        if self.request.method in ("PATCH", "PUT"):
            return [HasOrganizationPermission("organization.settings.manage")()]
        return [HasOrganizationPermission("organization.view")()]

    def get(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        return Response(TenantOrganizationSerializer(org).data)

    def patch(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        serializer = TenantOrganizationSerializer(org, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        invalidate_organization_cache(str(org.id))
        record_organization_activity(
            organization=org,
            actor=request.user,
            event_type="organization_updated",
            resource_type="organization",
            resource_id=str(org.id),
            description=f"Updated organization profile for {org.name}",
            request_id=_cid(request),
            ip_address=_ip(request),
        )
        return Response(serializer.data)


class OrganizationDashboardView(APIView):
    permission_classes = [HasOrganizationPermission("organization.view")]

    def get(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        cache_key = f"organization:{org.id}:dashboard"
        cached = cache.get(cache_key)
        if cached:
            return Response(cached)

        allowed_branches = get_authorized_branch_ids(request.user, org)
        branches_qs = org.branches.all()
        if allowed_branches is not None:
            branches_qs = branches_qs.filter(id__in=allowed_branches)

        sub = getattr(org, "subscription", None)
        payload = {
            "organization": TenantOrganizationSerializer(org).data,
            "metrics": {
                "restaurants_count": org.restaurants.count(),
                "branches_count": branches_qs.count(),
                "active_members_count": org.memberships.filter(
                    status=OrganizationMembership.Status.ACTIVE
                ).count(),
                "subscription_status": sub.status if sub else "none",
                "plan_name": sub.plan.name if sub else "None",
            },
            "recent_activity": OrganizationActivitySerializer(
                org.activities.all()[:8], many=True
            ).data,
        }
        cache.set(cache_key, payload, timeout=60)
        return Response(payload)


class OrganizationSettingsView(APIView):
    def get_permissions(self):
        if self.request.method in ("PATCH", "PUT"):
            return [HasOrganizationPermission("organization.settings.manage")()]
        return [HasOrganizationPermission("organization.view")()]

    def get(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        settings_obj, _ = OrganizationSettings.objects.get_or_create(organization=org)
        return Response(OrganizationSettingsSerializer(settings_obj).data)

    def patch(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        settings_obj, _ = OrganizationSettings.objects.get_or_create(organization=org)
        serializer = OrganizationSettingsSerializer(settings_obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        invalidate_organization_cache(str(org.id))
        record_organization_activity(
            organization=org,
            actor=request.user,
            event_type="organization_settings_updated",
            resource_type="organization_settings",
            resource_id=str(settings_obj.id),
            description="Updated organization settings",
            request_id=_cid(request),
            ip_address=_ip(request),
        )
        return Response(serializer.data)


class OrganizationRestaurantsView(APIView):
    def get_permissions(self):
        if self.request.method == "POST":
            return [HasOrganizationPermission("organization.branches.manage")()]
        return [HasOrganizationPermission("organization.view")()]

    def get(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        qs = Restaurant.objects.filter(organization=org)
        q = request.query_params.get("search", "").strip()
        if q:
            qs = qs.filter(Q(name__icontains=q) | Q(cuisine_type__icontains=q))
        return Response(TenantRestaurantSerializer(qs, many=True).data)

    def post(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        serializer = TenantRestaurantSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        base_slug = slugify(serializer.validated_data["name"])[:180] or "restaurant"
        slug = base_slug
        counter = 1
        while Restaurant.objects.filter(organization=org, slug=slug).exists():
            slug = f"{base_slug}-{counter}"
            counter += 1

        rest = serializer.save(
            organization=org,
            slug=slug,
            restaurant_code=f"RST-{uuid.uuid4().hex[:5].upper()}",
            created_by=request.user,
        )
        invalidate_organization_cache(str(org.id))
        record_organization_activity(
            organization=org,
            actor=request.user,
            event_type="restaurant_created",
            resource_type="restaurant",
            resource_id=str(rest.id),
            description=f"Created restaurant {rest.name}",
            request_id=_cid(request),
            ip_address=_ip(request),
        )
        return Response(TenantRestaurantSerializer(rest).data, status=status.HTTP_201_CREATED)


class OrganizationRestaurantDetailView(APIView):
    def get_permissions(self):
        if self.request.method in ("PATCH", "PUT", "DELETE"):
            return [HasOrganizationPermission("organization.branches.manage")()]
        return [HasOrganizationPermission("organization.view")()]

    def _get_rest(self, request, org_id, rest_id):
        org = get_authorized_organization(request.user, str(org_id))
        rest = Restaurant.objects.filter(id=rest_id, organization=org).first()
        if not rest:
            raise PermissionDenied("Restaurant not found in this organization.")
        return org, rest

    def get(self, request, org_id, rest_id):
        _, rest = self._get_rest(request, org_id, rest_id)
        return Response(TenantRestaurantSerializer(rest).data)

    def patch(self, request, org_id, rest_id):
        org, rest = self._get_rest(request, org_id, rest_id)
        serializer = TenantRestaurantSerializer(rest, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        invalidate_organization_cache(str(org.id))
        record_organization_activity(
            organization=org,
            actor=request.user,
            event_type="restaurant_updated",
            resource_type="restaurant",
            resource_id=str(rest.id),
            description=f"Updated restaurant {rest.name}",
            request_id=_cid(request),
            ip_address=_ip(request),
        )
        return Response(serializer.data)


class OrganizationBranchesView(APIView):
    def get_permissions(self):
        if self.request.method == "POST":
            return [HasOrganizationPermission("organization.branches.manage")()]
        return [HasOrganizationPermission("organization.view")()]

    def get(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        allowed_branch_ids = get_authorized_branch_ids(request.user, org)
        qs = Branch.objects.select_related("restaurant", "manager").filter(organization=org)
        if allowed_branch_ids is not None:
            qs = qs.filter(id__in=allowed_branch_ids)

        rest_id = request.query_params.get("restaurant", "").strip()
        q = request.query_params.get("search", "").strip()
        if rest_id:
            qs = qs.filter(restaurant_id=rest_id)
        if q:
            qs = qs.filter(Q(name__icontains=q) | Q(code__icontains=q) | Q(city__icontains=q))
        return Response(TenantBranchSerializer(qs, many=True).data)

    def post(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        serializer = TenantBranchSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        restaurant = serializer.validated_data["restaurant"]
        if restaurant.organization_id != org.id:
            raise PermissionDenied("Restaurant does not belong to this organization.")

        branch = serializer.save(organization=org)
        invalidate_organization_cache(str(org.id))
        record_organization_activity(
            organization=org,
            actor=request.user,
            event_type="branch_created",
            resource_type="branch",
            resource_id=str(branch.id),
            description=f"Created branch {branch.name}",
            request_id=_cid(request),
            ip_address=_ip(request),
        )
        return Response(TenantBranchSerializer(branch).data, status=status.HTTP_201_CREATED)


class OrganizationBranchDetailView(APIView):
    def get_permissions(self):
        if self.request.method in ("PATCH", "PUT", "DELETE"):
            return [HasOrganizationPermission("organization.branches.manage")()]
        return [HasOrganizationPermission("organization.view")()]

    def _get_branch(self, request, org_id, branch_id):
        org = get_authorized_organization(request.user, str(org_id))
        allowed_branch_ids = get_authorized_branch_ids(request.user, org)
        branch = Branch.objects.filter(id=branch_id, organization=org).first()
        if not branch:
            raise PermissionDenied("Branch not found in this organization.")
        if allowed_branch_ids is not None and str(branch.id) not in allowed_branch_ids:
            raise PermissionDenied("You are not assigned to this branch.")
        return org, branch

    def get(self, request, org_id, branch_id):
        _, branch = self._get_branch(request, org_id, branch_id)
        return Response(TenantBranchSerializer(branch).data)

    def patch(self, request, org_id, branch_id):
        org, branch = self._get_branch(request, org_id, branch_id)
        serializer = TenantBranchSerializer(branch, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        if "restaurant" in serializer.validated_data:
            if serializer.validated_data["restaurant"].organization_id != org.id:
                raise PermissionDenied("Cannot move branch to another organization's restaurant.")
        serializer.save()
        invalidate_organization_cache(str(org.id))
        invalidate_branch_cache(str(branch.id))
        record_organization_activity(
            organization=org,
            actor=request.user,
            event_type="branch_updated",
            resource_type="branch",
            resource_id=str(branch.id),
            description=f"Updated branch {branch.name}",
            request_id=_cid(request),
            ip_address=_ip(request),
        )
        return Response(serializer.data)


class OrganizationMembersView(APIView):
    def get_permissions(self):
        if self.request.method == "POST":
            return [HasOrganizationPermission("organization.users.manage")()]
        return [HasOrganizationPermission("organization.view")()]

    def get(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        members = OrganizationMembership.objects.select_related("user").filter(
            organization=org
        ).exclude(status=OrganizationMembership.Status.REMOVED)
        return Response(OrganizationMemberSerializer(members, many=True).data)


class OrganizationInvitationsView(APIView):
    permission_classes = [HasOrganizationPermission("organization.users.manage")]

    def get(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        invs = OrganizationInvitation.objects.filter(organization=org)
        return Response(OrganizationInvitationSerializer(invs, many=True).data)

    def post(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        email = str(request.data.get("email", "")).strip().lower()
        role_slug = str(request.data.get("role_slug", "branch-manager")).strip()
        if not email:
            return Response({"detail": "Email is required."}, status=status.HTTP_400_BAD_REQUEST)
        if role_slug.startswith("platform"):
            return Response(
                {"detail": "Organization invitations cannot assign platform-level roles."},
                status=status.HTTP_403_FORBIDDEN,
            )

        raw_token, token_hash = generate_secure_token()
        inv = OrganizationInvitation.objects.create(
            organization=org,
            email=email,
            role_slug=role_slug,
            token_hash=token_hash,
            invited_by=request.user,
            expires_at=timezone.now() + timedelta(days=7),
        )
        record_organization_activity(
            organization=org,
            actor=request.user,
            event_type="member_invited",
            resource_type="invitation",
            resource_id=str(inv.id),
            description=f"Invited {email} as {role_slug}",
            request_id=_cid(request),
            ip_address=_ip(request),
        )
        data = OrganizationInvitationSerializer(inv).data
        # Token returned only on invitation creation for invite link delivery
        data["invitation_token"] = raw_token
        return Response(data, status=status.HTTP_201_CREATED)


class AcceptOrganizationInvitationView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, org_id):
        raw_token = str(request.data.get("token", "")).strip()
        if not raw_token:
            return Response({"detail": "Invitation token is required."}, status=status.HTTP_400_BAD_REQUEST)
        token_hash = hash_token(raw_token)
        inv = OrganizationInvitation.objects.filter(
            organization_id=org_id,
            token_hash=token_hash,
            status=OrganizationInvitation.Status.PENDING,
            expires_at__gt=timezone.now(),
        ).select_related("organization").first()
        if not inv:
            return Response(
                {"detail": "Invalid or expired invitation."}, status=status.HTTP_400_BAD_REQUEST
            )
        if inv.email != request.user.email.lower():
            return Response(
                {"detail": "This invitation was issued for a different email address."},
                status=status.HTTP_403_FORBIDDEN,
            )

        with transaction.atomic():
            inv.status = OrganizationInvitation.Status.ACCEPTED
            inv.accepted_at = timezone.now()
            inv.save(update_fields=["status", "accepted_at"])

            membership, _ = OrganizationMembership.objects.update_or_create(
                user=request.user,
                organization=inv.organization,
                defaults={
                    "status": OrganizationMembership.Status.ACTIVE,
                    "invited_by": inv.invited_by,
                },
            )
            role = Role.objects.filter(slug=inv.role_slug).exclude(scope=Role.Scope.PLATFORM).first()
            if role:
                UserRoleAssignment.objects.get_or_create(
                    user=request.user, role=role, organization=inv.organization
                )
            invalidate_organization_cache(str(inv.organization_id))
            record_organization_activity(
                organization=inv.organization,
                actor=request.user,
                event_type="invitation_accepted",
                resource_type="membership",
                resource_id=str(membership.id),
                description=f"{request.user.email} joined {inv.organization.name}",
                request_id=_cid(request),
                ip_address=_ip(request),
            )
        return Response(OrganizationMemberSerializer(membership).data)


class OrganizationMemberActionView(APIView):
    permission_classes = [HasOrganizationPermission("organization.users.manage")]

    def post(self, request, org_id, member_id, action_name):
        org = get_authorized_organization(request.user, str(org_id))
        membership = OrganizationMembership.objects.filter(id=member_id, organization=org).first()
        if not membership:
            return Response({"detail": "Member not found."}, status=status.HTTP_404_NOT_FOUND)

        if action_name in ("suspend", "remove") and membership.is_owner:
            active_owners = OrganizationMembership.objects.filter(
                organization=org, is_owner=True, status=OrganizationMembership.Status.ACTIVE
            ).count()
            if active_owners <= 1:
                return Response(
                    {"detail": "Cannot suspend or remove the last active Organization Owner."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if action_name == "suspend":
            membership.status = OrganizationMembership.Status.SUSPENDED
            membership.save(update_fields=["status", "updated_at"])
        elif action_name == "activate":
            membership.status = OrganizationMembership.Status.ACTIVE
            membership.save(update_fields=["status", "updated_at"])
        elif action_name == "remove":
            membership.status = OrganizationMembership.Status.REMOVED
            membership.save(update_fields=["status", "updated_at"])
            BranchAccessAssignment.objects.filter(user=membership.user, organization=org).delete()
        elif action_name == "assign-branches":
            branch_ids = request.data.get("branch_ids", [])
            valid_branches = Branch.objects.filter(organization=org, id__in=branch_ids)
            BranchAccessAssignment.objects.filter(user=membership.user, organization=org).delete()
            for br in valid_branches:
                BranchAccessAssignment.objects.create(
                    user=membership.user, organization=org, branch=br
                )
        else:
            return Response({"detail": "Unsupported action."}, status=status.HTTP_400_BAD_REQUEST)

        invalidate_organization_cache(str(org.id))
        record_organization_activity(
            organization=org,
            actor=request.user,
            event_type=f"member_{action_name}",
            resource_type="membership",
            resource_id=str(membership.id),
            description=f"Member {membership.user.email}: {action_name}",
            request_id=_cid(request),
            ip_address=_ip(request),
        )
        return Response(OrganizationMemberSerializer(membership).data)


class OrganizationRolesView(APIView):
    def get_permissions(self):
        if self.request.method == "POST":
            return [HasOrganizationPermission("organization.users.manage")()]
        return [HasOrganizationPermission("organization.view")()]

    def get(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        roles = Role.objects.filter(
            Q(organization=org) | Q(is_system=True, scope__in=[Role.Scope.ORGANIZATION, Role.Scope.BRANCH])
        )
        return Response(OrganizationRoleSerializer(roles, many=True).data)

    def post(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        serializer = OrganizationRoleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        name = serializer.validated_data["name"]
        scope = serializer.validated_data.get("scope", Role.Scope.BRANCH)
        if scope == Role.Scope.PLATFORM:
            return Response(
                {"detail": "Cannot create platform-scoped roles inside an organization."},
                status=status.HTTP_403_FORBIDDEN,
            )
        codes = serializer.validated_data.pop("permission_codes", [])
        slug = f"{org.slug[:40]}-{slugify(name)[:60]}"
        role = Role.objects.create(
            name=name, slug=slug, scope=scope, organization=org, is_system=False
        )
        for code in codes:
            if code.startswith("platform."):
                continue
            perm = Permission.objects.filter(code=code).first()
            if perm:
                RolePermission.objects.get_or_create(role=role, permission=perm)
        return Response(OrganizationRoleSerializer(role).data, status=status.HTTP_201_CREATED)


class OrganizationActivityView(APIView):
    permission_classes = [HasOrganizationPermission("organization.view")]

    def get(self, request, org_id):
        org = get_authorized_organization(request.user, str(org_id))
        qs = OrganizationActivity.objects.select_related("actor").filter(organization=org)
        event_type = request.query_params.get("event_type", "").strip()
        resource_type = request.query_params.get("resource_type", "").strip()
        if event_type:
            qs = qs.filter(event_type__icontains=event_type)
        if resource_type:
            qs = qs.filter(resource_type=resource_type)
        return Response(OrganizationActivitySerializer(qs[:100], many=True).data)


class OrganizationContextSwitchView(APIView):
    permission_classes = [HasOrganizationPermission("organization.view")]

    def post(self, request, org_id, branch_id=None):
        org = get_authorized_organization(request.user, str(org_id))
        allowed_branches = get_authorized_branch_ids(request.user, org)
        if branch_id:
            branch = Branch.objects.filter(id=branch_id, organization=org).first()
            if not branch:
                raise PermissionDenied("Branch not found in this organization.")
            if allowed_branches is not None and str(branch.id) not in allowed_branches:
                raise PermissionDenied("You do not have access to this branch.")
            return Response(
                {
                    "organization": TenantOrganizationSerializer(org).data,
                    "branch": TenantBranchSerializer(branch).data,
                }
            )
        return Response({"organization": TenantOrganizationSerializer(org).data})
