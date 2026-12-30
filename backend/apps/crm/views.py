import uuid
from decimal import Decimal
from django.db.models import Avg, Count, Q, Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.access_control.services import user_has_org_permission
from apps.organizations.models import Branch
from apps.pos.models import Coupon, Discount, Order
from apps.workspace.views import _resolve_workspace_scope
from .loyalty_services import (
    claim_loyalty_reward,
    dispatch_marketing_campaign,
    get_or_create_loyalty_account,
    get_or_create_loyalty_program,
    post_loyalty_transaction,
    validate_coupon_crm_eligibility,
)
from .models import (
    CampaignDelivery,
    ComplaintNote,
    CouponRedemption,
    CouponRule,
    Customer,
    CustomerComplaint,
    CustomerFeedback,
    CustomerLoyaltyAccount,
    CustomerSegment,
    LoyaltyReward,
    LoyaltyTier,
    LoyaltyTransaction,
    MarketingCampaign,
    PromotionalOffer,
)
from .serializers import (
    CampaignDeliverySerializer,
    CrmCouponSerializer,
    CustomerComplaintSerializer,
    CustomerFeedbackSerializer,
    CustomerPreferenceSerializer,
    CustomerSegmentSerializer,
    CustomerSerializer,
    LoyaltyProgramSerializer,
    LoyaltyRewardSerializer,
    LoyaltyTierSerializer,
    LoyaltyTransactionSerializer,
    MarketingCampaignSerializer,
    PromotionalOfferSerializer,
    RewardRedemptionSerializer,
)
from .services import (
    anonymize_customer,
    build_customer_360,
    refresh_segment_membership,
    resolve_or_create_customer,
    update_customer_consent,
    merge_customers,
)


def _require_perm(user, org, perm_code: str):
    if not (
        user_has_org_permission(user, str(org.id), perm_code)
        or user_has_org_permission(user, str(org.id), "organization.users.manage")
    ):
        raise PermissionDenied(f"Missing required CRM permission: {perm_code}")


def _resolve_branch(request, org, allowed_branch_ids) -> Branch:
    bid = request.query_params.get("branch") or request.data.get("branch")
    qs = Branch.objects.filter(organization=org)
    if allowed_branch_ids is not None:
        qs = qs.filter(id__in=allowed_branch_ids)
    branch = qs.filter(id=bid).first() if bid else qs.first()
    if not branch:
        raise ValidationError("A valid authorized branch is required.")
    return branch


class CustomerListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.view_customers")
        qs = Customer.objects.filter(organization=org).exclude(
            status=Customer.Status.MERGED
        ).select_related("loyalty_account__tier")
        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(full_name__icontains=search)
                | Q(phone__icontains=search)
                | Q(email__icontains=search)
            )
        return Response(CustomerSerializer(qs[:200], many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.create_customer")
        customer, created = resolve_or_create_customer(
            organization=org,
            full_name=request.data.get("full_name", ""),
            phone=request.data.get("phone", ""),
            email=request.data.get("email", ""),
            source=request.data.get("source", Customer.Source.MANUAL),
        )
        if request.data.get("tags"):
            customer.tags = request.data["tags"]
        if request.data.get("notes"):
            customer.notes = request.data["notes"]
        if request.data.get("date_of_birth"):
            customer.date_of_birth = request.data["date_of_birth"]
        customer.save()
        return Response(
            CustomerSerializer(customer).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class CustomerDetail360View(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, customer_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.view_customer_history")
        customer = Customer.objects.filter(id=customer_id, organization=org).first()
        if not customer:
            raise PermissionDenied("Customer not found.")
        can_prefs = user_has_org_permission(request.user, str(org.id), "crm.view_customer_preferences")
        return Response(build_customer_360(customer, include_sensitive_preferences=can_prefs))

    def patch(self, request, customer_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.update_customer")
        customer = Customer.objects.filter(id=customer_id, organization=org).first()
        if not customer:
            raise PermissionDenied("Customer not found.")
        ser = CustomerSerializer(customer, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)


class CustomerMergeView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.merge_customers")
        src = Customer.objects.filter(id=request.data.get("source_id"), organization=org).first()
        tgt = Customer.objects.filter(id=request.data.get("target_id"), organization=org).first()
        if not src or not tgt:
            raise ValidationError("Valid source and target customers are required.")
        merge_log = merge_customers(source_customer=src, target_customer=tgt, user=request.user)
        return Response({"merge_id": str(merge_log.id), "summary": merge_log.summary})


class CustomerPrivacyView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, customer_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.export_customer_data")
        customer = Customer.objects.filter(id=customer_id, organization=org).first()
        if not customer:
            raise PermissionDenied("Customer not found.")
        return Response(build_customer_360(customer, include_sensitive_preferences=True))

    def post(self, request, customer_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.export_customer_data")
        customer = Customer.objects.filter(id=customer_id, organization=org).first()
        if not customer:
            raise PermissionDenied("Customer not found.")
        anonymized = anonymize_customer(customer=customer, user=request.user)
        return Response(CustomerSerializer(anonymized).data)


class CustomerConsentView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, customer_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.manage_marketing_consent")
        customer = Customer.objects.filter(id=customer_id, organization=org).first()
        if not customer:
            raise PermissionDenied("Customer not found.")
        consent = update_customer_consent(
            customer=customer,
            channel=request.data["channel"],
            purpose=request.data.get("purpose", "marketing"),
            is_granted=bool(request.data.get("is_granted", False)),
            source=request.data.get("source", "staff"),
            user=request.user,
        )
        return Response({"channel": consent.channel, "is_granted": consent.is_granted})


class CustomerPreferencesView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, customer_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.update_customer")
        customer = Customer.objects.filter(id=customer_id, organization=org).first()
        if not customer:
            raise PermissionDenied("Customer not found.")
        pref = customer.preferences
        ser = CustomerPreferenceSerializer(pref, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)


class CustomerSegmentListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.view_customers")
        return Response(
            CustomerSegmentSerializer(CustomerSegment.objects.filter(organization=org), many=True).data
        )

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.manage_segments")
        ser = CustomerSegmentSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        seg = ser.save(organization=org)
        if seg.is_dynamic:
            refresh_segment_membership(seg)
        return Response(CustomerSegmentSerializer(seg).data, status=status.HTTP_201_CREATED)


class CustomerSegmentRefreshView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, segment_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.manage_segments")
        seg = CustomerSegment.objects.filter(id=segment_id, organization=org).first()
        if not seg:
            raise PermissionDenied("Segment not found.")
        count = refresh_segment_membership(seg)
        return Response({"segment_id": str(seg.id), "member_count": count})


class LoyaltyProgramView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.view_customers")
        prog = get_or_create_loyalty_program(org)
        tiers = LoyaltyTier.objects.filter(program=prog)
        rewards = LoyaltyReward.objects.filter(program=prog)
        txs = LoyaltyTransaction.objects.filter(organization=org).select_related("customer")[:50]
        return Response(
            {
                "program": LoyaltyProgramSerializer(prog).data,
                "tiers": LoyaltyTierSerializer(tiers, many=True).data,
                "rewards": LoyaltyRewardSerializer(rewards, many=True).data,
                "recent_transactions": LoyaltyTransactionSerializer(txs, many=True).data,
            }
        )

    def patch(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.manage_loyalty")
        prog = get_or_create_loyalty_program(org)
        ser = LoyaltyProgramSerializer(prog, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)


class LoyaltyTierListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.manage_loyalty")
        prog = get_or_create_loyalty_program(org)
        ser = LoyaltyTierSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        tier = ser.save(program=prog)
        return Response(LoyaltyTierSerializer(tier).data, status=status.HTTP_201_CREATED)


class LoyaltyRewardListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.manage_rewards")
        prog = get_or_create_loyalty_program(org)
        ser = LoyaltyRewardSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        reward = ser.save(organization=org, program=prog)
        return Response(LoyaltyRewardSerializer(reward).data, status=status.HTTP_201_CREATED)


class LoyaltyPointActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.manage_loyalty")
        customer = Customer.objects.filter(
            id=request.data.get("customer_id"), organization=org
        ).first()
        if not customer:
            raise ValidationError("Valid customer is required.")

        if action_name == "adjust":
            acct = get_or_create_loyalty_account(customer)
            tx, _ = post_loyalty_transaction(
                account=acct,
                transaction_type=LoyaltyTransaction.TransactionType.MANUAL_ADJUSTMENT,
                points_delta=int(request.data["points_delta"]),
                reason=request.data.get("reason", "Manual adjustment"),
                user=request.user,
            )
            return Response(LoyaltyTransactionSerializer(tx).data, status=status.HTTP_201_CREATED)

        if action_name == "claim-reward":
            reward = LoyaltyReward.objects.filter(
                id=request.data.get("reward_id"), organization=org
            ).first()
            if not reward:
                raise ValidationError("Valid reward is required.")
            redemption = claim_loyalty_reward(customer=customer, reward=reward, user=request.user)
            return Response(RewardRedemptionSerializer(redemption).data, status=status.HTTP_201_CREATED)

        raise ValidationError("Unsupported loyalty action.")


class CrmCouponListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.view_customers")
        qs = Coupon.objects.filter(organization=org).select_related("discount", "crm_rule")
        return Response(CrmCouponSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.manage_coupons")
        disc = Discount.objects.create(
            organization=org,
            name=request.data.get("name") or request.data["code"],
            discount_type=request.data.get("discount_type", Discount.Type.PERCENTAGE),
            value=Decimal(str(request.data["value"])),
            min_order_amount=Decimal(str(request.data.get("min_order_amount", "0.00") or "0.00")),
            max_discount_amount=Decimal(str(request.data["max_discount_amount"]))
            if request.data.get("max_discount_amount")
            else None,
            expires_at=request.data.get("expires_at") or None,
        )
        coupon = Coupon.objects.create(
            organization=org,
            code=request.data["code"].strip().upper(),
            discount=disc,
            max_uses=request.data.get("max_uses") or None,
        )
        CouponRule.objects.create(
            coupon=coupon,
            description=request.data.get("description", ""),
            per_customer_limit=request.data.get("per_customer_limit") or None,
            new_customers_only=bool(request.data.get("new_customers_only", False)),
            stackable=bool(request.data.get("stackable", False)),
        )
        return Response(CrmCouponSerializer(coupon).data, status=status.HTTP_201_CREATED)


class PromotionalOfferListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.view_customers")
        return Response(
            PromotionalOfferSerializer(PromotionalOffer.objects.filter(organization=org), many=True).data
        )

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.manage_offers")
        ser = PromotionalOfferSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        offer = ser.save(organization=org)
        return Response(PromotionalOfferSerializer(offer).data, status=status.HTTP_201_CREATED)


class CustomerFeedbackListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.view_feedback")
        qs = CustomerFeedback.objects.filter(organization=org).select_related("customer", "branch")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(CustomerFeedbackSerializer(qs[:100], many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.view_feedback")
        branch = _resolve_branch(request, org, allowed_branch_ids)
        ser = CustomerFeedbackSerializer(data={**request.data, "branch": str(branch.id)})
        ser.is_valid(raise_exception=True)
        fb = ser.save(organization=org, branch=branch)
        return Response(CustomerFeedbackSerializer(fb).data, status=status.HTTP_201_CREATED)


class CustomerFeedbackRespondView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, feedback_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.manage_feedback")
        fb = CustomerFeedback.objects.filter(id=feedback_id, organization=org).first()
        if not fb:
            raise PermissionDenied("Feedback not found.")
        fb.staff_response = request.data.get("staff_response", fb.staff_response)
        fb.internal_notes = request.data.get("internal_notes", fb.internal_notes)
        fb.status = request.data.get("status", CustomerFeedback.Status.RESPONDED)
        fb.responded_by = request.user
        fb.responded_at = timezone.now()
        fb.save()
        return Response(CustomerFeedbackSerializer(fb).data)


class CustomerComplaintListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.manage_complaints")
        qs = CustomerComplaint.objects.filter(organization=org).select_related(
            "customer", "branch", "assigned_to"
        ).prefetch_related("notes")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(CustomerComplaintSerializer(qs[:100], many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.manage_complaints")
        branch = _resolve_branch(request, org, allowed_branch_ids)
        comp = CustomerComplaint.objects.create(
            organization=org,
            branch=branch,
            customer_id=request.data.get("customer") or None,
            order_id=request.data.get("order") or None,
            complaint_number=f"CMP-{timezone.now().strftime('%y%m%d')}-{uuid.uuid4().hex[:5].upper()}",
            category=request.data.get("category", CustomerComplaint.Category.OTHER),
            priority=request.data.get("priority", CustomerComplaint.Priority.MEDIUM),
            description=request.data["description"],
        )
        return Response(CustomerComplaintSerializer(comp).data, status=status.HTTP_201_CREATED)


class CustomerComplaintActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, complaint_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.manage_complaints")
        comp = CustomerComplaint.objects.filter(id=complaint_id, organization=org).first()
        if not comp:
            raise PermissionDenied("Complaint not found.")

        if action_name == "assign":
            comp.assigned_to_id = request.data.get("assigned_to") or request.user.id
            comp.status = CustomerComplaint.Status.ASSIGNED
        elif action_name == "note":
            ComplaintNote.objects.create(
                complaint=comp,
                author=request.user,
                is_internal=bool(request.data.get("is_internal", True)),
                note=request.data["note"],
            )
            return Response(CustomerComplaintSerializer(comp).data)
        elif action_name == "resolve":
            comp.status = CustomerComplaint.Status.RESOLVED
            comp.resolution_details = request.data.get("resolution_details", "")
            comp.resolved_at = timezone.now()
        elif action_name == "reopen":
            comp.status = CustomerComplaint.Status.REOPENED
            comp.resolved_at = None
        else:
            raise ValidationError("Unsupported complaint action.")
        comp.save()
        return Response(CustomerComplaintSerializer(comp).data)


class MarketingCampaignListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.view_campaign_analytics")
        return Response(
            MarketingCampaignSerializer(MarketingCampaign.objects.filter(organization=org), many=True).data
        )

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.manage_campaigns")
        ser = MarketingCampaignSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        camp = ser.save(organization=org, created_by=request.user)
        return Response(MarketingCampaignSerializer(camp).data, status=status.HTTP_201_CREATED)


class MarketingCampaignDispatchView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, campaign_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.approve_campaigns")
        camp = MarketingCampaign.objects.filter(id=campaign_id, organization=org).first()
        if not camp:
            raise PermissionDenied("Campaign not found.")
        camp.approved_by = request.user
        camp.save(update_fields=["approved_by"])
        stats = dispatch_marketing_campaign(campaign=camp, user=request.user)
        return Response({"campaign_id": str(camp.id), "delivery_stats": stats})


class CrmAnalyticsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "crm.view_customers")
        active_customers = Customer.objects.filter(organization=org, status=Customer.Status.ACTIVE)
        total_customers = active_customers.count()
        repeat_customers = (
            Order.objects.filter(organization=org, customer__isnull=False)
            .exclude(status=Order.Status.CANCELLED)
            .values("customer")
            .annotate(cnt=Count("id"))
            .filter(cnt__gte=2)
            .count()
        )
        loyalty_agg = CustomerLoyaltyAccount.objects.filter(organization=org).aggregate(
            outstanding=Sum("points_balance"),
            issued=Sum("lifetime_points_earned"),
            redeemed=Sum("lifetime_points_redeemed"),
        )
        fb_agg = CustomerFeedback.objects.filter(organization=org).aggregate(
            avg_rating=Avg("overall_rating"), total=Count("id")
        )
        open_complaints = CustomerComplaint.objects.filter(organization=org).exclude(
            status__in=[CustomerComplaint.Status.RESOLVED, CustomerComplaint.Status.CLOSED]
        ).count()
        return Response(
            {
                "total_customers": total_customers,
                "repeat_customers": repeat_customers,
                "repeat_purchase_rate": round((repeat_customers / total_customers) * 100, 2)
                if total_customers
                else 0.0,
                "loyalty_points_outstanding": loyalty_agg["outstanding"] or 0,
                "loyalty_points_issued": loyalty_agg["issued"] or 0,
                "loyalty_points_redeemed": loyalty_agg["redeemed"] or 0,
                "average_feedback_rating": round(float(fb_agg["avg_rating"] or 0.0), 2),
                "total_feedback": fb_agg["total"] or 0,
                "open_complaints": open_complaints,
                "coupon_redemptions": CouponRedemption.objects.filter(organization=org).count(),
                "campaign_deliveries_sent": CampaignDelivery.objects.filter(
                    campaign__organization=org, status=CampaignDelivery.Status.SENT
                ).count(),
            }
        )
