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


class EmailAdminStatusView(APIView):
    """Sanitized SMTP configuration status and email delivery statistics (never exposes secrets)."""

    permission_classes = [IsAuthenticated, HasPlatformPermission("platform.notifications.manage")]

    def get(self, request):
        from django.conf import settings as dj_settings

        email_qs = NotificationDelivery.objects.filter(channel="email")
        return Response(
            {
                "smtp": {
                    "backend": dj_settings.EMAIL_BACKEND,
                    "host": dj_settings.EMAIL_HOST,
                    "port": dj_settings.EMAIL_PORT,
                    "use_tls": dj_settings.EMAIL_USE_TLS,
                    "use_ssl": getattr(dj_settings, "EMAIL_USE_SSL", False),
                    "timeout": getattr(dj_settings, "EMAIL_TIMEOUT", 20),
                    "default_from_email": dj_settings.DEFAULT_FROM_EMAIL,
                    "username_configured": bool(dj_settings.EMAIL_HOST_USER),
                    "password_configured": bool(dj_settings.EMAIL_HOST_PASSWORD),
                },
                "stats": {
                    "total": email_qs.count(),
                    "sent_to_provider": email_qs.filter(status=NotificationDelivery.Status.SENT).count(),
                    "retry_scheduled": email_qs.filter(
                        status=NotificationDelivery.Status.RETRY_SCHEDULED
                    ).count(),
                    "permanently_failed": email_qs.filter(
                        status=NotificationDelivery.Status.PERMANENTLY_FAILED
                    ).count(),
                },
            }
        )


class EmailAdminTestSendView(APIView):
    permission_classes = [IsAuthenticated, HasPlatformPermission("platform.notifications.manage")]

    def post(self, request):
        recipient = str(request.data.get("recipient_email") or request.user.email).strip()
        if not recipient or "@" not in recipient:
            raise ValidationError("A valid recipient_email is required.")
        ev, _ = dispatch_notification(
            event_type="system_test_email",
            category="system",
            idempotency_key=f"admin-email-test:{request.user.id}:{uuid.uuid4().hex[:10]}",
            subject="Restora Gmail SMTP Verification",
            body="This is a verification email from the Restora Platform Admin Email Center.",
            recipient_user=request.user,
            recipient_email=recipient,
            channels=["email"],
            context={"heading": "SMTP Configuration Verified"},
            deliver_sync=True,
        )
        delivery = ev.deliveries.filter(channel="email").first()
        return Response(
            {
                "event_id": str(ev.id),
                "delivery_id": str(delivery.id) if delivery else None,
                "status": delivery.status if delivery else "skipped",
                "detail": "Message accepted by SMTP provider."
                if delivery and delivery.status == NotificationDelivery.Status.SENT
                else (delivery.error_message if delivery else "Email skipped"),
            },
            status=status.HTTP_200_OK
            if delivery and delivery.status == NotificationDelivery.Status.SENT
            else status.HTTP_502_BAD_GATEWAY,
        )


class EmailAdminFailedListView(APIView):
    permission_classes = [IsAuthenticated, HasPlatformPermission("platform.notifications.manage")]

    def get(self, request):
        qs = (
            NotificationDelivery.objects.filter(
                channel="email",
                status__in=[
                    NotificationDelivery.Status.RETRY_SCHEDULED,
                    NotificationDelivery.Status.PERMANENTLY_FAILED,
                    NotificationDelivery.Status.FAILED,
                ],
            )
            .select_related("event")
            .prefetch_related("attempts")[:100]
        )
        return Response(NotificationDeliverySerializer(qs, many=True).data)


class EmailAdminRetryView(APIView):
    permission_classes = [IsAuthenticated, HasPlatformPermission("platform.notifications.manage")]

    def post(self, request, delivery_id):
        from .services import process_delivery

        delivery = NotificationDelivery.objects.filter(id=delivery_id, channel="email").first()
        if not delivery:
            raise ValidationError("Email delivery not found.")
        if delivery.status == NotificationDelivery.Status.PERMANENTLY_FAILED:
            delivery.status = NotificationDelivery.Status.RETRY_SCHEDULED
            delivery.retry_count = max(0, delivery.max_retries - 1)
            delivery.save(update_fields=["status", "retry_count"])
        updated = process_delivery(delivery)
        return Response(NotificationDeliverySerializer(updated).data)
