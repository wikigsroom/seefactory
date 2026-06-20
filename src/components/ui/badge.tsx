import { cn } from "../../lib/utils";

const variants: Record<string, string> = {
  success: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  warning: "border-admin-amber/30 bg-admin-amber/10 text-admin-amber",
  danger: "border-admin-rose/30 bg-admin-rose/10 text-admin-rose",
  info: "border-admin-cyan/30 bg-admin-cyan/10 text-admin-cyan"
};

export function Badge({
  variant = "info",
  className,
  children
}: {
  variant?: keyof typeof variants;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span className={cn("inline-flex items-center rounded px-2 py-1 text-xs border", variants[variant], className)}>
      {children}
    </span>
  );
}
