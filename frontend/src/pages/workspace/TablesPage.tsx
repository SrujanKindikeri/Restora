import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, Layers, Plus, Sparkles, UserPlus } from "lucide-react";
import { Link } from "react-router-dom";
import {
  Button,
  Checkbox,
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  Modal,
  PageHeading,
  Select,
  StatusBadge,
  SupportingText,
  TextInput,
  useToast,
} from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { ApiError } from "@/services/apiClient";
import { seatingApi, SeatingTable } from "@/services/seatingApi";

export const TablesPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [tableForm, setTableForm] = useState({ table_number: "", capacity: "4", shape: "square" });

  const [walkInTable, setWalkInTable] = useState<SeatingTable | null>(null);
  const [walkInForm, setWalkInForm] = useState({ guest_count: "2", customer_name: "Walk-in Guest", customer_phone: "" });

  const [transferSessionId, setTransferSessionId] = useState<string | null>(null);
  const [transferTargetId, setTransferTargetId] = useState("");

  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeIds, setMergeIds] = useState<string[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: ["seating-tables", activeOrg?.id, activeBranchId],
    queryFn: () => seatingApi.listTables({ organization: activeOrg?.id, branch: activeBranchId }),
    enabled: Boolean(activeOrg?.id),
    refetchInterval: 10000,
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["seating-tables"] });
    queryClient.invalidateQueries({ queryKey: ["dining-sessions"] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      seatingApi.createTable(
        { organization: activeOrg?.id, branch: activeBranchId },
        {
          table_number: tableForm.table_number,
          capacity: Number(tableForm.capacity),
          shape: tableForm.shape as SeatingTable["shape"],
        }
      ),
    onSuccess: () => {
      invalidateAll();
      setCreateOpen(false);
      setTableForm({ table_number: "", capacity: "4", shape: "square" });
      pushToast({ tone: "success", title: "Table created" });
    },
    onError: (e) => pushToast({ tone: "error", title: e instanceof ApiError ? e.message : "Failed" }),
  });

  const walkInMutation = useMutation({
    mutationFn: () =>
      seatingApi.startWalkInSession(
        { organization: activeOrg?.id, branch: activeBranchId },
        {
          table_ids: [walkInTable!.id],
          guest_count: Number(walkInForm.guest_count),
          customer_name: walkInForm.customer_name,
          customer_phone: walkInForm.customer_phone,
        }
      ),
    onSuccess: () => {
      invalidateAll();
      setWalkInTable(null);
      pushToast({ tone: "success", title: "Walk-in party seated" });
    },
    onError: (e) => pushToast({ tone: "error", title: e instanceof ApiError ? e.message : "Failed" }),
  });

  const markCleanMutation = useMutation({
    mutationFn: (id: string) => seatingApi.updateTable(id, { status: "available" }),
    onSuccess: () => {
      invalidateAll();
      pushToast({ tone: "success", title: "Table marked available" });
    },
  });

  const transferMutation = useMutation({
    mutationFn: () => seatingApi.transferSession(transferSessionId!, [transferTargetId], "Staff transfer"),
    onSuccess: () => {
      invalidateAll();
      setTransferSessionId(null);
      pushToast({ tone: "success", title: "Session transferred" });
    },
    onError: (e) => pushToast({ tone: "error", title: e instanceof ApiError ? e.message : "Transfer failed" }),
  });

  const mergeMutation = useMutation({
    mutationFn: () =>
      seatingApi.mergeTables({ organization: activeOrg?.id, branch: activeBranchId }, mergeIds),
    onSuccess: () => {
      invalidateAll();
      setMergeOpen(false);
      setMergeIds([]);
      pushToast({ tone: "success", title: "Tables merged" });
    },
    onError: (e) => pushToast({ tone: "error", title: e instanceof ApiError ? e.message : "Merge failed" }),
  });

  const availableTables = (data?.tables || []).filter((t) => t.status === "available");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <PageHeading>Table Management</PageHeading>
          <SupportingText>
            Live table availability, walk-in seating, transfers, and combined seating.
          </SupportingText>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/workspace/floor-plan">
            <Button variant="secondary">Floor Plan Builder</Button>
          </Link>
          <Button variant="secondary" onClick={() => setMergeOpen(true)}>
            <Layers className="h-4 w-4" />
            Merge Tables
          </Button>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            New Table
          </Button>
        </div>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : !data || data.tables.length === 0 ? (
        <GlassCard className="p-8">
          <EmptyState
            title="No tables configured"
            description="Create tables for this branch to track seating and reservations."
          />
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {data.tables.map((t) => (
            <GlassCard key={t.id} interactive className="p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-lg font-semibold text-[var(--text-primary)]">
                    {t.table_number}
                  </span>
                  <StatusBadge
                    label={t.status}
                    tone={
                      t.status === "available"
                        ? "success"
                        : t.status === "cleaning"
                          ? "warning"
                          : t.status === "seated" || t.status === "occupied"
                            ? "info"
                            : "danger"
                    }
                  />
                </div>
                <p className="text-xs text-[var(--text-muted)] mt-1 capitalize">
                  {t.capacity} seats · {t.shape} {t.dining_area_name ? `· ${t.dining_area_name}` : ""}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {t.status === "available" && (
                  <Button size="sm" onClick={() => setWalkInTable(t)}>
                    <UserPlus className="h-3.5 w-3.5" />
                    Seat Walk-in
                  </Button>
                )}
                {t.status === "cleaning" && (
                  <Button size="sm" variant="secondary" onClick={() => markCleanMutation.mutate(t.id)}>
                    <Sparkles className="h-3.5 w-3.5" />
                    Mark Clean
                  </Button>
                )}
                {t.active_session_id && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setTransferSessionId(t.active_session_id);
                      setTransferTargetId(availableTables[0]?.id || "");
                    }}
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    Transfer
                  </Button>
                )}
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {data && data.combinations.length > 0 && (
        <GlassCard className="p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Merged Table Groups</h3>
          <div className="flex flex-wrap gap-3">
            {data.combinations.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3.5 py-2 text-xs flex items-center gap-3"
              >
                <span className="font-semibold">{c.name}</span>
                <span className="text-[var(--text-muted)]">{c.combined_capacity} seats</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    seatingApi.splitTables({ organization: activeOrg?.id, branch: activeBranchId }, c.id).then(invalidateAll)
                  }
                >
                  Split
                </Button>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* Create Table Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Table">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <TextInput
            label="Table Number / Name"
            value={tableForm.table_number}
            onChange={(e) => setTableForm({ ...tableForm, table_number: e.target.value })}
            placeholder="T-01"
            required
          />
          <TextInput
            label="Capacity (seats)"
            type="number"
            value={tableForm.capacity}
            onChange={(e) => setTableForm({ ...tableForm, capacity: e.target.value })}
            required
          />
          <Select
            label="Shape"
            value={tableForm.shape}
            onChange={(e) => setTableForm({ ...tableForm, shape: e.target.value })}
            options={[
              { value: "square", label: "Square" },
              { value: "rectangle", label: "Rectangle" },
              { value: "circle", label: "Circle" },
            ]}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createMutation.isPending}>Create</Button>
          </div>
        </form>
      </Modal>

      {/* Walk-in Seating Modal */}
      <Modal
        open={Boolean(walkInTable)}
        onClose={() => setWalkInTable(null)}
        title={`Seat Walk-in · ${walkInTable?.table_number || ""}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            walkInMutation.mutate();
          }}
          className="space-y-4"
        >
          <TextInput
            label="Party Size"
            type="number"
            value={walkInForm.guest_count}
            onChange={(e) => setWalkInForm({ ...walkInForm, guest_count: e.target.value })}
            required
          />
          <TextInput
            label="Guest Name"
            value={walkInForm.customer_name}
            onChange={(e) => setWalkInForm({ ...walkInForm, customer_name: e.target.value })}
          />
          <TextInput
            label="Phone (Optional)"
            value={walkInForm.customer_phone}
            onChange={(e) => setWalkInForm({ ...walkInForm, customer_phone: e.target.value })}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setWalkInTable(null)}>Cancel</Button>
            <Button type="submit" loading={walkInMutation.isPending}>Start Dining Session</Button>
          </div>
        </form>
      </Modal>

      {/* Transfer Modal */}
      <Modal
        open={Boolean(transferSessionId)}
        onClose={() => setTransferSessionId(null)}
        title="Transfer Dining Session"
      >
        <div className="space-y-4">
          <Select
            label="Destination Table"
            value={transferTargetId}
            onChange={(e) => setTransferTargetId(e.target.value)}
            options={availableTables.map((t) => ({
              value: t.id,
              label: `${t.table_number} (${t.capacity} seats)`,
            }))}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setTransferSessionId(null)}>Cancel</Button>
            <Button
              disabled={!transferTargetId}
              loading={transferMutation.isPending}
              onClick={() => transferMutation.mutate()}
            >
              Confirm Transfer
            </Button>
          </div>
        </div>
      </Modal>

      {/* Merge Tables Modal */}
      <Modal open={mergeOpen} onClose={() => setMergeOpen(false)} title="Merge Compatible Tables">
        <div className="space-y-3">
          {availableTables.map((t) => (
            <Checkbox
              key={t.id}
              label={`${t.table_number} (${t.capacity} seats)`}
              checked={mergeIds.includes(t.id)}
              onChange={() =>
                setMergeIds((prev) =>
                  prev.includes(t.id) ? prev.filter((x) => x !== t.id) : [...prev, t.id]
                )
              }
            />
          ))}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setMergeOpen(false)}>Cancel</Button>
            <Button
              disabled={mergeIds.length < 2}
              loading={mergeMutation.isPending}
              onClick={() => mergeMutation.mutate()}
            >
              Merge Selected
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
