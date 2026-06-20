import { Copy, X } from "lucide-react";
import { useFeedback } from "./FeedbackProvider";
import { Button } from "./ui/button";

type DetailModalProps = {
  title: string;
  subtitle?: string;
  data: Record<string, unknown>;
  onClose: () => void;
};

const compactKeys = [
  "id",
  "_id",
  "name",
  "title",
  "nickname",
  "account",
  "status",
  "enabled",
  "provider",
  "toolKey",
  "orderNo",
  "amount",
  "points",
  "createdAt",
  "updatedAt"
];

function safeStringify(value: unknown) {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function valuePreview(value: unknown) {
  if (value === null || value === undefined) return "-";
  if (typeof value === "boolean") return value ? "是" : "否";
  if (typeof value === "string" || typeof value === "number") return String(value);
  return safeStringify(value);
}

function collectSummaryEntries(data: Record<string, unknown>) {
  const preferred = compactKeys
    .filter((key) => Object.prototype.hasOwnProperty.call(data, key))
    .map((key) => [key, data[key]] as const);
  const fallback = Object.entries(data)
    .filter(([, value]) => value === null || ["string", "number", "boolean", "undefined"].includes(typeof value))
    .slice(0, 12);
  const merged = [...preferred, ...fallback].filter((entry, index, list) => (
    list.findIndex(([key]) => key === entry[0]) === index
  ));
  return merged.slice(0, 14);
}

export function DetailModal({ title, subtitle, data, onClose }: DetailModalProps) {
  const { notify } = useFeedback();
  const summaryEntries = collectSummaryEntries(data);
  const jsonText = safeStringify(data);

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(jsonText);
      notify({ title: "详情 JSON 已复制", variant: "success" });
    } catch {
      notify({ title: "复制失败", description: "当前浏览器不允许写入剪贴板。", variant: "danger" });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:justify-center sm:p-6">
      <div className="max-h-[92vh] w-full overflow-hidden rounded-t-lg border border-admin-line bg-admin-panel2 shadow-glow sm:max-w-4xl sm:rounded-lg">
        <div className="flex items-start justify-between gap-3 border-b border-admin-line p-4 sm:p-5">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-admin-text">{title}</h2>
            {subtitle ? <p className="mt-1 truncate text-xs text-admin-muted">{subtitle}</p> : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="secondary" size="sm" onClick={copyJson}>
              <Copy size={14} />
              复制 JSON
            </Button>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="关闭详情">
              <X size={18} />
            </Button>
          </div>
        </div>

        <div className="max-h-[calc(92vh-76px)] overflow-y-auto p-4 sm:p-5">
          {summaryEntries.length ? (
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {summaryEntries.map(([key, value]) => (
                <div key={key} className="min-h-16 rounded-md border border-admin-line bg-black/20 p-3">
                  <div className="text-xs text-admin-muted">{key}</div>
                  <div className="mt-2 break-words text-sm text-admin-text">{valuePreview(value)}</div>
                </div>
              ))}
            </section>
          ) : null}

          <section className="mt-4 rounded-md border border-admin-line bg-black/25">
            <div className="border-b border-admin-line px-3 py-2 text-xs text-admin-muted">完整数据</div>
            <pre className="max-h-[50vh] overflow-auto p-3 text-xs leading-5 text-admin-text">
              {jsonText}
            </pre>
          </section>
        </div>
      </div>
    </div>
  );
}
