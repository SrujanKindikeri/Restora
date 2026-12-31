import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@/components/ui/Feedback";
import { AuthProvider, RequireAuth, RequirePlatformAdmin } from "@/hooks/useAuth";
import { TenantProvider } from "@/hooks/useTenant";
import { ThemeProvider } from "@/hooks/useTheme";
import { OrganizationLayout } from "@/layouts/OrganizationLayout";
import { PlatformAdminLayout } from "@/layouts/PlatformAdminLayout";
import { WorkspaceShellLayout } from "@/layouts/WorkspaceLayout";
import { OnboardingPage } from "@/pages/onboarding/OnboardingPage";
import {
  OrgActivityPage,
  OrgBranchesPage,
  OrgDashboardPage,
  OrgRestaurantsPage,
  OrgRolesPage,
  OrgSettingsPage,
  OrgTeamPage,
} from "@/pages/organization/OrganizationPages";
import { AcceptInvitationPage } from "@/pages/auth/AcceptInvitationPage";
import { ForgotPasswordPage } from "@/pages/auth/ForgotPasswordPage";
import { LoginPage } from "@/pages/auth/LoginPage";
import { MfaChallengePage } from "@/pages/auth/MfaChallengePage";
import { ResetPasswordPage } from "@/pages/auth/ResetPasswordPage";
import { VerifyEmailPage } from "@/pages/auth/VerifyEmailPage";
import { DesignSystemPage } from "@/pages/design-system/DesignSystemPage";
import { AdministratorsPage } from "@/pages/platform-admin/AdministratorsPage";
import { AnalyticsPage } from "@/pages/platform-admin/AnalyticsPage";
import { AuditLogsPage } from "@/pages/platform-admin/AuditLogsPage";
import {
  AnnouncementsPage,
  MaintenanceModePage,
} from "@/pages/platform-admin/GlobalControlsPages";
import { LiveOperationsPage } from "@/pages/platform-admin/LiveOperationsPage";
import { LoginActivityPage } from "@/pages/platform-admin/LoginActivitySessionsPage";
import {
  FeatureManagementPage,
  NotificationsPage,
  SupportCenterPage,
  SystemSettingsPage,
} from "@/pages/platform-admin/OperationsSupportPages";
import { OrganizationsPage } from "@/pages/platform-admin/OrganizationsPage";
import { OverviewPage } from "@/pages/platform-admin/OverviewPage";
import { BranchesPage, RestaurantsPage } from "@/pages/platform-admin/RestaurantsBranchesPage";
import { RolesPermissionsPage } from "@/pages/platform-admin/RolesPermissionsPage";
import { SecurityCenterPage } from "@/pages/platform-admin/SecurityCenterPage";
import { SubscriptionsPage } from "@/pages/platform-admin/SubscriptionsPage";
import { UsersPage } from "@/pages/platform-admin/UsersPage";
import { AccountSecurityPage } from "@/pages/workspace/AccountSecurityPage";
import { FloorPlanPage } from "@/pages/workspace/FloorPlanPage";
import {
  FinanceAccountsPage,
  FinanceAuditPage,
  FinanceJournalPage,
  FinancePayablesPage,
  FinancePeriodsPage,
  FinanceReceivablesPage,
} from "@/pages/workspace/FinanceLedgerAndArApPages";
import {
  FinanceCashPage,
  FinanceExpensesPage,
  FinanceReconciliationPage,
  FinanceRefundsPage,
} from "@/pages/workspace/FinanceOperationsPages";
import {
  FinanceBranchesPage,
  FinanceDashboardPage,
  FinanceProfitLossPage,
  FinanceSalesPage,
  FinanceTaxPage,
} from "@/pages/workspace/FinanceOverviewAndReportsPages";
import {
  AttendancePage,
  LeavePage,
  MyProfilePage,
  ShiftsPage,
} from "@/pages/workspace/AttendanceShiftsLeavePages";
import { PayrollPage } from "@/pages/workspace/PayrollPages";
import {
  BranchAssignmentsPage,
  DepartmentsAndPositionsPage,
  EmployeeDetailPage,
  EmployeesListPage,
  PerformanceAndActivityPage,
  WorkforceDashboardPage,
} from "@/pages/workspace/WorkforceAndEmployeesPages";
import {
  CustomerAnalyticsPage,
  CustomerDetail360Page,
  CustomerSegmentsPage,
  CustomersListPage,
} from "@/pages/workspace/CustomersPages";
import {
  CustomerComplaintsPage,
  CustomerFeedbackPage,
  LoyaltyPage,
} from "@/pages/workspace/LoyaltyAndFeedbackPages";
import {
  MarketingCampaignsPage,
  MarketingCouponsPage,
  MarketingOffersPage,
} from "@/pages/workspace/MarketingPages";
import { InventoryDashboardPage } from "@/pages/workspace/InventoryDashboardPage";
import {
  InventoryBatchesPage,
  InventorySettingsPage,
  InventoryTransfersPage,
  InventoryValuationPage,
  InventoryWastagePage,
} from "@/pages/workspace/InventoryOperationsPages";
import {
  InventoryPurchaseOrdersPage,
  InventoryReceivingPage,
  InventorySuppliersPage,
} from "@/pages/workspace/InventoryProcurementPages";
import {
  InventoryAdjustmentsPage,
  InventoryIngredientsPage,
  InventoryMovementsPage,
  InventoryStockPage,
} from "@/pages/workspace/InventoryStockPages";
import { KitchenDisplayPage } from "@/pages/workspace/KitchenDisplayPage";
import { KitchenAnalyticsPage, KitchenStationsPage } from "@/pages/workspace/KitchenSubPages";
import { MenuManagementPage } from "@/pages/workspace/MenuManagementPage";
import {
  NotificationsAnnouncementsPage,
  NotificationsHistoryPage,
  NotificationsPreferencesPage,
  NotificationsTemplatesPage,
  PlatformNotificationAnalyticsPage,
  PlatformNotificationProvidersPage,
} from "@/pages/workspace/NotificationsCenterPages";
import { OrdersPage } from "@/pages/workspace/OrdersPage";
import { PosPage } from "@/pages/workspace/PosPage";
import { RecipesAndIngredientsPage } from "@/pages/workspace/RecipesAndIngredientsPage";
import { DiningSessionsPage, ReservationsPage } from "@/pages/workspace/ReservationsAndSessionsPages";
import { TablesPage } from "@/pages/workspace/TablesPage";
import { WorkspaceHomePage, WorkspaceLayout } from "@/pages/workspace/WorkspaceHomePage";
import {
  PlatformBackupsPage,
  PlatformEntitlementsPage,
  PlatformHealthPage,
} from "@/pages/platform-admin/PlatformEnterprisePages";
import {
  WorkspaceImportExportPage,
  WorkspaceIntegrationsAndKeysPage,
  WorkspaceRolesPage,
  WorkspaceScheduledReportsPage,
  WorkspaceSystemConfigPage,
  WorkspaceWorkflowsPage,
} from "@/pages/workspace/EnterpriseWorkspacePages";
import {
  PlatformReconciliationPage,
  PlatformUsageAnalyticsPage,
  WorkspaceAnalyticsPage,
} from "@/pages/workspace/WorkspaceAnalyticsPages";
import { WorkspaceOverviewPage } from "@/pages/workspace/WorkspaceOverviewPage";
import { RestaurantProfilePage } from "@/pages/workspace/RestaurantProfilePage";
import {
  WorkspaceBranchSettingsPage,
  WorkspaceNotificationsPage,
  WorkspaceRestaurantSettingsPage,
  WorkspaceUsersSettingsPage,
} from "@/pages/workspace/WorkspaceSubPages";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
    },
  },
});

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <ToastProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <TenantProvider>
              <BrowserRouter>
                <Routes>
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                  <Route path="/reset-password" element={<ResetPasswordPage />} />
                  <Route path="/verify-email" element={<VerifyEmailPage />} />
                  <Route path="/accept-invitation" element={<AcceptInvitationPage />} />
                  <Route path="/mfa" element={<MfaChallengePage />} />
                  <Route path="/design-system" element={<DesignSystemPage />} />

                  <Route
                    path="/onboarding/*"
                    element={
                      <RequireAuth>
                        <OnboardingPage />
                      </RequireAuth>
                    }
                  />

                <Route
                  path="/platform-admin"
                  element={
                    <RequirePlatformAdmin>
                      <PlatformAdminLayout />
                    </RequirePlatformAdmin>
                  }
                >
                  <Route index element={<OverviewPage />} />
                  <Route path="organizations" element={<OrganizationsPage />} />
                  <Route path="restaurants" element={<RestaurantsPage />} />
                  <Route path="branches" element={<BranchesPage />} />
                  <Route path="users" element={<UsersPage />} />
                  <Route path="administrators" element={<AdministratorsPage />} />
                  <Route path="roles" element={<RolesPermissionsPage />} />
                  <Route path="subscriptions" element={<SubscriptionsPage />} />
                  <Route path="analytics" element={<AnalyticsPage />} />
                  <Route path="analytics/organizations" element={<AnalyticsPage />} />
                  <Route path="analytics/usage" element={<PlatformUsageAnalyticsPage />} />
                  <Route path="analytics/reconciliation" element={<PlatformReconciliationPage />} />
                  <Route path="entitlements" element={<PlatformEntitlementsPage />} />
                  <Route path="integrations" element={<WorkspaceIntegrationsAndKeysPage mode="integrations" />} />
                  <Route path="webhooks" element={<WorkspaceIntegrationsAndKeysPage mode="webhooks" />} />
                  <Route path="workflows" element={<WorkspaceWorkflowsPage />} />
                  <Route path="backups" element={<PlatformBackupsPage />} />
                  <Route path="system-configuration" element={<WorkspaceSystemConfigPage />} />
                  <Route path="platform-health" element={<PlatformHealthPage />} />
                  <Route path="monitoring" element={<LiveOperationsPage />} />
                  <Route path="jobs" element={<LiveOperationsPage />} />
                  <Route path="live-operations" element={<LiveOperationsPage />} />
                  <Route path="security" element={<SecurityCenterPage />} />
                  <Route path="audit-logs" element={<AuditLogsPage />} />
                  <Route path="login-activity" element={<LoginActivityPage />} />
                  <Route path="notifications/providers" element={<PlatformNotificationProvidersPage />} />
                  <Route path="notifications/analytics" element={<PlatformNotificationAnalyticsPage />} />
                  <Route path="sessions" element={<SecurityCenterPage />} />
                  <Route path="feature-flags" element={<FeatureManagementPage />} />
                  <Route path="features" element={<FeatureManagementPage />} />
                  <Route path="announcements" element={<AnnouncementsPage />} />
                  <Route path="configuration" element={<SystemSettingsPage />} />
                  <Route path="maintenance" element={<MaintenanceModePage />} />
                  <Route path="notifications" element={<NotificationsPage />} />
                  <Route path="support" element={<SupportCenterPage />} />
                  <Route path="settings" element={<SystemSettingsPage />} />
                  <Route path="account-security" element={<AccountSecurityPage />} />
                </Route>

                <Route
                  path="/workspace"
                  element={
                    <RequireAuth>
                      <WorkspaceShellLayout />
                    </RequireAuth>
                  }
                >
                  <Route index element={<WorkspaceOverviewPage />} />
                  <Route path="restaurant-profile" element={<RestaurantProfilePage />} />
                  <Route path="pos" element={<PosPage />} />
                  <Route path="orders" element={<OrdersPage />} />
                  <Route path="tables" element={<TablesPage />} />
                  <Route path="floor-plan" element={<FloorPlanPage />} />
                  <Route path="reservations" element={<ReservationsPage />} />
                  <Route path="reservations/calendar" element={<ReservationsPage calendarView />} />
                  <Route path="dining-sessions" element={<DiningSessionsPage />} />
                  <Route path="kitchen" element={<KitchenDisplayPage />} />
                  <Route path="kitchen/stations" element={<KitchenStationsPage />} />
                  <Route path="kitchen/analytics" element={<KitchenAnalyticsPage />} />
                  <Route path="menu" element={<MenuManagementPage />} />
                  <Route path="menu/products" element={<MenuManagementPage />} />
                  <Route path="menu/categories" element={<MenuManagementPage />} />
                  <Route path="menu/recipes" element={<RecipesAndIngredientsPage />} />
                  <Route path="menu/ingredients" element={<RecipesAndIngredientsPage />} />
                  <Route path="inventory" element={<InventoryDashboardPage />} />
                  <Route path="inventory/ingredients" element={<InventoryIngredientsPage />} />
                  <Route path="inventory/stock" element={<InventoryStockPage />} />
                  <Route path="inventory/movements" element={<InventoryMovementsPage />} />
                  <Route path="inventory/adjustments" element={<InventoryAdjustmentsPage />} />
                  <Route path="inventory/suppliers" element={<InventorySuppliersPage />} />
                  <Route path="inventory/purchase-orders" element={<InventoryPurchaseOrdersPage />} />
                  <Route path="inventory/receiving" element={<InventoryReceivingPage />} />
                  <Route path="inventory/batches" element={<InventoryBatchesPage />} />
                  <Route path="inventory/transfers" element={<InventoryTransfersPage />} />
                  <Route path="inventory/wastage" element={<InventoryWastagePage />} />
                  <Route path="inventory/valuation" element={<InventoryValuationPage />} />
                  <Route path="inventory/settings" element={<InventorySettingsPage />} />
                  <Route path="customers" element={<CustomersListPage />} />
                  <Route path="customers/segments" element={<CustomerSegmentsPage />} />
                  <Route path="customers/feedback" element={<CustomerFeedbackPage />} />
                  <Route path="customers/complaints" element={<CustomerComplaintsPage />} />
                  <Route path="customers/analytics" element={<CustomerAnalyticsPage />} />
                  <Route path="customers/:customerId" element={<CustomerDetail360Page />} />
                  <Route path="loyalty" element={<LoyaltyPage />} />
                  <Route path="loyalty/program" element={<LoyaltyPage />} />
                  <Route path="loyalty/tiers" element={<LoyaltyPage />} />
                  <Route path="loyalty/rewards" element={<LoyaltyPage />} />
                  <Route path="marketing" element={<MarketingCampaignsPage />} />
                  <Route path="marketing/campaigns" element={<MarketingCampaignsPage />} />
                  <Route path="marketing/coupons" element={<MarketingCouponsPage />} />
                  <Route path="marketing/offers" element={<MarketingOffersPage />} />
                  <Route path="workforce" element={<WorkforceDashboardPage />} />
                  <Route path="employees" element={<EmployeesListPage />} />
                  <Route path="employees/departments" element={<DepartmentsAndPositionsPage />} />
                  <Route path="employees/positions" element={<DepartmentsAndPositionsPage />} />
                  <Route path="employees/assignments" element={<BranchAssignmentsPage />} />
                  <Route path="employees/performance" element={<PerformanceAndActivityPage mode="performance" />} />
                  <Route path="employees/activity" element={<PerformanceAndActivityPage mode="activity" />} />
                  <Route path="employees/:employeeId" element={<EmployeeDetailPage />} />
                  <Route path="attendance" element={<AttendancePage />} />
                  <Route path="shifts" element={<ShiftsPage />} />
                  <Route path="shifts/templates" element={<ShiftsPage />} />
                  <Route path="shifts/swaps" element={<ShiftsPage />} />
                  <Route path="leave" element={<LeavePage />} />
                  <Route path="leave/types" element={<LeavePage />} />
                  <Route path="payroll" element={<PayrollPage />} />
                  <Route path="payroll/structures" element={<PayrollPage />} />
                  <Route path="payroll/runs" element={<PayrollPage />} />
                  <Route path="payroll/payslips" element={<PayrollPage />} />
                  <Route path="my-profile" element={<MyProfilePage />} />
                  <Route path="finance" element={<FinanceDashboardPage />} />
                  <Route path="finance/sales" element={<FinanceSalesPage />} />
                  <Route path="finance/expenses" element={<FinanceExpensesPage />} />
                  <Route path="finance/cash" element={<FinanceCashPage />} />
                  <Route path="finance/reconciliation" element={<FinanceReconciliationPage />} />
                  <Route path="finance/refunds" element={<FinanceRefundsPage />} />
                  <Route path="finance/tax" element={<FinanceTaxPage />} />
                  <Route path="finance/profit-loss" element={<FinanceProfitLossPage />} />
                  <Route path="finance/payables" element={<FinancePayablesPage />} />
                  <Route path="finance/receivables" element={<FinanceReceivablesPage />} />
                  <Route path="finance/branches" element={<FinanceBranchesPage />} />
                  <Route path="finance/accounts" element={<FinanceAccountsPage />} />
                  <Route path="finance/journal" element={<FinanceJournalPage />} />
                  <Route path="finance/periods" element={<FinancePeriodsPage />} />
                  <Route path="finance/audit" element={<FinanceAuditPage />} />
                  <Route path="analytics" element={<WorkspaceAnalyticsPage section="overview" />} />
                  <Route path="analytics/sales" element={<WorkspaceAnalyticsPage section="sales" />} />
                  <Route path="analytics/customers" element={<WorkspaceAnalyticsPage section="overview" />} />
                  <Route path="analytics/menu" element={<WorkspaceAnalyticsPage section="menu" />} />
                  <Route path="analytics/employees" element={<WorkspaceAnalyticsPage section="overview" />} />
                  <Route path="analytics/inventory" element={<WorkspaceAnalyticsPage section="overview" />} />
                  <Route path="analytics/branches" element={<WorkspaceAnalyticsPage section="branches" />} />
                  <Route path="analytics/trends" element={<WorkspaceAnalyticsPage section="trends" />} />
                  <Route path="advanced-reports" element={<WorkspaceAnalyticsPage section="overview" />} />
                  <Route path="branch-comparisons" element={<WorkspaceAnalyticsPage section="branches" />} />
                  <Route path="roles" element={<WorkspaceRolesPage />} />
                  <Route path="workflows" element={<WorkspaceWorkflowsPage />} />
                  <Route path="scheduled-reports" element={<WorkspaceScheduledReportsPage />} />
                  <Route path="integrations" element={<WorkspaceIntegrationsAndKeysPage mode="integrations" />} />
                  <Route path="api-keys" element={<WorkspaceIntegrationsAndKeysPage mode="api-keys" />} />
                  <Route path="webhooks" element={<WorkspaceIntegrationsAndKeysPage mode="webhooks" />} />
                  <Route path="import-export" element={<WorkspaceImportExportPage />} />
                  <Route path="settings/system" element={<WorkspaceSystemConfigPage />} />
                  <Route path="notifications" element={<WorkspaceNotificationsPage />} />
                  <Route path="notifications/preferences" element={<NotificationsPreferencesPage />} />
                  <Route path="notifications/templates" element={<NotificationsTemplatesPage />} />
                  <Route path="notifications/history" element={<NotificationsHistoryPage />} />
                  <Route path="notifications/announcements" element={<NotificationsAnnouncementsPage />} />
                  <Route path="settings/restaurant" element={<WorkspaceRestaurantSettingsPage />} />
                  <Route path="settings/branches" element={<WorkspaceBranchSettingsPage />} />
                  <Route path="settings/users" element={<WorkspaceUsersSettingsPage />} />
                  <Route path="security" element={<AccountSecurityPage />} />
                </Route>

                <Route
                  path="/organization"
                  element={
                    <RequireAuth>
                      <OrganizationLayout />
                    </RequireAuth>
                  }
                >
                  <Route index element={<Navigate to="/organization/dashboard" replace />} />
                  <Route path="dashboard" element={<OrgDashboardPage />} />
                  <Route path="settings" element={<OrgSettingsPage />} />
                  <Route path="restaurants" element={<OrgRestaurantsPage />} />
                  <Route path="branches" element={<OrgBranchesPage />} />
                  <Route path="team" element={<OrgTeamPage />} />
                  <Route path="team/administrators" element={<OrgTeamPage />} />
                  <Route path="team/employees" element={<OrgTeamPage />} />
                  <Route path="roles" element={<OrgRolesPage />} />
                  <Route path="activity" element={<OrgActivityPage />} />
                  <Route path="security" element={<AccountSecurityPage />} />
                </Route>

                <Route
                  path="/branch"
                  element={
                    <RequireAuth>
                      <WorkspaceLayout workspaceTitle="Branch Workspace" basePath="/branch" />
                    </RequireAuth>
                  }
                >
                  <Route index element={<WorkspaceHomePage />} />
                  <Route path="security" element={<AccountSecurityPage />} />
                </Route>

                <Route path="*" element={<Navigate to="/login" replace />} />
              </Routes>
            </BrowserRouter>
            </TenantProvider>
          </AuthProvider>
        </QueryClientProvider>
      </ToastProvider>
    </ThemeProvider>
  );
};

export default App;
