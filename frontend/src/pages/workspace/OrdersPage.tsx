import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { useOutletContext } from "react-router-dom";
import {
  Button,
  Drawer,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  PageHeading,
  SearchInput,
  Select,
  StatusBadge,
  SupportingText,
  TextInput,
  toneForStatus,
  useToast,
} from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { posApi, PosOrder } from "@/services/posApi";
import { ApiError } from "@/services/apiClient";

export const OrdersPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const outlet = useOutletContext<{ activeRestaurantId: string }>();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<PosOrder | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: [
      "pos-orders",
      activeOrg?.id,
      outlet?.activeRestaurantId,
      activeBranchId,
      search,
      statusFilter,
      paymentFilter,
    ],
    queryFn: () =>
      posApi.listOrders({
        organization: activeOrg?.id,
        restaurant: outlet?.activeRestaurantId || null,
        branch: activeBranchId,
        search,
        status: statusFilter,
        payment_status: paymentFilter,
      }),
    enabled: Boolean(activeOrg?.id),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      posApi.changeStatus(id, status),
    onSuccess: (updated) => {
      setSelectedOrder(updated);
      queryClient.invalidateQueries({ queryKey: ["pos-orders"] });
      pushToast({ tone: "success", title: `Order status updated to ${updated.status}` });
    },
    onError: (err) =>
      pushToast({ tone: "error", title: err instanceof ApiError ? err.message : "Failed" }),
  });

  const refundMutation = useMutation({
    mutationFn: () =>
      posApi.createRefund(selectedOrder!.id, refundAmount, refundReason || "Customer refund"),
    onSuccess: () => {
      setRefundAmount("");
      setRefundReason("");
      setSelectedOrder(null);
      queryClient.invalidateQueries({ queryKey: ["pos-orders"] });
      queryClient.invalidateQueries({ queryKey: ["workspace-overview"] });
      pushToast({ tone: "success", title: "Refund processed" });
    },
    onError: (err) =>
      pushToast({ tone: "error", title: err instanceof ApiError ? err.message : "Refund failed" }),
  });

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>Order History & Management</PageHeading>
        <SupportingText>
          Search orders, manage status transitions, collect payments, and process refunds.
        </SupportingText>
      </div>

      <GlassCard className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="flex-1">
          <SearchInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by order #, customer, or phone..."
          />
        </div>
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="sm:w-44"
          options={[
            { value: "", label: "All order statuses" },
            { value: "placed", label: "Placed" },
            { value: "confirmed", label: "Confirmed" },
            { value: "preparing", label: "Preparing" },
            { value: "ready", label: "Ready" },
            { value: "completed", label: "Completed" },
            { value: "cancelled", label: "Cancelled" },
          ]}
        />
        <Select
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value)}
          className="sm:w-44"
          options={[
            { value: "", label: "All payments" },
            { value: "unpaid", label: "Unpaid" },
            { value: "partial", label: "Partial" },
            { value: "paid", label: "Paid" },
            { value: "refunded", label: "Refunded" },
          ]}
        />
      </GlassCard>

      <GlassCard className="overflow-hidden">
        {isLoading ? (
          <div className="p-6"><LoadingSkeleton rows={5} /></div>
        ) : !data || data.length === 0 ? (
          <EmptyState title="No orders found" description="Orders placed in POS will appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-xs font-medium text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-3.5">Order #</th>
                  <th className="px-5 py-3.5">Branch</th>
                  <th className="px-5 py-3.5">Type</th>
                  <th className="px-5 py-3.5">Total</th>
                  <th className="px-5 py-3.5">Payment</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.map((ord) => (
                  <tr key={ord.id} className="hover:bg-[var(--bg-secondary)]">
                    <td className="px-5 py-3.5 font-mono text-xs font-semibold">{ord.order_number}</td>
                    <td className="px-5 py-3.5">{ord.branch_name}</td>
                    <td className="px-5 py-3.5 capitalize">{ord.order_type.replace(/_/g, " ")}</td>
                    <td className="px-5 py-3.5 tabular-nums font-medium">{ord.total_amount}</td>
                    <td className="px-5 py-3.5">
                      <StatusBadge label={ord.payment_status} tone={toneForStatus(ord.payment_status)} />
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge label={ord.status} tone={toneForStatus(ord.status)} />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Button size="sm" variant="secondary" onClick={() => setSelectedOrder(ord)}>
                        Inspect
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <Drawer
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={selectedOrder?.order_number || "Order Details"}
        subtitle={`${selectedOrder?.branch_name || ""} · Total: ${selectedOrder?.total_amount || ""}`}
      >
        {selectedOrder && (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap gap-2">
              {selectedOrder.status === "placed" && (
                <Button size="sm" onClick={() => statusMutation.mutate({ id: selectedOrder.id, status: "confirmed" })}>
                  Confirm
                </Button>
              )}
              {selectedOrder.status === "confirmed" && (
                <Button size="sm" onClick={() => statusMutation.mutate({ id: selectedOrder.id, status: "preparing" })}>
                  Start Preparing
                </Button>
              )}
              {selectedOrder.status === "preparing" && (
                <Button size="sm" onClick={() => statusMutation.mutate({ id: selectedOrder.id, status: "ready" })}>
                  Mark Ready
                </Button>
              )}
              {selectedOrder.status === "ready" && (
                <Button size="sm" onClick={() => statusMutation.mutate({ id: selectedOrder.id, status: "completed" })}>
                  Complete
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" />
                Print
              </Button>
            </div>

            <div>
              <h4 className="font-semibold mb-2">Items</h4>
              <div className="space-y-1.5">
                {selectedOrder.items.map((it) => (
                  <div key={it.id} className="flex justify-between text-xs">
                    <span>
                      {it.quantity}x {it.product_name_snapshot}{" "}
                      {it.variant_name_snapshot ? `(${it.variant_name_snapshot})` : ""}
                    </span>
                    <span className="tabular-nums">{it.line_total}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-[var(--border-subtle)] pt-3 space-y-1 text-xs">
              <div className="flex justify-between"><span>Subtotal</span><span>{selectedOrder.subtotal}</span></div>
              <div className="flex justify-between"><span>Discounts</span><span>-{selectedOrder.discount_total}</span></div>
              <div className="flex justify-between"><span>Tax</span><span>{selectedOrder.tax_total}</span></div>
              <div className="flex justify-between font-semibold text-sm"><span>Total</span><span>{selectedOrder.total_amount}</span></div>
              <div className="flex justify-between text-emerald-600"><span>Paid</span><span>{selectedOrder.paid_amount}</span></div>
              <div className="flex justify-between text-rose-600"><span>Refunded</span><span>{selectedOrder.refunded_amount}</span></div>
            </div>

            {Number(selectedOrder.paid_amount) > Number(selectedOrder.refunded_amount) && (
              <div className="border-t border-[var(--border-subtle)] pt-4 space-y-3">
                <h4 className="font-semibold">Process Refund</h4>
                <TextInput
                  label="Refund Amount"
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  placeholder="0.00"
                />
                <TextInput
                  label="Reason"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="Reason for refund"
                />
                <Button
                  variant="destructive"
                  size="sm"
                  loading={refundMutation.isPending}
                  onClick={() => refundMutation.mutate()}
                >
                  Submit Refund
                </Button>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
};
