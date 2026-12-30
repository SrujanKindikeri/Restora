import uuid
from decimal import Decimal
from django.conf import settings
from django.db import models
from django.db.models import Q


class Customer(models.Model):
    class Source(models.TextChoices):
        POS = "pos", "POS Registration"
        ONLINE = "online", "Online Ordering"
        RESERVATION = "reservation", "Reservation"
        MANUAL = "manual", "Manual Staff Registration"
        IMPORT = "import", "Imported"
        CAMPAIGN = "campaign", "Marketing Campaign"

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        INACTIVE = "inactive", "Inactive"
        ANONYMIZED = "anonymized", "Anonymized"
        MERGED = "merged", "Merged"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="customers"
    )
    preferred_branch = models.ForeignKey(
        "organizations.Branch",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="preferred_customers",
    )
    full_name = models.CharField(max_length=160)
    phone = models.CharField(max_length=32, blank=True, default="", db_index=True)
    email = models.EmailField(blank=True, default="", db_index=True)
    date_of_birth = models.DateField(null=True, blank=True)
    preferred_language = models.CharField(max_length=16, default="en")
    source = models.CharField(max_length=24, choices=Source.choices, default=Source.MANUAL)
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.ACTIVE, db_index=True
    )
    merged_into = models.ForeignKey(
        "self", on_delete=models.SET_NULL, null=True, blank=True, related_name="merged_profiles"
    )
    tags = models.JSONField(default=list, blank=True)
    notes = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["organization", "phone"],
                condition=~Q(phone="") & ~Q(status__in=["merged", "anonymized"]),
                name="uniq_active_customer_phone_per_org",
            ),
            models.UniqueConstraint(
                fields=["organization", "email"],
                condition=~Q(email="") & ~Q(status__in=["merged", "anonymized"]),
                name="uniq_active_customer_email_per_org",
            ),
        ]


class CustomerPreference(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.OneToOneField(
        Customer, on_delete=models.CASCADE, related_name="preferences"
    )
    favorite_categories = models.JSONField(default=list, blank=True)
    favorite_items = models.JSONField(default=list, blank=True)
    preferred_order_type = models.CharField(max_length=24, blank=True, default="")
    preferred_seating = models.CharField(max_length=80, blank=True, default="")
    dietary_preferences = models.JSONField(default=list, blank=True)
    allergies = models.TextField(blank=True, default="")
    special_occasions = models.JSONField(default=list, blank=True)
    updated_at = models.DateTimeField(auto_now=True)


class CustomerConsent(models.Model):
    class Channel(models.TextChoices):
        EMAIL = "email", "Email"
        SMS = "sms", "SMS"
        PUSH = "push", "Push Notification"
        IN_APP = "in_app", "In-App"
        WHATSAPP = "whatsapp", "WhatsApp"

    class Purpose(models.TextChoices):
        MARKETING = "marketing", "Marketing"
        TRANSACTIONAL = "transactional", "Transactional"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name="consents")
    channel = models.CharField(max_length=20, choices=Channel.choices)
    purpose = models.CharField(
        max_length=20, choices=Purpose.choices, default=Purpose.MARKETING
    )
    is_granted = models.BooleanField(default=False)
    source = models.CharField(max_length=64, blank=True, default="staff")
    granted_at = models.DateTimeField(null=True, blank=True)
    withdrawn_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("customer", "channel", "purpose")]


class CustomerConsentHistory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.ForeignKey(
        Customer, on_delete=models.CASCADE, related_name="consent_history"
    )
    channel = models.CharField(max_length=20)
    purpose = models.CharField(max_length=20)
    is_granted = models.BooleanField()
    source = models.CharField(max_length=64, blank=True, default="")
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class CustomerProfileMerge(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    source_customer = models.ForeignKey(
        Customer, on_delete=models.CASCADE, related_name="merged_from_logs"
    )
    target_customer = models.ForeignKey(
        Customer, on_delete=models.CASCADE, related_name="merged_into_logs"
    )
    merged_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True
    )
    summary = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class CustomerSegment(models.Model):
    class LogicOp(models.TextChoices):
        AND = "AND", "All conditions (AND)"
        OR = "OR", "Any condition (OR)"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="customer_segments"
    )
    name = models.CharField(max_length=140)
    description = models.TextField(blank=True, default="")
    logic_operator = models.CharField(
        max_length=8, choices=LogicOp.choices, default=LogicOp.AND
    )
    rules = models.JSONField(default=list, blank=True)
    is_dynamic = models.BooleanField(default=True)
    member_count = models.PositiveIntegerField(default=0)
    last_refreshed_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)


