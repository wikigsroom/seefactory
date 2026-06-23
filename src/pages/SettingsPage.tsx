import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Edit3, Plus, RotateCcw, Trash2 } from "lucide-react";
import { apiRequest, type Paged } from "../lib/api";
import { formatDate, formatNumber } from "../lib/utils";
import { useAuthStore } from "../lib/authStore";
import { DataTable } from "../components/DataTable";
import { useFeedback } from "../components/FeedbackProvider";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Input } from "../components/ui/input";

type AdminUser = Record<string, unknown> & {
  id: string;
  account?: string;
  email?: string;
  nickname?: string;
  role?: string;
  status?: string;
  lastLoginAt?: string;
  createdAt?: string;
  deletedAt?: string | null;
};

type Health = {
  status: string;
  checkedAt: string;
  api: {
    nodeEnv: string;
    apiPrefix: string;
    uptimeSeconds: number;
    memoryMb: number;
  };
  database: {
    status: string;
    name: string;
    host: string;
  };
  counters: {
    admins: number;
    users: number;
    pendingTasks: number;
    pendingPayments: number;
    enabledTools: number;
    enabledNewApiProviders: number;
  };
  dependencies?: {
    oss?: {
      status: string;
      configured: boolean;
      region?: string;
      publicBaseUrlOrigin?: string;
      uploadEndpointOrigin?: string;
    };
    newapi?: {
      status: string;
      enabledProviders: number;
      providers: Array<{ ok: boolean; providerName?: string; providerKey?: string; error?: string }>;
    };
    payments?: {
      status: string;
      enabledProviders: number;
      coverage: Array<{ runtime: string; label: string; ok: boolean; matchedProviders: Array<{ name?: string; provider?: string }> }>;
      providers: Array<{ ok: boolean; providerName?: string; provider?: string; failedChecks: Array<{ label: string }> }>;
    };
    cryptoBridge?: {
      status: string;
      enabledRoutes: number;
      activeRouteCount: number;
      pollerEnabled: boolean;
      pollIntervalMs: number;
      activeRoutes: Array<{
        key?: string;
        chainName?: string;
        token?: string;
        bridgeCurrency?: string;
        receiveAddressConfigured?: boolean;
      }>;
    };
  };
  policy: {
    cors: string;
    oss: string;
    exportFormat: string;
    contentReview: string;
    maxActiveTasksPerUser: number;
  };
};

type ReadinessItem = {
  key: string;
  label: string;
  status: "ready" | "warning" | "blocked";
  message: string;
  owner: string;
  action: string;
};

type ReadinessSection = {
  key: string;
  title: string;
  status: "ready" | "warning" | "blocked";
  readyCount: number;
  total: number;
  blockers: number;
  warnings: number;
  items: ReadinessItem[];
};

type DeploymentReadiness = {
  status: "ready" | "warning" | "blocked";
  checkedAt: string;
  environment: string;
  summary: {
    readyCount: number;
    total: number;
    blockers: number;
    warnings: number;
  };
  sections: ReadinessSection[];
  manualAcceptanceRequired: string[];
};

type AdminForm = {
  id?: string;
  account: string;
  email: string;
  nickname: string;
  status: "active" | "disabled";
  password: string;
};

const emptyForm: AdminForm = {
  account: "",
  email: "",
  nickname: "",
  status: "active",
  password: ""
};

