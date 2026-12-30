import React from "react";
import { NavLink } from "react-router-dom";

const INVENTORY_TABS = [
  { to: "/workspace/inventory", label: "Overview", end: true },
  { to: "/workspace/inventory/stock", label: "Stock Levels" },
  { to: "/workspace/inventory/ingredients", label: "Ingredients" },
  { to: "/workspace/inventory/movements", label: "Movements" },
  { to: "/workspace/inventory/adjustments", label: "Adjustments" },
  { to: "/workspace/inventory/suppliers", label: "Suppliers" },
  { to: "/workspace/inventory/purchase-orders", label: "Purchase Orders" },
  { to: "/workspace/inventory/receiving", label: "Receiving (GRN)" },
  { to: "/workspace/inventory/batches", label: "Batches & Expiry" },
  { to: "/workspace/inventory/transfers", label: "Transfers" },
  { to: "/workspace/inventory/wastage", label: "Wastage" },
  { to: "/workspace/inventory/valuation", label: "Valuation" },
  { to: "/workspace/inventory/settings", label: "Settings" },
];

export const InventorySubNav: React.FC = () => {
  return (
    <div className="mb-5 flex flex-wrap gap-1.5 rounded-2xl border border-black/5 bg-white/70 p-1.5 backdrop-blur-md dark:border-white/10 dark:bg-white/5">
      {INVENTORY_TABS.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.end}
          className={({ isActive }) =>
            `rounded-xl px-3 py-1.5 text-xs font-medium transition ${
              isActive
                ? "bg-[var(--accent-primary)] text-white shadow-sm"
                : "text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/10"
            }`
          }
        >
          {tab.label}
        </NavLink>
      ))}
    </div>
  );
};
