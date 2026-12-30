import uuid
from decimal import Decimal
from django.conf import settings
from django.db import models
from django.db.models import Q


class InventorySettings(models.Model):
    class CostingMethod(models.TextChoices):
        WAC = "wac", "Weighted Average Cost"
        FIFO = "fifo", "First In, First Out"

    class ConsumptionTrigger(models.TextChoices):
        KITCHEN_START = "kitchen_start", "Kitchen Preparation Start"
        KITCHEN_READY = "kitchen_ready", "Kitchen Item Ready"
        ORDER_PLACED = "order_placed", "POS Order Placed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.OneToOneField(
        "organizations.Organization",
        on_delete=models.CASCADE,
        related_name="inventory_settings",
    )
    default_costing_method = models.CharField(
        max_length=16, choices=CostingMethod.choices, default=CostingMethod.WAC
    )
    consumption_trigger = models.CharField(
        max_length=24,
        choices=ConsumptionTrigger.choices,
        default=ConsumptionTrigger.KITCHEN_START,
    )
    allow_negative_stock = models.BooleanField(default=False)
    require_adjustment_approval = models.BooleanField(default=True)
    separation_of_duties = models.BooleanField(default=True)
    auto_reverse_on_cancel = models.BooleanField(default=True)
    expiry_warning_days = models.PositiveSmallIntegerField(default=7)
    updated_at = models.DateTimeField(auto_now=True)


class InventoryLocation(models.Model):
    class LocationType(models.TextChoices):
        MAIN = "main", "Main Storage"
        REFRIGERATOR = "refrigerator", "Refrigerator"
        FREEZER = "freezer", "Freezer"
        DRY = "dry", "Dry Storage"
        KITCHEN = "kitchen", "Kitchen Storage"
        BAR = "bar", "Bar Storage"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.CASCADE,
        related_name="inventory_locations",
    )
    restaurant = models.ForeignKey(
        "organizations.Restaurant",
        on_delete=models.CASCADE,
        related_name="inventory_locations",
    )
    branch = models.ForeignKey(
        "organizations.Branch",
        on_delete=models.CASCADE,
        related_name="inventory_locations",
    )
    name = models.CharField(max_length=120)
    code = models.CharField(max_length=32)
    location_type = models.CharField(
        max_length=24, choices=LocationType.choices, default=LocationType.MAIN
    )
    description = models.TextField(blank=True, default="")
    is_default = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]
        unique_together = [("branch", "code")]


class Supplier(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.CASCADE,
        related_name="suppliers",
    )
    restaurant = models.ForeignKey(
        "organizations.Restaurant",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="suppliers",
    )
    name = models.CharField(max_length=160)
    code = models.CharField(max_length=40)
    contact_person = models.CharField(max_length=120, blank=True, default="")
    phone = models.CharField(max_length=40, blank=True, default="")
    email = models.EmailField(blank=True, default="")
    address = models.TextField(blank=True, default="")
    gstin = models.CharField(max_length=32, blank=True, default="")
    country = models.CharField(max_length=80, blank=True, default="")
    state = models.CharField(max_length=80, blank=True, default="")
    payment_terms = models.CharField(max_length=120, blank=True, default="Net 30")
    lead_time_days = models.PositiveSmallIntegerField(default=2)
    notes = models.TextField(blank=True, default="")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]
        unique_together = [("organization", "code")]


