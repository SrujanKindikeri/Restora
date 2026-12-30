import React from "react";
import { NavLink } from "react-router-dom";

const CRM_TABS = [
  { to: "/workspace/customers", label: "Customers", end: true },
  { to: "/workspace/customers/segments", label: "Segments" },
  { to: "/workspace/customers/feedback", label: "Feedback" },
  { to: "/workspace/customers/complaints", label: "Complaints" },
  { to: "/workspace/customers/analytics", label: "CRM Analytics" },
  { to: "/workspace/loyalty", label: "Loyalty & Rewards" },
  { to: "/workspace/marketing/campaigns", label: "Campaigns" },
  { to: "/workspace/marketing/coupons", label: "Coupons" },
  { to: "/workspace/marketing/offers", label: "Offers" },
];

export const CrmSubNav: React.FC = () => (
  <div className="mb-5 flex flex-wrap gap-1.5 rounded-2xl border border-black/5 bg-white/70 p-1.5 backdrop-blur-md dark:border-white/10 dark:bg-white/5">
    {CRM_TABS.map((t) => (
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
