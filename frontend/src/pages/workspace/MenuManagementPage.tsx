import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Check, Plus } from "lucide-react";
import { Link, useOutletContext } from "react-router-dom";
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
  toneForStatus,
  useToast,
} from "@/components/ui";
import { useTenant } from "@/hooks/useTenant";
import { menuApi } from "@/services/menuApi";
import { ApiError } from "@/services/apiClient";

export const MenuManagementPage: React.FC = () => {
  const { activeOrg, activeBranchId } = useTenant();
  const outlet = useOutletContext<{ activeRestaurantId: string }>();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [menuModal, setMenuModal] = useState(false);
  const [menuName, setMenuName] = useState("");
  const [catModal, setCatModal] = useState(false);
  const [catName, setCatName] = useState("");
  const [prodModal, setProdModal] = useState(false);
  const [prodForm, setProdForm] = useState({ name: "", base_price: "", category: "", description: "" });

  const menusQuery = useQuery({
    queryKey: ["menus", activeOrg?.id, outlet?.activeRestaurantId],
    queryFn: () => menuApi.listMenus(activeOrg?.id, outlet?.activeRestaurantId),
    enabled: Boolean(activeOrg?.id),
  });

  const catsQuery = useQuery({
    queryKey: ["menu-categories", activeOrg?.id, outlet?.activeRestaurantId],
    queryFn: () => menuApi.listCategories(activeOrg?.id, outlet?.activeRestaurantId),
    enabled: Boolean(activeOrg?.id),
  });

  const productsQuery = useQuery({
    queryKey: ["menu-products", activeOrg?.id, outlet?.activeRestaurantId],
    queryFn: () => menuApi.listProducts(activeOrg?.id, outlet?.activeRestaurantId),
    enabled: Boolean(activeOrg?.id),
  });

  const createMenuMut = useMutation({
    mutationFn: () => menuApi.createMenu(activeOrg!.id, { name: menuName }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["menus"] });
      setMenuModal(false);
      setMenuName("");
      pushToast({ tone: "success", title: "Menu created" });
    },
  });

  const publishMenuMut = useMutation({
    mutationFn: (id: string) => menuApi.publishMenu(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["menus"] });
      pushToast({ tone: "success", title: "Menu published" });
    },
  });

  const createCatMut = useMutation({
    mutationFn: () => menuApi.createCategory(activeOrg!.id, { name: catName }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["menu-categories"] });
      setCatModal(false);
      setCatName("");
      pushToast({ tone: "success", title: "Category created" });
    },
  });

  const createProdMut = useMutation({
    mutationFn: () =>
      menuApi.createProduct(activeOrg!.id, {
        name: prodForm.name,
        base_price: prodForm.base_price,
        category: prodForm.category || null,
        description: prodForm.description,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["menu-products"] });
      queryClient.invalidateQueries({ queryKey: ["pos-menu"] });
      setProdModal(false);
      setProdForm({ name: "", base_price: "", category: "", description: "" });
      pushToast({ tone: "success", title: "Product created" });
    },
    onError: (e) => pushToast({ tone: "error", title: e instanceof ApiError ? e.message : "Failed" }),
  });

  const toggleAvailMut = useMutation({
    mutationFn: ({ id, is_available }: { id: string; is_available: boolean }) =>
      menuApi.updateProductAvailability(id, {
        is_available: !is_available,
        branch: activeBranchId,
        reason: "Manual toggle",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["menu-products"] });
      queryClient.invalidateQueries({ queryKey: ["pos-menu"] });
      pushToast({ tone: "success", title: "Availability updated" });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <PageHeading>Menu & Catalog Management</PageHeading>
          <SupportingText>
            Centralized menus, categories, products, branch availability, and pricing.
          </SupportingText>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/workspace/menu/recipes">
            <Button variant="secondary">
              <BookOpen className="h-4 w-4" />
              Recipes & Costing
            </Button>
          </Link>
          <Button variant="secondary" onClick={() => setCatModal(true)}>
            + Category
          </Button>
          <Button variant="secondary" onClick={() => setMenuModal(true)}>
            + Menu
          </Button>
          <Button onClick={() => setProdModal(true)}>
            <Plus className="h-4 w-4" />
            New Product
          </Button>
        </div>
      </div>

      {/* Menus */}
      <GlassCard className="p-5 space-y-3">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Menus</h2>
        {menusQuery.isLoading ? (
          <LoadingSkeleton rows={2} />
        ) : !menusQuery.data || menusQuery.data.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">No menus created yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {menusQuery.data.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-4 flex items-center justify-between gap-2"
              >
                <div>
                  <p className="font-semibold text-sm">{m.name}</p>
                  <StatusBadge
                    label={m.status}
                    tone={toneForStatus(m.status === "published" ? "active" : "pending")}
                  />
                </div>
                {m.status !== "published" && (
                  <Button size="sm" onClick={() => publishMenuMut.mutate(m.id)}>
                    <Check className="h-3.5 w-3.5" />
                    Publish
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Products */}
      <GlassCard className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Products ({productsQuery.data?.length || 0})
          </h2>
          <span className="text-xs text-[var(--text-muted)]">
            Categories: {catsQuery.data?.length || 0}
          </span>
        </div>

        {productsQuery.isLoading ? (
          <div className="p-6"><LoadingSkeleton rows={4} /></div>
        ) : !productsQuery.data || productsQuery.data.length === 0 ? (
          <EmptyState title="No products" description="Add products to populate POS and recipes." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-xs font-medium text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-3.5">Product</th>
                  <th className="px-5 py-3.5">Category</th>
                  <th className="px-5 py-3.5">Base Price</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Availability</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {productsQuery.data.map((p) => (
                  <tr key={p.id}>
                    <td className="px-5 py-3.5 font-medium text-[var(--text-primary)]">{p.name}</td>
                    <td className="px-5 py-3.5 text-[var(--text-secondary)]">{p.category_name || "—"}</td>
                    <td className="px-5 py-3.5 tabular-nums font-medium">{p.base_price}</td>
                    <td className="px-5 py-3.5">
                      <StatusBadge
                        label={p.is_available ? "Available" : "Unavailable"}
                        tone={p.is_available ? "success" : "danger"}
                      />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Button
                        size="sm"
                        variant={p.is_available ? "destructive" : "primary"}
                        onClick={() => toggleAvailMut.mutate({ id: p.id, is_available: p.is_available })}
                      >
                        {p.is_available ? "Mark Unavailable" : "Restore"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {/* Modals */}
      <Modal open={menuModal} onClose={() => setMenuModal(false)} title="Create Menu">
        <form onSubmit={(e) => { e.preventDefault(); createMenuMut.mutate(); }} className="space-y-4">
          <TextInput label="Menu Name" value={menuName} onChange={(e) => setMenuName(e.target.value)} placeholder="Main Menu" required />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setMenuModal(false)}>Cancel</Button>
            <Button type="submit">Create</Button>
          </div>
        </form>
      </Modal>

      <Modal open={catModal} onClose={() => setCatModal(false)} title="Create Category">
        <form onSubmit={(e) => { e.preventDefault(); createCatMut.mutate(); }} className="space-y-4">
          <TextInput label="Category Name" value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="Burgers" required />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCatModal(false)}>Cancel</Button>
            <Button type="submit">Create</Button>
          </div>
        </form>
      </Modal>

      <Modal open={prodModal} onClose={() => setProdModal(false)} title="Create Product">
        <form onSubmit={(e) => { e.preventDefault(); createProdMut.mutate(); }} className="space-y-4">
          <TextInput label="Product Name" value={prodForm.name} onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })} required />
          <TextInput label="Base Price" type="number" step="0.01" value={prodForm.base_price} onChange={(e) => setProdForm({ ...prodForm, base_price: e.target.value })} required />
          <Select
            label="Category"
            value={prodForm.category}
            onChange={(e) => setProdForm({ ...prodForm, category: e.target.value })}
            options={[
              { value: "", label: "Uncategorized" },
              ...(catsQuery.data || []).map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
          <TextInput label="Description" value={prodForm.description} onChange={(e) => setProdForm({ ...prodForm, description: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setProdModal(false)}>Cancel</Button>
            <Button type="submit" loading={createProdMut.isPending}>Create Product</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
