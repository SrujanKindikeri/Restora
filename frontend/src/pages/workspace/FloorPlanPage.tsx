import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, Save } from "lucide-react";
import {
  Button,
  GlassCard,
  LoadingSkeleton,
  PageHeading,
  StatusBadge,
  SupportingText,
  useToast,
} from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { seatingApi, SeatingTable } from "@/services/seatingApi";

export const FloorPlanPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [editMode, setEditMode] = useState(false);
  const [localTables, setLocalTables] = useState<SeatingTable[]>([]);
  const [unsaved, setUnsaved] = useState(false);

  const fpQuery = useQuery({
    queryKey: ["floor-plans", activeOrg?.id, activeBranchId],
    queryFn: () => seatingApi.listFloorPlans({ organization: activeOrg?.id, branch: activeBranchId }),
    enabled: Boolean(activeOrg?.id),
  });

  const tablesQuery = useQuery({
    queryKey: ["seating-tables", activeOrg?.id, activeBranchId],
    queryFn: () => seatingApi.listTables({ organization: activeOrg?.id, branch: activeBranchId }),
    enabled: Boolean(activeOrg?.id),
  });

  useEffect(() => {
    if (tablesQuery.data?.tables) {
      setLocalTables(tablesQuery.data.tables);
      setUnsaved(false);
    }
  }, [tablesQuery.data]);

  const activeFp = fpQuery.data?.floor_plans[0];

  const createFpMutation = useMutation({
    mutationFn: () =>
      seatingApi.createFloorPlan({ organization: activeOrg?.id, branch: activeBranchId }, { name: "Main Dining Floor" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["floor-plans"] }),
  });

  const saveMutation = useMutation({
    mutationFn: () => seatingApi.saveFloorPlanLayout(activeFp!.id, localTables),
    onSuccess: () => {
      setUnsaved(false);
      queryClient.invalidateQueries({ queryKey: ["floor-plans"] });
      pushToast({ tone: "success", title: "Floor plan layout saved to PostgreSQL" });
    },
  });

  const publishMutation = useMutation({
    mutationFn: () => seatingApi.publishFloorPlan(activeFp!.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["floor-plans"] });
      pushToast({ tone: "success", title: "Floor plan published" });
    },
  });

  const nudgeTable = (id: string, dx: number, dy: number) => {
    setLocalTables((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, pos_x: Math.max(0, t.pos_x + dx), pos_y: Math.max(0, t.pos_y + dy) } : t
      )
    );
    setUnsaved(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <PageHeading>Floor Plan Builder</PageHeading>
          <SupportingText>
            Arrange dining areas and table coordinates persisted in PostgreSQL.
          </SupportingText>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {unsaved && <StatusBadge label="Unsaved changes" tone="warning" />}
          {!activeFp ? (
            <Button onClick={() => createFpMutation.mutate()}>
              <Plus className="h-4 w-4" />
              Initialize Floor Plan
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setEditMode((e) => !e)}>
                {editMode ? "View Mode" : "Edit Mode"}
              </Button>
              {editMode && (
                <Button loading={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
                  <Save className="h-4 w-4" />
                  Save Layout
                </Button>
              )}
              <Button
                variant={activeFp.is_published ? "secondary" : "primary"}
                onClick={() => publishMutation.mutate()}
              >
                <Check className="h-4 w-4" />
                {activeFp.is_published ? `Published v${activeFp.version}` : "Publish"}
              </Button>
            </>
          )}
        </div>
      </div>

      {tablesQuery.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <GlassCard className="p-6 overflow-x-auto">
          <div className="relative min-w-[640px] h-[420px] rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-primary)]">
            {localTables.map((t) => (
              <div
                key={t.id}
                style={{
                  left: t.pos_x,
                  top: t.pos_y,
                  width: t.width,
                  height: t.height,
                }}
                className={`absolute flex flex-col items-center justify-center border p-2 text-xs shadow-glass-sm transition-all ${
                  t.shape === "circle" ? "rounded-full" : "rounded-2xl"
                } ${
                  t.status === "available"
                    ? "bg-emerald-50/90 border-emerald-300 text-emerald-900"
                    : t.status === "cleaning"
                      ? "bg-amber-50/90 border-amber-300 text-amber-900"
                      : "bg-blue-50/90 border-blue-300 text-blue-900"
                }`}
              >
                <span className="font-semibold">{t.table_number}</span>
                <span className="text-[10px] opacity-80">{t.capacity} seats</span>
                {editMode && (
                  <div className="mt-1 flex gap-1">
                    <button type="button" onClick={() => nudgeTable(t.id, -20, 0)} className="px-1 bg-white/80 rounded">←</button>
                    <button type="button" onClick={() => nudgeTable(t.id, 20, 0)} className="px-1 bg-white/80 rounded">→</button>
                    <button type="button" onClick={() => nudgeTable(t.id, 0, -20)} className="px-1 bg-white/80 rounded">↑</button>
                    <button type="button" onClick={() => nudgeTable(t.id, 0, 20)} className="px-1 bg-white/80 rounded">↓</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </GlassCard>
      )}
    </div>
  );
};