class InventoryItemProfile(models.Model):
    """Extends Phase 11 menu.Ingredient with inventory, procurement, and threshold metadata."""

    class PurchaseUnit(models.TextChoices):
        KG = "kg", "Kilograms"
        G = "g", "Grams"
        L = "l", "Litres"
        ML = "ml", "Millilitres"
        PCS = "pcs", "Pieces"
        BOX = "box", "Box"
        PACK = "pack", "Pack"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.CASCADE,
        related_name="inventory_profiles",
    )
    ingredient = models.OneToOneField(
        "menu.Ingredient",
        on_delete=models.CASCADE,
        related_name="inventory_profile",
    )
    description = models.TextField(blank=True, default="")
    barcode = models.CharField(max_length=64, blank=True, default="")
    purchase_unit = models.CharField(
        max_length=12, choices=PurchaseUnit.choices, default=PurchaseUnit.KG
    )
    stock_unit = models.CharField(max_length=12, default="g")
    custom_purchase_to_stock_factor = models.DecimalField(
        max_digits=14, decimal_places=4, null=True, blank=True
    )
    preferred_supplier = models.ForeignKey(
        Supplier, on_delete=models.SET_NULL, null=True, blank=True, related_name="preferred_items"
    )
    default_location = models.ForeignKey(
        InventoryLocation, on_delete=models.SET_NULL, null=True, blank=True
    )
    min_stock_threshold = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    reorder_quantity = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    max_stock_level = models.DecimalField(
        max_digits=14, decimal_places=4, null=True, blank=True
    )
    shelf_life_days = models.PositiveIntegerField(null=True, blank=True)
    expiry_tracking_enabled = models.BooleanField(default=False)
    costing_method = models.CharField(max_length=16, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class SupplierIngredient(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    supplier = models.ForeignKey(
        Supplier, on_delete=models.CASCADE, related_name="supplied_ingredients"
    )
    ingredient = models.ForeignKey(
        "menu.Ingredient", on_delete=models.CASCADE, related_name="supplier_links"
    )
    supplier_sku = models.CharField(max_length=64, blank=True, default="")
    purchase_unit = models.CharField(
        max_length=12,
        choices=InventoryItemProfile.PurchaseUnit.choices,
        default=InventoryItemProfile.PurchaseUnit.KG,
    )
    last_unit_price = models.DecimalField(
        max_digits=12, decimal_places=4, null=True, blank=True
    )
    is_preferred = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("supplier", "ingredient")]


class SupplierPriceHistory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    supplier = models.ForeignKey(
        Supplier, on_delete=models.CASCADE, related_name="price_history"
    )
    ingredient = models.ForeignKey(
        "menu.Ingredient", on_delete=models.CASCADE, related_name="supplier_price_history"
    )
    unit_price = models.DecimalField(max_digits=12, decimal_places=4)
    purchase_unit = models.CharField(max_length=12)
    source_reference = models.CharField(max_length=120, blank=True, default="")
    recorded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-recorded_at"]


class InventoryBalance(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    restaurant = models.ForeignKey("organizations.Restaurant", on_delete=models.CASCADE)
    branch = models.ForeignKey("organizations.Branch", on_delete=models.CASCADE)
    location = models.ForeignKey(
        InventoryLocation, on_delete=models.CASCADE, related_name="balances"
    )
    ingredient = models.ForeignKey(
        "menu.Ingredient", on_delete=models.CASCADE, related_name="inventory_balances"
    )
    on_hand_quantity = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    reserved_quantity = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    incoming_quantity = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    average_unit_cost = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    total_value = models.DecimalField(
        max_digits=14, decimal_places=2, default=Decimal("0.00")
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("location", "ingredient")]
        indexes = [models.Index(fields=["branch", "ingredient"])]

    @property
    def available_quantity(self) -> Decimal:
        return self.on_hand_quantity - self.reserved_quantity


class PurchaseOrder(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        SUBMITTED = "submitted", "Submitted"
        APPROVED = "approved", "Approved"
        SENT = "sent", "Sent to Supplier"
        PARTIALLY_RECEIVED = "partially_received", "Partially Received"
        FULLY_RECEIVED = "fully_received", "Fully Received"
        CANCELLED = "cancelled", "Cancelled"
        CLOSED = "closed", "Closed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    restaurant = models.ForeignKey("organizations.Restaurant", on_delete=models.CASCADE)
    branch = models.ForeignKey("organizations.Branch", on_delete=models.CASCADE)
    delivery_location = models.ForeignKey(
        InventoryLocation, on_delete=models.PROTECT, related_name="purchase_orders"
    )
    supplier = models.ForeignKey(
        Supplier, on_delete=models.PROTECT, related_name="purchase_orders"
    )
    po_number = models.CharField(max_length=48, unique=True)
    status = models.CharField(
        max_length=24, choices=Status.choices, default=Status.DRAFT, db_index=True
    )
    order_date = models.DateField()
    expected_delivery_date = models.DateField(null=True, blank=True)
    subtotal = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0.00"))
    discount_total = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0.00"))
    tax_total = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0.00"))
    grand_total = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0.00"))
    notes = models.TextField(blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="created_purchase_orders",
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="approved_purchase_orders",
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]


class PurchaseOrderItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    purchase_order = models.ForeignKey(
        PurchaseOrder, on_delete=models.CASCADE, related_name="items"
    )
    ingredient = models.ForeignKey("menu.Ingredient", on_delete=models.PROTECT)
    requested_quantity = models.DecimalField(max_digits=14, decimal_places=4)
    purchase_unit = models.CharField(max_length=12)
    converted_stock_quantity = models.DecimalField(max_digits=14, decimal_places=4)
    received_stock_quantity = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    unit_price = models.DecimalField(max_digits=12, decimal_places=4)
    discount_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    tax_rate_percent = models.DecimalField(max_digits=6, decimal_places=3, default=Decimal("0.000"))
    tax_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    line_total = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0.00"))


class GoodsReceivedNote(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    restaurant = models.ForeignKey("organizations.Restaurant", on_delete=models.CASCADE)
    branch = models.ForeignKey("organizations.Branch", on_delete=models.CASCADE)
    location = models.ForeignKey(InventoryLocation, on_delete=models.PROTECT)
    purchase_order = models.ForeignKey(
        PurchaseOrder, on_delete=models.SET_NULL, null=True, blank=True, related_name="grns"
    )
    supplier = models.ForeignKey(Supplier, on_delete=models.PROTECT)
    grn_number = models.CharField(max_length=48, unique=True)
    supplier_invoice_number = models.CharField(max_length=80, blank=True, default="")
    received_date = models.DateField()
    idempotency_key = models.CharField(max_length=160, unique=True, null=True, blank=True)
    notes = models.TextField(blank=True, default="")
    received_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class GoodsReceivedItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    grn = models.ForeignKey(GoodsReceivedNote, on_delete=models.CASCADE, related_name="items")
    po_item = models.ForeignKey(
        PurchaseOrderItem, on_delete=models.SET_NULL, null=True, blank=True
    )
    ingredient = models.ForeignKey("menu.Ingredient", on_delete=models.PROTECT)
    purchase_unit = models.CharField(max_length=12)
    received_quantity = models.DecimalField(max_digits=14, decimal_places=4)
    accepted_quantity = models.DecimalField(max_digits=14, decimal_places=4)
    rejected_quantity = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    damaged_quantity = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    missing_quantity = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    converted_accepted_stock_qty = models.DecimalField(max_digits=14, decimal_places=4)
    unit_cost_per_stock_unit = models.DecimalField(max_digits=14, decimal_places=4)
    batch_number = models.CharField(max_length=80, blank=True, default="")
    manufactured_date = models.DateField(null=True, blank=True)
    expiry_date = models.DateField(null=True, blank=True)
    notes = models.CharField(max_length=255, blank=True, default="")


class InventoryBatch(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        EXPIRING_SOON = "expiring_soon", "Expiring Soon"
        EXPIRED = "expired", "Expired"
        QUARANTINED = "quarantined", "Quarantined"
        DISPOSED = "disposed", "Disposed"
        DEPLETED = "depleted", "Depleted"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    restaurant = models.ForeignKey("organizations.Restaurant", on_delete=models.CASCADE)
    branch = models.ForeignKey("organizations.Branch", on_delete=models.CASCADE)
    location = models.ForeignKey(
        InventoryLocation, on_delete=models.CASCADE, related_name="batches"
    )
    ingredient = models.ForeignKey(
        "menu.Ingredient", on_delete=models.CASCADE, related_name="batches"
    )
    supplier = models.ForeignKey(
        Supplier, on_delete=models.SET_NULL, null=True, blank=True
    )
    grn = models.ForeignKey(
        GoodsReceivedNote, on_delete=models.SET_NULL, null=True, blank=True
    )
    batch_number = models.CharField(max_length=80)
    received_quantity = models.DecimalField(max_digits=14, decimal_places=4)
    remaining_quantity = models.DecimalField(max_digits=14, decimal_places=4)
    unit_cost = models.DecimalField(max_digits=14, decimal_places=4, default=Decimal("0.0000"))
    manufactured_date = models.DateField(null=True, blank=True)
    expiry_date = models.DateField(null=True, blank=True, db_index=True)
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.ACTIVE, db_index=True
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["expiry_date", "created_at"]
        unique_together = [("location", "ingredient", "batch_number")]


class StockMovement(models.Model):
    """Immutable inventory ledger entry. Never update or delete posted movements."""

    class MovementType(models.TextChoices):
        GOODS_RECEIVED = "goods_received", "Goods Received"
        RECIPE_CONSUMPTION = "recipe_consumption", "Recipe Consumption"
        MANUAL_ADJUSTMENT = "manual_adjustment", "Manual Adjustment"
        TRANSFER_OUT = "transfer_out", "Stock Transfer Out"
        TRANSFER_IN = "transfer_in", "Stock Transfer In"
        WASTAGE = "wastage", "Wastage"
        SUPPLIER_RETURN = "supplier_return", "Supplier Return"
        CUSTOMER_RETURN = "customer_return", "Customer Return"
        REVERSAL = "reversal", "Reversal / Correction"
        INITIAL_STOCK = "initial_stock", "Initial Stock Entry"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    restaurant = models.ForeignKey("organizations.Restaurant", on_delete=models.CASCADE)
    branch = models.ForeignKey("organizations.Branch", on_delete=models.CASCADE)
    location = models.ForeignKey(
        InventoryLocation, on_delete=models.PROTECT, related_name="movements"
    )
    ingredient = models.ForeignKey(
        "menu.Ingredient", on_delete=models.PROTECT, related_name="stock_movements"
    )
    batch = models.ForeignKey(
        InventoryBatch, on_delete=models.SET_NULL, null=True, blank=True
    )
    movement_type = models.CharField(
        max_length=32, choices=MovementType.choices, db_index=True
    )
    input_quantity = models.DecimalField(max_digits=14, decimal_places=4)
    input_unit = models.CharField(max_length=12)
    quantity_delta = models.DecimalField(max_digits=14, decimal_places=4)
    previous_balance = models.DecimalField(max_digits=14, decimal_places=4)
    resulting_balance = models.DecimalField(max_digits=14, decimal_places=4)
    unit_cost = models.DecimalField(max_digits=14, decimal_places=4, default=Decimal("0.0000"))
    total_value = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0.00"))
    source_type = models.CharField(max_length=64, blank=True, default="")
    source_id = models.CharField(max_length=120, blank=True, default="")
    idempotency_key = models.CharField(max_length=180, unique=True, null=True, blank=True)
    reversal_of = models.ForeignKey(
        "self", on_delete=models.SET_NULL, null=True, blank=True, related_name="reversals"
    )
    reason = models.CharField(max_length=255, blank=True, default="")
    notes = models.TextField(blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["branch", "ingredient", "created_at"])]


class InventoryCostLayer(models.Model):
    """FIFO cost layer created on stock inflow and consumed in FIFO order."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    branch = models.ForeignKey("organizations.Branch", on_delete=models.CASCADE)
    location = models.ForeignKey(InventoryLocation, on_delete=models.CASCADE)
    ingredient = models.ForeignKey("menu.Ingredient", on_delete=models.CASCADE)
    batch = models.ForeignKey(
        InventoryBatch, on_delete=models.SET_NULL, null=True, blank=True
    )
    source_movement = models.ForeignKey(
        StockMovement, on_delete=models.CASCADE, related_name="cost_layers"
    )
    original_quantity = models.DecimalField(max_digits=14, decimal_places=4)
    remaining_quantity = models.DecimalField(max_digits=14, decimal_places=4)
    unit_cost = models.DecimalField(max_digits=14, decimal_places=4)
    received_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["received_at"]
        indexes = [models.Index(fields=["location", "ingredient", "remaining_quantity"])]


class StockAdjustment(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        SUBMITTED = "submitted", "Submitted"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        POSTED = "posted", "Posted"

    class AdjustmentType(models.TextChoices):
        MANUAL = "manual", "Manual Adjustment"
        PHYSICAL_COUNT = "physical_count", "Physical Stock Count"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    restaurant = models.ForeignKey("organizations.Restaurant", on_delete=models.CASCADE)
    branch = models.ForeignKey("organizations.Branch", on_delete=models.CASCADE)
    location = models.ForeignKey(InventoryLocation, on_delete=models.PROTECT)
    adjustment_number = models.CharField(max_length=48, unique=True)
    adjustment_type = models.CharField(
        max_length=24, choices=AdjustmentType.choices, default=AdjustmentType.MANUAL
    )
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.DRAFT, db_index=True
    )
    reason = models.CharField(max_length=255)
    notes = models.TextField(blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="created_adjustments",
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="approved_adjustments",
    )
    posted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]


class StockAdjustmentItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    adjustment = models.ForeignKey(
        StockAdjustment, on_delete=models.CASCADE, related_name="items"
    )
    ingredient = models.ForeignKey("menu.Ingredient", on_delete=models.PROTECT)
    system_quantity = models.DecimalField(max_digits=14, decimal_places=4)
    counted_quantity = models.DecimalField(max_digits=14, decimal_places=4)
    difference_quantity = models.DecimalField(max_digits=14, decimal_places=4)
    unit_cost = models.DecimalField(max_digits=14, decimal_places=4, default=Decimal("0.0000"))
    notes = models.CharField(max_length=255, blank=True, default="")


class StockTransfer(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        SUBMITTED = "submitted", "Submitted"
        APPROVED = "approved", "Approved"
        DISPATCHED = "dispatched", "Dispatched"
        PARTIALLY_RECEIVED = "partially_received", "Partially Received"
        RECEIVED = "received", "Received"
        REJECTED = "rejected", "Rejected"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    transfer_number = models.CharField(max_length=48, unique=True)
    source_branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.PROTECT, related_name="outgoing_transfers"
    )
    source_location = models.ForeignKey(
        InventoryLocation, on_delete=models.PROTECT, related_name="outgoing_transfers"
    )
    destination_branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.PROTECT, related_name="incoming_transfers"
    )
    destination_location = models.ForeignKey(
        InventoryLocation, on_delete=models.PROTECT, related_name="incoming_transfers"
    )
    status = models.CharField(
        max_length=24, choices=Status.choices, default=Status.DRAFT, db_index=True
    )
    notes = models.TextField(blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="created_transfers",
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="approved_transfers",
    )
    dispatched_at = models.DateTimeField(null=True, blank=True)
    received_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]


class StockTransferItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    transfer = models.ForeignKey(
        StockTransfer, on_delete=models.CASCADE, related_name="items"
    )
    ingredient = models.ForeignKey("menu.Ingredient", on_delete=models.PROTECT)
    unit = models.CharField(max_length=12)
    requested_quantity = models.DecimalField(max_digits=14, decimal_places=4)
    dispatched_quantity = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    received_quantity = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    rejected_quantity = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    unit_cost_snapshot = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    notes = models.CharField(max_length=255, blank=True, default="")


class WastageRecord(models.Model):
    class Reason(models.TextChoices):
        SPOILAGE = "spoilage", "Spoilage"
        EXPIRED = "expired", "Expired Ingredients"
        PREP_WASTE = "prep_waste", "Preparation Waste"
        OVERPRODUCTION = "overproduction", "Overproduction"
        DAMAGED = "damaged", "Damaged Goods"
        CONTAMINATION = "contamination", "Contamination"
        STORAGE_FAILURE = "storage_failure", "Storage Failure"
        OTHER = "other", "Other"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    restaurant = models.ForeignKey("organizations.Restaurant", on_delete=models.CASCADE)
    branch = models.ForeignKey("organizations.Branch", on_delete=models.CASCADE)
    location = models.ForeignKey(InventoryLocation, on_delete=models.PROTECT)
    ingredient = models.ForeignKey("menu.Ingredient", on_delete=models.PROTECT)
    batch = models.ForeignKey(
        InventoryBatch, on_delete=models.SET_NULL, null=True, blank=True
    )
    quantity = models.DecimalField(max_digits=14, decimal_places=4)
    unit = models.CharField(max_length=12)
    converted_stock_quantity = models.DecimalField(max_digits=14, decimal_places=4)
    reason = models.CharField(max_length=24, choices=Reason.choices)
    estimated_cost = models.DecimalField(
        max_digits=14, decimal_places=2, default=Decimal("0.00")
    )
    notes = models.TextField(blank=True, default="")
    idempotency_key = models.CharField(max_length=160, unique=True, null=True, blank=True)
    reported_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class InventoryConsumption(models.Model):
    class Status(models.TextChoices):
        CONSUMED = "consumed", "Consumed"
        REVERSED = "reversed", "Reversed"
        PARTIAL_SHORTAGE = "partial_shortage", "Partial Shortage"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    branch = models.ForeignKey("organizations.Branch", on_delete=models.CASCADE)
    order = models.ForeignKey(
        "pos.Order", on_delete=models.CASCADE, related_name="inventory_consumptions"
    )
    order_item = models.ForeignKey(
        "pos.OrderItem", on_delete=models.CASCADE, null=True, blank=True
    )
    kitchen_ticket_item = models.ForeignKey(
        "kitchen.KitchenTicketItem", on_delete=models.SET_NULL, null=True, blank=True
    )
    recipe = models.ForeignKey(
        "menu.Recipe", on_delete=models.SET_NULL, null=True, blank=True
    )
    recipe_version_number = models.PositiveIntegerField(default=1)
    trigger_event = models.CharField(max_length=32)
    status = models.CharField(
        max_length=24, choices=Status.choices, default=Status.CONSUMED
    )
    idempotency_key = models.CharField(max_length=180, unique=True)
    consumption_snapshot = models.JSONField(default=dict, blank=True)
    total_cost = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0.00"))
    created_at = models.DateTimeField(auto_now_add=True)
    reversed_at = models.DateTimeField(null=True, blank=True)


class InventoryConsumptionItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    consumption = models.ForeignKey(
        InventoryConsumption, on_delete=models.CASCADE, related_name="items"
    )
    ingredient = models.ForeignKey("menu.Ingredient", on_delete=models.PROTECT)
    location = models.ForeignKey(InventoryLocation, on_delete=models.PROTECT)
    batch = models.ForeignKey(
        InventoryBatch, on_delete=models.SET_NULL, null=True, blank=True
    )
    quantity_consumed = models.DecimalField(max_digits=14, decimal_places=4)
    unit = models.CharField(max_length=12)
    unit_cost = models.DecimalField(max_digits=14, decimal_places=4, default=Decimal("0.0000"))
    total_cost = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0.00"))
    movement = models.ForeignKey(
        StockMovement, on_delete=models.SET_NULL, null=True, blank=True
    )


class InventoryAlert(models.Model):
    class AlertType(models.TextChoices):
        LOW_STOCK = "low_stock", "Low Stock"
        OUT_OF_STOCK = "out_of_stock", "Out of Stock"
        EXPIRING_SOON = "expiring_soon", "Expiring Soon"
        EXPIRED = "expired", "Expired"

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        ACKNOWLEDGED = "acknowledged", "Acknowledged"
        RESOLVED = "resolved", "Resolved"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    branch = models.ForeignKey("organizations.Branch", on_delete=models.CASCADE)
    location = models.ForeignKey(
        InventoryLocation, on_delete=models.SET_NULL, null=True, blank=True
    )
    ingredient = models.ForeignKey("menu.Ingredient", on_delete=models.CASCADE)
    batch = models.ForeignKey(
        InventoryBatch, on_delete=models.SET_NULL, null=True, blank=True
    )
    alert_type = models.CharField(max_length=24, choices=AlertType.choices, db_index=True)
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.ACTIVE, db_index=True
    )
    current_quantity = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    threshold_quantity = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    suggested_reorder_quantity = models.DecimalField(
        max_digits=14, decimal_places=4, default=Decimal("0.0000")
    )
    dedupe_key = models.CharField(max_length=180, db_index=True)
    message = models.CharField(max_length=255)
    acknowledged_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    acknowledged_at = models.DateTimeField(null=True, blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["dedupe_key"],
                condition=Q(status__in=["active", "acknowledged"]),
                name="uniq_open_inventory_alert_dedupe",
            )
        ]


class InventoryValuationSnapshot(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    branch = models.ForeignKey(
        "organizations.Branch", on_delete=models.SET_NULL, null=True, blank=True
    )
    snapshot_date = models.DateField(db_index=True)
    costing_method = models.CharField(max_length=16)
    total_value = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    total_items = models.PositiveIntegerField(default=0)
    breakdown = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-snapshot_date", "-created_at"]
