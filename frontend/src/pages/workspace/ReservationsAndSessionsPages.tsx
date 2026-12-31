import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calendar, Check, Plus, UserCheck, X } from "lucide-react";
import {
  Button,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  Modal,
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
import { ApiError } from "@/services/apiClient";
import { seatingApi } from "@/services/seatingApi";

export const ReservationsPage: React.FC<{ calendarView?: boolean }> = ({
  calendarView = false,
}) => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    customer_name: "",
    customer_phone: "",
    party_size: "4",
    start_at: "",
    table_id: "",
    special_requests: "",
  });

  const resvQuery = useQuery({
    queryKey: ["reservations", activeOrg?.id, activeBranchId, statusFilter, search],
    queryFn: () =>
      seatingApi.listReservations({
        organization: activeOrg?.id,
        branch: activeBranchId,
        status: statusFilter,
        search,
      }),
    enabled: Boolean(activeOrg?.id),
  });

  const tablesQuery = useQuery({
    queryKey: ["seating-tables", activeOrg?.id, activeBranchId],
    queryFn: () => seatingApi.listTables({ organization: activeOrg?.id, branch: activeBranchId }),
    enabled: Boolean(activeOrg?.id),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      seatingApi.createReservation(
        { organization: activeOrg?.id, branch: activeBranchId },
        {
          customer_name: form.customer_name,
          customer_phone: form.customer_phone,
          party_size: Number(form.party_size),
          start_at: new Date(form.start_at).toISOString(),
          table_ids: form.table_id ? [form.table_id] : [],
          special_requests: form.special_requests,
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reservations"] });
      setOpen(false);
      setForm({ customer_name: "", customer_phone: "", party_size: "4", start_at: "", table_id: "", special_requests: "" });
      pushToast({ tone: "success", title: "Reservation created" });
    },
    onError: (e) => pushToast({ tone: "error", title: e instanceof ApiError ? e.message : "Failed" }),
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "confirm" | "cancel" | "seat" | "no-show" }) =>
      seatingApi.reservationAction(id, action),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reservations"] });
      queryClient.invalidateQueries({ queryKey: ["seating-tables"] });
      pushToast({ tone: "success", title: "Reservation updated" });
    },
    onError: (e) => pushToast({ tone: "error", title: e instanceof ApiError ? e.message : "Failed" }),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <PageHeading>{calendarView ? "Reservation Calendar" : "Reservations"}</PageHeading>
          <SupportingText>
            Schedule bookings, prevent table conflicts, and seat arriving guests.
          </SupportingText>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          New Reservation
        </Button>
      </div>

      <GlassCard className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="flex-1">
          <SearchInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by guest name, phone, or reservation #..."
          />
        </div>
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="sm:w-44"
          options={[
            { value: "", label: "All statuses" },
            { value: "pending", label: "Pending" },
            { value: "confirmed", label: "Confirmed" },
            { value: "seated", label: "Seated" },
            { value: "completed", label: "Completed" },
            { value: "cancelled", label: "Cancelled" },
            { value: "no_show", label: "No-show" },
          ]}
        />
      </GlassCard>

      <GlassCard className="overflow-hidden">
        {resvQuery.isLoading ? (
          <div className="p-6"><LoadingSkeleton rows={4} /></div>
        ) : resvQuery.isError ? (
          <div className="p-6">
            <EmptyState
              title="Unable to load reservations"
              description={resvQuery.error instanceof Error ? resvQuery.error.message : "Failed to load reservations."}
              action={<Button size="sm" onClick={() => void resvQuery.refetch()}>Retry</Button>}
            />
          </div>
        ) : !Array.isArray(resvQuery.data) || resvQuery.data.length === 0 ? (
          <EmptyState title="No reservations" description="Create a reservation to manage bookings." />
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {resvQuery.data.map((r) => (
              <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-[var(--accent-primary)]" />
                    <span className="font-semibold text-[var(--text-primary)]">{r.customer_name}</span>
                    <span className="font-mono text-xs text-[var(--text-muted)]">{r.reservation_number}</span>
                    <StatusBadge label={r.status} tone={toneForStatus(r.status)} />
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-1">
                    {new Date(r.start_at).toLocaleString()} · {r.party_size} guests · Tables:{" "}
                    {(r.table_numbers ?? []).join(", ") || "Unassigned"}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {r.status === "pending" && (
                    <Button size="sm" variant="secondary" onClick={() => actionMutation.mutate({ id: r.id, action: "confirm" })}>
                      <Check className="h-3.5 w-3.5" />
                      Confirm
                    </Button>
                  )}
                  {(r.status === "pending" || r.status === "confirmed") && (
                    <>
                      <Button size="sm" onClick={() => actionMutation.mutate({ id: r.id, action: "seat" })}>
                        <UserCheck className="h-3.5 w-3.5" />
                        Seat
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => actionMutation.mutate({ id: r.id, action: "cancel" })}>
                        <X className="h-3.5 w-3.5" />
                        Cancel
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      <Modal open={open} onClose={() => setOpen(false)} title="Create Reservation">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <TextInput label="Customer Name" value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} required />
          <TextInput label="Phone Number" value={form.customer_phone} onChange={(e) => setForm({ ...form, customer_phone: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <TextInput label="Party Size" type="number" value={form.party_size} onChange={(e) => setForm({ ...form, party_size: e.target.value })} required />
            <TextInput label="Date & Time" type="datetime-local" value={form.start_at} onChange={(e) => setForm({ ...form, start_at: e.target.value })} required />
          </div>
          <Select
            label="Assign Table (Optional)"
            value={form.table_id}
            onChange={(e) => setForm({ ...form, table_id: e.target.value })}
            options={[
              { value: "", label: "Unassigned" },
              ...(tablesQuery.data?.tables || []).map((t) => ({
                value: t.id,
                label: `${t.table_number} (${t.capacity} seats)`,
              })),
            ]}
          />
          <TextInput label="Special Requests" value={form.special_requests} onChange={(e) => setForm({ ...form, special_requests: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createMutation.isPending}>Book Reservation</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const DiningSessionsPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["dining-sessions", activeOrg?.id, activeBranchId],
    queryFn: () => seatingApi.listSessions({ organization: activeOrg?.id, branch: activeBranchId }),
    enabled: Boolean(activeOrg?.id),
  });

  const closeMutation = useMutation({
    mutationFn: (id: string) => seatingApi.closeSession(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dining-sessions"] });
      queryClient.invalidateQueries({ queryKey: ["seating-tables"] });
      pushToast({ tone: "success", title: "Session closed — tables moved to cleaning" });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <PageHeading>Dining Sessions</PageHeading>
        <SupportingText>Track active and completed guest visits across branch tables.</SupportingText>
      </div>

      <GlassCard className="p-5">
        {isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : !data || data.length === 0 ? (
          <EmptyState title="No dining sessions" description="Seat a walk-in or reservation to start a session." />
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {data.map((s) => (
              <div key={s.id} className="py-3.5 flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">{s.customer_name}</span>
                    <StatusBadge label={s.status} tone={toneForStatus(s.status === "completed" ? "resolved" : "active")} />
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    {s.guest_count} guests · Tables: {s.table_numbers.join(", ") || "—"} · Orders: {s.orders_count}
                  </p>
                </div>
                {s.status !== "completed" && (
                  <Button size="sm" variant="secondary" onClick={() => closeMutation.mutate(s.id)}>
                    Close Session
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};
