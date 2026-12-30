import csv
from datetime import timedelta
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.http import HttpResponse
from django.utils import timezone
from django.utils.text import slugify
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.access_control.models import Permission, Role as RbacRole, RolePermission
from apps.access_control.permissions import HasPlatformPermission
from apps.access_control.services import resolve_user_access
from apps.accounts.models import LoginAttempt, SecurityEvent, User, UserSession
from apps.accounts.services import suspend_user_account
from apps.analytics.tasks import compute_platform_metrics
from apps.audit.models import AuditLog
from apps.audit.services import record_audit_event
from apps.events.models import OutboxEvent
from apps.events.mongo_client import get_mongo_database
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
from apps.subscriptions.models import BillingRecord, OrganizationSubscription, SubscriptionPlan
from .health import get_system_health_snapshot
from .models import (
    FeatureFlag,
    PlatformAdminAssignment,
    PlatformAnnouncement,
    PlatformNotification,
    SupportTicket,
    SystemSetting,
)
from .serializers import (
    AuditLogSerializer,
    BillingRecordSerializer,
    BranchSerializer,
    FeatureFlagSerializer,
    LoginAttemptSerializer,
    OrganizationSerializer,
    OrganizationSubscriptionSerializer,
    OutboxJobSerializer,
    PlatformAdminAssignmentSerializer,
    PlatformAnnouncementSerializer,
    PlatformNotificationSerializer,
    PlatformPermissionSerializer,
    PlatformRoleSerializer,
    PlatformUserSerializer,
    RestaurantSerializer,
    SecurityEventAdminSerializer,
    SubscriptionPlanSerializer,
    SupportTicketSerializer,
    SystemSettingSerializer,
    UserSessionSerializer,
)


def _ip(request) -> str | None:
    xff = request.META.get("HTTP_X_FORWARDED_FOR")
    return xff.split(",")[0].strip() if xff else request.META.get("REMOTE_ADDR")


def _parse_range_days(range_param: str) -> int:
    return {"7d": 7, "30d": 30, "90d": 90, "12m": 365}.get(range_param, 30)


class PlatformOverviewView(APIView):
    permission_classes = [HasPlatformPermission("platform.dashboard.view")]

    def get(self, request):
        days = _parse_range_days(request.query_params.get("range", "30d"))
        since = timezone.now() - timedelta(days=days)

        metrics = compute_platform_metrics()
        health = get_system_health_snapshot()
        recent_activity = AuditLogSerializer(AuditLog.objects.all()[:12], many=True).data
        recent_security = LoginAttemptSerializer(
            LoginAttempt.objects.filter(success=False)[:8], many=True
        ).data

        plan_breakdown = list(
            OrganizationSubscription.objects.values("plan__name")
            .annotate(count=Count("id"))
            .order_by("-count")
        )
        org_status_breakdown = list(
            Organization.objects.values("status").annotate(count=Count("id"))
        )

        org_growth = [
            {"date": str(row["day"]), "count": row["count"]}
            for row in Organization.objects.filter(created_at__gte=since)
            .annotate(day=TruncDate("created_at"))
            .values("day")
            .annotate(count=Count("id"))
            .order_by("day")
        ]
        user_growth = [
            {"date": str(row["day"]), "count": row["count"]}
            for row in User.objects.filter(created_at__gte=since)
            .annotate(day=TruncDate("created_at"))
            .values("day")
            .annotate(count=Count("id"))
            .order_by("day")
        ]

        return Response(
            {
                "range_days": days,
                "metrics": metrics,
                "system_health": health,
                "recent_activity": recent_activity,
                "recent_security_events": recent_security,
                "plan_breakdown": plan_breakdown,
                "org_status_breakdown": org_status_breakdown,
                "growth": {"organizations": org_growth, "users": user_growth},
            }
        )


