from django.urls import path
from .views import (
    EmailAdminFailedListView,
    EmailAdminRetryView,
    EmailAdminStatusView,
    EmailAdminTestSendView,
    NotificationAnalyticsView,
    NotificationAnnouncementActionView,
    NotificationAnnouncementListCreateView,
    NotificationDeliveryListView,
    NotificationPreferenceListCreateView,
    NotificationProviderListCreateView,
    NotificationTemplateListCreateView,
    NotificationTemplateTestSendView,
)

urlpatterns = [
    path("preferences/", NotificationPreferenceListCreateView.as_view(), name="notif-preferences"),
    path("templates/", NotificationTemplateListCreateView.as_view(), name="notif-templates"),
    path("templates/<uuid:template_id>/test-send/", NotificationTemplateTestSendView.as_view(), name="notif-template-test"),
    path("history/", NotificationDeliveryListView.as_view(), name="notif-history"),
    path("announcements/", NotificationAnnouncementListCreateView.as_view(), name="notif-announcements"),
    path("announcements/<uuid:ann_id>/publish/", NotificationAnnouncementActionView.as_view(), name="notif-announcement-publish"),
    path("providers/", NotificationProviderListCreateView.as_view(), name="notif-providers"),
    path("analytics/", NotificationAnalyticsView.as_view(), name="notif-analytics"),
    path("email/status/", EmailAdminStatusView.as_view(), name="email-admin-status"),
    path("email/test/", EmailAdminTestSendView.as_view(), name="email-admin-test"),
    path("email/failed/", EmailAdminFailedListView.as_view(), name="email-admin-failed"),
    path("email/<uuid:delivery_id>/retry/", EmailAdminRetryView.as_view(), name="email-admin-retry"),
]
