import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus, Printer, ShoppingCart, Trash2 } from "lucide-react";
import { useOutletContext } from "react-router-dom";
import {
  Button,
  Checkbox,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  Modal,
  PageHeading,
  Radio,
  SearchInput,
  Select,
  StatusBadge,
  SupportingText,
  TextInput,
  useToast,
} from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { posApi, PosMenuItem, PosOrder } from "@/services/posApi";
import { ApiError } from "@/services/apiClient";

interface CartItem {
  key: string;
  menuItem: PosMenuItem;
  variantId: string;
  variantName: string;
  optionIds: string[];
  addonIds: string[];
  unitPrice: number;
  quantity: number;
  specialInstructions: string;
}

export const PosPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const outlet = useOutletContext<{ activeRestaurantId: string }>();
  const activeRestaurantId = outlet?.activeRestaurantId || "";
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [orderType, setOrderType] = useState<"dine_in" | "takeout" | "delivery">("dine_in");
  const [tableRef, setTableRef] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [couponCode, setCouponCode] = useState("");

  // Customization modal state
  const [customizing, setCustomizing] = useState<PosMenuItem | null>(null);
  const [selVariant, setSelVariant] = useState("");
  const [selOptions, setSelOptions] = useState<string[]>([]);
  const [selAddons, setSelAddons] = useState<string[]>([]);
  const [specialNotes, setSpecialNotes] = useState("");

  // Checkout / Receipt modal state
  const [checkoutOrder, setCheckoutOrder] = useState<PosOrder | null>(null);
  const [paymentRows, setPaymentRows] = useState<
    Array<{ method: string; amount: string; tendered_amount?: string; external_reference?: string }>
  >([{ method: "cash", amount: "", tendered_amount: "" }]);
  const [receiptData, setReceiptData] = useState<{
    receipt_number: string;
    snapshot: Record<string, unknown>;
  } | null>(null);

  const menuQuery = useQuery({
    queryKey: ["pos-menu", activeOrg?.id, activeRestaurantId, search],
    queryFn: () =>
      posApi.getMenu({
        organization: activeOrg?.id,
        restaurant: activeRestaurantId || null,
        search,
      }),
    enabled: Boolean(activeOrg?.id),
  });

  const filteredItems = useMemo(() => {
    const list = menuQuery.data?.items || [];
    if (!selectedCategory) return list;
    return list.filter((i) => i.category === selectedCategory);
  }, [menuQuery.data, selectedCategory]);

  const openItemSelector = (item: PosMenuItem) => {
    if (!item.is_available) return;
    const variants = item.variants ?? [];
    const customGroups = item.customization_groups ?? [];
    const addons = item.addons ?? [];
    if (variants.length === 0 && customGroups.length === 0 && addons.length === 0) {
      addToCart(item, "", "", [], [], Number(item.base_price), "");
      return;
    }
    const defVar = variants.find((v) => v.is_default) || variants[0];
    setSelVariant(defVar ? defVar.id : "");
    setSelOptions([]);
    setSelAddons([]);
    setSpecialNotes("");
    setCustomizing(item);
  };

  const addToCart = (
    item: PosMenuItem,
    variantId: string,
    variantName: string,
    optionIds: string[],
    addonIds: string[],
    unitPrice: number,
    notes: string
  ) => {
    const key = `${item.id}-${variantId}-${optionIds.sort().join(",")}-${addonIds.sort().join(",")}`;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.key === key);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [
        ...prev,
        {
          key,
          menuItem: item,
          variantId,
          variantName,
          optionIds,
          addonIds,
          unitPrice,
          quantity: 1,
          specialInstructions: notes,
        },
      ];
    });
  };

  const confirmCustomization = () => {
    if (!customizing) return;
    const v = customizing.variants.find((x) => x.id === selVariant);
    let price = Number(customizing.base_price) + (v ? Number(v.price_delta) : 0);
    for (const grp of customizing.customization_groups) {
      for (const opt of grp.options) {
        if (selOptions.includes(opt.id)) price += Number(opt.price_delta);
      }
    }
    for (const ad of customizing.addons) {
      if (selAddons.includes(ad.id)) price += Number(ad.price);
    }
    addToCart(
      customizing,
      selVariant,
      v?.name || "",
      selOptions,
      selAddons,
      price,
      specialNotes
    );
    setCustomizing(null);
  };

  const cartSubtotal = cart.reduce((sum, c) => sum + c.unitPrice * c.quantity, 0);

  const createOrderMutation = useMutation({
    mutationFn: () =>
      posApi.createOrder(
        {
          organization: activeOrg?.id,
          restaurant: activeRestaurantId || null,
          branch: activeBranchId,
        },
        {
          idempotency_key: `pos-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          order_type: orderType,
          table_reference: tableRef,
          customer_name: customerName,
          customer_phone: customerPhone,
          delivery_address: deliveryAddress,
          coupon_code: couponCode,
          items: cart.map((c) => ({
            menu_item_id: c.menuItem.id,
            variant_id: c.variantId || undefined,
            customization_option_ids: c.optionIds,
            addons: c.addonIds.map((id) => ({ addon_id: id, quantity: 1 })),
            quantity: c.quantity,
            special_instructions: c.specialInstructions,
          })),
        }
      ),
    onSuccess: (order) => {
      setCart([]);
      setCouponCode("");
      setCheckoutOrder(order);
      setPaymentRows([{ method: "cash", amount: order.total_amount, tendered_amount: order.total_amount }]);
      queryClient.invalidateQueries({ queryKey: ["pos-orders"] });
      queryClient.invalidateQueries({ queryKey: ["workspace-overview"] });
      pushToast({ tone: "success", title: `Order ${order.order_number} placed` });
    },
    onError: (err) => {
      pushToast({
        tone: "error",
        title: err instanceof ApiError ? err.message : "Failed to create order",
      });
    },
  });

  const payMutation = useMutation({
    mutationFn: () =>
      posApi.collectPayments(
        checkoutOrder!.id,
        paymentRows,
        `pay-${checkoutOrder!.id}-${Date.now()}`
      ),
    onSuccess: async (updated) => {
      setCheckoutOrder(null);
      queryClient.invalidateQueries({ queryKey: ["pos-orders"] });
      queryClient.invalidateQueries({ queryKey: ["workspace-overview"] });
      pushToast({ tone: "success", title: `Payment collected (${updated.payment_status})` });
      const rcpt = await posApi.getReceipt(updated.id);
      setReceiptData(rcpt);
    },
    onError: (err) => {
      pushToast({
        tone: "error",
        title: err instanceof ApiError ? err.message : "Payment failed",
      });
    },
  });

  if (!activeOrg) return <EmptyState title="No organization" description="Select an organization first." />;

  return (
    <div className="space-y-4">
      <div>
        <PageHeading>Point of Sale</PageHeading>
        <SupportingText>Fast, backend-validated order entry, tax calculation, and split checkout.</SupportingText>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Menu & Product Selection */}
        <div className="lg:col-span-7 space-y-4">
          <GlassCard className="p-4 space-y-3">
            <SearchInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search menu items..."
            />
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={selectedCategory === "" ? "primary" : "secondary"}
                onClick={() => setSelectedCategory("")}
              >
                All
              </Button>
              {menuQuery.data?.categories.map((cat) => (
                <Button
                  key={cat.id}
                  size="sm"
                  variant={selectedCategory === cat.id ? "primary" : "secondary"}
                  onClick={() => setSelectedCategory(cat.id)}
                >
                  {cat.name}
                </Button>
              ))}
            </div>
          </GlassCard>

          {menuQuery.isLoading ? (
            <LoadingSkeleton rows={4} />
          ) : menuQuery.isError ? (
            <GlassCard className="p-8">
              <EmptyState
                title="Unable to load POS menu"
                description={menuQuery.error instanceof Error ? menuQuery.error.message : "Failed to load menu."}
                action={<Button size="sm" onClick={() => void menuQuery.refetch()}>Retry</Button>}
              />
            </GlassCard>
          ) : filteredItems.length === 0 ? (
            <GlassCard className="p-8">
              <EmptyState
                title="No menu items available"
                description="Add menu categories and items for this restaurant to begin taking orders."
              />
            </GlassCard>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredItems.map((item) => (
                <GlassCard
                  key={item.id}
                  interactive={item.is_available}
                  className={`p-4 flex flex-col justify-between ${
                    !item.is_available ? "opacity-55" : ""
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-[var(--text-primary)]">{item.name}</p>
                      <span className="font-semibold tabular-nums text-[var(--accent-primary)]">
                        {item.base_price}
                      </span>
                    </div>
                    {item.description && (
                      <p className="text-xs text-[var(--text-muted)] mt-1 line-clamp-2">
                        {item.description}
                      </p>
                    )}
                  </div>
                  <div className="mt-4 flex items-center justify-between">
                    <StatusBadge
                      label={item.is_available ? "Available" : "Out of stock"}
                      tone={item.is_available ? "success" : "danger"}
                    />
                    <Button
                      size="sm"
                      disabled={!item.is_available}
                      onClick={() => openItemSelector(item)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </Button>
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </div>

        {/* Current Order & Checkout Panel */}
        <GlassCard className="lg:col-span-5 p-5 space-y-4 sticky top-20">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-[var(--accent-primary)]" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Current Order</h2>
            </div>
            {cart.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setCart([])}>
                Clear
              </Button>
            )}
          </div>

          <Select
            label="Order Type"
            value={orderType}
            onChange={(e) => setOrderType(e.target.value as "dine_in" | "takeout" | "delivery")}
            options={[
              { value: "dine_in", label: "Dine In" },
              { value: "takeout", label: "Takeaway" },
              { value: "delivery", label: "Delivery" },
            ]}
          />

          {orderType === "dine_in" && (
            <TextInput
              label="Table Reference"
              value={tableRef}
              onChange={(e) => setTableRef(e.target.value)}
              placeholder="e.g. T-04"
            />
          )}
          {orderType !== "dine_in" && (
            <div className="grid grid-cols-2 gap-2">
              <TextInput
                label="Customer Name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
              <TextInput
                label="Phone"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
              />
            </div>
          )}
          {orderType === "delivery" && (
            <TextInput
              label="Delivery Address"
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
            />
          )}

          {cart.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)] py-6 text-center">
              Select items from the menu to build an order.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] max-h-60 overflow-y-auto">
              {cart.map((c) => (
                <div key={c.key} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-[var(--text-primary)] truncate">
                      {c.menuItem.name} {c.variantName ? `(${c.variantName})` : ""}
                    </p>
                    <p className="text-xs text-[var(--text-muted)] tabular-nums">
                      {(c.unitPrice * c.quantity).toFixed(2)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="icon"
                      variant="secondary"
                      onClick={() =>
                        setCart((prev) =>
                          prev
                            .map((x) =>
                              x.key === c.key ? { ...x, quantity: x.quantity - 1 } : x
                            )
                            .filter((x) => x.quantity > 0)
                        )
                      }
                      aria-label="Decrease quantity"
                    >
                      <Minus className="h-3 w-3" />
                    </Button>
                    <span className="w-6 text-center text-xs font-semibold tabular-nums">
                      {c.quantity}
                    </span>
                    <Button
                      size="icon"
                      variant="secondary"
                      onClick={() =>
                        setCart((prev) =>
                          prev.map((x) =>
                            x.key === c.key ? { ...x, quantity: x.quantity + 1 } : x
                          )
                        )
                      }
                      aria-label="Increase quantity"
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => setCart((prev) => prev.filter((x) => x.key !== c.key))}
                      aria-label="Remove item"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-[var(--error)]" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <TextInput
            label="Coupon Code (Optional)"
            value={couponCode}
            onChange={(e) => setCouponCode(e.target.value)}
            placeholder="PROMO10"
          />

          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-1 text-sm">
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Estimated Subtotal</span>
              <span className="font-semibold tabular-nums">{cartSubtotal.toFixed(2)}</span>
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              Final taxes and discounts are calculated authoritatively on submission.
            </p>
          </div>

          <Button
            className="w-full"
            disabled={cart.length === 0}
            loading={createOrderMutation.isPending}
            onClick={() => createOrderMutation.mutate()}
          >
            Place Order & Proceed to Checkout
          </Button>
        </GlassCard>
      </div>

      {/* Customization Modal */}
      <Modal
        open={Boolean(customizing)}
        onClose={() => setCustomizing(null)}
        title={customizing?.name || "Customize Item"}
      >
        {customizing && (
          <div className="space-y-4">
            {customizing.variants.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase text-[var(--text-muted)]">Variant</p>
                {customizing.variants.map((v) => (
                  <Radio
                    key={v.id}
                    name="pos-variant"
                    label={`${v.name} (+${v.price_delta})`}
                    checked={selVariant === v.id}
                    onChange={() => setSelVariant(v.id)}
                  />
                ))}
              </div>
            )}

            {customizing.customization_groups.map((grp) => (
              <div key={grp.id} className="space-y-2">
                <p className="text-xs font-semibold uppercase text-[var(--text-muted)]">
                  {grp.name} {grp.is_required ? "(Required)" : ""}
                </p>
                {grp.options.map((opt) => (
                  <Checkbox
                    key={opt.id}
                    label={`${opt.name} (+${opt.price_delta})`}
                    checked={selOptions.includes(opt.id)}
                    onChange={() =>
                      setSelOptions((prev) =>
                        prev.includes(opt.id) ? prev.filter((x) => x !== opt.id) : [...prev, opt.id]
                      )
                    }
                  />
                ))}
              </div>
            ))}

            {customizing.addons.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase text-[var(--text-muted)]">Add-ons</p>
                {customizing.addons.map((ad) => (
                  <Checkbox
                    key={ad.id}
                    label={`${ad.name} (+${ad.price})`}
                    checked={selAddons.includes(ad.id)}
                    onChange={() =>
                      setSelAddons((prev) =>
                        prev.includes(ad.id) ? prev.filter((x) => x !== ad.id) : [...prev, ad.id]
                      )
                    }
                  />
                ))}
              </div>
            )}

            <TextInput
              label="Special Instructions"
              value={specialNotes}
              onChange={(e) => setSpecialNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setCustomizing(null)}>Cancel</Button>
              <Button onClick={confirmCustomization}>Add to Order</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Checkout & Split Payment Modal */}
      <Modal
        open={Boolean(checkoutOrder)}
        onClose={() => setCheckoutOrder(null)}
        title={`Checkout · ${checkoutOrder?.order_number || ""}`}
        subtitle={`Total Payable: ${checkoutOrder?.total_amount || "0.00"} (Tax: ${checkoutOrder?.tax_total || "0.00"})`}
      >
        {checkoutOrder && (
          <div className="space-y-4">
            {paymentRows.map((row, idx) => (
              <div key={idx} className="grid grid-cols-3 gap-2 items-end">
                <Select
                  label="Method"
                  value={row.method}
                  onChange={(e) => {
                    const next = [...paymentRows];
                    next[idx] = { ...next[idx], method: e.target.value };
                    setPaymentRows(next);
                  }}
                  options={[
                    { value: "cash", label: "Cash" },
                    { value: "upi", label: "UPI" },
                    { value: "card", label: "Card" },
                    { value: "bank_transfer", label: "Bank Transfer" },
                  ]}
                />
                <TextInput
                  label="Amount"
                  value={row.amount}
                  onChange={(e) => {
                    const next = [...paymentRows];
                    next[idx] = { ...next[idx], amount: e.target.value };
                    setPaymentRows(next);
                  }}
                />
                <TextInput
                  label={row.method === "cash" ? "Tendered" : "Reference"}
                  value={row.method === "cash" ? row.tendered_amount || "" : row.external_reference || ""}
                  onChange={(e) => {
                    const next = [...paymentRows];
                    if (row.method === "cash") next[idx].tendered_amount = e.target.value;
                    else next[idx].external_reference = e.target.value;
                    setPaymentRows(next);
                  }}
                />
              </div>
            ))}

            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setPaymentRows((prev) => [...prev, { method: "upi", amount: "0.00" }])
              }
            >
              + Split Payment
            </Button>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setCheckoutOrder(null)}>Pay Later</Button>
              <Button loading={payMutation.isPending} onClick={() => payMutation.mutate()}>
                Confirm Payment
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Receipt Preview Modal */}
      <Modal
        open={Boolean(receiptData)}
        onClose={() => setReceiptData(null)}
        title={`Receipt · ${receiptData?.receipt_number || ""}`}
      >
        {receiptData && (
          <div className="space-y-4 font-mono text-xs">
            <pre className="rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] p-4 overflow-x-auto">
              {JSON.stringify(receiptData.snapshot, null, 2)}
            </pre>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                Print Receipt
              </Button>
              <Button onClick={() => setReceiptData(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
