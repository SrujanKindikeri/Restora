import uuid
from decimal import Decimal
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.accounts.models import User
from apps.events.services import emit_outbox_event
from apps.menu.models import Ingredient
from apps.organizations.models import Branch, Organization
from apps.organizations.services import record_organization_activity
from .models import (
    GoodsReceivedItem,
    GoodsReceivedNote,
    InventoryBalance,
    InventoryBatch,
    InventoryLocation,
    PurchaseOrder,
    PurchaseOrderItem,
    StockAdjustment,
    StockAdjustmentItem,
    StockMovement,
    StockTransfer,
    StockTransferItem,
    Supplier,
    SupplierIngredient,
    SupplierPriceHistory,
    WastageRecord,
)
from .services import (
    convert_inventory_quantity,
    get_inventory_settings,
    get_stock_unit,
    post_stock_movement,
    q2,
    q4,
)


@transaction.atomic
def create_stock_adjustment(
    *,
    organization: Organization,
    branch: Branch,
    location: InventoryLocation,
    user: User,
    adjustment_type: str,
    reason: str,
    items_data: list[dict],
    notes: str = "",
) -> StockAdjustment:
    if not items_data:
        raise ValidationError("Adjustment must contain at least one item.")
    adj = StockAdjustment.objects.create(
        organization=organization,
        restaurant=branch.restaurant,
        branch=branch,
        location=location,
        adjustment_number=f"ADJ-{timezone.now().strftime('%y%m%d')}-{uuid.uuid4().hex[:5].upper()}",
        adjustment_type=adjustment_type,
        status=StockAdjustment.Status.DRAFT,
        reason=reason[:255],
        notes=notes,
        created_by=user,
    )
    for entry in items_data:
        ing = Ingredient.objects.filter(id=entry["ingredient_id"], organization=organization).first()
        if not ing:
            raise ValidationError("Invalid ingredient.")
        bal = InventoryBalance.objects.filter(location=location, ingredient=ing).first()
        sys_qty = bal.on_hand_quantity if bal else Decimal("0.0000")
        counted = q4(Decimal(str(entry["counted_quantity"])))
        diff = q4(counted - sys_qty)
        StockAdjustmentItem.objects.create(
            adjustment=adj,
            ingredient=ing,
            system_quantity=sys_qty,
            counted_quantity=counted,
            difference_quantity=diff,
            unit_cost=bal.average_unit_cost if bal else (ing.cost_per_base_unit or Decimal("0.0000")),
            notes=entry.get("notes", "")[:255],
        )
    return adj


@transaction.atomic
def transition_stock_adjustment(
    *, adjustment: StockAdjustment, action: str, user: User, notes: str = ""
) -> StockAdjustment:
    locked = StockAdjustment.objects.select_for_update().get(id=adjustment.id)
    settings_obj = get_inventory_settings(locked.organization)

    if action == "submit":
        if locked.status != StockAdjustment.Status.DRAFT:
            raise ValidationError("Only draft adjustments can be submitted.")
        locked.status = StockAdjustment.Status.SUBMITTED
        locked.save(update_fields=["status", "updated_at"])
        if not settings_obj.require_adjustment_approval:
            return _post_adjustment_items(locked, user)
        return locked

    if action == "approve":
        if locked.status != StockAdjustment.Status.SUBMITTED:
            raise ValidationError("Only submitted adjustments can be approved.")
        if settings_obj.separation_of_duties and locked.created_by_id == user.id:
            raise PermissionDenied("Separation of duties prevents approving your own adjustment.")
        locked.status = StockAdjustment.Status.APPROVED
        locked.approved_by = user
        locked.save(update_fields=["status", "approved_by", "updated_at"])
        return _post_adjustment_items(locked, user)

    if action == "reject":
        if locked.status not in (StockAdjustment.Status.SUBMITTED, StockAdjustment.Status.DRAFT):
            raise ValidationError("Cannot reject adjustment in current state.")
        locked.status = StockAdjustment.Status.REJECTED
        if notes:
            locked.notes = f"{locked.notes}\nRejected: {notes}".strip()
        locked.save(update_fields=["status", "notes", "updated_at"])
        return locked

    if action == "post":
        if locked.status not in (StockAdjustment.Status.APPROVED, StockAdjustment.Status.DRAFT):
            raise ValidationError("Adjustment must be approved before posting.")
        if settings_obj.require_adjustment_approval and locked.status == StockAdjustment.Status.DRAFT:
            raise ValidationError("Approval is required before posting adjustments.")
        return _post_adjustment_items(locked, user)

    raise ValidationError("Unsupported adjustment action.")


