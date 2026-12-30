import React from "react";

interface TextProps {
  children: React.ReactNode;
  className?: string;
}

export const DisplayHeading: React.FC<TextProps> = ({ children, className = "" }) => (
  <h1
    className={`text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--text-primary)] leading-tight ${className}`}
  >
    {children}
  </h1>
);

export const PageHeading: React.FC<TextProps> = ({ children, className = "" }) => (
  <h1
    className={`text-xl sm:text-2xl font-semibold tracking-tight text-[var(--text-primary)] leading-snug ${className}`}
  >
    {children}
  </h1>
);

export const SectionHeading: React.FC<TextProps> = ({ children, className = "" }) => (
  <h2
    className={`text-base sm:text-lg font-semibold tracking-tight text-[var(--text-primary)] leading-snug ${className}`}
  >
    {children}
  </h2>
);

export const CardTitle: React.FC<TextProps> = ({ children, className = "" }) => (
  <h3 className={`text-sm font-semibold text-[var(--text-primary)] leading-snug ${className}`}>
    {children}
  </h3>
);

export const BodyText: React.FC<TextProps> = ({ children, className = "" }) => (
  <p className={`text-sm text-[var(--text-secondary)] leading-relaxed ${className}`}>{children}</p>
);

export const SupportingText: React.FC<TextProps> = ({ children, className = "" }) => (
  <p className={`text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed ${className}`}>
    {children}
  </p>
);

export const LabelText: React.FC<TextProps & { htmlFor?: string }> = ({
  children,
  htmlFor,
  className = "",
}) => (
  <label
    htmlFor={htmlFor}
    className={`block text-xs font-medium text-[var(--text-secondary)] ${className}`}
  >
    {children}
  </label>
);

export const CaptionText: React.FC<TextProps> = ({ children, className = "" }) => (
  <span className={`text-[11px] font-medium text-[var(--text-muted)] ${className}`}>{children}</span>
);

export const NumericValue: React.FC<TextProps> = ({ children, className = "" }) => (
  <span
    className={`font-semibold tracking-tight tabular-nums text-[var(--text-primary)] ${className}`}
  >
    {children}
  </span>
);
