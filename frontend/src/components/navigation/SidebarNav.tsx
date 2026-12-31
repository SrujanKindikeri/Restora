import React, { useState } from "react";
import { NavLink } from "react-router-dom";
import { ChevronDown, ChevronLeft, ChevronRight, LogOut, X } from "lucide-react";
import { RestoraLogo } from "@/components/brand/RestoraLogo";
import { Tooltip } from "@/components/ui/Overlays";

export interface NavItemConfig {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
  children?: Array<{ to: string; label: string }>;
}

export interface NavSectionConfig {
  title: string;
  items: NavItemConfig[];
}

interface SidebarNavProps {
  items: NavItemConfig[];
  sections?: NavSectionConfig[];
  workspaceLabel: string;
  userFullName?: string;
  userEmail?: string;
  onLogout?: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const SidebarNav: React.FC<SidebarNavProps> = ({
  items,
  sections,
  workspaceLabel,
  userFullName,
  userEmail,
  onLogout,
  mobileOpen,
  onCloseMobile,
  collapsed = false,
  onToggleCollapse,
}) => {
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  const toggleGroup = (label: string) => {
    setExpandedGroups((prev) => ({ ...prev, [label]: !prev[label] }));
  };

  const renderContent = (isMobile: boolean) => {
    const isCompact = !isMobile && collapsed;
    return (
      <div className="flex h-full flex-col">
        <div className="px-4 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <RestoraLogo variant={isCompact ? "icon-only" : "compact"} size="sm" />
          {!isMobile && onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={isCompact ? "Expand sidebar" : "Collapse sidebar"}
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
            >
              {isCompact ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          )}
        </div>

        {!isCompact && (
          <div className="px-5 pt-3 pb-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {workspaceLabel}
            </p>
          </div>
        )}

        <nav
          className={`flex-1 overflow-y-auto px-3 py-3 ${sections ? "space-y-5" : "space-y-1"}`}
          aria-label={workspaceLabel}
        >
          {(sections && sections.length > 0 ? sections : [{ title: "", items }]).map((section, sIdx) => (
            <div key={section.title || sIdx} className="space-y-1">
              {!isCompact && section.title && (
                <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {section.title}
                </p>
              )}
              {section.items.map((item) => {
                const Icon = item.icon;
                const hasChildren = Boolean(item.children && item.children.length > 0);
                const isExpanded = Boolean(expandedGroups[item.label]);

                const linkEl = (
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={onCloseMobile}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-all duration-150 ${
                        isCompact ? "justify-center" : ""
                      } ${
                        isActive
                          ? "bg-slate-900 text-white dark:bg-blue-600 shadow-sm"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                      }`
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {!isCompact && <span className="truncate flex-1">{item.label}</span>}
                  </NavLink>
                );

                return (
                  <div key={item.to}>
                    <div className="flex items-center gap-1">
                      <div className="flex-1 min-w-0">
                        {isCompact ? <Tooltip content={item.label}>{linkEl}</Tooltip> : linkEl}
                      </div>
                      {!isCompact && hasChildren && (
                        <button
                          type="button"
                          onClick={() => toggleGroup(item.label)}
                          aria-label={`Toggle ${item.label} submenu`}
                          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                          />
                        </button>
                      )}
                    </div>

                    {!isCompact && hasChildren && isExpanded && (
                      <div className="ml-7 mt-1 space-y-1 border-l border-[var(--border-subtle)] pl-3">
                        {item.children!.map((child) => (
                          <NavLink
                            key={child.to}
                            to={child.to}
                            onClick={onCloseMobile}
                            className={({ isActive }) =>
                              `block rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                                isActive
                                  ? "text-[var(--accent-primary)] bg-[var(--accent-soft)]"
                                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                              }`
                            }
                          >
                            {child.label}
                          </NavLink>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </nav>

        {(userEmail || onLogout) && (
          <div className="p-3 border-t border-[var(--border-subtle)]">
            {!isCompact && userEmail && (
              <div className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2.5 mb-2">
                <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                  {userFullName || "Administrator"}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] truncate">{userEmail}</p>
              </div>
            )}
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--error-soft)] hover:text-[var(--error)] transition-colors ${
                  isCompact ? "justify-center" : ""
                }`}
              >
                <LogOut className="h-4 w-4 shrink-0" />
                {!isCompact && <span>Sign out</span>}
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 glass-sidebar sticky top-0 h-screen transition-all duration-200 ${
          collapsed ? "w-[74px]" : "w-64"
        }`}
      >
        {renderContent(false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/30 backdrop-blur-sm"
            onClick={onCloseMobile}
          />
          <aside className="relative w-72 max-w-[85vw] glass-modal rounded-none h-full">
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation"
              className="absolute right-3 top-4 rounded-lg p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-5 w-5" />
            </button>
            {renderContent(true)}
          </aside>
        </div>
      )}
    </>
  );
};
