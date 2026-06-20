import type { ReactNode } from "react";
import { AlertTriangle, Inbox, Info, Loader2 } from "lucide-react";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { cn } from "../lib/utils";

export function PageLoading({
  title = "正在加载",
  description = "seeFactory 正在同步后台数据。"
}: {
  title?: string;
  description?: string;
}) {
  return (
    <Card className="grid min-h-[280px] place-items-center p-8 text-center">
      <div className="mx-auto grid max-w-md gap-3">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-md border border-admin-cyan/30 bg-admin-cyan/10 text-admin-cyan">
          <Loader2 className="animate-spin" size={22} />
        </div>
        <h2 className="text-lg font-semibold text-admin-text">{title}</h2>
        {description ? <p className="text-sm leading-6 text-admin-muted">{description}</p> : null}
      </div>
    </Card>
  );
}

export function EmptyState({
  title = "暂无数据",
  description = "当前没有可展示的记录。",
  actionText,
  onAction
}: {
  title?: string;
  description?: string;
  actionText?: string;
  onAction?: () => void;
}) {
  return (
    <Card className="grid min-h-[220px] place-items-center p-8 text-center">
      <div className="mx-auto grid max-w-md gap-3">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-md border border-admin-line bg-white/5 text-admin-muted">
          <Inbox size={22} />
        </div>
        <h2 className="text-lg font-semibold text-admin-text">{title}</h2>
        {description ? <p className="text-sm leading-6 text-admin-muted">{description}</p> : null}
        {actionText && onAction ? (
          <div className="mt-2">
            <Button onClick={onAction}>{actionText}</Button>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

export function ErrorState({
  title = "加载失败",
  description = "请求暂未成功，请稍后重试。",
  actionText = "重新加载",
  onRetry
}: {
  title?: string;
  description?: string;
  actionText?: string;
  onRetry?: () => void;
}) {
  return (
    <Card className="grid min-h-[260px] place-items-center border-admin-rose/25 bg-admin-rose/5 p-8 text-center">
      <div className="mx-auto grid max-w-md gap-3">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-md border border-admin-rose/30 bg-admin-rose/10 text-admin-rose">
          <AlertTriangle size={22} />
        </div>
        <h2 className="text-lg font-semibold text-admin-text">{title}</h2>
        {description ? <p className="text-sm leading-6 text-admin-muted">{description}</p> : null}
        {onRetry ? (
          <div className="mt-2">
            <Button onClick={onRetry}>{actionText}</Button>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

export function InlineNotice({
  children,
  tone = "info"
}: {
  children: ReactNode;
  tone?: "info" | "danger" | "warning";
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-md border p-3 text-sm leading-6",
        tone === "danger"
          ? "border-admin-rose/30 bg-admin-rose/10 text-admin-rose"
          : tone === "warning"
            ? "border-admin-amber/35 bg-admin-amber/10 text-admin-amber"
            : "border-admin-cyan/25 bg-admin-cyan/10 text-admin-cyan"
      )}
    >
      <Info className="mt-0.5 shrink-0" size={16} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function LoadingOverlay({
  open,
  title = "处理中"
}: {
  open?: boolean;
  title?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/60 p-4 backdrop-blur-sm" role="status" aria-live="polite">
      <div className="flex items-center gap-3 rounded-md border border-admin-line bg-admin-panel2 px-4 py-3 text-sm text-admin-text shadow-glow">
        <Loader2 className="animate-spin text-admin-cyan" size={18} />
        <span>{title}</span>
      </div>
    </div>
  );
}