def _post_adjustment_items(adj: StockAdjustment, user: User) -> StockAdjustment:
    for item in adj.items.select_related("ingredient"):
        if item.difference_quantity == Decimal("0.0000"):
            continue
        post_stock_movement(
            organization=adj.organization,
            branch=adj.branch,
            location=adj.location,
            ingredient=item.ingredient,
            movement_type=StockMovement.MovementType.MANUAL_ADJUSTMENT,
            quantity=item.difference_quantity,
            unit=get_stock_unit(item.ingredient),
            user=user,
            unit_cost=item.unit_cost,
            source_type="stock_adjustment",
            source_id=str(adj.id),
            idempotency_key=f"adj:{adj.id}:{item.id}",
            reason=adj.reason,
            notes=item.notes,
        )
    adj.status = StockAdjustment.Status.POSTED
    adj.posted_at = timezone.now()
    adj.save(update_fields=["status", "posted_at", "updated_at"])
    record_organization_activity(
        organization=adj.organization,
        actor=user,
        event_type="inventory_adjustment_posted",
        resource_type="stock_adjustment",
        resource_id=str(adj.id),
        description=f"Posted stock adjustment {adj.adjustment_number}",
    )
    return adj


@transaction.atomic
def create_purchase_order(
    *,
    organization: Organization,
    branch: Branch,
    location: InventoryLocation,
    supplier: Supplier,
    user: User,
    order_date,
    expected_delivery_date=None,
    items_data: list[dict],
    notes: str = "",
) -> PurchaseOrder:
    if not items_data:
        raise ValidationError("Purchase order must contain at least one item.")
    if supplier.organization_id != organization.id:
        raise ValidationError("Supplier does not belong to this organization.")

    po = PurchaseOrder.objects.create(
        organization=organization,
        restaurant=branch.restaurant,
        branch=branch,
        delivery_location=location,
        supplier=supplier,
        po_number=f"PO-{timezone.now().strftime('%y%m%d')}-{uuid.uuid4().hex[:5].upper()}",
        order_date=order_date,
        expected_delivery_date=expected_delivery_date,
        notes=notes,
        created_by=user,
    )
    subtotal = Decimal("0.00")
    discount_total = Decimal("0.00")
    tax_total = Decimal("0.00")

    for entry in items_data:
        ing = Ingredient.objects.filter(id=entry["ingredient_id"], organization=organization).first()
        if not ing:
            raise ValidationError("Invalid ingredient in purchase order.")
        req_qty = q4(Decimal(str(entry["requested_quantity"])))
        if req_qty <= Decimal("0.0000"):
            raise ValidationError("Requested quantity must be positive.")
        p_unit = entry.get("purchase_unit") or get_stock_unit(ing)
        conv_qty = convert_inventory_quantity(ing, req_qty, p_unit, get_stock_unit(ing))
        unit_price = q4(Decimal(str(entry["unit_price"])))
        disc = q2(Decimal(str(entry.get("discount_amount", "0.00") or "0.00")))
        tax_pct = Decimal(str(entry.get("tax_rate_percent", "0.000") or "0.000"))

        raw_line = q2(req_qty * unit_price)
        taxable = max(Decimal("0.00"), raw_line - disc)
        tax_amt = q2(taxable * tax_pct / Decimal("100.00"))
        line_tot = q2(taxable + tax_amt)

        PurchaseOrderItem.objects.create(
            purchase_order=po,
            ingredient=ing,
            requested_quantity=req_qty,
            purchase_unit=p_unit,
            converted_stock_quantity=conv_qty,
            unit_price=unit_price,
            discount_amount=disc,
            tax_rate_percent=tax_pct,
            tax_amount=tax_amt,
            line_total=line_tot,
        )
        subtotal += raw_line
        discount_total += disc
        tax_total += tax_amt

    po.subtotal = q2(subtotal)
    po.discount_total = q2(discount_total)
    po.tax_total = q2(tax_total)
    po.grand_total = q2(subtotal - discount_total + tax_total)
    po.save(update_fields=["subtotal", "discount_total", "tax_total", "grand_total", "updated_at"])
    return po


