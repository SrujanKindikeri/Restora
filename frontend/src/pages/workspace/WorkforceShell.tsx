import React from "react";
import { NavLink } from "react-router-dom";

const WF_TABS = [
  { to: "/workspace/workforce", label: "Workforce Overview", end: true },
  { to: "/workspace/employees", label: "Employees", end: true },
  { to: "/workspace/employees/departments", label: "Departments & Roles" },
  { to: "/workspace/employees/assignments", label: "Assignments" },
  { to: "/workspace/attendance", label: "Attendance" },
  { to: "/workspace/shifts", label: "Shifts" },
  { to: "/workspace/leave", label: "Leave" },
  { to: "/workspace/payroll", label: "Payroll" },
  { to: "/workspace/employees/performance", label: "Performance" },
  { to: "/workspace/employees/activity", label: "Activity" },
  { to: "/workspace/my-profile", label: "My Self-Service" },
];

export const WorkforceSubNav: React.FC = () => (
  <div className="mb-5 flex flex-wrap gap-1.5 rounded-2xl border border-black/5 bg-white/70 p-1.5 backdrop-blur-md dark:border-white/10 dark:bg-white/5">
    {WF_TABS.map((t) => (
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
