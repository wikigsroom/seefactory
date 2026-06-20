import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CircleDollarSign, Download, GalleryVerticalEnd, Loader2, Users, WandSparkles } from "lucide-react";
import { apiRequest, downloadExportTask, type ExportTask } from "../lib/api";
import { formatNumber } from "../lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { useFeedback } from "../components/FeedbackProvider";
import { ErrorState, InlineNotice, PageLoading } from "../components/AdminState";

type Summary = {
  users: number;
  todayUsers: number;
  activeTasks: number;
  failedTasks: number;
  works: number;
  galleryWorks: number;
  pendingPayments: number;
  health: string;
};

type DailyPoint = {
  date: string;
  count: number;
  amount?: number;
};

type Charts = {
  days: number;
  registrations: DailyPoint[];
  generations: DailyPoint[];
  payments: DailyPoint[];
  works: DailyPoint[];
  exportPngSupported: boolean;
};

type TrendFormatter = (value: number) => string;
type DashboardChartKey = "registrations" | "generations" | "payments" | "works";

const metrics = [
  { key: "users", label: "总用户", icon: Users },
  { key: "todayUsers", label: "今日新增", icon: WandSparkles },
  { key: "activeTasks", label: "生成中", icon: Loader2 },
  { key: "galleryWorks", label: "广场作品", icon: GalleryVerticalEnd },
  { key: "pendingPayments", label: "待支付", icon: CircleDollarSign },
  { key: "failedTasks", label: "失败任务", icon: AlertTriangle }
] as const;