@transaction.atomic
def transition_purchase_order(
    *, po: PurchaseOrder, action: str, user: User
) -> PurchaseOrder:
    locked = PurchaseOrder.objects.select_for_update().get(id=po.id)
    if action == "submit":
        if locked.status != PurchaseOrder.Status.DRAFT:
            raise ValidationError("Only draft POs can be submitted.")
        locked.status = PurchaseOrder.Status.SUBMITTED
    elif action == "approve":
        if locked.status not in (PurchaseOrder.Status.DRAFT, PurchaseOrder.Status.SUBMITTED):
            raise ValidationError("PO cannot be approved in current status.")
        locked.status = PurchaseOrder.Status.APPROVED
        locked.approved_by = user
        locked.approved_at = timezone.now()
    elif action == "send":
        if locked.status != PurchaseOrder.Status.APPROVED:
            raise ValidationError("PO must be approved before sending to supplier.")
        locked.status = PurchaseOrder.Status.SENT
        for item in locked.items.select_related("ingredient"):
            bal, _ = InventoryBalance.objects.select_for_update().get_or_create(
                location=locked.delivery_location,
                ingredient=item.ingredient,
                defaults={
                    "organization": locked.organization,
                    "restaurant": locked.restaurant,
                    "branch": locked.branch,
                },
            )
            bal.incoming_quantity = q4(bal.incoming_quantity + item.converted_stock_quantity)
            bal.save(update_fields=["incoming_quantity", "updated_at"])
    elif action == "cancel":
        if locked.status in (
            PurchaseOrder.Status.PARTIALLY_RECEIVED,
            PurchaseOrder.Status.FULLY_RECEIVED,
            PurchaseOrder.Status.CLOSED,
        ):
            raise ValidationError("Cannot cancel a PO that has already received goods.")
        if locked.status == PurchaseOrder.Status.SENT:
            for item in locked.items.select_related("ingredient"):
                bal = InventoryBalance.objects.select_for_update().filter(
                    location=locked.delivery_location, ingredient=item.ingredient
                ).first()
                if bal:
                    bal.incoming_quantity = max(
                        Decimal("0.0000"), q4(bal.incoming_quantity - item.converted_stock_quantity)
                    )
                    bal.save(update_fields=["incoming_quantity", "updated_at"])
        locked.status = PurchaseOrder.Status.CANCELLED
    elif action == "close":
        locked.status = PurchaseOrder.Status.CLOSED
    else:
        raise ValidationError("Unsupported PO action.")

    locked.save()
    emit_outbox_event(
        event_type=f"inventory.po.{action}",
        aggregate_type="purchase_order",
        aggregate_id=str(locked.id),
        organization_id=locked.organization_id,
        payload={"po_number": locked.po_number, "status": locked.status},
    )
    return locked