class CustomerSegmentMembership(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    segment = models.ForeignKey(
        CustomerSegment, on_delete=models.CASCADE, related_name="memberships"
    )
    customer = models.ForeignKey(
        Customer, on_delete=models.CASCADE, related_name="segment_memberships"
    )
    added_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("segment", "customer")]


class LoyaltyProgram(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.OneToOneField(
        "organizations.Organization",
        on_delete=models.CASCADE,
        related_name="loyalty_program",
    )
    name = models.CharField(max_length=140, default="Restora Rewards")
    is_active = models.BooleanField(default=True)
    points_per_unit = models.PositiveIntegerField(default=1)
    currency_unit_amount = models.DecimalField(
        max_digits=10, decimal_places=2, default=Decimal("100.00")
    )
    exclude_taxes = models.BooleanField(default=True)
    exclude_discounts = models.BooleanField(default=True)
    exclude_delivery = models.BooleanField(default=True)
    reverse_on_refund = models.BooleanField(default=True)
    proportional_refund_reversal = models.BooleanField(default=True)
    points_expiry_days = models.PositiveIntegerField(null=True, blank=True)
    terms_and_conditions = models.TextField(blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)


class LoyaltyTier(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    program = models.ForeignKey(
        LoyaltyProgram, on_delete=models.CASCADE, related_name="tiers"
    )
    name = models.CharField(max_length=80)
    min_spend = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    min_visits = models.PositiveIntegerField(default=0)
    earn_multiplier = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("1.00")
    )
    birthday_bonus_points = models.PositiveIntegerField(default=0)
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "min_spend"]
        unique_together = [("program", "name")]


class CustomerLoyaltyAccount(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    customer = models.OneToOneField(
        Customer, on_delete=models.CASCADE, related_name="loyalty_account"
    )
    program = models.ForeignKey(LoyaltyProgram, on_delete=models.CASCADE)
    tier = models.ForeignKey(
        LoyaltyTier, on_delete=models.SET_NULL, null=True, blank=True
    )
    points_balance = models.IntegerField(default=0)
    lifetime_points_earned = models.PositiveIntegerField(default=0)
    lifetime_points_redeemed = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)


class LoyaltyTransaction(models.Model):
    """Immutable loyalty points ledger."""

    class TransactionType(models.TextChoices):
        EARNED = "earned", "Points Earned"
        REDEEMED = "redeemed", "Points Redeemed"
        EXPIRED = "expired", "Points Expired"
        BONUS = "bonus", "Bonus Points"
        MANUAL_ADJUSTMENT = "manual_adjustment", "Manual Adjustment"
        REFUND_REVERSAL = "refund_reversal", "Refund Reversal"
        REVERSAL = "reversal", "Transaction Reversal"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    customer = models.ForeignKey(
        Customer, on_delete=models.CASCADE, related_name="loyalty_transactions"
    )
    account = models.ForeignKey(
        CustomerLoyaltyAccount, on_delete=models.CASCADE, related_name="transactions"
    )
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.SET_NULL, null=True, blank=True
    )
    order = models.ForeignKey(
        "pos.Order", on_delete=models.SET_NULL, null=True, blank=True
    )
    transaction_type = models.CharField(
        max_length=24, choices=TransactionType.choices, db_index=True
    )
    points_delta = models.IntegerField()
    balance_after = models.IntegerField()
    expires_at = models.DateTimeField(null=True, blank=True)
    reason = models.CharField(max_length=255, blank=True, default="")
    idempotency_key = models.CharField(max_length=180, unique=True, null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]


class LoyaltyReward(models.Model):
    class RewardType(models.TextChoices):
        FREE_ITEM = "free_item", "Free Menu Item"
        PERCENTAGE_DISCOUNT = "percentage_discount", "Percentage Discount"
        FIXED_DISCOUNT = "fixed_discount", "Fixed Discount"
        FREE_ADDON = "free_addon", "Free Add-on"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    program = models.ForeignKey(
        LoyaltyProgram, on_delete=models.CASCADE, related_name="rewards"
    )
    name = models.CharField(max_length=140)
    description = models.TextField(blank=True, default="")
    reward_type = models.CharField(max_length=24, choices=RewardType.choices)
    points_cost = models.PositiveIntegerField()
    discount_value = models.DecimalField(
        max_digits=10, decimal_places=2, default=Decimal("0.00")
    )
    menu_item = models.ForeignKey(
        "pos.MenuItem", on_delete=models.SET_NULL, null=True, blank=True
    )
    valid_days = models.PositiveSmallIntegerField(default=30)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)


