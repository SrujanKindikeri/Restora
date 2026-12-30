import uuid
from django.db.models import Count, Sum
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.access_control.permissions import HasPlatformPermission
from apps.access_control.services import user_has_org_permission
from apps.workspace.views import _resolve_workspace_scope
from .models import (
    NotificationAnnouncement,
    NotificationDelivery,
    NotificationPreference,
    NotificationProviderConfiguration,
    NotificationTemplate,
)
from .serializers import (
    NotificationAnnouncementSerializer,
    NotificationDeliverySerializer,
    NotificationPreferenceSerializer,
    NotificationProviderConfigSerializer,
    NotificationTemplateSerializer,
)
from .services import dispatch_notification, publish_announcement


class NotificationPreferenceListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        qs = NotificationPreference.objects.filter(organization=org, user=request.user)
        return Response(NotificationPreferenceSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        category = request.data.get("category", "orders")
        in_app = bool(request.data.get("in_app_enabled", True))
        email = bool(request.data.get("email_enabled", True))
        sms = bool(request.data.get("sms_enabled", False))
        if category == "security" and (not in_app or not email):
            raise ValidationError("Security-critical notifications cannot be disabled.")

        pref, _ = NotificationPreference.objects.update_or_create(
            organization=org,
            user=request.user,
            category=category,
            defaults={
                "in_app_enabled": in_app,
                "email_enabled": email,
                "sms_enabled": sms,
                "quiet_hours_start": request.data.get("quiet_hours_start") or None,
                "quiet_hours_end": request.data.get("quiet_hours_end") or None,
            },
        )
        return Response(NotificationPreferenceSerializer(pref).data)


class NotificationTemplateListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        qs = NotificationTemplate.objects.filter(organization=org)
        return Response(NotificationTemplateSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        if not user_has_org_permission(request.user, str(org.id), "organization.settings.manage"):
            raise PermissionDenied("Missing permission to manage notification templates.")
        ser = NotificationTemplateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        tmpl = ser.save(organization=org)
        return Response(NotificationTemplateSerializer(tmpl).data, status=status.HTTP_201_CREATED)


class NotificationTemplateTestSendView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, template_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        tmpl = NotificationTemplate.objects.filter(id=template_id, organization=org).first()
        if not tmpl:
            raise PermissionDenied("Template not found.")
        ev, _ = dispatch_notification(
            event_type=tmpl.event_type,
            category="system",
            idempotency_key=f"test-send:{tmpl.id}:{uuid.uuid4().hex[:8]}",
            subject=tmpl.subject_template,
            body=tmpl.body_template,
            organization=org,
            recipient_user=request.user,
            recipient_email=request.data.get("recipient_email") or request.user.email,
            channels=[tmpl.channel],
            context=request.data.get("context", {}),
        )
        return Response({"event_id": str(ev.id), "status": "dispatched"})


class NotificationDeliveryListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        qs = NotificationDelivery.objects.filter(organization=org).select_related("event").prefetch_related("attempts")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(NotificationDeliverySerializer(qs[:150], many=True).data)


class NotificationAnnouncementListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if request.user.is_platform_super_admin and request.query_params.get("scope") == "platform":
            qs = NotificationAnnouncement.objects.filter(scope=NotificationAnnouncement.Scope.PLATFORM)
            return Response(NotificationAnnouncementSerializer(qs, many=True).data)
        org, _, _, _, _ = _resolve_workspace_scope(request)
        qs = NotificationAnnouncement.objects.filter(organization=org)
        return Response(NotificationAnnouncementSerializer(qs, many=True).data)

    def post(self, request):
        scope = request.data.get("scope", NotificationAnnouncement.Scope.ORGANIZATION)
        if scope == NotificationAnnouncement.Scope.PLATFORM:
            if not request.user.is_platform_super_admin:
                raise PermissionDenied("Only platform administrators can create platform-wide announcements.")
            ser = NotificationAnnouncementSerializer(data=request.data)
            ser.is_valid(raise_exception=True)
            ann = ser.save(scope=scope, created_by=request.user)
            return Response(NotificationAnnouncementSerializer(ann).data, status=status.HTTP_201_CREATED)

        org, _, _, _, _ = _resolve_workspace_scope(request)
        if not user_has_org_permission(request.user, str(org.id), "organization.settings.manage"):
            raise PermissionDenied("Missing permission to create organization announcements.")
        ser = NotificationAnnouncementSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        ann = ser.save(scope=scope, organization=org, created_by=request.user)
        return Response(NotificationAnnouncementSerializer(ann).data, status=status.HTTP_201_CREATED)


class NotificationAnnouncementActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, ann_id):
        ann = NotificationAnnouncement.objects.filter(id=ann_id).first()
        if not ann:
            raise PermissionDenied("Announcement not found.")
        if ann.scope == NotificationAnnouncement.Scope.ORGANIZATION:
            org, _, _, _, _ = _resolve_workspace_scope(request)
            if ann.organization_id != org.id:
                raise PermissionDenied("Announcement does not belong to your organization.")
        published = publish_announcement(announcement=ann, user=request.user)
        return Response(NotificationAnnouncementSerializer(published).data)


class NotificationProviderListCreateView(APIView):
    permission_classes = [IsAuthenticated, HasPlatformPermission("platform.notifications.manage")]

    def get(self, request):
        return Response(
            NotificationProviderConfigSerializer(NotificationProviderConfiguration.objects.all(), many=True).data
        )

    def post(self, request):
        ser = NotificationProviderConfigSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        cfg = ser.save()
        return Response(NotificationProviderConfigSerializer(cfg).data, status=status.HTTP_201_CREATED)


class NotificationAnalyticsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if request.user.is_platform_super_admin and not request.query_params.get("organization"):
            qs = NotificationDelivery.objects.all()
        else:
            org, _, _, _, _ = _resolve_workspace_scope(request)
            qs = NotificationDelivery.objects.filter(organization=org)

        by_status = list(qs.values("status").annotate(count=Count("id")))
        by_channel = list(qs.values("channel").annotate(count=Count("id"), cost=Sum("cost_amount")))
        return Response(
            {
                "total_deliveries": qs.count(),
                "by_status": by_status,
                "by_channel": [
                    {"channel": r["channel"], "count": r["count"], "cost": str(r["cost"] or 0)}
                    for r in by_channel
                ],
            }
        )
