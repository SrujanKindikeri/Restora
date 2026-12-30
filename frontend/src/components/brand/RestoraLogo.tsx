import React from "react";

export type LogoVariant = "primary" | "compact" | "icon-only";
export type LogoTheme = "auto" | "light" | "dark";
export type LogoSize = "sm" | "md" | "lg" | "xl";

interface RestoraLogoProps {
  variant?: LogoVariant;
  theme?: LogoTheme;
  size?: LogoSize;
  showTagline?: boolean;
  className?: string;
}

const iconBoxSizes: Record<LogoSize, string> = {
  sm: "h-7 w-7 rounded-lg",
  md: "h-9 w-9 rounded-xl",
  lg: "h-11 w-11 rounded-2xl",
  xl: "h-14 w-14 rounded-2xl",
};

const svgSizes: Record<LogoSize, string> = {
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-6 w-6",
  xl: "h-7 w-7",
};

const titleSizes: Record<LogoSize, string> = {
  sm: "text-base",
  md: "text-lg",
  lg: "text-2xl",
  xl: "text-3xl",
};

export const RestoraLogo: React.FC<RestoraLogoProps> = ({
  variant = "primary",
  theme = "auto",
  size = "md",
  showTagline = false,
  className = "",
}) => {
  const isDarkSurface = theme === "dark";
  const isLightSurface = theme === "light";

  const markBg = isDarkSurface
    ? "bg-white text-slate-900"
    : isLightSurface
      ? "bg-slate-900 text-white"
      : "bg-slate-900 text-white dark:bg-white dark:text-slate-900";

  const titleColor = isDarkSurface
    ? "text-white"
    : isLightSurface
      ? "text-slate-900"
      : "text-[var(--text-primary)]";

  const taglineColor = isDarkSurface
    ? "text-slate-300"
    : isLightSurface
      ? "text-slate-500"
      : "text-[var(--text-muted)]";

  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      <div
        className={`${iconBoxSizes[size]} ${markBg} relative flex shrink-0 items-center justify-center shadow-glass-sm transition-transform duration-200`}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          className={svgSizes[size]}
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6.5 18.5V5.5h6a4 4 0 0 1 0 8h-6" />
          <path d="M12.5 13.5 17.5 18.5" />
          <circle cx="17.5" cy="7.5" r="1.6" fill="#2563EB" stroke="none" />
        </svg>
      </div>

      {variant !== "icon-only" && (
        <div className="flex flex-col">
          <span className={`${titleSizes[size]} ${titleColor} font-semibold tracking-tight leading-none`}>
            Restora
          </span>
          {variant === "primary" && showTagline && (
            <span className={`mt-1 text-xs font-medium tracking-wide ${taglineColor}`}>
              Run Your Restaurant Smarter.
            </span>
          )}
        </div>
      )}
    </div>
  );
};