class RewardRedemption(models.Model):
    class Status(models.TextChoices):
        ISSUED = "issued", "Issued"
        REDEEMED = "redeemed", "Redeemed"
        EXPIRED = "expired", "Expired"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    customer = models.ForeignKey(
        Customer, on_delete=models.CASCADE, related_name="reward_redemptions"
    )
    reward = models.ForeignKey(LoyaltyReward, on_delete=models.PROTECT)
    redemption_code = models.CharField(max_length=40, unique=True)
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.ISSUED
    )
    order = models.ForeignKey(
        "pos.Order", on_delete=models.SET_NULL, null=True, blank=True
    )
    expires_at = models.DateTimeField(null=True, blank=True)
    redeemed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class CouponRule(models.Model):
    """Extends Phase 8 pos.Coupon with CRM eligibility and per-customer limits."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    coupon = models.OneToOneField(
        "pos.Coupon", on_delete=models.CASCADE, related_name="crm_rule"
    )
    description = models.TextField(blank=True, default="")
    per_customer_limit = models.PositiveIntegerField(null=True, blank=True)
    new_customers_only = models.BooleanField(default=False)
    stackable = models.BooleanField(default=False)
    allowed_branches = models.ManyToManyField("organizations.Branch", blank=True)
    allowed_segments = models.ManyToManyField(CustomerSegment, blank=True)
    allowed_tiers = models.ManyToManyField(LoyaltyTier, blank=True)


class CouponRedemption(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    coupon = models.ForeignKey(
        "pos.Coupon", on_delete=models.CASCADE, related_name="redemptions"
    )
    customer = models.ForeignKey(
        Customer, on_delete=models.SET_NULL, null=True, blank=True, related_name="coupon_redemptions"
    )
    order = models.ForeignKey("pos.Order", on_delete=models.CASCADE)
    discount_amount = models.DecimalField(max_digits=10, decimal_places=2)
    redeemed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("coupon", "order")]


class PromotionalOffer(models.Model):
    class OfferType(models.TextChoices):
        PERCENTAGE = "percentage", "Percentage"
        FIXED = "fixed", "Fixed Discount"
        FREE_ITEM = "free_item", "Free Item"
        BOGO = "bogo", "Buy One Get One"
        HAPPY_HOUR = "happy_hour", "Happy Hour"
        BIRTHDAY = "birthday", "Birthday Offer"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="promotional_offers"
    )
    name = models.CharField(max_length=140)
    description = models.TextField(blank=True, default="")
    offer_type = models.CharField(max_length=24, choices=OfferType.choices)
    discount_value = models.DecimalField(
        max_digits=10, decimal_places=2, default=Decimal("0.00")
    )
    min_spend = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0.00"))
    max_discount = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True
    )
    start_date = models.DateTimeField(null=True, blank=True)
    end_date = models.DateTimeField(null=True, blank=True)
    daily_start_time = models.TimeField(null=True, blank=True)
    daily_end_time = models.TimeField(null=True, blank=True)
    applicable_branches = models.ManyToManyField("organizations.Branch", blank=True)
    applicable_segments = models.ManyToManyField(CustomerSegment, blank=True)
    stackable = models.BooleanField(default=False)
    usage_limit = models.PositiveIntegerField(null=True, blank=True)
    used_count = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)


class CustomerFeedback(models.Model):
    class Status(models.TextChoices):
        NEW = "new", "New"
        REVIEWED = "reviewed", "Reviewed"
        RESPONDED = "responded", "Responded"
        RESOLVED = "resolved", "Resolved"
        ARCHIVED = "archived", "Archived"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    branch = models.ForeignKey("organizations.Branch", on_delete=models.CASCADE)
    customer = models.ForeignKey(
        Customer, on_delete=models.SET_NULL, null=True, blank=True, related_name="feedbacks"
    )
    order = models.ForeignKey(
        "pos.Order", on_delete=models.SET_NULL, null=True, blank=True
    )
    reservation = models.ForeignKey(
        "seating.Reservation", on_delete=models.SET_NULL, null=True, blank=True
    )
    overall_rating = models.PositiveSmallIntegerField()
    food_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    service_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    ambience_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    delivery_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    comment = models.TextField(blank=True, default="")
    is_anonymous = models.BooleanField(default=False)
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.NEW, db_index=True
    )
    staff_response = models.TextField(blank=True, default="")
    internal_notes = models.TextField(blank=True, default="")
    responded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    responded_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]


class CustomerComplaint(models.Model):
    class Category(models.TextChoices):
        FOOD_QUALITY = "food_quality", "Food Quality"
        INCORRECT_ORDER = "incorrect_order", "Incorrect Order"
        DELAYED_SERVICE = "delayed_service", "Delayed Service"
        STAFF_BEHAVIOR = "staff_behavior", "Staff Behavior"
        BILLING = "billing", "Billing Issue"
        DELIVERY = "delivery", "Delivery Issue"
        HYGIENE = "hygiene", "Hygiene"
        OTHER = "other", "Other"

    class Priority(models.TextChoices):
        LOW = "low", "Low"
        MEDIUM = "medium", "Medium"
        HIGH = "high", "High"
        URGENT = "urgent", "Urgent"

    class Status(models.TextChoices):
        OPEN = "open", "Open"
        ASSIGNED = "assigned", "Assigned"
        IN_PROGRESS = "in_progress", "In Progress"
        WAITING_CUSTOMER = "waiting_customer", "Waiting for Customer"
        RESOLVED = "resolved", "Resolved"
        CLOSED = "closed", "Closed"
        REOPENED = "reopened", "Reopened"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    branch = models.ForeignKey("organizations.Branch", on_delete=models.CASCADE)
    customer = models.ForeignKey(
        Customer, on_delete=models.SET_NULL, null=True, blank=True, related_name="complaints"
    )
    order = models.ForeignKey(
        "pos.Order", on_delete=models.SET_NULL, null=True, blank=True
    )
    complaint_number = models.CharField(max_length=48, unique=True)
    category = models.CharField(max_length=24, choices=Category.choices)
    priority = models.CharField(
        max_length=16, choices=Priority.choices, default=Priority.MEDIUM
    )
    status = models.CharField(
        max_length=24, choices=Status.choices, default=Status.OPEN, db_index=True
    )
    description = models.TextField()
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_complaints",
    )
    resolution_details = models.TextField(blank=True, default="")
    recovery_reward = models.ForeignKey(
        RewardRedemption, on_delete=models.SET_NULL, null=True, blank=True
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]


class ComplaintNote(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    complaint = models.ForeignKey(
        CustomerComplaint, on_delete=models.CASCADE, related_name="notes"
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True
    )
    is_internal = models.BooleanField(default=True)
    note = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)


class MarketingCampaign(models.Model):
    class CampaignType(models.TextChoices):
        WELCOME = "welcome", "Welcome"
        BIRTHDAY = "birthday", "Birthday"
        WIN_BACK = "win_back", "Win-Back"
        LOYALTY = "loyalty", "Loyalty"
        PROMOTIONAL = "promotional", "Promotional"
        SEASONAL = "seasonal", "Seasonal"

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PENDING_APPROVAL = "pending_approval", "Pending Approval"
        SCHEDULED = "scheduled", "Scheduled"
        RUNNING = "running", "Running"
        PAUSED = "paused", "Paused"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="campaigns"
    )
    name = models.CharField(max_length=160)
    description = models.TextField(blank=True, default="")
    campaign_type = models.CharField(
        max_length=24, choices=CampaignType.choices, default=CampaignType.PROMOTIONAL
    )
    target_segment = models.ForeignKey(
        CustomerSegment, on_delete=models.SET_NULL, null=True, blank=True
    )
    coupon = models.ForeignKey(
        "pos.Coupon", on_delete=models.SET_NULL, null=True, blank=True
    )
    channels = models.JSONField(default=list, blank=True)
    subject = models.CharField(max_length=180, blank=True, default="")
    content = models.TextField()
    status = models.CharField(
        max_length=24, choices=Status.choices, default=Status.DRAFT, db_index=True
    )
    scheduled_at = models.DateTimeField(null=True, blank=True)
    frequency_cap_hours = models.PositiveIntegerField(default=24)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="created_campaigns",
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="approved_campaigns",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]


class CampaignDelivery(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SENT = "sent", "Sent"
        SKIPPED_NO_CONSENT = "skipped_no_consent", "Skipped (No Consent)"
        SKIPPED_FREQUENCY_CAP = "skipped_frequency_cap", "Skipped (Frequency Cap)"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    campaign = models.ForeignKey(
        MarketingCampaign, on_delete=models.CASCADE, related_name="deliveries"
    )
    customer = models.ForeignKey(
        Customer, on_delete=models.CASCADE, related_name="campaign_deliveries"
    )
    channel = models.CharField(max_length=20)
    status = models.CharField(
        max_length=24, choices=Status.choices, default=Status.PENDING
    )
    dedupe_key = models.CharField(max_length=180, unique=True)
    error_message = models.CharField(max_length=255, blank=True, default="")
    sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