@transaction.atomic
def post_goods_received_note(
    *,
    organization: Organization,
    branch: Branch,
    location: InventoryLocation,
    supplier: Supplier,
    user: User,
    received_date,
    items_data: list[dict],
    purchase_order: PurchaseOrder | None = None,
    supplier_invoice_number: str = "",
    notes: str = "",
    idempotency_key: str | None = None,
    allow_over_receive: bool = False,
) -> tuple[GoodsReceivedNote, bool]:
    if idempotency_key:
        existing = GoodsReceivedNote.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            return existing, True

    if not items_data:
        raise ValidationError("GRN must contain at least one item.")

    locked_po = None
    if purchase_order:
        locked_po = PurchaseOrder.objects.select_for_update().get(id=purchase_order.id)
        if locked_po.status not in (
            PurchaseOrder.Status.APPROVED,
            PurchaseOrder.Status.SENT,
            PurchaseOrder.Status.PARTIALLY_RECEIVED,
        ):
            raise ValidationError("PO is not in a receivable status.")

    grn = GoodsReceivedNote.objects.create(
        organization=organization,
        restaurant=branch.restaurant,
        branch=branch,
        location=location,
        purchase_order=locked_po,
        supplier=supplier,
        grn_number=f"GRN-{timezone.now().strftime('%y%m%d')}-{uuid.uuid4().hex[:5].upper()}",
        supplier_invoice_number=supplier_invoice_number[:80],
        received_date=received_date,
        idempotency_key=idempotency_key,
        notes=notes,
        received_by=user,
    )

    for idx, entry in enumerate(items_data):
        ing = Ingredient.objects.filter(id=entry["ingredient_id"], organization=organization).first()
        if not ing:
            raise ValidationError("Invalid ingredient in GRN.")
        p_unit = entry.get("purchase_unit") or get_stock_unit(ing)
        rec_qty = q4(Decimal(str(entry["received_quantity"])))
        acc_qty = q4(Decimal(str(entry["accepted_quantity"])))
        rej_qty = q4(Decimal(str(entry.get("rejected_quantity", "0.0000") or "0.0000")))
        dmg_qty = q4(Decimal(str(entry.get("damaged_quantity", "0.0000") or "0.0000")))
        mis_qty = q4(Decimal(str(entry.get("missing_quantity", "0.0000") or "0.0000")))

        if acc_qty < Decimal("0.0000") or rec_qty <= Decimal("0.0000"):
            raise ValidationError("Received quantity must be positive and accepted cannot be negative.")
        if acc_qty + rej_qty + dmg_qty > rec_qty:
            raise ValidationError("Accepted + rejected + damaged cannot exceed received quantity.")

        stock_unit = get_stock_unit(ing)
        acc_stock_qty = convert_inventory_quantity(ing, acc_qty, p_unit, stock_unit)
        po_item = None
        if locked_po and entry.get("po_item_id"):
            po_item = PurchaseOrderItem.objects.select_for_update().filter(
                id=entry["po_item_id"], purchase_order=locked_po
            ).first()
            if not po_item:
                raise ValidationError("Referenced PO item not found.")
            remaining_po = q4(po_item.converted_stock_quantity - po_item.received_stock_quantity)
            if acc_stock_qty > remaining_po and not allow_over_receive:
                raise ValidationError(
                    f"Over-receiving {ing.name} ({acc_stock_qty} > remaining {remaining_po}) requires explicit permission."
                )
            po_item.received_stock_quantity = q4(po_item.received_stock_quantity + acc_stock_qty)
            po_item.save(update_fields=["received_stock_quantity"])

        unit_price_purchase = Decimal(
            str(entry.get("unit_cost") or (po_item.unit_price if po_item else "0.0000"))
        )
        factor = convert_inventory_quantity(ing, Decimal("1.0000"), p_unit, stock_unit)
        stock_unit_cost = q4(unit_price_purchase / factor) if factor > 0 else q4(unit_price_purchase)

        grn_item = GoodsReceivedItem.objects.create(
            grn=grn,
            po_item=po_item,
            ingredient=ing,
            purchase_unit=p_unit,
            received_quantity=rec_qty,
            accepted_quantity=acc_qty,
            rejected_quantity=rej_qty,
            damaged_quantity=dmg_qty,
            missing_quantity=mis_qty,
            converted_accepted_stock_qty=acc_stock_qty,
            unit_cost_per_stock_unit=stock_unit_cost,
            batch_number=entry.get("batch_number", "")[:80],
            manufactured_date=entry.get("manufactured_date") or None,
            expiry_date=entry.get("expiry_date") or None,
            notes=entry.get("notes", "")[:255],
        )

        if acc_stock_qty > Decimal("0.0000"):
            batch_obj = None
            batch_no = entry.get("batch_number") or f"B-{grn.grn_number[-6:]}-{idx + 1}"
            profile = getattr(ing, "inventory_profile", None)
            if (profile and profile.expiry_tracking_enabled) or entry.get("batch_number") or entry.get("expiry_date"):
                batch_obj, _ = InventoryBatch.objects.get_or_create(
                    location=location,
                    ingredient=ing,
                    batch_number=batch_no,
                    defaults={
                        "organization": organization,
                        "restaurant": branch.restaurant,
                        "branch": branch,
                        "supplier": supplier,
                        "grn": grn,
                        "received_quantity": acc_stock_qty,
                        "remaining_quantity": acc_stock_qty,
                        "unit_cost": stock_unit_cost,
                        "manufactured_date": entry.get("manufactured_date") or None,
                        "expiry_date": entry.get("expiry_date") or None,
                    },
                )

            post_stock_movement(
                organization=organization,
                branch=branch,
                location=location,
                ingredient=ing,
                movement_type=StockMovement.MovementType.GOODS_RECEIVED,
                quantity=acc_qty,
                unit=p_unit,
                user=user,
                unit_cost=stock_unit_cost,
                batch=batch_obj,
                source_type="grn",
                source_id=str(grn.id),
                idempotency_key=f"grn:{grn.id}:{grn_item.id}",
                reason=f"GRN {grn.grn_number}",
            )

            bal = InventoryBalance.objects.select_for_update().filter(
                location=location, ingredient=ing
            ).first()
            if bal and bal.incoming_quantity > Decimal("0.0000"):
                bal.incoming_quantity = max(
                    Decimal("0.0000"), q4(bal.incoming_quantity - acc_stock_qty)
                )
                bal.save(update_fields=["incoming_quantity", "updated_at"])

            SupplierPriceHistory.objects.create(
                organization=organization,
                supplier=supplier,
                ingredient=ing,
                unit_price=q4(unit_price_purchase),
                purchase_unit=p_unit,
                source_reference=grn.grn_number,
            )
            SupplierIngredient.objects.update_or_create(
                supplier=supplier,
                ingredient=ing,
                defaults={
                    "organization": organization,
                    "purchase_unit": p_unit,
                    "last_unit_price": q4(unit_price_purchase),
                },
            )

    if locked_po:
        all_items = list(locked_po.items.all())
        if all(i.received_stock_quantity >= i.converted_stock_quantity for i in all_items):
            locked_po.status = PurchaseOrder.Status.FULLY_RECEIVED
        else:
            locked_po.status = PurchaseOrder.Status.PARTIALLY_RECEIVED
        locked_po.save(update_fields=["status", "updated_at"])

    emit_outbox_event(
        event_type="inventory.grn.posted",
        aggregate_type="grn",
        aggregate_id=str(grn.id),
        organization_id=organization.id,
        payload={"grn_number": grn.grn_number, "branch_id": str(branch.id)},
    )
    return grn, False


