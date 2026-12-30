import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calculator, Plus } from "lucide-react";
import {
  Button,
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
import { menuApi } from "@/services/menuApi";

export const RecipesAndIngredientsPage: React.FC = () => {
  const { activeOrg } = useTenant();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [ingModal, setIngModal] = useState(false);
  const [ingForm, setIngForm] = useState({ name: "", code: "", base_unit: "g", cost_per_base_unit: "" });

  const [recModal, setRecModal] = useState(false);
  const [recForm, setRecForm] = useState({
    menu_item: "",
    name: "",
    ingredient: "",
    quantity: "100",
    unit: "g",
    instructions: "",
  });

  const [costingResult, setCostingResult] = useState<{
    costing_complete: boolean;
    total_recipe_cost: string | null;
    cost_per_serving: string | null;
    selling_price: string;
    food_cost_percentage: number | null;
  } | null>(null);

  const ingQuery = useQuery({
    queryKey: ["menu-ingredients", activeOrg?.id],
    queryFn: () => menuApi.listIngredients(activeOrg?.id),
    enabled: Boolean(activeOrg?.id),
  });

  const recQuery = useQuery({
    queryKey: ["recipes", activeOrg?.id],
    queryFn: () => menuApi.listRecipes(activeOrg?.id),
    enabled: Boolean(activeOrg?.id),
  });

  const productsQuery = useQuery({
    queryKey: ["menu-products", activeOrg?.id],
    queryFn: () => menuApi.listProducts(activeOrg?.id),
    enabled: Boolean(activeOrg?.id),
  });

  const createIngMut = useMutation({
    mutationFn: () =>
      menuApi.createIngredient(activeOrg!.id, {
        name: ingForm.name,
        code: ingForm.code,
        base_unit: ingForm.base_unit,
        cost_per_base_unit: ingForm.cost_per_base_unit || undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["menu-ingredients"] });
      setIngModal(false);
      setIngForm({ name: "", code: "", base_unit: "g", cost_per_base_unit: "" });
      pushToast({ tone: "success", title: "Ingredient added" });
    },
  });

  const createRecMut = useMutation({
    mutationFn: () =>
      menuApi.createRecipe(activeOrg!.id, {
        menu_item: recForm.menu_item,
        name: recForm.name,
        prep_minutes: 10,
        cook_minutes: 10,
        instructions: recForm.instructions,
        ingredients: recForm.ingredient
          ? [{ ingredient: recForm.ingredient, quantity: recForm.quantity, unit: recForm.unit }]
          : [],
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipes"] });
      setRecModal(false);
      pushToast({ tone: "success", title: "Recipe created" });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <PageHeading>Recipes & Ingredients</PageHeading>
          <SupportingText>
            Map ingredients with unit conversions, version recipes, and calculate food costs.
          </SupportingText>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setIngModal(true)}>
            + Ingredient
          </Button>
          <Button
            onClick={() => {
              if (productsQuery.data?.[0]) {
                setRecForm((f) => ({ ...f, menu_item: productsQuery.data![0].id }));
              }
              if (ingQuery.data?.[0]) {
                setRecForm((f) => ({ ...f, ingredient: ingQuery.data![0].id }));
              }
              setRecModal(true);
            }}
          >
            <Plus className="h-4 w-4" />
            New Recipe
          </Button>
        </div>
      </div>

      {/* Recipes */}
      <GlassCard className="p-5 space-y-3">
        <h2 className="text-sm font-semibold">Recipes</h2>
        {recQuery.isLoading ? (
          <LoadingSkeleton rows={3} />
        ) : !recQuery.data || recQuery.data.length === 0 ? (
          <EmptyState title="No recipes" description="Create a recipe linked to a menu product." />
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {recQuery.data.map((r) => (
              <div key={r.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{r.name}</span>
                    <StatusBadge label={`v${r.current_version}`} tone="info" />
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    Product: {r.menu_item_name} · Ingredients: {r.ingredients.length}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => menuApi.getRecipeCosting(r.id).then(setCostingResult)}
                >
                  <Calculator className="h-3.5 w-3.5" />
                  View Costing
                </Button>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Ingredients */}
      <GlassCard className="p-5 space-y-3">
        <h2 className="text-sm font-semibold">Ingredients ({ingQuery.data?.length || 0})</h2>
        {!ingQuery.data || ingQuery.data.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">No ingredients registered yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {ingQuery.data.map((i) => (
              <div
                key={i.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3 text-sm"
              >
                <p className="font-medium">{i.name}</p>
                <p className="text-xs text-[var(--text-muted)]">
                  {i.code} · Base unit: {i.base_unit} · Cost:{" "}
                  {i.cost_per_base_unit ? `${i.cost_per_base_unit}/${i.base_unit}` : "Not set"}
                </p>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      <Modal open={ingModal} onClose={() => setIngModal(false)} title="Add Ingredient">
        <form onSubmit={(e) => { e.preventDefault(); createIngMut.mutate(); }} className="space-y-4">
          <TextInput label="Name" value={ingForm.name} onChange={(e) => setIngForm({ ...ingForm, name: e.target.value })} required />
          <TextInput label="Code" value={ingForm.code} onChange={(e) => setIngForm({ ...ingForm, code: e.target.value })} required />
          <Select
            label="Base Unit"
            value={ingForm.base_unit}
            onChange={(e) => setIngForm({ ...ingForm, base_unit: e.target.value })}
            options={[
              { value: "kg", label: "Kilograms (kg)" },
              { value: "g", label: "Grams (g)" },
              { value: "l", label: "Litres (l)" },
              { value: "ml", label: "Millilitres (ml)" },
              { value: "pcs", label: "Pieces (pcs)" },
            ]}
          />
          <TextInput label="Cost per Base Unit (Optional)" type="number" step="0.0001" value={ingForm.cost_per_base_unit} onChange={(e) => setIngForm({ ...ingForm, cost_per_base_unit: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setIngModal(false)}>Cancel</Button>
            <Button type="submit">Add</Button>
          </div>
        </form>
      </Modal>

      <Modal open={recModal} onClose={() => setRecModal(false)} title="Create Recipe">
        <form onSubmit={(e) => { e.preventDefault(); createRecMut.mutate(); }} className="space-y-4">
          <Select
            label="Product"
            value={recForm.menu_item}
            onChange={(e) => setRecForm({ ...recForm, menu_item: e.target.value })}
            options={(productsQuery.data || []).map((p) => ({ value: p.id, label: p.name }))}
          />
          <TextInput label="Recipe Name" value={recForm.name} onChange={(e) => setRecForm({ ...recForm, name: e.target.value })} required />
          <Select
            label="Primary Ingredient"
            value={recForm.ingredient}
            onChange={(e) => setRecForm({ ...recForm, ingredient: e.target.value })}
            options={[
              { value: "", label: "None" },
              ...(ingQuery.data || []).map((i) => ({ value: i.id, label: `${i.name} (${i.base_unit})` })),
            ]}
          />
          <div className="grid grid-cols-2 gap-3">
            <TextInput label="Quantity" type="number" value={recForm.quantity} onChange={(e) => setRecForm({ ...recForm, quantity: e.target.value })} />
            <Select
              label="Unit"
              value={recForm.unit}
              onChange={(e) => setRecForm({ ...recForm, unit: e.target.value })}
              options={[
                { value: "g", label: "g" },
                { value: "kg", label: "kg" },
                { value: "ml", label: "ml" },
                { value: "l", label: "l" },
                { value: "pcs", label: "pcs" },
              ]}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRecModal(false)}>Cancel</Button>
            <Button type="submit">Create Recipe</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(costingResult)} onClose={() => setCostingResult(null)} title="Recipe Costing">
        {costingResult && (
          <div className="space-y-2 text-sm">
            <p>Selling Price: <strong>{costingResult.selling_price}</strong></p>
            {costingResult.costing_complete ? (
              <>
                <p>Total Cost: <strong>{costingResult.total_recipe_cost}</strong></p>
                <p>Cost / Serving: <strong>{costingResult.cost_per_serving}</strong></p>
                <p>Food Cost %: <strong>{costingResult.food_cost_percentage}%</strong></p>
              </>
            ) : (
              <p className="text-amber-700">Incomplete costing: one or more ingredients have no unit cost set.</p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
