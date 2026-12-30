from datetime import date, timedelta
from decimal import Decimal
from django.test import TestCase
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.inventory.consumption_services import (
    consume_inventory_for_order,
    reverse_consumption_for_order,
)
from apps.inventory.models import (
    InventoryAlert,
    InventoryBalance,
    InventoryBatch,
    InventoryConsumption,
    InventoryItemProfile,
    InventoryLocation,
    InventorySettings,
    PurchaseOrder,
    StockAdjustment,
    StockMovement,
    StockTransfer,
    Supplier,
    WastageRecord,
)
from apps.inventory.procurement_services import (
    create_purchase_order,
    create_stock_adjustment,
    create_stock_transfer,
    post_goods_received_note,
    record_wastage,
    transition_purchase_order,
    transition_stock_adjustment,
    transition_stock_transfer,
    update_batch_status,
)
from apps.inventory.services import (
    convert_inventory_quantity,
    evaluate_expiring_batches,
    post_stock_movement,
    reverse_stock_movement,
)
from apps.kitchen.models import KitchenStation
from apps.kitchen.services import update_kitchen_item_status
from apps.menu.models import Ingredient, Recipe, RecipeIngredient
from apps.organizations.models import Branch, Organization, OrganizationMembership, Restaurant
from apps.pos.models import MenuCategory, MenuItem, Order
from apps.pos.services import create_pos_order, process_order_refund, record_order_payments, transition_order_status
from apps.workspace.models import OperationalNotification


