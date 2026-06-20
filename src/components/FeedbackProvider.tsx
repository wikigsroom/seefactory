import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { cn } from "../lib/utils";

type FeedbackVariant = "success" | "warning" | "danger" | "info";

type ToastInput = {
  title: string;
  description?: string;
  variant?: FeedbackVariant;
  durationMs?: number;
};

type ToastItem = ToastInput & {
  id: string;
  variant: FeedbackVariant;
};

type FeedbackApi = {
  notify: (toast: ToastInput) => string;
  dismiss: (id: string) => void;
};

const FeedbackContext = createContext<FeedbackApi | null>(null);

const toastStyles: Record<FeedbackVariant, string> = {
  success: "border-emerald-400/30 bg-emerald-400/10 text-emerald-100",
  warning: "border-admin-amber/35 bg-admin-amber/10 text-admin-amber",
  danger: "border-admin-rose/35 bg-admin-rose/10 text-admin-rose",
  info: "border-admin-cyan/30 bg-admin-cyan/10 text-admin-cyan"
};

const toastIcons = {
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: XCircle,
  info: Info
};

function createToastId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `toast_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback((toast: ToastInput) => {
    const id = createToastId();
    const item: ToastItem = {
      ...toast,
      id,
      variant: toast.variant || "info"
    };
    setToasts((current) => [item, ...current].slice(0, 4));
    if (typeof window !== "undefined") {
      window.setTimeout(() => dismiss(id), toast.durationMs ?? 3600);
    }
    return id;
  }, [dismiss]);

  const value = useMemo(() => ({ notify, dismiss }), [notify, dismiss]);

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed right-4 top-4 z-[70] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2 sm:right-5 sm:top-5">
        {toasts.map((toast) => {
          const Icon = toastIcons[toast.variant];
          return (
            <div
              key={toast.id}
              className={cn(
                "pointer-events-auto rounded-md border p-3 shadow-glow backdrop-blur-xl",
                toastStyles[toast.variant]
              )}
              role={toast.variant === "danger" ? "alert" : "status"}
            >
              <div className="flex items-start gap-3">
                <Icon className="mt-0.5 shrink-0" size={18} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-admin-text">{toast.title}</div>
                  {toast.description ? (
                    <div className="mt-1 text-xs leading-5 text-current/80">{toast.description}</div>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="focus-ring rounded p-1 text-current/70 transition hover:bg-white/10 hover:text-admin-text"
                  aria-label="关闭提示"
                  onClick={() => dismiss(toast.id)}
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </FeedbackContext.Provider>
  );
}

export function useFeedback() {
  const context = useContext(FeedbackContext);
  if (!context) {
    throw new Error("useFeedback must be used within FeedbackProvider");
  }
  return context;
}