function safeChartFilename(title: string) {
  const slug = title
    .trim()
    .replace(/[^\w\u4e00-\u9fa5-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  const timestamp = new Date().toISOString().slice(0, 10);
  return `seefactory-${slug || "chart"}-${timestamp}.png`;
}

function errorMessage(error: unknown, fallback = "请求失败，请稍后重试") {
  return error instanceof Error ? error.message : fallback;
}

function downloadTrendPng(options: {
  title: string;
  points: DailyPoint[];
  valueKey: "count" | "amount";
  suffix?: string;
  formatter?: TrendFormatter;
}) {
  if (typeof document === "undefined") return;

  const canvas = document.createElement("canvas");
  const width = 1200;
  const height = 720;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const points = options.points;
  const max = Math.max(1, ...points.map((point) => Number(point[options.valueKey] || 0)));
  const format = options.formatter || ((value: number) => `${formatNumber(value)}${options.suffix || ""}`);

  ctx.fillStyle = "#061019";
  ctx.fillRect(0, 0, width, height);

  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "rgba(28, 211, 230, 0.20)");
  gradient.addColorStop(0.55, "rgba(91, 93, 255, 0.12)");
  gradient.addColorStop(1, "rgba(244, 63, 94, 0.10)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
  ctx.fillRect(64, 74, width - 128, height - 138);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 2;
  ctx.strokeRect(64, 74, width - 128, height - 138);

  ctx.fillStyle = "#f4fbff";
  ctx.font = '700 44px "Microsoft YaHei", "PingFang SC", Arial, sans-serif';
  ctx.fillText(options.title, 96, 140);

  ctx.fillStyle = "rgba(244, 251, 255, 0.66)";
  ctx.font = '24px "Microsoft YaHei", "PingFang SC", Arial, sans-serif';
  ctx.fillText("seeFactory Admin Dashboard", 96, 180);

  if (!points.length) {
    ctx.fillStyle = "rgba(244, 251, 255, 0.72)";
    ctx.font = '32px "Microsoft YaHei", "PingFang SC", Arial, sans-serif';
    ctx.fillText("暂无趋势数据", 96, 360);
  } else {
    const chartX = 96;
    const chartY = 230;
    const chartWidth = width - 192;
    const rowHeight = Math.min(58, Math.max(42, 330 / points.length));
    points.forEach((point, index) => {
      const value = Number(point[options.valueKey] || 0);
      const y = chartY + index * rowHeight;
      const barWidth = Math.max(8, (value / max) * (chartWidth - 220));

      ctx.fillStyle = "rgba(244, 251, 255, 0.64)";
      ctx.font = '22px "Microsoft YaHei", "PingFang SC", Arial, sans-serif';
      ctx.fillText(point.date.slice(5), chartX, y + 26);

      ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
      ctx.fillRect(chartX + 100, y + 6, chartWidth - 220, 24);

      const barGradient = ctx.createLinearGradient(chartX + 100, 0, chartX + 100 + barWidth, 0);
      barGradient.addColorStop(0, "#22d3ee");
      barGradient.addColorStop(1, "#8b5cf6");
      ctx.fillStyle = barGradient;
      ctx.fillRect(chartX + 100, y + 6, barWidth, 24);

      ctx.fillStyle = "#f4fbff";
      ctx.font = '22px "Microsoft YaHei", "PingFang SC", Arial, sans-serif';
      ctx.textAlign = "right";
      ctx.fillText(format(value), chartX + chartWidth, y + 26);
      ctx.textAlign = "left";
    });
  }

  ctx.fillStyle = "rgba(244, 251, 255, 0.52)";
  ctx.font = '20px "Microsoft YaHei", "PingFang SC", Arial, sans-serif';
  ctx.fillText(`导出时间 ${new Date().toLocaleString("zh-CN")}`, 96, height - 86);

  const link = document.createElement("a");
  link.download = safeChartFilename(options.title);
  link.href = canvas.toDataURL("image/png");
  link.click();
}

export function DashboardPage() {
  const { notify } = useFeedback();
  const [exportingChart, setExportingChart] = useState("");
  const summaryQuery = useQuery({
    queryKey: ["dashboard-summary"],
    queryFn: () => apiRequest<Summary>("/dashboard/summary")
  });
  const chartsQuery = useQuery({
    queryKey: ["dashboard-charts"],
    queryFn: () => apiRequest<Charts>("/dashboard/charts?days=7")
  });

  const data = summaryQuery.data;
  const charts = chartsQuery.data;
  const summaryUnavailable = summaryQuery.isError && !data;
  const chartsUnavailable = chartsQuery.isError && !charts;
  const firstLoad = !summaryUnavailable && (summaryQuery.isLoading || chartsQuery.isLoading) && !data && !charts;
  const fullError = summaryUnavailable && chartsUnavailable;
  const exportDashboardChart = async (options: {
    chart: DashboardChartKey;
    title: string;
    points: DailyPoint[];
    valueKey: "count" | "amount";
    suffix?: string;
    formatter?: TrendFormatter;
  }) => {
    if (exportingChart) return;
    setExportingChart(options.chart);
    try {
      const task = await apiRequest<ExportTask>("/dashboard/charts/export-png", {
        method: "POST",
        body: JSON.stringify({
          chart: options.chart,
          days: charts?.days || 7
        })
      });
      await downloadExportTask(task, `seefactory-dashboard-${options.chart}.png`);
      notify({ title: "图表导出成功", description: "PNG 文件已开始下载。", variant: "success" });
    } catch (error) {
      downloadTrendPng(options);
      notify({
        title: "已使用本地导出",
        description: error instanceof Error ? error.message : "后端导出失败，已在浏览器中生成 PNG。",
        variant: "warning"
      });
    } finally {
      setExportingChart("");
    }
  };

  if (firstLoad) {
    return <PageLoading title="正在加载运营总览" description="正在同步用户、生成、支付和作品趋势数据。" />;
  }

  if (summaryUnavailable) {
    return (
      <ErrorState
        title="运营总览加载失败"
        description={fullError
          ? `${errorMessage(summaryQuery.error)}；${errorMessage(chartsQuery.error)}`
          : errorMessage(summaryQuery.error)}
        onRetry={() => {
          void summaryQuery.refetch();
          void chartsQuery.refetch();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
        <div>
          <h1 className="text-2xl font-semibold">运营总览</h1>
          <p className="mt-1 text-sm text-admin-muted">生成、支付、广场和用户状态的后台控制面板。</p>
        </div>
        <Badge variant={data?.health === "ok" ? "success" : "warning"}>系统 {data?.health || "检查中"}</Badge>
      </div>

      {summaryQuery.isError && data ? (
        <InlineNotice tone="danger">总览指标刷新失败：{errorMessage(summaryQuery.error)}</InlineNotice>
      ) : null}
      {chartsQuery.isError ? (
        <InlineNotice tone="danger">趋势图刷新失败：{errorMessage(chartsQuery.error)}</InlineNotice>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          const value = data ? (data[metric.key] as number) : 0;
          return (
            <Card key={metric.key} className="relative overflow-hidden">
              <div className="absolute right-0 top-0 h-20 w-24 bg-admin-cyan/5 blur-2xl" />
              <CardContent className="flex items-center justify-between">
                <div>
                  <div className="text-sm text-admin-muted">{metric.label}</div>
                  <div className="mt-2 text-3xl font-semibold">{formatNumber(value)}</div>
                </div>
                <div className="grid h-12 w-12 place-items-center rounded-md border border-admin-line bg-white/5">
                  <Icon className="text-admin-cyan" />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <TrendCard chart="registrations" title="用户新增" points={charts?.registrations || []} valueKey="count" suffix="人" exportEnabled={Boolean(charts?.exportPngSupported)} exporting={exportingChart === "registrations"} onExport={exportDashboardChart} />
        <TrendCard chart="generations" title="生成任务" points={charts?.generations || []} valueKey="count" suffix="次" exportEnabled={Boolean(charts?.exportPngSupported)} exporting={exportingChart === "generations"} onExport={exportDashboardChart} />
        <TrendCard chart="payments" title="支付金额" points={charts?.payments || []} valueKey="amount" formatter={(value) => `¥ ${(value / 100).toFixed(2)}`} exportEnabled={Boolean(charts?.exportPngSupported)} exporting={exportingChart === "payments"} onExport={exportDashboardChart} />
        <TrendCard chart="works" title="作品产出" points={charts?.works || []} valueKey="count" suffix="件" exportEnabled={Boolean(charts?.exportPngSupported)} exporting={exportingChart === "works"} onExport={exportDashboardChart} />
      </section>

      <Card>
        <CardHeader>
          <CardTitle>首版交付状态</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {[
            "多端登录与独立身份",
            "生成并发限制 5",
            "作品广场管理",
            "Crypto bridge 钱包",
            "Telegram Stars 支付",
            "CSV 导出与审计日志"
          ].map((item) => (
            <div key={item} className="flex items-center justify-between rounded-md border border-admin-line bg-black/20 p-3">
              <span className="text-sm">{item}</span>
              <Badge variant="info">已纳入</Badge>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function TrendCard({
  chart,
  title,
  points,
  valueKey,
  suffix = "",
  formatter,
  exportEnabled = false,
  exporting = false,
  onExport
}: {
  chart: DashboardChartKey;
  title: string;
  points: DailyPoint[];
  valueKey: "count" | "amount";
  suffix?: string;
  formatter?: TrendFormatter;
  exportEnabled?: boolean;
  exporting?: boolean;
  onExport: (options: {
    chart: DashboardChartKey;
    title: string;
    points: DailyPoint[];
    valueKey: "count" | "amount";
    suffix?: string;
    formatter?: TrendFormatter;
  }) => void;
}) {
  const max = Math.max(1, ...points.map((point) => Number(point[valueKey] || 0)));
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle>{title}</CardTitle>
        <Button
          variant="ghost"
          size="sm"
          disabled={!exportEnabled || exporting}
          onClick={() => onExport({ chart, title, points, valueKey, suffix, formatter })}
        >
          <Download size={14} />
          {exporting ? "导出中" : "PNG"}
        </Button>
      </CardHeader>
      <CardContent className="space-y-2">
        {points.length ? points.map((point) => {
          const value = Number(point[valueKey] || 0);
          return (
            <div key={point.date} className="grid grid-cols-[76px_1fr_86px] items-center gap-3 text-xs">
              <span className="text-admin-muted">{point.date.slice(5)}</span>
              <div className="h-2 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-admin-cyan" style={{ width: `${Math.max(6, (value / max) * 100)}%` }} />
              </div>
              <span className="text-right text-admin-text">{formatter ? formatter(value) : `${formatNumber(value)}${suffix}`}</span>
            </div>
          );
        }) : (
          <div className="py-8 text-center text-sm text-admin-muted">暂无趋势数据</div>
        )}
      </CardContent>
    </Card>
  );
}