@transaction.atomic
def create_stock_transfer(
    *,
    organization: Organization,
    source_branch: Branch,
    source_location: InventoryLocation,
    destination_branch: Branch,
    destination_location: InventoryLocation,
    user: User,
    items_data: list[dict],
    notes: str = "",
) -> StockTransfer:
    if not items_data:
        raise ValidationError("Transfer must contain at least one item.")
    if source_location.id == destination_location.id:
        raise ValidationError("Source and destination locations must be different.")

    transfer = StockTransfer.objects.create(
        organization=organization,
        transfer_number=f"TRF-{timezone.now().strftime('%y%m%d')}-{uuid.uuid4().hex[:5].upper()}",
        source_branch=source_branch,
        source_location=source_location,
        destination_branch=destination_branch,
        destination_location=destination_location,
        notes=notes,
        created_by=user,
    )
    for entry in items_data:
        ing = Ingredient.objects.filter(id=entry["ingredient_id"], organization=organization).first()
        if not ing:
            raise ValidationError("Invalid ingredient in transfer.")
        req_qty = q4(Decimal(str(entry["requested_quantity"])))
        if req_qty <= Decimal("0.0000"):
            raise ValidationError("Requested transfer quantity must be positive.")
        unit = entry.get("unit") or get_stock_unit(ing)
        bal = InventoryBalance.objects.filter(location=source_location, ingredient=ing).first()
        StockTransferItem.objects.create(
            transfer=transfer,
            ingredient=ing,
            unit=unit,
            requested_quantity=req_qty,
            unit_cost_snapshot=bal.average_unit_cost if bal else Decimal("0.0000"),
            notes=entry.get("notes", "")[:255],
        )
    return transfer