class InventoryPhase12Tests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="inv_owner@restora.test",
            password="StrongPassword!123",
            full_name="Inv Owner",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
        )
        self.manager = User.objects.create_user(
            email="inv_mgr@restora.test",
            password="StrongPassword!123",
            full_name="Inv Manager",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
        )
        self.org = Organization.objects.create(
            name="Restora Kitchens",
            slug="restora-kitchens",
            organization_code="RK01",
            owner=self.owner,
            status="active",
        )
        OrganizationMembership.objects.create(
            organization=self.org, user=self.owner, is_owner=True, status="active"
        )
        OrganizationMembership.objects.create(
            organization=self.org, user=self.manager, is_owner=False, status="active"
        )
        self.restaurant = Restaurant.objects.create(
            organization=self.org, name="Bistro One", slug="bistro-one"
        )
        self.branch_a = Branch.objects.create(
            organization=self.org, restaurant=self.restaurant, name="Downtown", code="DT1", timezone="UTC"
        )
        self.branch_b = Branch.objects.create(
            organization=self.org, restaurant=self.restaurant, name="Uptown", code="UT1", timezone="UTC"
        )
        self.loc_a = InventoryLocation.objects.create(
            organization=self.org,
            restaurant=self.restaurant,
            branch=self.branch_a,
            name="Main Store",
            code="MAIN-A",
            is_default=True,
        )
        self.loc_b = InventoryLocation.objects.create(
            organization=self.org,
            restaurant=self.restaurant,
            branch=self.branch_b,
            name="Uptown Store",
            code="MAIN-B",
            is_default=True,
        )
        self.supplier = Supplier.objects.create(
            organization=self.org, name="Fresh Farms", code="SUP-FF"
        )
        self.chicken = Ingredient.objects.create(
            organization=self.org, name="Chicken Breast", code="ING-CHK", base_unit="g", category="Protein"
        )
        InventoryItemProfile.objects.create(
            organization=self.org,
            ingredient=self.chicken,
            purchase_unit="kg",
            stock_unit="g",
            min_stock_threshold=Decimal("500.0000"),
            reorder_quantity=Decimal("2000.0000"),
            expiry_tracking_enabled=True,
        )
        self.bun = Ingredient.objects.create(
            organization=self.org, name="Burger Bun", code="ING-BUN", base_unit="pcs", category="Bakery"
        )
        InventoryItemProfile.objects.create(
            organization=self.org,
            ingredient=self.bun,
            purchase_unit="box",
            stock_unit="pcs",
            custom_purchase_to_stock_factor=Decimal("12.0000"),
            min_stock_threshold=Decimal("10.0000"),
            reorder_quantity=Decimal("24.0000"),
        )

    def test_unit_conversion_ledger_idempotency_and_reversal(self):
        self.assertEqual(convert_inventory_quantity(self.chicken, Decimal("2"), "kg", "g"), Decimal("2000.0000"))
        self.assertEqual(convert_inventory_quantity(self.bun, Decimal("3"), "box", "pcs"), Decimal("36.0000"))
        with self.assertRaises(ValidationError):
            convert_inventory_quantity(self.chicken, Decimal("1"), "l", "g")

        mv1, dup1 = post_stock_movement(
            organization=self.org,
            branch=self.branch_a,
            location=self.loc_a,
            ingredient=self.chicken,
            movement_type=StockMovement.MovementType.INITIAL_STOCK,
            quantity=Decimal("1.5"),
            unit="kg",
            user=self.owner,
            unit_cost=Decimal("0.50"),
            idempotency_key="init-chk-1",
        )
        self.assertFalse(dup1)
        mv_dup, dup2 = post_stock_movement(
            organization=self.org,
            branch=self.branch_a,
            location=self.loc_a,
            ingredient=self.chicken,
            movement_type=StockMovement.MovementType.INITIAL_STOCK,
            quantity=Decimal("1.5"),
            unit="kg",
            user=self.owner,
            idempotency_key="init-chk-1",
        )
        self.assertTrue(dup2)
        self.assertEqual(mv1.id, mv_dup.id)

        bal = InventoryBalance.objects.get(location=self.loc_a, ingredient=self.chicken)
        self.assertEqual(bal.on_hand_quantity, Decimal("1500.0000"))

        with self.assertRaises(ValidationError):
            post_stock_movement(
                organization=self.org,
                branch=self.branch_a,
                location=self.loc_a,
                ingredient=self.chicken,
                movement_type=StockMovement.MovementType.WASTAGE,
                quantity=Decimal("-2000"),
                unit="g",
                user=self.owner,
            )

        rev = reverse_stock_movement(movement=mv1, user=self.owner, reason="Test reversal")
        bal.refresh_from_db()
        self.assertEqual(bal.on_hand_quantity, Decimal("0.0000"))
        self.assertEqual(rev.reversal_of_id, mv1.id)

    def test_adjustment_separation_of_duties_and_posting(self):
        post_stock_movement(
            organization=self.org,
            branch=self.branch_a,
            location=self.loc_a,
            ingredient=self.bun,
            movement_type=StockMovement.MovementType.INITIAL_STOCK,
            quantity=Decimal("24"),
            unit="pcs",
            user=self.owner,
            unit_cost=Decimal("1.00"),
        )
        adj = create_stock_adjustment(
            organization=self.org,
            branch=self.branch_a,
            location=self.loc_a,
            user=self.owner,
            adjustment_type=StockAdjustment.AdjustmentType.PHYSICAL_COUNT,
            reason="Evening physical count",
            items_data=[{"ingredient_id": str(self.bun.id), "counted_quantity": "20"}],
        )
        transition_stock_adjustment(adjustment=adj, action="submit", user=self.owner)
        with self.assertRaises(PermissionDenied):
            transition_stock_adjustment(adjustment=adj, action="approve", user=self.owner)

        posted = transition_stock_adjustment(adjustment=adj, action="approve", user=self.manager)
        self.assertEqual(posted.status, StockAdjustment.Status.POSTED)
        bal = InventoryBalance.objects.get(location=self.loc_a, ingredient=self.bun)
        self.assertEqual(bal.on_hand_quantity, Decimal("20.0000"))

    def test_po_partial_grn_rejected_goods_and_fifo_valuation(self):
        InventorySettings.objects.create(
            organization=self.org, default_costing_method=InventorySettings.CostingMethod.FIFO
        )
        po = create_purchase_order(
            organization=self.org,
            branch=self.branch_a,
            location=self.loc_a,
            supplier=self.supplier,
            user=self.owner,
            order_date=date.today(),
            items_data=[
                {
                    "ingredient_id": str(self.chicken.id),
                    "requested_quantity": "5",
                    "purchase_unit": "kg",
                    "unit_price": "200.00",
                }
            ],
        )
        self.assertEqual(po.grand_total, Decimal("1000.00"))
        # Creating/approving PO does NOT increase on-hand stock
        transition_purchase_order(po=po, action="approve", user=self.manager)
        transition_purchase_order(po=po, action="send", user=self.owner)
        bal = InventoryBalance.objects.get(location=self.loc_a, ingredient=self.chicken)
        self.assertEqual(bal.on_hand_quantity, Decimal("0.0000"))
        self.assertEqual(bal.incoming_quantity, Decimal("5000.0000"))

        po_item = po.items.first()
        # Partial GRN: 3 kg received, 2 kg accepted, 1 kg rejected
        grn1, _ = post_goods_received_note(
            organization=self.org,
            branch=self.branch_a,
            location=self.loc_a,
            supplier=self.supplier,
            purchase_order=po,
            user=self.owner,
            received_date=date.today(),
            items_data=[
                {
                    "po_item_id": str(po_item.id),
                    "ingredient_id": str(self.chicken.id),
                    "purchase_unit": "kg",
                    "received_quantity": "3",
                    "accepted_quantity": "2",
                    "rejected_quantity": "1",
                    "unit_cost": "200.00",
                    "batch_number": "CHK-B1",
                    "expiry_date": (date.today() + timedelta(days=5)).isoformat(),
                }
            ],
        )
        po.refresh_from_db()
        bal.refresh_from_db()
        self.assertEqual(po.status, PurchaseOrder.Status.PARTIALLY_RECEIVED)
        self.assertEqual(bal.on_hand_quantity, Decimal("2000.0000"))
        self.assertEqual(bal.total_value, Decimal("400.00"))

        # Over-receive without permission fails
        with self.assertRaises(ValidationError):
            post_goods_received_note(
                organization=self.org,
                branch=self.branch_a,
                location=self.loc_a,
                supplier=self.supplier,
                purchase_order=po,
                user=self.owner,
                received_date=date.today(),
                items_data=[
                    {
                        "po_item_id": str(po_item.id),
                        "ingredient_id": str(self.chicken.id),
                        "purchase_unit": "kg",
                        "received_quantity": "4",
                        "accepted_quantity": "4",
                        "unit_cost": "300.00",
                    }
                ],
            )

        # Complete remaining 3 kg at higher price 300/kg
        post_goods_received_note(
            organization=self.org,
            branch=self.branch_a,
            location=self.loc_a,
            supplier=self.supplier,
            purchase_order=po,
            user=self.owner,
            received_date=date.today(),
            items_data=[
                {
                    "po_item_id": str(po_item.id),
                    "ingredient_id": str(self.chicken.id),
                    "purchase_unit": "kg",
                    "received_quantity": "3",
                    "accepted_quantity": "3",
                    "unit_cost": "300.00",
                    "batch_number": "CHK-B2",
                    "expiry_date": (date.today() + timedelta(days=10)).isoformat(),
                }
            ],
        )
        po.refresh_from_db()
        bal.refresh_from_db()
        self.assertEqual(po.status, PurchaseOrder.Status.FULLY_RECEIVED)
        self.assertEqual(bal.on_hand_quantity, Decimal("5000.0000"))
        self.assertEqual(bal.total_value, Decimal("1300.00"))

        # Consume 2500g under FIFO: 2000g @ 0.20 (400) + 500g @ 0.30 (150) = 550 cost
        mv_out, _ = post_stock_movement(
            organization=self.org,
            branch=self.branch_a,
            location=self.loc_a,
            ingredient=self.chicken,
            movement_type=StockMovement.MovementType.RECIPE_CONSUMPTION,
            quantity=Decimal("-2500"),
            unit="g",
            user=self.owner,
        )
        self.assertEqual(mv_out.total_value, Decimal("550.00"))
        bal.refresh_from_db()
        self.assertEqual(bal.total_value, Decimal("750.00"))

    def test_cross_branch_transfer_preserves_total_stock(self):
        post_stock_movement(
            organization=self.org,
            branch=self.branch_a,
            location=self.loc_a,
            ingredient=self.bun,
            movement_type=StockMovement.MovementType.INITIAL_STOCK,
            quantity=Decimal("50"),
            unit="pcs",
            user=self.owner,
            unit_cost=Decimal("2.00"),
        )
        trf = create_stock_transfer(
            organization=self.org,
            source_branch=self.branch_a,
            source_location=self.loc_a,
            destination_branch=self.branch_b,
            destination_location=self.loc_b,
            user=self.owner,
            items_data=[{"ingredient_id": str(self.bun.id), "requested_quantity": "20", "unit": "pcs"}],
        )
        transition_stock_transfer(transfer=trf, action="submit", user=self.owner)
        transition_stock_transfer(transfer=trf, action="approve", user=self.manager)
        transition_stock_transfer(transfer=trf, action="dispatch", user=self.owner)

        bal_a = InventoryBalance.objects.get(location=self.loc_a, ingredient=self.bun)
        self.assertEqual(bal_a.on_hand_quantity, Decimal("30.0000"))

        trf_item = trf.items.first()
        transition_stock_transfer(
            transfer=trf,
            action="receive",
            user=self.manager,
            received_items=[{"item_id": str(trf_item.id), "received_quantity": "15", "rejected_quantity": "0"}],
        )
        trf.refresh_from_db()
        self.assertEqual(trf.status, StockTransfer.Status.PARTIALLY_RECEIVED)
        bal_b = InventoryBalance.objects.get(location=self.loc_b, ingredient=self.bun)
        self.assertEqual(bal_b.on_hand_quantity, Decimal("15.0000"))

    def test_kds_recipe_consumption_cancellation_reversal_and_refund_policy(self):
        # Initial stock: 2000g chicken, 20 buns
        post_stock_movement(
            organization=self.org,
            branch=self.branch_a,
            location=self.loc_a,
            ingredient=self.chicken,
            movement_type=StockMovement.MovementType.INITIAL_STOCK,
            quantity=Decimal("2000"),
            unit="g",
            user=self.owner,
            unit_cost=Decimal("0.40"),
        )
        post_stock_movement(
            organization=self.org,
            branch=self.branch_a,
            location=self.loc_a,
            ingredient=self.bun,
            movement_type=StockMovement.MovementType.INITIAL_STOCK,
            quantity=Decimal("20"),
            unit="pcs",
            user=self.owner,
            unit_cost=Decimal("1.50"),
        )

        cat = MenuCategory.objects.create(
            organization=self.org, restaurant=self.restaurant, name="Burgers"
        )
        burger = MenuItem.objects.create(
            organization=self.org,
            restaurant=self.restaurant,
            category=cat,
            name="Chicken Burger",
            base_price=Decimal("250.00"),
        )
        recipe = Recipe.objects.create(
            organization=self.org, menu_item=burger, name="Chicken Burger Recipe", yield_quantity=Decimal("1.00")
        )
        RecipeIngredient.objects.create(
            recipe=recipe, ingredient=self.chicken, quantity=Decimal("150.000"), unit="g"
        )
        RecipeIngredient.objects.create(
            recipe=recipe, ingredient=self.bun, quantity=Decimal("1.000"), unit="pcs"
        )
        KitchenStation.objects.create(
            organization=self.org,
            restaurant=self.restaurant,
            branch=self.branch_a,
            name="Grill",
            code="GRILL",
            is_default=True,
        )

        order, _ = create_pos_order(
            org=self.org,
            restaurant=self.restaurant,
            branch=self.branch_a,
            user=self.owner,
            data={"items": [{"menu_item_id": str(burger.id), "quantity": 2}], "place_immediately": True},
        )
        # Default trigger is kitchen_start, so placing order should NOT deduct yet
        bal_chk = InventoryBalance.objects.get(location=self.loc_a, ingredient=self.chicken)
        self.assertEqual(bal_chk.on_hand_quantity, Decimal("2000.0000"))

        k_item = order.kitchen_tickets.first().items.first()
        update_kitchen_item_status(item=k_item, action="start", user=self.owner)
        # Retrying ready should NOT deduct again (idempotent per order_item)
        update_kitchen_item_status(item=k_item, action="ready", user=self.owner)

        bal_chk.refresh_from_db()
        bal_bun = InventoryBalance.objects.get(location=self.loc_a, ingredient=self.bun)
        self.assertEqual(bal_chk.on_hand_quantity, Decimal("1700.0000"))
        self.assertEqual(bal_bun.on_hand_quantity, Decimal("18.0000"))
        self.assertEqual(InventoryConsumption.objects.filter(order=order).count(), 1)

        # Refund must NOT auto-restore stock
        record_order_payments(
            order=order,
            payments_data=[{"method": "cash", "amount": str(order.total_amount)}],
            user=self.owner,
        )
        process_order_refund(order=order, amount=Decimal("100.00"), reason="Customer complaint", user=self.owner)
        bal_chk.refresh_from_db()
        self.assertEqual(bal_chk.on_hand_quantity, Decimal("1700.0000"))

        # Test order cancellation reversal on a fresh order with order_placed trigger
        settings_obj = InventorySettings.objects.get(organization=self.org)
        settings_obj.consumption_trigger = InventorySettings.ConsumptionTrigger.ORDER_PLACED
        settings_obj.save()

        order2, _ = create_pos_order(
            org=self.org,
            restaurant=self.restaurant,
            branch=self.branch_a,
            user=self.owner,
            data={"items": [{"menu_item_id": str(burger.id), "quantity": 1}], "place_immediately": True},
        )
        bal_chk.refresh_from_db()
        self.assertEqual(bal_chk.on_hand_quantity, Decimal("1550.0000"))
        transition_order_status(order=order2, new_status=Order.Status.CANCELLED, user=self.owner, reason="Mistake")
        bal_chk.refresh_from_db()
        self.assertEqual(bal_chk.on_hand_quantity, Decimal("1700.0000"))

    def test_low_stock_alert_deduplication_and_cross_tenant_isolation(self):
        post_stock_movement(
            organization=self.org,
            branch=self.branch_a,
            location=self.loc_a,
            ingredient=self.bun,
            movement_type=StockMovement.MovementType.INITIAL_STOCK,
            quantity=Decimal("12"),
            unit="pcs",
            user=self.owner,
            unit_cost=Decimal("1.00"),
        )
        # Drop to 8 <= threshold 10 -> triggers 1 low stock alert + 1 notification
        record_wastage(
            organization=self.org,
            branch=self.branch_a,
            location=self.loc_a,
            ingredient=self.bun,
            quantity=Decimal("4"),
            unit="pcs",
            reason=WastageRecord.Reason.SPOILAGE,
            user=self.owner,
        )
        # Drop again to 6 -> must NOT duplicate active alert
        record_wastage(
            organization=self.org,
            branch=self.branch_a,
            location=self.loc_a,
            ingredient=self.bun,
            quantity=Decimal("2"),
            unit="pcs",
            reason=WastageRecord.Reason.DAMAGED,
            user=self.owner,
        )
        self.assertEqual(
            InventoryAlert.objects.filter(
                ingredient=self.bun, status=InventoryAlert.Status.ACTIVE
            ).count(),
            1,
        )
        self.assertEqual(
            OperationalNotification.objects.filter(
                organization=self.org, category=OperationalNotification.Category.INVENTORY
            ).count(),
            1,
        )

        # Cross-tenant isolation check via API
        other_user = User.objects.create_user(
            email="outsider_inv@restora.test",
            password="StrongPassword!123",
            access_level=User.AccessLevel.ORGANIZATION_ADMIN,
        )
        other_org = Organization.objects.create(
            name="Other Org", slug="other-org-inv", organization_code="OO9", owner=other_user, status="active"
        )
        OrganizationMembership.objects.create(
            organization=other_org, user=other_user, is_owner=True, status="active"
        )
        client = APIClient()
        client.force_authenticate(user=other_user)
        resp = client.get(f"/api/v1/inventory/balances/?organization={self.org.id}")
        self.assertEqual(resp.status_code, 403)
