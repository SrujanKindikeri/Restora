import uuid
from datetime import timedelta
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify
from rest_framework.exceptions import PermissionDenied

from apps.access_control.models import BranchAccessAssignment, Role, UserRoleAssignment
from apps.access_control.services import resolve_user_access
from apps.accounts.models import User
from apps.audit.services import record_audit_event
from apps.events.services import emit_outbox_event
from apps.subscriptions.models import OrganizationSubscription, SubscriptionPlan
from .models import (
    Branch,
    Organization,
    OrganizationActivity,
    OrganizationMembership,
    OrganizationSettings,
    Restaurant,
)


def invalidate_organization_cache(organization_id: str) -> None:
    keys = [
        f"organization:{organization_id}:dashboard",
        f"organization:{organization_id}:restaurants",
        f"organization:{organization_id}:branches",
    ]
    for key in keys:
        try:
            cache.delete(key)
        except Exception:
            pass


def invalidate_branch_cache(branch_id: str) -> None:
    try:
        cache.delete(f"branch:{branch_id}:details")
    except Exception:
        pass


def record_organization_activity(
    *,
    organization: Organization,
    actor: User | None,
    event_type: str,
    resource_type: str,
    resource_id: str = "",
    description: str = "",
    metadata: dict | None = None,
    request_id: str = "",
    ip_address: str | None = None,
) -> OrganizationActivity:
    act = OrganizationActivity.objects.create(
        organization=organization,
        actor=actor,
        event_type=event_type,
        resource_type=resource_type,
        resource_id=str(resource_id),
        description=description[:255],
        metadata=metadata or {},
        request_id=request_id[:64],
    )
    record_audit_event(
        actor=actor,
        action=event_type,
        resource_type=resource_type,
        resource_id=str(resource_id),
        organization=organization,
        ip_address=ip_address,
        metadata=metadata or {},
    )
    emit_outbox_event(
        event_type=f"organization.{event_type}",
        aggregate_type=resource_type,
        aggregate_id=str(resource_id or act.id),
        organization_id=organization.id,
        payload={"description": description, "metadata": metadata or {}},
    )
    return act


def get_authorized_organization(user: User, org_id: str) -> Organization:
    """Resolve and validate that the user has an active membership in this non-suspended organization."""
    org = Organization.objects.filter(id=org_id).first()
    if not org:
        raise PermissionDenied("Organization not found or access denied.")

    if org.status in (Organization.Status.SUSPENDED, Organization.Status.ARCHIVED):
        if not user.is_platform_super_admin:
            raise PermissionDenied("This organization is currently suspended or archived.")

    if user.is_platform_super_admin:
        return org

    access = resolve_user_access(user)
    if not any(o["id"] == str(org.id) for o in access["organizations"]):
        raise PermissionDenied("You do not have active access to this organization.")
    return org


def get_authorized_branch_ids(user: User, organization: Organization) -> list[str] | None:
    """Return None if user can access all branches in the org, or a list of allowed branch UUID strings."""
    if user.is_platform_super_admin:
        return None
    access = resolve_user_access(user)
    for org_entry in access["organizations"]:
        if org_entry["id"] == str(organization.id):
            if org_entry["is_owner"] or "organization.branches.manage" in org_entry["permissions"]:
                return None
            return org_entry["branch_ids"]
    return []