class OrganizationViewSet(viewsets.ModelViewSet):
    permission_classes = [HasPlatformPermission("platform.organizations.view")]
    serializer_class = OrganizationSerializer
    queryset = Organization.objects.all()
    http_method_names = ["get", "post", "patch", "put", "head", "options"]

    def get_permissions(self):
        if self.action in ("create", "update", "partial_update", "activate", "suspend", "archive"):
            return [HasPlatformPermission("platform.organizations.manage")()]
        return super().get_permissions()

    def get_queryset(self):
        qs = Organization.objects.all()
        q = self.request.query_params.get("search", "").strip()
        status_filter = self.request.query_params.get("status", "").strip()
        if q:
            qs = qs.filter(
                Q(name__icontains=q) | Q(contact_email__icontains=q) | Q(country__icontains=q)
            )
        if status_filter:
            qs = qs.filter(status=status_filter)
        return qs

    def perform_create(self, serializer):
        with transaction.atomic():
            org = serializer.save()
            record_audit_event(
                actor=self.request.user,
                action="organization_created",
                resource_type="organization",
                resource_id=str(org.id),
                organization=org,
                ip_address=_ip(self.request),
                metadata={"name": org.name, "status": org.status},
            )

    def perform_update(self, serializer):
        with transaction.atomic():
            org = serializer.save()
            record_audit_event(
                actor=self.request.user,
                action="organization_updated",
                resource_type="organization",
                resource_id=str(org.id),
                organization=org,
                ip_address=_ip(self.request),
            )

    def retrieve(self, request, *args, **kwargs):
        org = self.get_object()
        data = self.get_serializer(org).data
        data["restaurants"] = RestaurantSerializer(org.restaurants.all(), many=True).data
        data["branches"] = BranchSerializer(org.branches.all(), many=True).data
        data["members"] = PlatformUserSerializer(
            User.objects.filter(
                Q(organization=org) | Q(organization_memberships__organization=org)
            ).distinct(),
            many=True,
        ).data
        data["recent_activity"] = AuditLogSerializer(
            AuditLog.objects.filter(organization=org)[:15], many=True
        ).data
        sub = getattr(org, "subscription", None)
        data["subscription_detail"] = (
            OrganizationSubscriptionSerializer(sub).data if sub else None
        )
        return Response(data)

    @action(detail=True, methods=["post"])
    def activate(self, request, pk=None):
        org = self.get_object()
        with transaction.atomic():
            org.status = Organization.Status.ACTIVE
            org.save(update_fields=["status", "updated_at"])
            record_audit_event(
                actor=request.user,
                action="organization_activated",
                resource_type="organization",
                resource_id=str(org.id),
                organization=org,
                ip_address=_ip(request),
            )
        return Response(self.get_serializer(org).data)

    @action(detail=True, methods=["post"])
    def suspend(self, request, pk=None):
        org = self.get_object()
        with transaction.atomic():
            org.status = Organization.Status.SUSPENDED
            org.save(update_fields=["status", "updated_at"])
            record_audit_event(
                actor=request.user,
                action="organization_suspended",
                resource_type="organization",
                resource_id=str(org.id),
                organization=org,
                severity=AuditLog.Severity.WARNING,
                ip_address=_ip(request),
            )
        return Response(self.get_serializer(org).data)

    @action(detail=True, methods=["post"])
    def archive(self, request, pk=None):
        org = self.get_object()
        with transaction.atomic():
            org.status = Organization.Status.ARCHIVED
            org.save(update_fields=["status", "updated_at"])
            record_audit_event(
                actor=request.user,
                action="organization_archived",
                resource_type="organization",
                resource_id=str(org.id),
                organization=org,
                severity=AuditLog.Severity.WARNING,
                ip_address=_ip(request),
            )
        return Response(self.get_serializer(org).data)


