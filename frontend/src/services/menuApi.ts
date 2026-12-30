import { apiRequest } from "./apiClient";
import { PosMenuCategory, PosMenuItem } from "./posApi";

export interface MenuItemRecord {
  id: string;
  name: string;
  description: string;
  status: string;
  is_default: boolean;
  branch_ids: string[];
  category_ids: string[];
}

export interface IngredientRecord {
  id: string;
  name: string;
  code: string;
  base_unit: string;
  category: string;
  cost_per_base_unit: string | null;
  allergen: string;
}

export interface RecipeRecord {
  id: string;
  menu_item: string;
  menu_item_name: string;
  name: string;
  current_version: number;
  prep_minutes: number;
  cook_minutes: number;
  yield_quantity: string;
  instructions: string;
  ingredients: Array<{ id: string; ingredient: string; ingredient_name: string; quantity: string; unit: string }>;
}

function qs(org?: string | null, rest?: string | null) {
  const p = new URLSearchParams();
  if (org) p.set("organization", org);
  if (rest) p.set("restaurant", rest);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export const menuApi = {
  listMenus: (org?: string | null, rest?: string | null) =>
    apiRequest<MenuItemRecord[]>(`/menus/${qs(org, rest)}`),

  createMenu: (org: string, payload: { name: string; description?: string; is_default?: boolean }) =>
    apiRequest<MenuItemRecord>(`/menus/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  publishMenu: (id: string) =>
    apiRequest<MenuItemRecord>(`/menus/${id}/publish/`, { method: "POST" }),

  listCategories: (org?: string | null, rest?: string | null) =>
    apiRequest<PosMenuCategory[]>(`/menu/categories/${qs(org, rest)}`),

  createCategory: (org: string, payload: { name: string; sort_order?: number }) =>
    apiRequest<PosMenuCategory>(`/menu/categories/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listProducts: (org?: string | null, rest?: string | null) =>
    apiRequest<PosMenuItem[]>(`/menu/products/${qs(org, rest)}`),

  createProduct: (
    org: string,
    payload: { name: string; base_price: string; category?: string | null; description?: string }
  ) =>
    apiRequest<PosMenuItem>(`/menu/products/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateProductPrice: (id: string, payload: { price: string; branch?: string | null; reason?: string }) =>
    apiRequest(`/menu/products/${id}/price/`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateProductAvailability: (
    id: string,
    payload: { is_available: boolean; branch?: string | null; reason?: string }
  ) =>
    apiRequest(`/menu/products/${id}/availability/`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listIngredients: (org?: string | null) =>
    apiRequest<IngredientRecord[]>(`/menu/ingredients/${qs(org)}`),

  createIngredient: (
    org: string,
    payload: { name: string; code: string; base_unit: string; cost_per_base_unit?: string }
  ) =>
    apiRequest<IngredientRecord>(`/menu/ingredients/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listRecipes: (org?: string | null) =>
    apiRequest<RecipeRecord[]>(`/recipes/${qs(org)}`),

  createRecipe: (
    org: string,
    payload: {
      menu_item: string;
      name: string;
      prep_minutes: number;
      cook_minutes: number;
      instructions: string;
      ingredients: Array<{ ingredient: string; quantity: string; unit: string }>;
    }
  ) =>
    apiRequest<RecipeRecord>(`/recipes/${qs(org)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getRecipeCosting: (id: string) =>
    apiRequest<{
      costing_complete: boolean;
      total_recipe_cost: string | null;
      cost_per_serving: string | null;
      selling_price: string;
      food_cost_percentage: number | null;
    }>(`/recipes/${id}/costing/`),

  listSchedules: (org?: string | null) =>
    apiRequest<Array<{ id: string; name: string; start_time: string; end_time: string; is_active: boolean }>>(
      `/menu/schedules/${qs(org)}`
    ),
};
