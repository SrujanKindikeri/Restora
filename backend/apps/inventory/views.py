from decimal import Decimal
from django.db.models import Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.access_control.services import user_has_org_permission
from apps.menu.models import Ingredient
from apps.organizations.models import Branch
from apps.workspace.views import _resolve_workspace_scope
from .models import (
    GoodsReceivedNote,
    InventoryAlert,
    InventoryBalance,
    InventoryBatch,
    InventoryConsumption,
    InventoryItemProfile,
    InventoryLocation,
    PurchaseOrder,
    StockAdjustment,
    StockMovement,
    StockTransfer,
    Supplier,
    SupplierIngredient,
    WastageRecord,
)
from .procurement_services import (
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
from .serializers import (
    GoodsReceivedNoteSerializer,
    InventoryAlertSerializer,
    InventoryBalanceSerializer,
    InventoryBatchSerializer,
    InventoryConsumptionSerializer,
    InventoryIngredientDetailSerializer,
    InventoryItemProfileSerializer,
    InventoryLocationSerializer,
    InventorySettingsSerializer,
    InventoryValuationSnapshotSerializer,
    PurchaseOrderSerializer,
    StockAdjustmentSerializer,
    StockMovementSerializer,
    StockTransferSerializer,
    SupplierIngredientSerializer,
    SupplierSerializer,
    WastageRecordSerializer,
)
from .services import (
    create_valuation_snapshot,
    evaluate_expiring_batches,
    get_inventory_settings,
    post_stock_movement,
    q2,
    reverse_stock_movement,
)


def _require_perm(user, org, perm_code: str):
    if not (
        user_has_org_permission(user, str(org.id), perm_code)
        or user_has_org_permission(user, str(org.id), "branch.inventory.manage")
    ):
        raise PermissionDenied(f"Missing required permission: {perm_code}")


def _resolve_branch(request, org, allowed_branch_ids, branch_param: str | None = None) -> Branch:
    bid = branch_param or request.query_params.get("branch") or request.data.get("branch")
    qs = Branch.objects.filter(organization=org)
    if allowed_branch_ids is not None:
        qs = qs.filter(id__in=allowed_branch_ids)
    branch = qs.filter(id=bid).first() if bid else qs.first()
    if not branch:
        raise ValidationError("A valid authorized branch is required.")
    return branch


class InventoryDashboardView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")

        bal_qs = InventoryBalance.objects.filter(organization=org)
        po_qs = PurchaseOrder.objects.filter(organization=org)
        alert_qs = InventoryAlert.objects.filter(
            organization=org, status__in=[InventoryAlert.Status.ACTIVE, InventoryAlert.Status.ACKNOWLEDGED]
        )
        batch_qs = InventoryBatch.objects.filter(organization=org)
        wastage_qs = WastageRecord.objects.filter(organization=org)
        mv_qs = StockMovement.objects.filter(organization=org)

        if branch_id:
            bal_qs = bal_qs.filter(branch_id=branch_id)
            po_qs = po_qs.filter(branch_id=branch_id)
            alert_qs = alert_qs.filter(branch_id=branch_id)
            batch_qs = batch_qs.filter(branch_id=branch_id)
            wastage_qs = wastage_qs.filter(branch_id=branch_id)
            mv_qs = mv_qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            bal_qs = bal_qs.filter(branch_id__in=allowed_branch_ids)
            po_qs = po_qs.filter(branch_id__in=allowed_branch_ids)
            alert_qs = alert_qs.filter(branch_id__in=allowed_branch_ids)
            batch_qs = batch_qs.filter(branch_id__in=allowed_branch_ids)
            wastage_qs = wastage_qs.filter(branch_id__in=allowed_branch_ids)
            mv_qs = mv_qs.filter(branch_id__in=allowed_branch_ids)

        total_value = bal_qs.aggregate(total=Sum("total_value"))["total"] or Decimal("0.00")
        incoming_qty = bal_qs.aggregate(total=Sum("incoming_quantity"))["total"] or Decimal("0.0000")
        wastage_val = wastage_qs.aggregate(total=Sum("estimated_cost"))["total"] or Decimal("0.00")

        return Response(
            {
                "total_inventory_value": str(q2(total_value)),
                "tracked_ingredients": Ingredient.objects.filter(organization=org, is_active=True).count(),
                "low_stock_count": alert_qs.filter(alert_type=InventoryAlert.AlertType.LOW_STOCK).count(),
                "out_of_stock_count": alert_qs.filter(alert_type=InventoryAlert.AlertType.OUT_OF_STOCK).count(),
                "pending_purchase_orders": po_qs.filter(
                    status__in=[
                        PurchaseOrder.Status.DRAFT,
                        PurchaseOrder.Status.SUBMITTED,
                        PurchaseOrder.Status.APPROVED,
                        PurchaseOrder.Status.SENT,
                        PurchaseOrder.Status.PARTIALLY_RECEIVED,
                    ]
                ).count(),
                "incoming_stock_quantity": str(incoming_qty),
                "expiring_soon_count": batch_qs.filter(status=InventoryBatch.Status.EXPIRING_SOON).count(),
                "expired_batches_count": batch_qs.filter(status=InventoryBatch.Status.EXPIRED).count(),
                "wastage_value": str(q2(wastage_val)),
                "recent_movements": StockMovementSerializer(
                    mv_qs.select_related("ingredient", "location", "branch", "created_by")[:12], many=True
                ).data,
                "active_alerts": InventoryAlertSerializer(
                    alert_qs.select_related("ingredient", "location", "branch")[:10], many=True
                ).data,
            }
        )


class InventorySettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")
        return Response(InventorySettingsSerializer(get_inventory_settings(org)).data)

    def patch(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.manage_settings")
        settings_obj = get_inventory_settings(org)
        ser = InventorySettingsSerializer(settings_obj, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)


class InventoryLocationListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")
        qs = InventoryLocation.objects.filter(organization=org).select_related("branch")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(InventoryLocationSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.manage_locations")
        branch = _resolve_branch(request, org, allowed_branch_ids)
        ser = InventoryLocationSerializer(data={**request.data, "branch": str(branch.id)})
        ser.is_valid(raise_exception=True)
        loc = ser.save(organization=org, restaurant=branch.restaurant, branch=branch)
        return Response(InventoryLocationSerializer(loc).data, status=status.HTTP_201_CREATED)


class InventoryIngredientsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")
        qs = Ingredient.objects.filter(organization=org).select_related("inventory_profile")
        return Response(InventoryIngredientDetailSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.manage_ingredients")
        ing_id = request.data.get("ingredient_id")
        if ing_id:
            ing = Ingredient.objects.filter(id=ing_id, organization=org).first()
            if not ing:
                raise ValidationError("Ingredient not found.")
        else:
            ing = Ingredient.objects.create(
                organization=org,
                name=request.data["name"],
                code=request.data["code"],
                base_unit=request.data.get("base_unit", "g"),
                category=request.data.get("category", ""),
                cost_per_base_unit=request.data.get("cost_per_base_unit") or None,
                allergen=request.data.get("allergen", ""),
            )
        profile, _ = InventoryItemProfile.objects.get_or_create(
            ingredient=ing,
            defaults={
                "organization": org,
                "stock_unit": ing.base_unit,
                "purchase_unit": ing.base_unit,
            },
        )
        ser = InventoryItemProfileSerializer(profile, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(InventoryIngredientDetailSerializer(ing).data, status=status.HTTP_201_CREATED)


class InventoryBalancesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")
        qs = InventoryBalance.objects.filter(organization=org).select_related(
            "ingredient", "ingredient__inventory_profile", "location", "branch"
        )
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        loc_id = request.query_params.get("location")
        if loc_id:
            qs = qs.filter(location_id=loc_id)
        return Response(InventoryBalanceSerializer(qs, many=True).data)


class StockMovementListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view_movements")
        qs = StockMovement.objects.filter(organization=org).select_related(
            "ingredient", "location", "branch", "created_by"
        )
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        mtype = request.query_params.get("movement_type")
        if mtype:
            qs = qs.filter(movement_type=mtype)
        return Response(StockMovementSerializer(qs[:200], many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.create_adjustment")
        branch = _resolve_branch(request, org, allowed_branch_ids)
        location = InventoryLocation.objects.filter(
            id=request.data.get("location"), branch=branch
        ).first()
        ing = Ingredient.objects.filter(id=request.data.get("ingredient"), organization=org).first()
        if not location or not ing:
            raise ValidationError("Valid location and ingredient are required.")
        mv, _ = post_stock_movement(
            organization=org,
            branch=branch,
            location=location,
            ingredient=ing,
            movement_type=request.data.get("movement_type", StockMovement.MovementType.INITIAL_STOCK),
            quantity=Decimal(str(request.data["quantity"])),
            unit=request.data.get("unit") or ing.base_unit,
            user=request.user,
            unit_cost=Decimal(str(request.data["unit_cost"])) if request.data.get("unit_cost") else None,
            idempotency_key=request.data.get("idempotency_key") or None,
            reason=request.data.get("reason", "Manual ledger entry"),
            notes=request.data.get("notes", ""),
        )
        return Response(StockMovementSerializer(mv).data, status=status.HTTP_201_CREATED)


class StockMovementReverseView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, movement_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.approve_adjustment")
        mv = StockMovement.objects.filter(id=movement_id, organization=org).first()
        if not mv:
            raise PermissionDenied("Movement not found.")
        rev = reverse_stock_movement(
            movement=mv, user=request.user, reason=request.data.get("reason", "Manual reversal")
        )
        return Response(StockMovementSerializer(rev).data, status=status.HTTP_201_CREATED)


class StockAdjustmentListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")
        qs = StockAdjustment.objects.filter(organization=org).prefetch_related("items__ingredient").select_related(
            "location", "branch"
        )
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(StockAdjustmentSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.create_adjustment")
        branch = _resolve_branch(request, org, allowed_branch_ids)
        loc = InventoryLocation.objects.filter(id=request.data.get("location"), branch=branch).first()
        if not loc:
            raise ValidationError("Valid location is required.")
        adj = create_stock_adjustment(
            organization=org,
            branch=branch,
            location=loc,
            user=request.user,
            adjustment_type=request.data.get("adjustment_type", StockAdjustment.AdjustmentType.MANUAL),
            reason=request.data.get("reason", "Stock count adjustment"),
            items_data=request.data.get("items", []),
            notes=request.data.get("notes", ""),
        )
        return Response(StockAdjustmentSerializer(adj).data, status=status.HTTP_201_CREATED)


class StockAdjustmentActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, adjustment_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        perm = (
            "inventory.approve_adjustment"
            if action_name in ("approve", "reject", "post")
            else "inventory.create_adjustment"
        )
        _require_perm(request.user, org, perm)
        adj = StockAdjustment.objects.filter(id=adjustment_id, organization=org).first()
        if not adj:
            raise PermissionDenied("Adjustment not found.")
        updated = transition_stock_adjustment(
            adjustment=adj, action=action_name, user=request.user, notes=request.data.get("notes", "")
        )
        return Response(StockAdjustmentSerializer(updated).data)


class SupplierListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")
        return Response(SupplierSerializer(Supplier.objects.filter(organization=org), many=True).data)

    def post(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.manage_suppliers")
        ser = SupplierSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        sup = ser.save(organization=org)
        return Response(SupplierSerializer(sup).data, status=status.HTTP_201_CREATED)


class SupplierDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, supplier_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.manage_suppliers")
        sup = Supplier.objects.filter(id=supplier_id, organization=org).first()
        if not sup:
            raise PermissionDenied("Supplier not found.")
        ser = SupplierSerializer(sup, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)

    def post(self, request, supplier_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.manage_suppliers")
        sup = Supplier.objects.filter(id=supplier_id, organization=org).first()
        ing = Ingredient.objects.filter(id=request.data.get("ingredient_id"), organization=org).first()
        if not sup or not ing:
            raise ValidationError("Valid supplier and ingredient required.")
        link, _ = SupplierIngredient.objects.update_or_create(
            supplier=sup,
            ingredient=ing,
            defaults={
                "organization": org,
                "supplier_sku": request.data.get("supplier_sku", ""),
                "purchase_unit": request.data.get("purchase_unit", ing.base_unit),
                "last_unit_price": request.data.get("last_unit_price") or None,
                "is_preferred": bool(request.data.get("is_preferred", False)),
            },
        )
        return Response(SupplierIngredientSerializer(link).data, status=status.HTTP_201_CREATED)


class PurchaseOrderListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")
        qs = PurchaseOrder.objects.filter(organization=org).prefetch_related("items__ingredient").select_related(
            "supplier", "branch", "delivery_location"
        )
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(PurchaseOrderSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.create_purchase_order")
        branch = _resolve_branch(request, org, allowed_branch_ids)
        loc = InventoryLocation.objects.filter(
            id=request.data.get("delivery_location"), branch=branch
        ).first()
        sup = Supplier.objects.filter(id=request.data.get("supplier"), organization=org).first()
        if not loc or not sup:
            raise ValidationError("Valid delivery location and supplier are required.")
        po = create_purchase_order(
            organization=org,
            branch=branch,
            location=loc,
            supplier=sup,
            user=request.user,
            order_date=request.data.get("order_date") or timezone.localdate(),
            expected_delivery_date=request.data.get("expected_delivery_date") or None,
            items_data=request.data.get("items", []),
            notes=request.data.get("notes", ""),
        )
        return Response(PurchaseOrderSerializer(po).data, status=status.HTTP_201_CREATED)


class PurchaseOrderActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, po_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        perm = (
            "inventory.approve_purchase_order"
            if action_name in ("approve", "cancel", "close")
            else "inventory.create_purchase_order"
        )
        _require_perm(request.user, org, perm)
        po = PurchaseOrder.objects.filter(id=po_id, organization=org).first()
        if not po:
            raise PermissionDenied("Purchase order not found.")
        updated = transition_purchase_order(po=po, action=action_name, user=request.user)
        return Response(PurchaseOrderSerializer(updated).data)


class GoodsReceivedListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")
        qs = GoodsReceivedNote.objects.filter(organization=org).prefetch_related("items__ingredient").select_related(
            "supplier", "location", "purchase_order"
        )
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(GoodsReceivedNoteSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.receive_goods")
        branch = _resolve_branch(request, org, allowed_branch_ids)
        loc = InventoryLocation.objects.filter(id=request.data.get("location"), branch=branch).first()
        sup = Supplier.objects.filter(id=request.data.get("supplier"), organization=org).first()
        po = None
        if request.data.get("purchase_order"):
            po = PurchaseOrder.objects.filter(id=request.data["purchase_order"], organization=org).first()
        if not loc or not sup:
            raise ValidationError("Valid location and supplier are required.")
        allow_over = bool(request.data.get("allow_over_receive", False))
        if allow_over:
            _require_perm(request.user, org, "inventory.approve_purchase_order")
        grn, _ = post_goods_received_note(
            organization=org,
            branch=branch,
            location=loc,
            supplier=sup,
            user=request.user,
            received_date=request.data.get("received_date") or timezone.localdate(),
            items_data=request.data.get("items", []),
            purchase_order=po,
            supplier_invoice_number=request.data.get("supplier_invoice_number", ""),
            notes=request.data.get("notes", ""),
            idempotency_key=request.data.get("idempotency_key") or None,
            allow_over_receive=allow_over,
        )
        return Response(GoodsReceivedNoteSerializer(grn).data, status=status.HTTP_201_CREATED)


class InventoryBatchListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")
        qs = InventoryBatch.objects.filter(organization=org).select_related(
            "ingredient", "location", "supplier"
        )
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(InventoryBatchSerializer(qs, many=True).data)


class InventoryBatchActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, batch_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.record_wastage")
        batch = InventoryBatch.objects.filter(id=batch_id, organization=org).first()
        if not batch:
            raise PermissionDenied("Batch not found.")
        updated = update_batch_status(
            batch=batch, action=action_name, user=request.user, notes=request.data.get("notes", "")
        )
        return Response(InventoryBatchSerializer(updated).data)


class StockTransferListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")
        qs = StockTransfer.objects.filter(organization=org).prefetch_related("items__ingredient").select_related(
            "source_branch", "source_location", "destination_branch", "destination_location"
        )
        return Response(StockTransferSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.manage_transfers")
        src_loc = InventoryLocation.objects.filter(
            id=request.data.get("source_location"), organization=org
        ).first()
        dst_loc = InventoryLocation.objects.filter(
            id=request.data.get("destination_location"), organization=org
        ).first()
        if not src_loc or not dst_loc:
            raise ValidationError("Valid source and destination locations are required.")
        if allowed_branch_ids is not None and str(src_loc.branch_id) not in allowed_branch_ids:
            raise PermissionDenied("Not authorized for source branch.")
        trf = create_stock_transfer(
            organization=org,
            source_branch=src_loc.branch,
            source_location=src_loc,
            destination_branch=dst_loc.branch,
            destination_location=dst_loc,
            user=request.user,
            items_data=request.data.get("items", []),
            notes=request.data.get("notes", ""),
        )
        return Response(StockTransferSerializer(trf).data, status=status.HTTP_201_CREATED)


class StockTransferActionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, transfer_id, action_name):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        perm = (
            "inventory.approve_transfers"
            if action_name in ("approve", "reject")
            else "inventory.manage_transfers"
        )
        _require_perm(request.user, org, perm)
        trf = StockTransfer.objects.filter(id=transfer_id, organization=org).first()
        if not trf:
            raise PermissionDenied("Transfer not found.")
        updated = transition_stock_transfer(
            transfer=trf,
            action=action_name,
            user=request.user,
            received_items=request.data.get("items"),
        )
        return Response(StockTransferSerializer(updated).data)


class WastageListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")
        qs = WastageRecord.objects.filter(organization=org).select_related(
            "ingredient", "location", "branch"
        )
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(WastageRecordSerializer(qs, many=True).data)

    def post(self, request):
        org, _, _, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.record_wastage")
        branch = _resolve_branch(request, org, allowed_branch_ids)
        loc = InventoryLocation.objects.filter(id=request.data.get("location"), branch=branch).first()
        ing = Ingredient.objects.filter(id=request.data.get("ingredient"), organization=org).first()
        if not loc or not ing:
            raise ValidationError("Valid location and ingredient are required.")
        batch = None
        if request.data.get("batch"):
            batch = InventoryBatch.objects.filter(id=request.data["batch"], location=loc).first()
        rec, _ = record_wastage(
            organization=org,
            branch=branch,
            location=loc,
            ingredient=ing,
            quantity=Decimal(str(request.data["quantity"])),
            unit=request.data.get("unit") or ing.base_unit,
            reason=request.data.get("reason", WastageRecord.Reason.OTHER),
            user=request.user,
            batch=batch,
            notes=request.data.get("notes", ""),
            idempotency_key=request.data.get("idempotency_key") or None,
        )
        return Response(WastageRecordSerializer(rec).data, status=status.HTTP_201_CREATED)


class InventoryConsumptionListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")
        qs = InventoryConsumption.objects.filter(organization=org).prefetch_related("items__ingredient").select_related(
            "order"
        )
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(InventoryConsumptionSerializer(qs[:100], many=True).data)


class InventoryValuationView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view_valuation")
        bal_qs = InventoryBalance.objects.filter(organization=org).select_related(
            "ingredient", "location", "branch"
        )
        if branch_id:
            bal_qs = bal_qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            bal_qs = bal_qs.filter(branch_id__in=allowed_branch_ids)
        total_val = bal_qs.aggregate(total=Sum("total_value"))["total"] or Decimal("0.00")
        snaps = org.inventoryvaluationsnapshot_set.all()[:30]
        return Response(
            {
                "costing_method": get_inventory_settings(org).default_costing_method,
                "total_value": str(q2(total_val)),
                "balances": InventoryBalanceSerializer(bal_qs, many=True).data,
                "snapshots": InventoryValuationSnapshotSerializer(snaps, many=True).data,
            }
        )

    def post(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view_valuation")
        branch = _resolve_branch(request, org, allowed_branch_ids, branch_id) if branch_id else None
        snap = create_valuation_snapshot(org, branch=branch)
        return Response(InventoryValuationSnapshotSerializer(snap).data, status=status.HTTP_201_CREATED)


class InventoryAlertListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        org, _, branch_id, allowed_branch_ids, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")
        evaluate_expiring_batches()
        qs = InventoryAlert.objects.filter(organization=org).select_related(
            "ingredient", "location", "branch"
        )
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        elif allowed_branch_ids is not None:
            qs = qs.filter(branch_id__in=allowed_branch_ids)
        return Response(InventoryAlertSerializer(qs[:100], many=True).data)


class InventoryAlertAckView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, alert_id):
        org, _, _, _, _ = _resolve_workspace_scope(request)
        _require_perm(request.user, org, "inventory.view")
        alert = InventoryAlert.objects.filter(id=alert_id, organization=org).first()
        if not alert:
            raise PermissionDenied("Alert not found.")
        alert.status = InventoryAlert.Status.ACKNOWLEDGED
        alert.acknowledged_by = request.user
        alert.acknowledged_at = timezone.now()
        alert.save(update_fields=["status", "acknowledged_by", "acknowledged_at"])
        return Response(InventoryAlertSerializer(alert).data)
