export type AccessLevel = "platform_super_admin" | "organization_admin" | "branch_user";

export interface OrganizationAccessSummary {
  id: string;
  name: string;
  slug: string;
  status: string;
  is_owner: boolean;
  permissions: string[];
  branch_ids: string[];
}

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  access_level: AccessLevel;
  status: string;
  is_email_verified: boolean;
  mfa_enabled: boolean;
  organization: string | null;
  organization_name: string | null;
  is_active: boolean;
  last_login: string | null;
  created_at: string;
  access: {
    platform_permissions: string[];
    organizations: OrganizationAccessSummary[];
  };
}

export interface LoginResponse {
  access?: string;
  refresh?: string;
  user?: AuthUser;
  mfa_required?: boolean;
  mfa_token?: string;
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface ServiceHealth {
  status: "healthy" | "degraded" | "unhealthy" | "offline";
  engine?: string;
  workers?: number;
  detail?: string;
}

export interface PlatformOverviewResponse {
  metrics: {
    total_organizations: number;
    suspended_organizations: number;
    total_restaurants: number;
    total_branches: number;
    total_users: number;
    active_subscriptions: number;
    trial_subscriptions: number;
    monthly_recurring_revenue: number;
    failed_login_attempts: number;
    computed_at: string;
  };
  system_health: {
    api: ServiceHealth;
    postgresql: ServiceHealth;
    mongodb: ServiceHealth;
    redis: ServiceHealth;
    celery: ServiceHealth;
  };
  recent_activity: AuditLogItem[];
  recent_security_events: LoginAttemptItem[];
  plan_breakdown: Array<{ plan__name: string; count: number }>;
  org_status_breakdown: Array<{ status: string; count: number }>;
}

export interface OrganizationItem {
  id: string;
  name: string;
  slug: string;
  status: "active" | "trial" | "suspended" | "archived";
  contact_email: string;
  phone: string;
  country: string;
  timezone: string;
  restaurants_count: number;
  branches_count: number;
  users_count: number;
  subscription_status: string | null;
  plan_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganizationDetail extends OrganizationItem {
  restaurants: RestaurantItem[];
  branches: BranchItem[];
  recent_activity: AuditLogItem[];
  subscription_detail: OrganizationSubscriptionItem | null;
}

export interface RestaurantItem {
  id: string;
  organization: string;
  organization_name: string;
  name: string;
  slug: string;
  cuisine_type: string;
  status: "active" | "inactive";
  branches_count: number;
  created_at: string;
}

export interface BranchItem {
  id: string;
  organization: string;
  organization_name: string;
  restaurant: string;
  restaurant_name: string;
  name: string;
  code: string;
  address: string;
  city: string;
  country: string;
  status: "active" | "inactive";
  created_at: string;
}

export interface PlatformUserItem {
  id: string;
  email: string;
  full_name: string;
  access_level: AccessLevel;
  organization: string | null;
  organization_name: string | null;
  is_active: boolean;
  is_locked: boolean;
  failed_login_attempts: number;
  last_login: string | null;
  last_login_ip: string | null;
  active_sessions_count: number;
  created_at: string;
}

export interface UserSessionItem {
  id: string;
  user: string;
  user_email: string;
  user_name: string;
  ip_address: string | null;
  user_agent: string;
  remember_me: boolean;
  is_active: boolean;
  revoked_at: string | null;
  created_at: string;
  expires_at: string;
}

export interface LoginAttemptItem {
  id: string;
  email: string;
  ip_address: string | null;
  user_agent: string;
  success: boolean;
  failure_reason: string;
  created_at: string;
}

export interface SubscriptionPlanItem {
  id: string;
  name: string;
  code: string;
  monthly_price: string;
  annual_price: string;
  max_restaurants: number;
  max_branches: number;
  max_users: number;
  features: string[];
  is_active: boolean;
}

export interface OrganizationSubscriptionItem {
  id: string;
  organization: string;
  organization_name: string;
  plan: string;
  plan_name: string;
  plan_code: string;
  monthly_price: string;
  max_branches: number;
  max_users: number;
  status: "trial" | "active" | "past_due" | "expired" | "cancelled";
  billing_cycle: "monthly" | "annual";
  trial_ends_at: string | null;
  current_period_start: string;
  current_period_end: string;
  auto_renew: boolean;
  created_at: string;
}

export interface BillingRecordItem {
  id: string;
  organization: string;
  organization_name: string;
  subscription: string;
  invoice_number: string;
  amount: string;
  currency: string;
  status: "paid" | "pending" | "failed" | "refunded";
  billed_at: string;
  notes: string;
}

export interface AuditLogItem {
  id: string;
  actor_email: string;
  action: string;
  resource_type: string;
  resource_id: string;
  organization: string | null;
  organization_name: string | null;
  severity: "info" | "warning" | "critical";
  ip_address: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface FeatureFlagItem {
  id: string;
  key: string;
  name: string;
  description: string;
  enabled: boolean;
  rollout_percentage: number;
  updated_at: string;
}

export interface SupportTicketItem {
  id: string;
  organization: string | null;
  organization_name: string | null;
  subject: string;
  description: string;
  priority: "low" | "medium" | "high" | "urgent";
  status: "open" | "in_progress" | "resolved" | "closed";
  created_at: string;
  updated_at: string;
}

export interface PlatformNotificationItem {
  id: string;
  title: string;
  message: string;
  category: "system" | "security" | "billing" | "support";
  is_read: boolean;
  created_at: string;
}

export interface SystemSettingItem {
  key: string;
  value: Record<string, unknown>;
  description: string;
  updated_at: string;
}
