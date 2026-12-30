import React from "react";
import { NavLink } from "react-router-dom";

const FINANCE_TABS = [
  { to: "/workspace/finance", label: "Overview", end: true },
  { to: "/workspace/finance/sales", label: "Sales" },
  { to: "/workspace/finance/expenses", label: "Expenses" },
  { to: "/workspace/finance/cash", label: "Cash" },
  { to: "/workspace/finance/reconciliation", label: "Reconciliation" },
  { to: "/workspace/finance/refunds", label: "Refunds" },
  { to: "/workspace/finance/tax", label: "Tax (GST)" },
  { to: "/workspace/finance/profit-loss", label: "Profit & Loss" },
  { to: "/workspace/finance/payables", label: "Payables (AP)" },
  { to: "/workspace/finance/receivables", label: "Receivables (AR)" },
  { to: "/workspace/finance/branches", label: "Branches" },
  { to: "/workspace/finance/accounts", label: "Chart of Accounts" },
  { to: "/workspace/finance/journal", label: "Journal" },
  { to: "/workspace/finance/periods", label: "Periods" },
  { to: "/workspace/finance/audit", label: "Audit Trail" },
];

export const FinanceSubNav: React.FC = () => (
  <div className="mb-5 flex flex-wrap gap-1.5 rounded-2xl border border-black/5 bg-white/70 p-1.5 backdrop-blur-md dark:border-white/10 dark:bg-white/5">
    {FINANCE_TABS.map((t) => (
      <NavLink
        key={t.to}
        to={t.to}
        end={t.end}
        className={({ isActive }) =>
          `rounded-xl px-3 py-1.5 text-xs font-medium transition ${
            isActive
              ? "bg-[var(--accent-primary)] text-white shadow-sm"
              : "text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/10"
          }`
        }
      >
        {t.label}
      </NavLink>
    ))}
  </div>
);