@transaction.atomic
def transition_stock_transfer(
    *, transfer: StockTransfer, action: str, user: User, received_items: list[dict] | None = None
) -> StockTransfer:
    locked = StockTransfer.objects.select_for_update().get(id=transfer.id)

    if action == "submit":
        if locked.status != StockTransfer.Status.DRAFT:
            raise ValidationError("Only draft transfers can be submitted.")
        locked.status = StockTransfer.Status.SUBMITTED
    elif action == "approve":
        if locked.status not in (StockTransfer.Status.DRAFT, StockTransfer.Status.SUBMITTED):
            raise ValidationError("Transfer cannot be approved in current status.")
        locked.status = StockTransfer.Status.APPROVED
        locked.approved_by = user
    elif action == "dispatch":
        if locked.status != StockTransfer.Status.APPROVED:
            raise ValidationError("Transfer must be approved before dispatch.")
        for item in locked.items.select_related("ingredient"):
            mv, _ = post_stock_movement(
                organization=locked.organization,
                branch=locked.source_branch,
                location=locked.source_location,
                ingredient=item.ingredient,
                movement_type=StockMovement.MovementType.TRANSFER_OUT,
                quantity=-item.requested_quantity,
                unit=item.unit,
                user=user,
                source_type="stock_transfer",
                source_id=str(locked.id),
                idempotency_key=f"trf-out:{locked.id}:{item.id}",
                reason=f"Transfer out {locked.transfer_number}",
            )
            item.dispatched_quantity = item.requested_quantity
            item.unit_cost_snapshot = mv.unit_cost
            item.save(update_fields=["dispatched_quantity", "unit_cost_snapshot"])
        locked.status = StockTransfer.Status.DISPATCHED
        locked.dispatched_at = timezone.now()
    elif action == "receive":
        if locked.status not in (
            StockTransfer.Status.DISPATCHED,
            StockTransfer.Status.PARTIALLY_RECEIVED,
        ):
            raise ValidationError("Transfer must be dispatched before receiving.")
        rec_map = {str(r["item_id"]): r for r in (received_items or [])}
        all_done = True
        for item in locked.items.select_related("ingredient"):
            rec_entry = rec_map.get(str(item.id))
            if rec_entry:
                qty_in = q4(Decimal(str(rec_entry.get("received_quantity", "0.0000"))))
                qty_rej = q4(Decimal(str(rec_entry.get("rejected_quantity", "0.0000"))))
            else:
                qty_in = q4(item.dispatched_quantity - item.received_quantity - item.rejected_quantity)
                qty_rej = Decimal("0.0000")

            if qty_in < Decimal("0.0000") or qty_rej < Decimal("0.0000"):
                raise ValidationError("Transfer quantities cannot be negative.")
            if item.received_quantity + item.rejected_quantity + qty_in + qty_rej > item.dispatched_quantity:
                raise ValidationError("Received + rejected exceeds dispatched quantity.")

            if qty_in > Decimal("0.0000"):
                post_stock_movement(
                    organization=locked.organization,
                    branch=locked.destination_branch,
                    location=locked.destination_location,
                    ingredient=item.ingredient,
                    movement_type=StockMovement.MovementType.TRANSFER_IN,
                    quantity=qty_in,
                    unit=item.unit,
                    user=user,
                    unit_cost=item.unit_cost_snapshot,
                    source_type="stock_transfer",
                    source_id=str(locked.id),
                    idempotency_key=f"trf-in:{locked.id}:{item.id}:{item.received_quantity}",
                    reason=f"Transfer in {locked.transfer_number}",
                )
            item.received_quantity = q4(item.received_quantity + qty_in)
            item.rejected_quantity = q4(item.rejected_quantity + qty_rej)
            item.save(update_fields=["received_quantity", "rejected_quantity"])
            if item.received_quantity + item.rejected_quantity < item.dispatched_quantity:
                all_done = False

        locked.status = (
            StockTransfer.Status.RECEIVED if all_done else StockTransfer.Status.PARTIALLY_RECEIVED
        )
        locked.received_at = timezone.now()
    elif action in ("reject", "cancel"):
        if locked.status in (StockTransfer.Status.DISPATCHED, StockTransfer.Status.RECEIVED):
            raise ValidationError("Cannot cancel or reject an already dispatched transfer.")
        locked.status = (
            StockTransfer.Status.REJECTED if action == "reject" else StockTransfer.Status.CANCELLED
        )
    else:
        raise ValidationError("Unsupported transfer action.")

    locked.save()
    return locked