def onboard_organization(
    *,
    owner: User,
    org_data: dict,
    restaurant_data: dict,
    branch_data: dict,
    idempotency_key: str | None = None,
    ip_address: str | None = None,
    request_id: str = "",
) -> dict:
    """Atomically and idempotently onboard a new Organization + Restaurant + Branch + Owner."""
    if idempotency_key:
        cache_key = f"restora:onboarding:{owner.id}:{idempotency_key}"
        existing_org_id = cache.get(cache_key)
        if existing_org_id:
            org = Organization.objects.filter(id=existing_org_id).first()
            if org:
                return {"organization": org, "idempotent_replay": True}

    with transaction.atomic():
        base_slug = slugify(org_data["name"])[:180] or "organization"
        slug = base_slug
        counter = 1
        while Organization.objects.filter(slug=slug).exists():
            slug = f"{base_slug}-{counter}"
            counter += 1

        org_code = f"ORG-{uuid.uuid4().hex[:6].upper()}"
        org = Organization.objects.create(
            name=org_data["name"],
            slug=slug,
            legal_name=org_data.get("legal_name", ""),
            organization_code=org_code,
            contact_email=org_data["contact_email"],
            phone=org_data.get("phone", ""),
            country=org_data.get("country", "United States"),
            state=org_data.get("state", ""),
            city=org_data.get("city", ""),
            address=org_data.get("address", ""),
            industry=org_data.get("industry", "Food & Beverage"),
            timezone=org_data.get("timezone", "UTC"),
            default_currency=org_data.get("default_currency", "USD"),
            status=Organization.Status.TRIAL,
            owner=owner,
        )

        OrganizationMembership.objects.create(
            user=owner,
            organization=org,
            status=OrganizationMembership.Status.ACTIVE,
            is_owner=True,
            invited_by=owner,
        )

        if not owner.organization_id:
            owner.organization = org
            if owner.access_level == User.AccessLevel.BRANCH_USER:
                owner.access_level = User.AccessLevel.ORGANIZATION_ADMIN
            owner.save(update_fields=["organization", "access_level"])

        owner_role, _ = Role.objects.get_or_create(
            slug="organization-owner",
            defaults={"name": "Organization Owner", "scope": Role.Scope.ORGANIZATION, "is_system": True},
        )
        UserRoleAssignment.objects.get_or_create(user=owner, role=owner_role, organization=org)

        rest_slug = slugify(restaurant_data["name"])[:180] or "main-restaurant"
        restaurant = Restaurant.objects.create(
            organization=org,
            name=restaurant_data["name"],
            slug=rest_slug,
            restaurant_code=f"RST-{uuid.uuid4().hex[:5].upper()}",
            cuisine_type=restaurant_data.get("cuisine_type", ""),
            contact_email=restaurant_data.get("contact_email", org.contact_email),
            contact_phone=restaurant_data.get("contact_phone", org.phone),
            created_by=owner,
        )

        branch = Branch.objects.create(
            organization=org,
            restaurant=restaurant,
            name=branch_data["name"],
            code=branch_data.get("code") or "BR-001",
            address=branch_data.get("address", org.address),
            city=branch_data.get("city", org.city),
            country=branch_data.get("country", org.country),
            timezone=branch_data.get("timezone", org.timezone),
            contact_phone=branch_data.get("contact_phone", org.phone),
            manager=owner,
        )

        BranchAccessAssignment.objects.get_or_create(
            user=owner, organization=org, branch=branch
        )

        OrganizationSettings.objects.create(
            organization=org,
            default_currency=org.default_currency,
            timezone=org.timezone,
        )

        # Associate trial subscription if plans exist
        default_plan = SubscriptionPlan.objects.filter(is_active=True).order_by("monthly_price").first()
        if default_plan:
            now = timezone.now()
            OrganizationSubscription.objects.create(
                organization=org,
                plan=default_plan,
                status=OrganizationSubscription.Status.TRIAL,
                trial_ends_at=now + timedelta(days=14),
                current_period_start=now,
                current_period_end=now + timedelta(days=14),
            )

        record_organization_activity(
            organization=org,
            actor=owner,
            event_type="organization_onboarded",
            resource_type="organization",
            resource_id=str(org.id),
            description=f"Onboarded {org.name} with {restaurant.name} ({branch.name})",
            request_id=request_id,
            ip_address=ip_address,
        )

    if idempotency_key:
        cache.set(f"restora:onboarding:{owner.id}:{idempotency_key}", str(org.id), timeout=3600)

    return {"organization": org, "restaurant": restaurant, "branch": branch, "idempotent_replay": False}
