from django.urls import path
from .views import (
    AcceptOrganizationInvitationView,
    MyOrganizationsListView,
    OrganizationActivityView,
    OrganizationBranchDetailView,
    OrganizationBranchesView,
    OrganizationContextSwitchView,
    OrganizationDashboardView,
    OrganizationDetailView,
    OrganizationInvitationsView,
    OrganizationMemberActionView,
    OrganizationMembersView,
    OrganizationOnboardingView,
    OrganizationRestaurantDetailView,
    OrganizationRestaurantsView,
    OrganizationRolesView,
    OrganizationSettingsView,
)

urlpatterns = [
    path("", MyOrganizationsListView.as_view(), name="org-list"),
    path("onboarding/", OrganizationOnboardingView.as_view(), name="org-onboarding"),
    path("<uuid:org_id>/", OrganizationDetailView.as_view(), name="org-detail"),
    path("<uuid:org_id>/dashboard/", OrganizationDashboardView.as_view(), name="org-dashboard"),
    path("<uuid:org_id>/settings/", OrganizationSettingsView.as_view(), name="org-settings"),
    path("<uuid:org_id>/activity/", OrganizationActivityView.as_view(), name="org-activity"),
    path("<uuid:org_id>/restaurants/", OrganizationRestaurantsView.as_view(), name="org-restaurants"),
    path(
        "<uuid:org_id>/restaurants/<uuid:rest_id>/",
        OrganizationRestaurantDetailView.as_view(),
        name="org-restaurant-detail",
    ),
    path("<uuid:org_id>/branches/", OrganizationBranchesView.as_view(), name="org-branches"),
    path(
        "<uuid:org_id>/branches/<uuid:branch_id>/",
        OrganizationBranchDetailView.as_view(),
        name="org-branch-detail",
    ),
    path("<uuid:org_id>/members/", OrganizationMembersView.as_view(), name="org-members"),
    path(
        "<uuid:org_id>/members/<uuid:member_id>/<str:action_name>/",
        OrganizationMemberActionView.as_view(),
        name="org-member-action",
    ),
    path("<uuid:org_id>/invitations/", OrganizationInvitationsView.as_view(), name="org-invitations"),
    path(
        "<uuid:org_id>/invitations/accept/",
        AcceptOrganizationInvitationView.as_view(),
        name="org-invitation-accept",
    ),
    path("<uuid:org_id>/roles/", OrganizationRolesView.as_view(), name="org-roles"),
    path("<uuid:org_id>/context/", OrganizationContextSwitchView.as_view(), name="org-context"),
    path(
        "<uuid:org_id>/branches/<uuid:branch_id>/context/",
        OrganizationContextSwitchView.as_view(),
        name="org-branch-context",
    ),
]