class RestaurantViewSet(viewsets.ModelViewSet):
    permission_classes = [HasPlatformPermission("platform.restaurants.manage")]
    serializer_class = RestaurantSerializer

    def get_queryset(self):
        qs = Restaurant.objects.select_related("organization").all()
        q = self.request.query_params.get("search", "").strip()
        org_id = self.request.query_params.get("organization", "").strip()
        status_filter = self.request.query_params.get("status", "").strip()
        if q:
            qs = qs.filter(Q(name__icontains=q) | Q(cuisine_type__icontains=q))
        if org_id:
            qs = qs.filter(organization_id=org_id)
        if status_filter:
            qs = qs.filter(status=status_filter)
        return qs

    @action(detail=True, methods=["post"])
    def activate(self, request, pk=None):
        rest = self.get_object()
        rest.status = Restaurant.Status.ACTIVE
        rest.save(update_fields=["status", "updated_at"])
        record_audit_event(
            actor=request.user,
            action="restaurant_activated",
            resource_type="restaurant",
            resource_id=str(rest.id),
            organization=rest.organization,
            ip_address=_ip(request),
        )
        return Response(self.get_serializer(rest).data)

    @action(detail=True, methods=["post"])
    def suspend(self, request, pk=None):
        rest = self.get_object()
        rest.status = Restaurant.Status.SUSPENDED
        rest.save(update_fields=["status", "updated_at"])
        record_audit_event(
            actor=request.user,
            action="restaurant_suspended",
            resource_type="restaurant",
            resource_id=str(rest.id),
            organization=rest.organization,
            severity=AuditLog.Severity.WARNING,
            ip_address=_ip(request),
        )
        return Response(self.get_serializer(rest).data)


class BranchViewSet(viewsets.ModelViewSet):
    permission_classes = [HasPlatformPermission("platform.branches.manage")]
    serializer_class = BranchSerializer

    def get_queryset(self):
        qs = Branch.objects.select_related("organization", "restaurant").all()
        q = self.request.query_params.get("search", "").strip()
        org_id = self.request.query_params.get("organization", "").strip()
        status_filter = self.request.query_params.get("status", "").strip()
        if q:
            qs = qs.filter(Q(name__icontains=q) | Q(code__icontains=q) | Q(city__icontains=q))
        if org_id:
            qs = qs.filter(organization_id=org_id)
        if status_filter:
            qs = qs.filter(status=status_filter)
        return qs

    @action(detail=True, methods=["post"])
    def activate(self, request, pk=None):
        branch = self.get_object()
        branch.status = Branch.Status.ACTIVE
        branch.save(update_fields=["status", "updated_at"])
        record_audit_event(
            actor=request.user,
            action="branch_activated",
            resource_type="branch",
            resource_id=str(branch.id),
            organization=branch.organization,
            ip_address=_ip(request),
        )
        return Response(self.get_serializer(branch).data)

    @action(detail=True, methods=["post"])
    def suspend(self, request, pk=None):
        branch = self.get_object()
        branch.status = Branch.Status.SUSPENDED
        branch.save(update_fields=["status", "updated_at"])
        record_audit_event(
            actor=request.user,
            action="branch_suspended",
            resource_type="branch",
            resource_id=str(branch.id),
            organization=branch.organization,
            severity=AuditLog.Severity.WARNING,
            ip_address=_ip(request),
        )
        return Response(self.get_serializer(branch).data)