export function SettingsPage() {
  const currentAdmin = useAuthStore((state) => state.admin);
  const { notify } = useFeedback();
  const [showDeleted, setShowDeleted] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<AdminForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");

  const healthQuery = useQuery({
    queryKey: ["system-health"],
    queryFn: () => apiRequest<Health>("/system/health")
  });

  const readinessQuery = useQuery({
    queryKey: ["system-readiness"],
    queryFn: () => apiRequest<DeploymentReadiness>("/system/readiness")
  });

  const adminsQuery = useQuery({
    queryKey: ["admin-users", showDeleted],
    queryFn: () => apiRequest<Paged<AdminUser>>(`/admin-users?page=1&pageSize=50&includeDeleted=${showDeleted}`)
  });

  const health = healthQuery.data;
  const readiness = readinessQuery.data;
  const rows = adminsQuery.data?.list || [];
  const editing = Boolean(form.id);
  const dependencies = health?.dependencies;
  const paymentCoverage = dependencies?.payments?.coverage || [];
  const paymentCoverageOk = paymentCoverage.filter((item) => item.ok).length;
  const activeCryptoRoute = dependencies?.cryptoBridge?.activeRoutes?.[0];

  const openCreate = () => {
    setForm(emptyForm);
    setFeedback("");
    setFormOpen(true);
  };

  const openEdit = (row: AdminUser) => {
    setForm({
      id: row.id,
      account: row.account || "",
      email: row.email || "",
      nickname: row.nickname || "",
      status: row.status === "disabled" ? "disabled" : "active",
      password: ""
    });
    setFeedback("");
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setForm(emptyForm);
  };

  const saveAdmin = async () => {
    if (!form.account.trim() || !form.nickname.trim()) {
      setFeedback("请填写账号和昵称");
      return;
    }
    if (!editing && form.password.length < 8) {
      setFeedback("新管理员密码至少 8 位");
      return;
    }
    setSaving(true);
    setFeedback("");
    try {
      const payload = {
        account: form.account.trim(),
        nickname: form.nickname.trim(),
        status: form.status,
        email: form.email.trim() || undefined,
        ...(form.password ? { password: form.password } : {})
      };
      await apiRequest(editing ? `/admin-users/${form.id}` : "/admin-users", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify(payload)
      });
      closeForm();
      await adminsQuery.refetch();
      await healthQuery.refetch();
      await readinessQuery.refetch();
      notify({ title: editing ? "管理员已更新" : "管理员已创建", variant: "success" });
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "保存管理员失败");
      notify({ title: "保存失败", description: error instanceof Error ? error.message : "保存管理员失败", variant: "danger" });
    } finally {
      setSaving(false);
    }
  };

  const deleteAdmin = async (row: AdminUser) => {
    try {
      await apiRequest(`/admin-users/${row.id}`, { method: "DELETE" });
      await adminsQuery.refetch();
      await healthQuery.refetch();
      await readinessQuery.refetch();
      notify({ title: "管理员已软删除", variant: "success" });
    } catch (error) {
      notify({ title: "删除失败", description: error instanceof Error ? error.message : "请稍后再试", variant: "danger" });
    }
  };

  const restoreAdmin = async (row: AdminUser) => {
    try {
      await apiRequest(`/admin-users/${row.id}/restore`, { method: "POST" });
      await adminsQuery.refetch();
      await healthQuery.refetch();
      await readinessQuery.refetch();
      notify({ title: "管理员已恢复", variant: "success" });
    } catch (error) {
      notify({ title: "恢复失败", description: error instanceof Error ? error.message : "请稍后再试", variant: "danger" });
    }
  };

  const exportReadinessReport = () => {
    if (!readiness && !health) {
      notify({ title: "暂无可导出的健康报告", variant: "warning" });
      return;
    }
    const payload = {
      exportedAt: new Date().toISOString(),
      health,
      readiness
    };
    const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `seefactory-readiness-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    notify({ title: "系统健康报告已导出", variant: "success" });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
        <div>
          <h1 className="text-2xl font-semibold">系统设置</h1>
          <p className="mt-1 text-sm text-admin-muted">管理员账号、服务健康、部署策略和首版硬性规则。</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant={health?.status === "ok" ? "success" : "warning"}>系统 {health?.status || "检查中"}</Badge>
          <Badge variant={readinessTone(readiness?.status)}>上线 {readiness?.status || "检查中"}</Badge>
        </div>
      </div>

      <section className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
        <Card>
          <CardHeader>
            <CardTitle>健康检查</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Info label="API 环境" value={health?.api.nodeEnv || "-"} />
            <Info label="API 前缀" value={health?.api.apiPrefix || "-"} />
            <Info label="数据库" value={health?.database.status || "-"} tone={health?.database.status === "connected" ? "success" : "warning"} />
            <Info label="数据库名称" value={health?.database.name || "-"} />
            <Info label="运行时长" value={`${formatNumber(health?.api.uptimeSeconds || 0)} 秒`} />
            <Info label="内存占用" value={`${formatNumber(health?.api.memoryMb || 0)} MB`} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>运营计数</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Info label="管理员" value={formatNumber(health?.counters.admins || 0)} />
            <Info label="用户" value={formatNumber(health?.counters.users || 0)} />
            <Info label="排队/生成中" value={formatNumber(health?.counters.pendingTasks || 0)} />
            <Info label="待支付订单" value={formatNumber(health?.counters.pendingPayments || 0)} />
            <Info label="启用工具" value={formatNumber(health?.counters.enabledTools || 0)} />
            <Info label="NewAPI 渠道" value={formatNumber(health?.counters.enabledNewApiProviders || 0)} />
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>生产依赖</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Info
              label="OSS 存储"
              value={dependencies?.oss?.configured ? "已配置" : "待配置"}
              tone={toneFromStatus(dependencies?.oss?.status)}
            />
            <Info
              label="NewAPI 渠道"
              value={`${formatNumber(dependencies?.newapi?.enabledProviders || 0)} 个启用`}
              tone={toneFromStatus(dependencies?.newapi?.status)}
            />
            <Info
              label="支付端覆盖"
              value={`${paymentCoverageOk}/${paymentCoverage.length || 7}`}
              tone={paymentCoverage.length && paymentCoverageOk === paymentCoverage.length ? "success" : "warning"}
            />
            <Info
              label="Crypto 收单"
              value={`${dependencies?.cryptoBridge?.activeRouteCount || 0} 个 active`}
              tone={toneFromStatus(dependencies?.cryptoBridge?.status)}
            />
          </div>

          <div className="grid gap-3 lg:grid-cols-[1fr_1fr]">
            <div className="rounded-md border border-admin-line bg-black/20 p-3">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="text-sm font-medium">支付运行端</span>
                <Badge variant={dependencies?.payments?.status === "ok" ? "success" : "warning"}>
                  {dependencies?.payments?.enabledProviders || 0} 个渠道
                </Badge>
              </div>
              <div className="flex flex-wrap gap-2">
                {paymentCoverage.map((item) => (
                  <Badge key={item.runtime} variant={item.ok ? "success" : "warning"}>
                    {item.label}
                  </Badge>
                ))}
                {!paymentCoverage.length ? <Badge variant="warning">暂无覆盖数据</Badge> : null}
              </div>
            </div>

            <div className="rounded-md border border-admin-line bg-black/20 p-3">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="text-sm font-medium">Crypto bridge</span>
                <Badge variant={dependencies?.cryptoBridge?.pollerEnabled ? "success" : "warning"}>
                  {dependencies?.cryptoBridge?.pollerEnabled ? "轮询开启" : "轮询关闭"}
                </Badge>
              </div>
              <div className="grid gap-2 text-sm text-admin-muted sm:grid-cols-2">
                <span>收单链：{activeCryptoRoute?.chainName || "-"}</span>
                <span>代币：{activeCryptoRoute?.token || "-"}</span>
                <span>Bridge 币种：{activeCryptoRoute?.bridgeCurrency || "-"}</span>
                <span>收款地址：{activeCryptoRoute?.receiveAddressConfigured ? "已配置" : "待配置"}</span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <CardTitle>上线 Readiness</CardTitle>
          <Button variant="secondary" size="sm" onClick={exportReadinessReport} disabled={readinessQuery.isLoading && healthQuery.isLoading}>
            <Download size={14} />
            导出健康报告
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-4">
            <Info label="环境" value={readiness?.environment || "-"} />
            <Info label="通过项" value={`${formatNumber(readiness?.summary.readyCount || 0)}/${formatNumber(readiness?.summary.total || 0)}`} tone={readinessTone(readiness?.status)} />
            <Info label="阻塞项" value={formatNumber(readiness?.summary.blockers || 0)} tone={(readiness?.summary.blockers || 0) > 0 ? "warning" : "success"} />
            <Info label="警告项" value={formatNumber(readiness?.summary.warnings || 0)} tone={(readiness?.summary.warnings || 0) > 0 ? "warning" : "success"} />
          </div>

          <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
            {(readiness?.sections || []).map((section) => (
              <div key={section.key} className="rounded-md border border-admin-line bg-black/20 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">{section.title}</span>
                  <Badge variant={readinessTone(section.status)}>{section.readyCount}/{section.total}</Badge>
                </div>
                <div className="mt-3 space-y-2">
                  {section.items.filter((entry) => entry.status !== "ready").slice(0, 3).map((entry) => (
                    <div key={entry.key} className="rounded border border-admin-line/70 bg-black/20 p-2 text-xs leading-5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-admin-text">{entry.label}</span>
                        <Badge variant={readinessTone(entry.status)}>{entry.status === "blocked" ? "阻塞" : "警告"}</Badge>
                      </div>
                      <div className="mt-1 text-admin-muted">{entry.action}</div>
                    </div>
                  ))}
                  {!section.items.some((entry) => entry.status !== "ready") ? (
                    <div className="rounded border border-emerald-400/30 bg-emerald-400/10 p-2 text-xs text-emerald-200">该模块已满足上线检查。</div>
                  ) : null}
                </div>
              </div>
            ))}
            {readinessQuery.isLoading ? <div className="rounded-md border border-admin-line bg-black/20 p-3 text-sm text-admin-muted">正在检查上线 Readiness</div> : null}
          </div>

          <div className="rounded-md border border-admin-cyan/25 bg-admin-cyan/5 p-3">
            <div className="text-sm font-medium text-admin-cyan">仍需人工验收</div>
            <div className="mt-3 flex flex-wrap gap-2">
              {(readiness?.manualAcceptanceRequired || []).map((entry) => (
                <Badge key={entry} variant="info">{entry}</Badge>
              ))}
              {!readiness?.manualAcceptanceRequired?.length ? <Badge variant="warning">暂无验收清单</Badge> : null}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>首版硬性策略</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <Info label="跨域策略" value="任意来源" />
          <Info label="对象存储" value="阿里云 OSS" />
          <Info label="导出格式" value="CSV" />
          <Info label="内容审查" value="关闭" />
          <Info label="并发限制" value={`${health?.policy.maxActiveTasksPerUser || 5} 个任务`} />
        </CardContent>
      </Card>

      <DataTable
        title="管理员账号"
        rows={rows}
        columns={[
          { key: "nickname", label: "昵称" },
          { key: "account", label: "账号" },
          { key: "email", label: "邮箱" },
          { key: "status", label: "状态", render: (row) => <Status value={String(row.status || "-")} deleted={Boolean(row.deletedAt)} /> },
          { key: "lastLoginAt", label: "最近登录", render: (row) => formatDate(row.lastLoginAt as string) },
          { key: "createdAt", label: "创建时间", render: (row) => formatDate(row.createdAt as string) }
        ]}
        loading={adminsQuery.isLoading}
        onRefresh={() => {
          adminsQuery.refetch();
          healthQuery.refetch();
          readinessQuery.refetch();
        }}
        headerActions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setShowDeleted((value) => !value)}>
              {showDeleted ? "隐藏已删除" : "包含已删除"}
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus size={15} />
              新增管理员
            </Button>
          </>
        }
        actions={(row) => (
          <>
            <Button variant="secondary" size="sm" onClick={() => openEdit(row)}>
              <Edit3 size={14} />
              编辑
            </Button>
            {row.deletedAt ? (
              <Button variant="secondary" size="sm" onClick={() => restoreAdmin(row)}>
                <RotateCcw size={14} />
                恢复
              </Button>
            ) : (
              <Button variant="danger" size="sm" onClick={() => deleteAdmin(row)}>
                <Trash2 size={14} />
                删除
              </Button>
            )}
          </>
        )}
      />

      {formOpen && (
        <div className="fixed inset-0 z-50 grid place-items-end bg-black/60 p-3 backdrop-blur-sm md:place-items-center">
          <div className="w-full max-w-xl rounded-md border border-admin-line bg-admin-panel p-4 shadow-glow">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">{editing ? "编辑管理员" : "新增管理员"}</h2>
                <p className="mt-1 text-sm text-admin-muted">{editing ? "留空密码则不修改当前密码。" : "新管理员创建后可使用账号密码登录后台。"}</p>
              </div>
              <Button variant="ghost" size="sm" onClick={closeForm}>关闭</Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-2">
                <span className="text-sm text-admin-muted">账号</span>
                <Input value={form.account} placeholder="填写管理员登录账号，例如 ops@seefactory.ai" onChange={(event) => setForm({ ...form, account: event.target.value })} />
              </label>
              <label className="space-y-2">
                <span className="text-sm text-admin-muted">昵称</span>
                <Input value={form.nickname} placeholder="填写后台显示昵称，例如 运营管理员" onChange={(event) => setForm({ ...form, nickname: event.target.value })} />
              </label>
              <label className="space-y-2">
                <span className="text-sm text-admin-muted">邮箱</span>
                <Input value={form.email} placeholder="可选：填写联系邮箱，例如 ops@seefactory.ai" onChange={(event) => setForm({ ...form, email: event.target.value })} />
              </label>
              <label className="space-y-2">
                <span className="text-sm text-admin-muted">状态</span>
                <select
                  className="focus-ring h-10 w-full rounded-md border border-admin-line bg-black/20 px-3 text-sm text-admin-text"
                  value={form.status}
                  onChange={(event) => setForm({ ...form, status: event.target.value as AdminForm["status"] })}
                >
                  <option value="active">启用</option>
                  <option value="disabled">停用</option>
                </select>
              </label>
              <label className="space-y-2 sm:col-span-2">
                <span className="text-sm text-admin-muted">密码</span>
                <Input
                  type="password"
                  value={form.password}
                  placeholder={editing ? "留空则保留当前密码" : "设置至少 8 位的登录密码"}
                  onChange={(event) => setForm({ ...form, password: event.target.value })}
                />
              </label>
            </div>

            {feedback ? <div className="mt-4 rounded-md border border-admin-rose/30 bg-admin-rose/10 p-3 text-sm text-admin-rose">{feedback}</div> : null}

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" onClick={closeForm}>取消</Button>
              <Button onClick={saveAdmin} disabled={saving}>
                {saving ? "保存中" : "保存"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {currentAdmin ? <div className="text-xs text-admin-muted">当前登录：{currentAdmin.nickname || currentAdmin.account}</div> : null}
    </div>
  );
}

function toneFromStatus(status?: string): "success" | "warning" {
  return status === "ok" ? "success" : "warning";
}

function readinessTone(status?: string): "success" | "warning" | "danger" {
  if (status === "ready") return "success";
  if (status === "blocked") return "danger";
  return "warning";
}

function Info({ label, value, tone }: { label: string; value: string | number; tone?: "success" | "warning" | "danger" | "info" }) {
  return (
    <div className="flex min-h-16 items-center justify-between gap-3 rounded-md border border-admin-line bg-black/20 p-3">
      <span className="text-sm text-admin-muted">{label}</span>
      <Badge variant={tone || "info"}>{value}</Badge>
    </div>
  );
}

function Status({ value, deleted }: { value: string; deleted?: boolean }) {
  if (deleted) return <Badge variant="warning">已删除</Badge>;
  if (value === "active") return <Badge variant="success">启用</Badge>;
  if (value === "disabled") return <Badge variant="warning">停用</Badge>;
  return <Badge>{value}</Badge>;
}
