from rest_framework import serializers
from .models import (
    NotificationAnnouncement,
    NotificationAttempt,
    NotificationDelivery,
    NotificationPreference,
    NotificationProviderConfiguration,
    NotificationTemplate,
)


class NotificationProviderConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = NotificationProviderConfiguration
        fields = ["id", "organization", "channel", "provider_name", "sender_id", "dlt_template_id", "is_active", "updated_at"]


class NotificationPreferenceSerializer(serializers.ModelSerializer):
    class Meta:
        model = NotificationPreference
        fields = "__all__"
        read_only_fields = ["id", "organization", "user", "updated_at"]


class NotificationTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = NotificationTemplate
        fields = "__all__"
        read_only_fields = ["id", "organization", "version", "updated_at"]


class NotificationAttemptSerializer(serializers.ModelSerializer):
    class Meta:
        model = NotificationAttempt
        fields = "__all__"


class NotificationDeliverySerializer(serializers.ModelSerializer):
    event_type = serializers.CharField(source="event.event_type", read_only=True)
    category = serializers.CharField(source="event.category", read_only=True)
    attempts = NotificationAttemptSerializer(many=True, read_only=True)

    class Meta:
        model = NotificationDelivery
        fields = "__all__"


class NotificationAnnouncementSerializer(serializers.ModelSerializer):
    class Meta:
        model = NotificationAnnouncement
        fields = "__all__"
        read_only_fields = ["id", "organization", "created_by", "published_at", "created_at"]
