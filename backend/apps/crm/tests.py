from decimal import Decimal
from django.test import TestCase
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.crm.loyalty_services import (
    award_loyalty_points_for_order,
    claim_loyalty_reward,
    dispatch_marketing_campaign,
    get_or_create_loyalty_program,
)
from apps.crm.models import (
    CampaignDelivery,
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
)
from apps.crm.services import (
    anonymize_customer,
    build_customer_360,
    merge_customers,
    refresh_segment_membership,
    resolve_or_create_customer,
    update_customer_consent,
)
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
from apps.pos.models import Coupon, Discount, MenuCategory, MenuItem, Order
from apps.pos.services import create_pos_order, process_order_refund, record_order_payments, transition_order_status


class CrmPhase13Tests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="crm_owner@restora.test",
            password="StrongPassword!123",
            full_name="CRM Owner",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
        )
        self.org = Organization.objects.create(
            name="Restora CRM Group",
            slug="restora-crm-group",
            organization_code="CRM1",
            owner=self.owner,
            status="active",
        )
        OrganizationMembership.objects.create(
            organization=self.org, user=self.owner, is_owner=True, status="active"
        )
        self.restaurant = Restaurant.objects.create(
            organization=self.org, name="CRM Bistro", slug="crm-bistro"
        )
        self.branch = Branch.objects.create(
            organization=self.org, restaurant=self.restaurant, name="Main", code="M1", timezone="UTC"
        )
        self.cat = MenuCategory.objects.create(
            organization=self.org, restaurant=self.restaurant, name="Mains"
        )
        self.item = MenuItem.objects.create(
            organization=self.org,
            restaurant=self.restaurant,
            category=self.cat,
            name="Truffle Pasta",
            base_price=Decimal("500.00"),
        )

    def test_identity_resolution_merge_and_anonymization(self):
        c1, created1 = resolve_or_create_customer(
            organization=self.org,
            full_name="Aarav Mehta",
            phone="+91 98765-43210",
            email="AARAV@Example.com",
        )
        self.assertTrue(created1)
        self.assertEqual(c1.phone, "+919876543210")
        self.assertEqual(c1.email, "aarav@example.com")

        # Duplicate phone resolves to existing customer
        c1_dup, created_dup = resolve_or_create_customer(
            organization=self.org,
            full_name="Aarav M",
            phone="+919876543210",
        )
        self.assertFalse(created_dup)
        self.assertEqual(c1.id, c1_dup.id)

        c2, _ = resolve_or_create_customer(
            organization=self.org,
            full_name="Aarav Secondary",
            email="aarav2@example.com",
        )
        create_pos_order(
            org=self.org,
            restaurant=self.restaurant,
            branch=self.branch,
            user=self.owner,
            data={"items": [{"menu_item_id": str(self.item.id), "quantity": 1}], "customer_id": str(c2.id)},
        )
        merge_log = merge_customers(source_customer=c2, target_customer=c1, user=self.owner)
        self.assertEqual(merge_log.summary["orders_moved"], 1)
        c2.refresh_from_db()
        self.assertEqual(c2.status, Customer.Status.MERGED)
        self.assertEqual(Order.objects.filter(customer=c1).count(), 1)

        anonymize_customer(customer=c1, user=self.owner)
        c1.refresh_from_db()
        self.assertEqual(c1.status, Customer.Status.ANONYMIZED)
        self.assertEqual(c1.phone, "")

    def test_loyalty_earn_idempotency_refund_reversal_and_reward_claim(self):
        prog = get_or_create_loyalty_program(self.org)
        prog.points_per_unit = 1
        prog.currency_unit_amount = Decimal("100.00")
        prog.save()

        gold = LoyaltyTier.objects.create(
            program=prog, name="Gold", min_spend=Decimal("400.00"), earn_multiplier=Decimal("1.00"), sort_order=1
        )
        reward = LoyaltyReward.objects.create(
            organization=self.org,
            program=prog,
            name="Free Dessert",
            reward_type=LoyaltyReward.RewardType.FREE_ITEM,
            points_cost=5,
        )

        cust, _ = resolve_or_create_customer(
            organization=self.org, full_name="Priya Sharma", phone="+919900112233"
        )
        order, _ = create_pos_order(
            org=self.org,
            restaurant=self.restaurant,
            branch=self.branch,
            user=self.owner,
            data={
                "items": [{"menu_item_id": str(self.item.id), "quantity": 2}],
                "customer_id": str(cust.id),
                "place_immediately": True,
            },
        )
        # Subtotal 1000 -> PAID awards 10 points (and upgrades to Gold tier)
        record_order_payments(
            order=order,
            payments_data=[{"method": "card", "amount": str(order.total_amount)}],
            user=self.owner,
        )
        # Re-calling award must be idempotent
        award_loyalty_points_for_order(order=order, user=self.owner)

        acct = CustomerLoyaltyAccount.objects.get(customer=cust)
        self.assertEqual(acct.points_balance, 10)
        self.assertEqual(acct.tier_id, gold.id)

        # Claim 5-pt reward -> balance 5
        redemption = claim_loyalty_reward(customer=cust, reward=reward, user=self.owner)
        acct.refresh_from_db()
        self.assertEqual(acct.points_balance, 5)
        self.assertTrue(redemption.redemption_code.startswith("RWD-"))

        # Proportional 50% refund reverses 5 points -> balance 0
        process_order_refund(
            order=order, amount=Decimal("500.00"), reason="Half refund", user=self.owner
        )
        acct.refresh_from_db()
        self.assertEqual(acct.points_balance, 0)
        self.assertEqual(
            LoyaltyTransaction.objects.filter(
                order=order, transaction_type=LoyaltyTransaction.TransactionType.REFUND_REVERSAL
            ).count(),
            1,
        )

    def test_coupon_crm_per_customer_limit_and_pos_integration(self):
        disc = Discount.objects.create(
            organization=self.org,
            name="Welcome 10%",
            discount_type=Discount.Type.PERCENTAGE,
            value=Decimal("10.00"),
        )
        coupon = Coupon.objects.create(organization=self.org, code="WELCOME10", discount=disc)
        CouponRule.objects.create(coupon=coupon, per_customer_limit=1)

        cust, _ = resolve_or_create_customer(
            organization=self.org, full_name="Rohan", phone="+919811223344"
        )
        o1, _ = create_pos_order(
            org=self.org,
            restaurant=self.restaurant,
            branch=self.branch,
            user=self.owner,
            data={
                "items": [{"menu_item_id": str(self.item.id), "quantity": 1}],
                "customer_id": str(cust.id),
                "coupon_code": "WELCOME10",
            },
        )
        self.assertEqual(o1.discount_total, Decimal("50.00"))

        with self.assertRaises(ValidationError):
            create_pos_order(
                org=self.org,
                restaurant=self.restaurant,
                branch=self.branch,
                user=self.owner,
                data={
                    "items": [{"menu_item_id": str(self.item.id), "quantity": 1}],
                    "customer_id": str(cust.id),
                    "coupon_code": "WELCOME10",
                },
            )

    def test_segmentation_and_marketing_consent_enforcement(self):
        c_consented, _ = resolve_or_create_customer(
            organization=self.org, full_name="Consented VIP", phone="+919111111111", email="vip@test.com"
        )
        c_unconsented, _ = resolve_or_create_customer(
            organization=self.org, full_name="No Consent VIP", phone="+919222222222", email="no@test.com"
        )
        c_consented.tags = ["vip"]
        c_consented.save()
        c_unconsented.tags = ["vip"]
        c_unconsented.save()

        update_customer_consent(
            customer=c_consented,
            channel="email",
            purpose="marketing",
            is_granted=True,
            source="pos_opt_in",
            user=self.owner,
        )

        seg = CustomerSegment.objects.create(
            organization=self.org,
            name="VIP Tag Segment",
            logic_operator=CustomerSegment.LogicOp.AND,
            rules=[{"field": "tag", "op": "eq", "value": "vip"}],
        )
        count = refresh_segment_membership(seg)
        self.assertEqual(count, 2)

        camp = MarketingCampaign.objects.create(
            organization=self.org,
            name="VIP Preview",
            target_segment=seg,
            channels=["email"],
            content="Exclusive menu preview!",
            created_by=self.owner,
        )
        stats = dispatch_marketing_campaign(campaign=camp, user=self.owner)
        self.assertEqual(stats["sent"], 1)
        self.assertEqual(stats["skipped_no_consent"], 1)
        self.assertEqual(CampaignDelivery.objects.filter(campaign=camp).count(), 2)

    def test_feedback_complaints_and_cross_tenant_isolation(self):
        cust, _ = resolve_or_create_customer(
            organization=self.org, full_name="Feedback Guest", phone="+919333333333"
        )
        fb = CustomerFeedback.objects.create(
            organization=self.org, branch=self.branch, customer=cust, overall_rating=5, comment="Great food"
        )
        comp = CustomerComplaint.objects.create(
            organization=self.org,
            branch=self.branch,
            customer=cust,
            complaint_number="CMP-TEST-1",
            category=CustomerComplaint.Category.DELAYED_SERVICE,
            description="Wait time was 35 mins",
        )
        data_360 = build_customer_360(cust)
        self.assertEqual(len(data_360["feedbacks"]), 1)
        self.assertEqual(len(data_360["complaints"]), 1)
        self.assertEqual(fb.overall_rating, 5)
        self.assertEqual(comp.status, CustomerComplaint.Status.OPEN)

        outsider = User.objects.create_user(
            email="outsider_crm@restora.test",
            password="StrongPassword!123",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
        )
        other_org = Organization.objects.create(
            name="Other CRM Org", slug="other-crm-org", organization_code="OCO", owner=outsider, status="active"
        )
        OrganizationMembership.objects.create(
            organization=other_org, user=outsider, is_owner=True, status="active"
        )
        client = APIClient()
        client.force_authenticate(user=outsider)
        resp = client.get(f"/api/v1/crm/customers/?organization={self.org.id}")
        self.assertEqual(resp.status_code, 403)
