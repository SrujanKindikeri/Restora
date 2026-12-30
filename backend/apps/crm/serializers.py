from rest_framework import serializers
from apps.pos.models import Coupon, Discount
from .models import (
    CampaignDelivery,
    ComplaintNote,
    CouponRedemption,
    CouponRule,
    Customer,
    CustomerComplaint,
    CustomerConsent,
    CustomerFeedback,
    CustomerLoyaltyAccount,
    CustomerPreference,
    CustomerSegment,
    LoyaltyProgram,
    LoyaltyReward,
    LoyaltyTier,
    LoyaltyTransaction,
    MarketingCampaign,
    PromotionalOffer,
    RewardRedemption,
)


class CustomerSerializer(serializers.ModelSerializer):
    points_balance = serializers.SerializerMethodField()
    tier_name = serializers.SerializerMethodField()

    class Meta:
        model = Customer
        fields = [
            "id",
            "organization",
            "preferred_branch",
            "full_name",
            "phone",
            "email",
            "date_of_birth",
            "preferred_language",
            "source",
            "status",
            "tags",
            "notes",
            "points_balance",
            "tier_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "organization", "status", "created_at", "updated_at"]

    def get_points_balance(self, obj):
        acct = getattr(obj, "loyalty_account", None)
        return acct.points_balance if acct else 0

    def get_tier_name(self, obj):
        acct = getattr(obj, "loyalty_account", None)
        return acct.tier.name if acct and acct.tier else None


class CustomerPreferenceSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerPreference
        fields = "__all__"
        read_only_fields = ["id", "customer", "updated_at"]


class CustomerConsentSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerConsent
        fields = "__all__"


class CustomerSegmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerSegment
        fields = "__all__"
        read_only_fields = ["id", "organization", "member_count", "last_refreshed_at", "created_at"]


class LoyaltyProgramSerializer(serializers.ModelSerializer):
    class Meta:
        model = LoyaltyProgram
        fields = "__all__"
        read_only_fields = ["id", "organization", "updated_at"]


class LoyaltyTierSerializer(serializers.ModelSerializer):
    class Meta:
        model = LoyaltyTier
        fields = "__all__"
        read_only_fields = ["id", "program"]


class LoyaltyTransactionSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source="customer.full_name", read_only=True)

    class Meta:
        model = LoyaltyTransaction
        fields = "__all__"


class LoyaltyRewardSerializer(serializers.ModelSerializer):
    class Meta:
        model = LoyaltyReward
        fields = "__all__"
        read_only_fields = ["id", "organization", "program", "created_at"]


class RewardRedemptionSerializer(serializers.ModelSerializer):
    reward_name = serializers.CharField(source="reward.name", read_only=True)
    customer_name = serializers.CharField(source="customer.full_name", read_only=True)

    class Meta:
        model = RewardRedemption
        fields = "__all__"


class CrmCouponSerializer(serializers.ModelSerializer):
    discount_name = serializers.CharField(source="discount.name", read_only=True)
    discount_type = serializers.CharField(source="discount.discount_type", read_only=True)
    discount_value = serializers.DecimalField(
        source="discount.value", max_digits=10, decimal_places=2, read_only=True
    )
    min_order_amount = serializers.DecimalField(
        source="discount.min_order_amount", max_digits=10, decimal_places=2, read_only=True
    )
    expires_at = serializers.DateTimeField(source="discount.expires_at", read_only=True)
    per_customer_limit = serializers.IntegerField(
        source="crm_rule.per_customer_limit", read_only=True, default=None
    )
    new_customers_only = serializers.BooleanField(
        source="crm_rule.new_customers_only", read_only=True, default=False
    )

    class Meta:
        model = Coupon
        fields = [
            "id",
            "code",
            "max_uses",
            "used_count",
            "is_active",
            "discount_name",
            "discount_type",
            "discount_value",
            "min_order_amount",
            "expires_at",
            "per_customer_limit",
            "new_customers_only",
        ]


class PromotionalOfferSerializer(serializers.ModelSerializer):
    class Meta:
        model = PromotionalOffer
        fields = "__all__"
        read_only_fields = ["id", "organization", "used_count", "created_at"]


class CustomerFeedbackSerializer(serializers.ModelSerializer):
    customer_name = serializers.SerializerMethodField()
    branch_name = serializers.CharField(source="branch.name", read_only=True)

    class Meta:
        model = CustomerFeedback
        fields = "__all__"
        read_only_fields = ["id", "organization", "responded_by", "responded_at", "created_at"]

    def get_customer_name(self, obj):
        if obj.is_anonymous:
            return "Anonymous"
        return obj.customer.full_name if obj.customer else "Guest"


class ComplaintNoteSerializer(serializers.ModelSerializer):
    author_email = serializers.EmailField(source="author.email", read_only=True, default="")

    class Meta:
        model = ComplaintNote
        fields = "__all__"


class CustomerComplaintSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source="customer.full_name", read_only=True, default="Guest")
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    notes = ComplaintNoteSerializer(many=True, read_only=True)

    class Meta:
        model = CustomerComplaint
        fields = "__all__"
        read_only_fields = ["id", "organization", "complaint_number", "created_at", "updated_at"]


class MarketingCampaignSerializer(serializers.ModelSerializer):
    segment_name = serializers.CharField(source="target_segment.name", read_only=True, default="All Active")
    coupon_code = serializers.CharField(source="coupon.code", read_only=True, default="")

    class Meta:
        model = MarketingCampaign
        fields = "__all__"
        read_only_fields = ["id", "organization", "created_by", "approved_by", "created_at", "updated_at"]


class CampaignDeliverySerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source="customer.full_name", read_only=True)

    class Meta:
        model = CampaignDelivery
        fields = "__all__"
