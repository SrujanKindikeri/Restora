import React, { createContext, useCallback, useContext, useState } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Loader2, X } from "lucide-react";

export type FeedbackTone = "info" | "success" | "warning" | "error";

const alertStyles: Record<FeedbackTone, string> = {
  info: "bg-[var(--info-soft)] border-[var(--info-border)] text-[var(--info)]",
  success: "bg-[var(--success-soft)] border-[var(--success-border)] text-[var(--success)]",
  warning: "bg-[var(--warning-soft)] border-[var(--warning-border)] text-[var(--warning)]",
  error: "bg-[var(--error-soft)] border-[var(--error-border)] text-[var(--error)]",
};

const alertIcons: Record<FeedbackTone, React.ReactNode> = {
  info: <Info className="h-4 w-4 shrink-0 mt-0.5" />,
  success: <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />,
  warning: <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />,
  error: <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />,
};

export const Alert: React.FC<{
  tone?: FeedbackTone;
  title?: string;
  children: React.ReactNode;
  className?: string;
}> = ({ tone = "info", title, children, className = "" }) => (
  <div
    role={tone === "error" ? "alert" : "status"}
    className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm ${alertStyles[tone]} ${className}`}
  >
    {alertIcons[tone]}
    <div className="min-w-0">
      {title && <p className="font-semibold">{title}</p>}
      <div className="text-xs sm:text-sm opacity-95">{children}</div>
    </div>
  </div>
);

export const Spinner: React.FC<{ label?: string; size?: "sm" | "md" }> = ({
  label,
  size = "md",
}) => (
  <div className="inline-flex items-center gap-2 text-xs text-[var(--text-muted)]">
    <Loader2
      className={`${size === "sm" ? "h-4 w-4" : "h-5 w-5"} animate-spin text-[var(--accent-primary)]`}
    />
    {label && <span>{label}</span>}
  </div>
);

export const LoadingSkeleton: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="space-y-3 animate-pulse" aria-busy="true" aria-label="Loading content">
    {Array.from({ length: rows }).map((_, idx) => (
      <div key={idx} className="h-12 rounded-xl bg-slate-200/70 dark:bg-slate-800/70" />
    ))}
  </div>
);

interface ToastItem {
  id: string;
  tone: FeedbackTone;
  title: string;
  description?: string;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastItem, "id">) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 w-full max-w-sm pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="glass-floating pointer-events-auto p-3.5 flex items-start gap-2.5 border border-[var(--border-subtle)]"
          >
            <span className={alertStyles[t.tone].split(" ").find((c) => c.startsWith("text-"))}>
              {alertIcons[t.tone]}
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-[var(--text-primary)]">{t.title}</p>
              {t.description && (
                <p className="text-xs text-[var(--text-muted)] mt-0.5">{t.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              aria-label="Dismiss notification"
              className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