class PlatformUserViewSet(viewsets.ModelViewSet):
    permission_classes = [HasPlatformPermission("platform.users.manage")]
    serializer_class = PlatformUserSerializer

    def get_queryset(self):
        qs = User.objects.select_related("organization").all()
        q = self.request.query_params.get("search", "").strip()
        role = self.request.query_params.get("access_level", "").strip()
        is_active = self.request.query_params.get("is_active", "").strip()
        if q:
            qs = qs.filter(Q(email__icontains=q) | Q(full_name__icontains=q))
        if role:
            qs = qs.filter(access_level=role)
        if is_active in ("true", "false"):
            qs = qs.filter(is_active=(is_active == "true"))
        return qs

    def retrieve(self, request, *args, **kwargs):
        user = self.get_object()
        data = self.get_serializer(user).data
        data["sessions"] = UserSessionSerializer(user.sessions.all()[:15], many=True).data
        data["login_history"] = LoginAttemptSerializer(
            user.login_attempts.all()[:20], many=True
        ).data
        data["security_events"] = SecurityEventAdminSerializer(
            user.security_events.all()[:20], many=True
        ).data
        data["resolved_access"] = resolve_user_access(user)
        return Response(data)

    @action(detail=True, methods=["post"])
    def activate(self, request, pk=None):
        user = self.get_object()
        user.is_active = True
        user.status = User.AccountStatus.ACTIVE
        user.locked_until = None
        user.failed_login_attempts = 0
        user.suspension_reason = ""
        user.save(
            update_fields=[
                "is_active",
                "status",
                "locked_until",
                "failed_login_attempts",
                "suspension_reason",
            ]
        )
        record_audit_event(
            actor=request.user,
            action="user_activated",
            resource_type="user",
            resource_id=str(user.id),
            organization=user.organization,
            ip_address=_ip(request),
        )
        return Response(self.get_serializer(user).data)

    @action(detail=True, methods=["post"])
    def suspend(self, request, pk=None):
        user = self.get_object()
        if user.id == request.user.id:
            return Response(
                {"detail": "You cannot suspend your own active administrator account."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        reason = str(request.data.get("reason", "Suspended by Platform Administrator")).strip()
        suspend_user_account(user=user, reason=reason, actor=request.user, ip_address=_ip(request))
        return Response(self.get_serializer(user).data)

    @action(detail=True, methods=["post"])
    def deactivate(self, request, pk=None):
        return self.suspend(request, pk=pk)

    @action(detail=True, methods=["post"], url_path="revoke-sessions")
    def revoke_sessions(self, request, pk=None):
        user = self.get_object()
        count = UserSession.objects.filter(user=user, is_active=True).update(
            is_active=False, revoked_at=timezone.now(), revoked_by=request.user
        )
        record_audit_event(
            actor=request.user,
            action="user_sessions_revoked",
            resource_type="user",
            resource_id=str(user.id),
            organization=user.organization,
            severity=AuditLog.Severity.WARNING,
            ip_address=_ip(request),
            metadata={"revoked_count": count},
        )
        return Response({"revoked_count": count})


class PlatformAdministratorViewSet(viewsets.ModelViewSet):
    permission_classes = [HasPlatformPermission("platform.administrators.manage")]
    serializer_class = PlatformAdminAssignmentSerializer
    queryset = PlatformAdminAssignment.objects.select_related("user", "role").all()

    @action(detail=True, methods=["post"])
    def suspend(self, request, pk=None):
        assignment = self.get_object()
        if assignment.user_id == request.user.id:
            return Response(
                {"detail": "You cannot suspend your own administrator assignment."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        active_super_admins = User.objects.filter(
            access_level=User.AccessLevel.PLATFORM_SUPER_ADMIN,
            is_active=True,
            status=User.AccountStatus.ACTIVE,
        ).count()
        if (
            assignment.user.access_level == User.AccessLevel.PLATFORM_SUPER_ADMIN
            and active_super_admins <= 1
        ):
            return Response(
                {"detail": "Cannot suspend the last active Platform Super Admin."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        assignment.is_active = False
        assignment.save(update_fields=["is_active"])
        suspend_user_account(
            user=assignment.user,
            reason="Platform administrator access suspended",
            actor=request.user,
            ip_address=_ip(request),
        )
        return Response(self.get_serializer(assignment).data)


class PlatformPermissionListView(APIView):
    permission_classes = [HasPlatformPermission("platform.roles.manage")]

    def get(self, request):
        perms = Permission.objects.filter(scope=Permission.Scope.PLATFORM)
        return Response(PlatformPermissionSerializer(perms, many=True).data)


class PlatformRoleViewSet(viewsets.ModelViewSet):
    permission_classes = [HasPlatformPermission("platform.roles.manage")]
    serializer_class = PlatformRoleSerializer
    queryset = RbacRole.objects.filter(scope=RbacRole.Scope.PLATFORM)

    def perform_create(self, serializer):
        name = serializer.validated_data["name"]
        slug = slugify(name)
        codes = serializer.validated_data.pop("permission_codes", [])
        with transaction.atomic():
            role = serializer.save(scope=RbacRole.Scope.PLATFORM, slug=slug, is_system=False)
            for code in codes:
                perm = Permission.objects.filter(code=code, scope=Permission.Scope.PLATFORM).first()
                if perm:
                    RolePermission.objects.get_or_create(role=role, permission=perm)
            record_audit_event(
                actor=self.request.user,
                action="platform_role_created",
                resource_type="role",
                resource_id=str(role.id),
                ip_address=_ip(self.request),
            )

    def perform_update(self, serializer):
        role = self.get_object()
        if role.slug == "platform-super-admin":
            raise ValueError("The core Platform Super Admin role cannot be modified.")
        codes = serializer.validated_data.pop("permission_codes", None)
        with transaction.atomic():
            role = serializer.save()
            if codes is not None:
                RolePermission.objects.filter(role=role).delete()
                for code in codes:
                    perm = Permission.objects.filter(
                        code=code, scope=Permission.Scope.PLATFORM
                    ).first()
                    if perm:
                        RolePermission.objects.get_or_create(role=role, permission=perm)
            record_audit_event(
                actor=self.request.user,
                action="platform_role_updated",
                resource_type="role",
                resource_id=str(role.id),
                ip_address=_ip(self.request),
            )

    def destroy(self, request, *args, **kwargs):
        role = self.get_object()
        if role.is_system:
            return Response(
                {"detail": "System roles cannot be deleted."}, status=status.HTTP_400_BAD_REQUEST
            )
        return super().destroy(request, *args, **kwargs)


class SubscriptionPlanViewSet(viewsets.ModelViewSet):
    permission_classes = [HasPlatformPermission("platform.subscriptions.manage")]
    serializer_class = SubscriptionPlanSerializer
    queryset = SubscriptionPlan.objects.all()


class OrganizationSubscriptionViewSet(viewsets.ModelViewSet):
    permission_classes = [HasPlatformPermission("platform.subscriptions.manage")]
    serializer_class = OrganizationSubscriptionSerializer

    def get_queryset(self):
        qs = OrganizationSubscription.objects.select_related("organization", "plan").all()
        sub_status = self.request.query_params.get("status", "").strip()
        if sub_status:
            qs = qs.filter(status=sub_status)
        return qs

    @action(detail=True, methods=["post"])
    def renew(self, request, pk=None):
        sub = self.get_object()
        days = 365 if sub.billing_cycle == OrganizationSubscription.BillingCycle.ANNUAL else 30
        now = timezone.now()
        sub.status = OrganizationSubscription.Status.ACTIVE
        sub.current_period_start = now
        sub.current_period_end = now + timedelta(days=days)
        sub.save(
            update_fields=["status", "current_period_start", "current_period_end", "updated_at"]
        )
        record_audit_event(
            actor=request.user,
            action="subscription_renewed",
            resource_type="subscription",
            resource_id=str(sub.id),
            organization=sub.organization,
            ip_address=_ip(request),
        )
        return Response(self.get_serializer(sub).data)

    @action(detail=True, methods=["post"], url_path="extend-trial")
    def extend_trial(self, request, pk=None):
        sub = self.get_object()
        extra_days = int(request.data.get("days", 7))
        base = sub.trial_ends_at or timezone.now()
        sub.trial_ends_at = base + timedelta(days=extra_days)
        sub.status = OrganizationSubscription.Status.TRIAL
        sub.save(update_fields=["trial_ends_at", "status", "updated_at"])
        record_audit_event(
            actor=request.user,
            action="subscription_trial_extended",
            resource_type="subscription",
            resource_id=str(sub.id),
            organization=sub.organization,
            ip_address=_ip(request),
            metadata={"extra_days": extra_days},
        )
        return Response(self.get_serializer(sub).data)

    @action(detail=True, methods=["post"])
    def suspend(self, request, pk=None):
        sub = self.get_object()
        sub.status = OrganizationSubscription.Status.CANCELLED
        sub.auto_renew = False
        sub.save(update_fields=["status", "auto_renew", "updated_at"])
        record_audit_event(
            actor=request.user,
            action="subscription_cancelled",
            resource_type="subscription",
            resource_id=str(sub.id),
            organization=sub.organization,
            severity=AuditLog.Severity.WARNING,
            ip_address=_ip(request),
        )
        return Response(self.get_serializer(sub).data)


class BillingRecordViewSet(viewsets.ReadOnlyModelViewSet):
    permission_classes = [HasPlatformPermission("platform.subscriptions.manage")]
    serializer_class = BillingRecordSerializer
    queryset = BillingRecord.objects.select_related("organization").all()


class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    permission_classes = [HasPlatformPermission("platform.audit.view")]
    serializer_class = AuditLogSerializer

    def get_queryset(self):
        qs = AuditLog.objects.select_related("organization").all()
        severity = self.request.query_params.get("severity", "").strip()
        q = self.request.query_params.get("search", "").strip()
        if severity:
            qs = qs.filter(severity=severity)
        if q:
            qs = qs.filter(
                Q(actor_email__icontains=q)
                | Q(action__icontains=q)
                | Q(resource_type__icontains=q)
            )
        return qs

    @action(
        detail=False,
        methods=["get"],
        permission_classes=[HasPlatformPermission("platform.audit.export")],
    )
    def export(self, request):
        response = HttpResponse(content_type="text/csv")
        response["Content-Disposition"] = 'attachment; filename="restora-audit-logs.csv"'
        writer = csv.writer(response)
        writer.writerow(["Timestamp", "Actor", "Action", "Resource", "Severity", "IP"])
        for log in self.get_queryset()[:1000]:
            writer.writerow(
                [
                    log.created_at.isoformat(),
                    log.actor_email,
                    log.action,
                    f"{log.resource_type}:{log.resource_id}",
                    log.severity,
                    log.ip_address or "",
                ]
            )
        return response


class SecurityCenterView(APIView):
    permission_classes = [HasPlatformPermission("platform.security.view")]

    def get(self, request):
        login_attempts = LoginAttemptSerializer(LoginAttempt.objects.all()[:50], many=True).data
        failed_attempts = LoginAttemptSerializer(
            LoginAttempt.objects.filter(success=False)[:30], many=True
        ).data
        active_sessions = UserSessionSerializer(
            UserSession.objects.select_related("user").filter(is_active=True)[:50], many=True
        ).data
        security_events = SecurityEventAdminSerializer(
            SecurityEvent.objects.select_related("user").all()[:40], many=True
        ).data
        admin_audit = AuditLogSerializer(
            AuditLog.objects.filter(
                severity__in=[AuditLog.Severity.WARNING, AuditLog.Severity.CRITICAL]
            )[:30],
            many=True,
        ).data
        locked_users_count = User.objects.filter(locked_until__gt=timezone.now()).count()
        return Response(
            {
                "summary": {
                    "active_sessions": UserSession.objects.filter(is_active=True).count(),
                    "failed_logins_24h": LoginAttempt.objects.filter(
                        success=False, created_at__gte=timezone.now() - timedelta(hours=24)
                    ).count(),
                    "locked_accounts": locked_users_count,
                    "unreviewed_alerts": SecurityEvent.objects.filter(is_reviewed=False).count(),
                },
                "login_attempts": login_attempts,
                "failed_attempts": failed_attempts,
                "active_sessions": active_sessions,
                "security_events": security_events,
                "security_audit_logs": admin_audit,
            }
        )


class SecurityEventReviewView(APIView):
    permission_classes = [HasPlatformPermission("platform.security.manage")]

    def post(self, request, event_id):
        event = SecurityEvent.objects.filter(id=event_id).first()
        if not event:
            return Response({"detail": "Security event not found."}, status=status.HTTP_404_NOT_FOUND)
        event.is_reviewed = True
        event.reviewed_by = request.user
        event.investigation_notes = str(request.data.get("notes", "")).strip()
        event.save(update_fields=["is_reviewed", "reviewed_by", "investigation_notes"])
        record_audit_event(
            actor=request.user,
            action="security_alert_reviewed",
            resource_type="security_event",
            resource_id=str(event.id),
            ip_address=_ip(request),
        )
        return Response(SecurityEventAdminSerializer(event).data)


class RevokeSessionView(APIView):
    permission_classes = [HasPlatformPermission("platform.security.manage")]

    def post(self, request, session_id):
        updated = UserSession.objects.filter(id=session_id, is_active=True).update(
            is_active=False, revoked_at=timezone.now(), revoked_by=request.user
        )
        if not updated:
            return Response({"detail": "Active session not found."}, status=status.HTTP_404_NOT_FOUND)
        record_audit_event(
            actor=request.user,
            action="session_revoked",
            resource_type="session",
            resource_id=str(session_id),
            severity=AuditLog.Severity.WARNING,
            ip_address=_ip(request),
        )
        return Response({"detail": "Session revoked."})


class LoginActivityListView(APIView):
    permission_classes = [HasPlatformPermission("platform.security.view")]

    def get(self, request):
        qs = LoginAttempt.objects.all()
        outcome = request.query_params.get("success", "").strip()
        q = request.query_params.get("search", "").strip()
        if outcome in ("true", "false"):
            qs = qs.filter(success=(outcome == "true"))
        if q:
            qs = qs.filter(Q(email__icontains=q) | Q(ip_address__icontains=q))
        return Response(LoginAttemptSerializer(qs[:100], many=True).data)


class LiveOperationsView(APIView):
    permission_classes = [HasPlatformPermission("platform.monitoring.view")]

    def get(self, request):
        health = get_system_health_snapshot()
        outbox_stats = {
            "pending": OutboxEvent.objects.filter(status=OutboxEvent.Status.PENDING).count(),
            "published": OutboxEvent.objects.filter(status=OutboxEvent.Status.PUBLISHED).count(),
            "failed": OutboxEvent.objects.filter(status=OutboxEvent.Status.FAILED).count(),
        }
        jobs = OutboxJobSerializer(OutboxEvent.objects.all().order_by("-created_at")[:50], many=True).data
        recent_failures = OutboxJobSerializer(
            OutboxEvent.objects.filter(status=OutboxEvent.Status.FAILED).order_by("-created_at")[:20],
            many=True,
        ).data
        return Response(
            {
                "services": health,
                "outbox": outbox_stats,
                "jobs": jobs,
                "recent_failures": recent_failures,
                "checked_at": timezone.now().isoformat(),
            }
        )


class RetryOutboxJobView(APIView):
    permission_classes = [HasPlatformPermission("platform.monitoring.view")]

    def post(self, request, job_id):
        job = OutboxEvent.objects.filter(id=job_id).first()
        if not job:
            return Response({"detail": "Background job not found."}, status=status.HTTP_404_NOT_FOUND)
        if job.status == OutboxEvent.Status.PUBLISHED:
            return Response(
                {"detail": "Job already published (idempotent guard)."},
                status=status.HTTP_200_OK,
            )
        job.status = OutboxEvent.Status.PENDING
        job.save(update_fields=["status"])
        record_audit_event(
            actor=request.user,
            action="outbox_job_retried",
            resource_type="outbox_event",
            resource_id=str(job.id),
            ip_address=_ip(request),
        )
        return Response(OutboxJobSerializer(job).data)


class PlatformAnalyticsView(APIView):
    permission_classes = [HasPlatformPermission("platform.analytics.view")]

    def get(self, request):
        projection = None
        mongo_source = "postgresql_live"
        db = get_mongo_database()
        if db is not None:
            try:
                doc = db["platform_overview_projection"].find_one({"_id": "current"}, {"_id": 0})
                if doc:
                    projection = doc
                    mongo_source = "mongodb_projection"
            except Exception:
                pass

        metrics = projection or compute_platform_metrics()
        metrics["source"] = mongo_source
        collected_cash = (
            BillingRecord.objects.filter(status=BillingRecord.Status.PAID).aggregate(
                total=Sum("amount")
            )["total"]
            or 0
        )
        return Response(
            {
                "metrics": metrics,
                "collected_cash": float(collected_cash),
                "arr": round(float(metrics["monthly_recurring_revenue"]) * 12, 2),
                "outbox_published": OutboxEvent.objects.filter(
                    status=OutboxEvent.Status.PUBLISHED
                ).count(),
                "outbox_pending": OutboxEvent.objects.filter(
                    status=OutboxEvent.Status.PENDING
                ).count(),
                "plans_summary": list(
                    OrganizationSubscription.objects.values("plan__name", "status").annotate(
                        count=Count("id")
                    )
                ),
            }
        )


class FeatureFlagViewSet(viewsets.ModelViewSet):
    permission_classes = [HasPlatformPermission("platform.feature_flags.manage")]
    serializer_class = FeatureFlagSerializer
    queryset = FeatureFlag.objects.all()

    def perform_create(self, serializer):
        flag = serializer.save(updated_by=self.request.user)
        record_audit_event(
            actor=self.request.user,
            action="feature_flag_created",
            resource_type="feature_flag",
            resource_id=flag.key,
            ip_address=_ip(self.request),
        )

    @action(detail=True, methods=["post"])
    def toggle(self, request, pk=None):
        flag = self.get_object()
        flag.enabled = not flag.enabled
        flag.updated_by = request.user
        flag.save(update_fields=["enabled", "updated_by", "updated_at"])
        record_audit_event(
            actor=request.user,
            action="feature_flag_toggled",
            resource_type="feature_flag",
            resource_id=flag.key,
            ip_address=_ip(request),
            metadata={"enabled": flag.enabled},
        )
        return Response(self.get_serializer(flag).data)


class PlatformAnnouncementViewSet(viewsets.ModelViewSet):
    permission_classes = [HasPlatformPermission("platform.announcements.manage")]
    serializer_class = PlatformAnnouncementSerializer
    queryset = PlatformAnnouncement.objects.all()

    def perform_create(self, serializer):
        ann = serializer.save(created_by=self.request.user)
        record_audit_event(
            actor=self.request.user,
            action="announcement_created",
            resource_type="announcement",
            resource_id=str(ann.id),
            ip_address=_ip(self.request),
        )

    @action(detail=True, methods=["post"])
    def publish(self, request, pk=None):
        ann = self.get_object()
        ann.status = PlatformAnnouncement.Status.PUBLISHED
        ann.save(update_fields=["status", "updated_at"])
        record_audit_event(
            actor=request.user,
            action="announcement_published",
            resource_type="announcement",
            resource_id=str(ann.id),
            ip_address=_ip(request),
        )
        return Response(self.get_serializer(ann).data)

    @action(detail=True, methods=["post"])
    def unpublish(self, request, pk=None):
        ann = self.get_object()
        ann.status = PlatformAnnouncement.Status.DRAFT
        ann.save(update_fields=["status", "updated_at"])
        return Response(self.get_serializer(ann).data)


class SupportTicketViewSet(viewsets.ModelViewSet):
    permission_classes = [HasPlatformPermission("platform.dashboard.view")]
    serializer_class = SupportTicketSerializer
    queryset = SupportTicket.objects.select_related("organization").all()


class PlatformNotificationViewSet(viewsets.ModelViewSet):
    permission_classes = [HasPlatformPermission("platform.notifications.manage")]
    serializer_class = PlatformNotificationSerializer
    queryset = PlatformNotification.objects.all()

    @action(detail=True, methods=["post"], url_path="mark-read")
    def mark_read(self, request, pk=None):
        notif = self.get_object()
        notif.is_read = True
        notif.save(update_fields=["is_read"])
        return Response(self.get_serializer(notif).data)


class SystemSettingViewSet(viewsets.ModelViewSet):
    permission_classes = [HasPlatformPermission("platform.configuration.manage")]
    serializer_class = SystemSettingSerializer
    queryset = SystemSetting.objects.all()
    lookup_field = "key"

    def perform_update(self, serializer):
        setting = serializer.save()
        record_audit_event(
            actor=self.request.user,
            action="system_setting_updated",
            resource_type="system_setting",
            resource_id=setting.key,
            ip_address=_ip(self.request),
        )


class MaintenanceModeView(APIView):
    permission_classes = [HasPlatformPermission("platform.maintenance.manage")]

    def get(self, request):
        setting = SystemSetting.objects.filter(key="maintenance_mode").first()
        val = setting.value if setting else {"enabled": False, "message": ""}
        return Response(val)

    def post(self, request):
        enabled = bool(request.data.get("enabled", False))
        message = str(
            request.data.get(
                "message",
                "Restora is undergoing scheduled maintenance. Please check back shortly.",
            )
        ).strip()
        setting, _ = SystemSetting.objects.update_or_create(
            key="maintenance_mode",
            defaults={
                "value": {"enabled": enabled, "message": message},
                "description": "Global platform maintenance mode",
            },
        )
        record_audit_event(
            actor=request.user,
            action="maintenance_mode_updated",
            resource_type="system_setting",
            resource_id="maintenance_mode",
            severity=AuditLog.Severity.CRITICAL if enabled else AuditLog.Severity.INFO,
            ip_address=_ip(request),
            metadata={"enabled": enabled},
        )
        return Response(setting.value)
