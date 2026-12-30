import React from "react";
import { GlassSurface } from "./GlassSurface";

export const StandardCard: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = "" }) => (
  <div
    className={`rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-glass-sm ${className}`}
  >
    {children}
  </div>
);

export const GlassCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  interactive?: boolean;
}> = ({ children, className = "", interactive = false }) => (
  <GlassSurface variant="card" interactive={interactive} className={className}>
    {children}
  </GlassSurface>
);

export const InteractiveCard: React.FC<{
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
}> = ({ children, onClick, className = "" }) => (
  <button
    type="button"
    onClick={onClick}
    className={`glass-card-interactive w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] ${className}`}
  >
    {children}
  </button>
);

export const MetricCard: React.FC<{
  label: string;
  value: string | number;
  icon?: React.ReactNode;
  trend?: string;
  className?: string;
}> = ({ label, value, icon, trend, className = "" }) => (
  <GlassCard interactive className={`p-5 ${className}`}>
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs font-medium text-[var(--text-muted)]">{label}</span>
      {icon && (
        <div className="h-8 w-8 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-secondary)]">
          {icon}
        </div>
      )}
    </div>
    <p className="mt-3 text-2xl font-semibold tracking-tight tabular-nums text-[var(--text-primary)]">
      {value}
    </p>
    {trend && <p className="mt-1 text-xs text-[var(--text-muted)]">{trend}</p>}
  </GlassCard>
);

export const AnalyticsCard: React.FC<{
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, action, children, className = "" }) => (
  <GlassCard className={`p-5 ${className}`}>
    <div className="flex items-start justify-between gap-3 mb-4">
      <div>
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h3>
        {subtitle && <p className="text-xs text-[var(--text-muted)] mt-0.5">{subtitle}</p>}
      </div>
      {action}
    </div>
    {children}
  </GlassCard>
);

export interface ActivityItem {
  id: string;
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
}

export const ActivityCard: React.FC<{
  title: string;
  items: ActivityItem[];
  emptyText?: string;
  className?: string;
}> = ({ title, items, emptyText = "No recent activity.", className = "" }) => (
  <GlassCard className={`p-5 ${className}`}>
    <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-4">{title}</h3>
    {items.length === 0 ? (
      <p className="text-sm text-[var(--text-muted)]">{emptyText}</p>
    ) : (
      <div className="divide-y divide-[var(--border-subtle)]">
        {items.map((item) => (
          <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--text-primary)] truncate">{item.title}</p>
              {item.subtitle && (
                <p className="text-xs text-[var(--text-muted)] truncate">{item.subtitle}</p>
              )}
            </div>
            {item.badge}
          </div>
        ))}
      </div>
    )}
  </GlassCard>
);
