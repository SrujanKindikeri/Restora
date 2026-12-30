import React from "react";

export type GlassVariant =
  | "primary"
  | "secondary"
  | "floating"
  | "nav"
  | "modal"
  | "dropdown"
  | "sidebar"
  | "card";

const variantClass: Record<GlassVariant, string> = {
  primary: "glass-primary",
  secondary: "glass-secondary",
  floating: "glass-floating",
  nav: "glass-nav",
  modal: "glass-modal",
  dropdown: "glass-dropdown",
  sidebar: "glass-sidebar",
  card: "glass-card",
};

interface GlassSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: GlassVariant;
  interactive?: boolean;
  children: React.ReactNode;
}

export const GlassSurface: React.FC<GlassSurfaceProps> = ({
  variant = "primary",
  interactive = false,
  className = "",
  children,
  ...props
}) => {
  const cls = interactive && variant === "card" ? "glass-card-interactive" : variantClass[variant];
  return (
    <div className={`${cls} ${className}`} {...props}>
      {children}
    </div>
  );
};
