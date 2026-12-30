import React from "react";
import { Link } from "react-router-dom";
import { Bell, ChevronRight, Menu, Moon, Search, Sun, User as UserIcon } from "lucide-react";
import { DropdownMenu, MenuItem } from "@/components/ui/Overlays";
import { useTheme } from "@/hooks/useTheme";

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

interface TopNavProps {
  title: string;
  breadcrumbs?: BreadcrumbItem[];
  onOpenMobileNav?: () => void;
  searchPlaceholder?: string;
  onSearchChange?: (value: string) => void;
  notificationCount?: number;
  onNotificationClick?: () => void;
  userLabel?: string;
  profileMenuItems?: MenuItem[];
}

export const TopNav: React.FC<TopNavProps> = ({
  title,
  breadcrumbs = [],
  onOpenMobileNav,
  searchPlaceholder = "Search platform...",
  onSearchChange,
  notificationCount = 0,
  onNotificationClick,
  userLabel = "Account",
  profileMenuItems = [],
}) => {
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="sticky top-0 z-30 glass-nav px-4 sm:px-8 py-3 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        {onOpenMobileNav && (
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label="Open navigation"
            className="lg:hidden rounded-xl p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            <Menu className="h-5 w-5" />
          </button>
        )}

        <div className="min-w-0">
          {breadcrumbs.length > 0 && (
            <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
              {breadcrumbs.map((b, idx) => (
                <React.Fragment key={b.label}>
                  {idx > 0 && <ChevronRight className="h-3 w-3" />}
                  {b.to ? (
                    <Link to={b.to} className="hover:text-[var(--text-primary)] transition-colors">
                      {b.label}
                    </Link>
                  ) : (
                    <span>{b.label}</span>
                  )}
                </React.Fragment>
              ))}
            </nav>
          )}
          <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{title}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        {onSearchChange && (
          <div className="relative hidden md:block w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="search"
              placeholder={searchPlaceholder}
              onChange={(e) => onSearchChange(e.target.value)}
              aria-label={searchPlaceholder}
              className="glass-input py-1.5 pl-8 text-xs"
            />
          </div>
        )}

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
          className="rounded-xl p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors"
        >
          {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
        </button>

        {onNotificationClick && (
          <button
            type="button"
            onClick={onNotificationClick}
            aria-label="Notifications"
            className="relative rounded-xl p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors"
          >
            <Bell className="h-4 w-4" />
            {notificationCount > 0 && (
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--accent-primary)]" />
            )}
          </button>
        )}

        {profileMenuItems.length > 0 ? (
          <DropdownMenu
            trigger={
              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--glass-primary)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
              >
                <UserIcon className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span className="hidden sm:inline">{userLabel}</span>
              </button>
            }
            items={profileMenuItems}
          />
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--success-soft)] border border-[var(--success-border)] px-2.5 py-1 text-xs font-medium text-[var(--success)]">
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {userLabel}
          </span>
        )}
      </div>
    </header>
  );
};
