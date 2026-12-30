from django.urls import path
from .views import (
    ChangePasswordView,
    CurrentUserView,
    LoginView,
    LogoutView,
    MfaChallengeView,
    MfaDisableView,
    MfaRecoveryView,
    MfaSetupView,
    MfaVerifySetupView,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    ResendVerificationView,
    RevokeAllOtherSessionsView,
    SessionTrackedTokenRefreshView,
    UserLoginHistoryView,
    UserSecurityEventsView,
    UserSessionDetailDeleteView,
    UserSessionsListView,
    VerifyEmailView,
)

urlpatterns = [
    path("login/", LoginView.as_view(), name="auth-login"),
    path("refresh/", SessionTrackedTokenRefreshView.as_view(), name="auth-refresh"),
    path("logout/", LogoutView.as_view(), name="auth-logout"),
    path("me/", CurrentUserView.as_view(), name="auth-me"),
    # Password management (new & backward-compatible paths)
    path("forgot-password/", PasswordResetRequestView.as_view(), name="auth-forgot-password"),
    path("reset-password/", PasswordResetConfirmView.as_view(), name="auth-reset-password"),
    path("change-password/", ChangePasswordView.as_view(), name="auth-change-password"),
    path("password-reset/request/", PasswordResetRequestView.as_view(), name="auth-password-reset-request"),
    path("password-reset/confirm/", PasswordResetConfirmView.as_view(), name="auth-password-reset-confirm"),
    # Email verification
    path("verify-email/", VerifyEmailView.as_view(), name="auth-verify-email"),
    path("resend-verification/", ResendVerificationView.as_view(), name="auth-resend-verification"),
    # MFA
    path("mfa/setup/", MfaSetupView.as_view(), name="auth-mfa-setup"),
    path("mfa/verify-setup/", MfaVerifySetupView.as_view(), name="auth-mfa-verify-setup"),
    path("mfa/challenge/", MfaChallengeView.as_view(), name="auth-mfa-challenge"),
    path("mfa/disable/", MfaDisableView.as_view(), name="auth-mfa-disable"),
    path("mfa/recovery/", MfaRecoveryView.as_view(), name="auth-mfa-recovery"),
    # Sessions & Security
    path("sessions/", UserSessionsListView.as_view(), name="auth-sessions"),
    path("sessions/revoke-all/", RevokeAllOtherSessionsView.as_view(), name="auth-sessions-revoke-all"),
    path("sessions/<uuid:session_id>/", UserSessionDetailDeleteView.as_view(), name="auth-session-delete"),
    path("login-history/", UserLoginHistoryView.as_view(), name="auth-login-history"),
    path("security-events/", UserSecurityEventsView.as_view(), name="auth-security-events"),
]