@transaction.atomic
def record_wastage(
    *,
    organization: Organization,
    branch: Branch,
    location: InventoryLocation,
    ingredient: Ingredient,
    quantity: Decimal,
    unit: str,
    reason: str,
    user: User,
    batch: InventoryBatch | None = None,
    notes: str = "",
    idempotency_key: str | None = None,
) -> tuple[WastageRecord, bool]:
    if idempotency_key:
        existing = WastageRecord.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            return existing, True

    qty = q4(Decimal(str(quantity)))
    if qty <= Decimal("0.0000"):
        raise ValidationError("Wastage quantity must be positive.")

    stock_qty = convert_inventory_quantity(ingredient, qty, unit, get_stock_unit(ingredient))
    mv, _ = post_stock_movement(
        organization=organization,
        branch=branch,
        location=location,
        ingredient=ingredient,
        movement_type=StockMovement.MovementType.WASTAGE,
        quantity=-qty,
        unit=unit,
        user=user,
        batch=batch,
        source_type="wastage",
        idempotency_key=f"wastage:{idempotency_key}" if idempotency_key else None,
        reason=reason,
        notes=notes,
    )
    record = WastageRecord.objects.create(
        organization=organization,
        restaurant=branch.restaurant,
        branch=branch,
        location=location,
        ingredient=ingredient,
        batch=batch,
        quantity=qty,
        unit=unit,
        converted_stock_quantity=stock_qty,
        reason=reason,
        estimated_cost=mv.total_value,
        notes=notes,
        idempotency_key=idempotency_key,
        reported_by=user,
    )
    return record, False


@transaction.atomic
def update_batch_status(
    *, batch: InventoryBatch, action: str, user: User, notes: str = ""
) -> InventoryBatch:
    locked = InventoryBatch.objects.select_for_update().get(id=batch.id)
    if action == "quarantine":
        locked.status = InventoryBatch.Status.QUARANTINED
        locked.save(update_fields=["status"])
    elif action == "dispose":
        if locked.remaining_quantity > Decimal("0.0000"):
            record_wastage(
                organization=locked.organization,
                branch=locked.branch,
                location=locked.location,
                ingredient=locked.ingredient,
                quantity=locked.remaining_quantity,
                unit=get_stock_unit(locked.ingredient),
                reason=WastageRecord.Reason.EXPIRED,
                user=user,
                batch=locked,
                notes=notes or f"Disposed batch {locked.batch_number}",
                idempotency_key=f"dispose-batch:{locked.id}",
            )
        locked.refresh_from_db()
        locked.status = InventoryBatch.Status.DISPOSED
        locked.save(update_fields=["status"])
    else:
        raise ValidationError("Unsupported batch action.")
    return locked
