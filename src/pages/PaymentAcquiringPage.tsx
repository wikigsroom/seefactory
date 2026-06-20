import { useEffect, useMemo, useState } from "react";
import { Save, Wallet } from "lucide-react";
import { apiRequest } from "../lib/api";
import { useFeedback } from "../components/FeedbackProvider";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { ErrorState, InlineNotice, PageLoading } from "../components/AdminState";

type AcquiringSetting = {
  id?: string;
  _id?: string;
  key?: string;
  chain?: string;
  chainName?: string;
  token?: string;
  bridgeCurrency?: string;
  receiveAddress?: string;
  enabled?: boolean;
  active?: boolean;
  remark?: string;
};

const chainOptions = [
  { chain: "ethereum", label: "Ethereum", tokens: [{ token: "USDT", bridgeCurrency: "USDT" }, { token: "USDC", bridgeCurrency: "USDCETH" }] },
  { chain: "bsc", label: "BNB Smart Chain", tokens: [{ token: "USDT", bridgeCurrency: "USDTBSC" }, { token: "USDC", bridgeCurrency: "USDCBSC" }] },
  { chain: "polygon", label: "Polygon", tokens: [{ token: "USDT", bridgeCurrency: "USDTMATIC" }, { token: "USDC", bridgeCurrency: "USDCMATIC" }] },
  { chain: "arbitrum", label: "Arbitrum", tokens: [{ token: "USDT", bridgeCurrency: "USDTARBITRUM" }, { token: "USDC", bridgeCurrency: "USDCARBITRUM" }] },
  { chain: "base", label: "Base", tokens: [{ token: "USDT", bridgeCurrency: "USDTBASE" }, { token: "USDC", bridgeCurrency: "USDCBASE" }] },
  { chain: "solana", label: "Solana", tokens: [{ token: "USDT", bridgeCurrency: "USDTSOL" }, { token: "USDC", bridgeCurrency: "USDCSOL" }] },
  { chain: "tron", label: "TRON", tokens: [{ token: "USDT", bridgeCurrency: "USDTTRC" }] },
  { chain: "ton", label: "TON", tokens: [{ token: "USDT", bridgeCurrency: "USDTTON" }] }
];

export function PaymentAcquiringPage() {
  const { notify } = useFeedback();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [setting, setSetting] = useState<AcquiringSetting | null>(null);
  const [form, setForm] = useState({
    chain: "tron",
    token: "USDT",
    bridgeCurrency: "USDTTRC",
    receiveAddress: "",
    enabled: true,
    active: true,
    remark: ""
  });

  const selectedChain = useMemo(() => chainOptions.find((item) => item.chain === form.chain) || chainOptions[0], [form.chain]);

  const load = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const data = await apiRequest<{ setting: AcquiringSetting | null }>("/payment/acquiring-setting");
      const next = data.setting;
      setSetting(next);
      if (next) {
        setForm({
          chain: next.chain || next.chainName || "tron",
          token: next.token || "USDT",
          bridgeCurrency: next.bridgeCurrency || "USDTTRC",
          receiveAddress: next.receiveAddress || "",
          enabled: next.enabled !== false,
          active: next.active !== false,
          remark: next.remark || ""
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "请稍后重试";
      setLoadError(message);
      notify({ title: "收单配置加载失败", description: message, variant: "danger" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const updateChain = (chain: string) => {
    const nextChain = chainOptions.find((item) => item.chain === chain) || chainOptions[0];
    const nextToken = nextChain.tokens[0];
    setForm((current) => ({
      ...current,
      chain: nextChain.chain,
      token: nextToken.token,
      bridgeCurrency: nextToken.bridgeCurrency
    }));
  };

  const updateToken = (token: string) => {
    const nextToken = selectedChain.tokens.find((item) => item.token === token) || selectedChain.tokens[0];
    setForm((current) => ({
      ...current,
      token: nextToken.token,
      bridgeCurrency: nextToken.bridgeCurrency
    }));
  };

  const save = async () => {
    if (!form.receiveAddress.trim()) {
      notify({ title: "请填写平台收款地址", variant: "warning" });
      return;
    }
    setSaving(true);
    try {
      const selected = chainOptions.find((item) => item.chain === form.chain);
      const saved = await apiRequest<AcquiringSetting>("/payment/acquiring-setting", {
        method: "PUT",
        body: JSON.stringify({
          id: setting?.id || setting?._id,
          key: setting?.key || "active-crypto-bridge",
          chain: form.chain,
          chainName: selected?.label || form.chain,
          token: form.token,
          receiveAddress: form.receiveAddress.trim(),
          enabled: form.enabled,
          active: form.active,
          remark: form.remark
        })
      });
      setSetting(saved);
      notify({ title: "支付收单配置已保存", variant: "success" });
    } catch (error) {
      notify({ title: "保存失败", description: error instanceof Error ? error.message : "请稍后重试", variant: "danger" });
    } finally {
      setSaving(false);
    }
  };

  if (loading && !setting) {
    return <PageLoading title="正在加载支付收单" description="正在读取 Crypto bridge 收款链、代币和平台收款地址。" />;
  }

  if (loadError && !setting) {
    return <ErrorState title="支付收单加载失败" description={loadError} onRetry={() => void load()} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div>
          <h1 className="text-2xl font-semibold">支付收单</h1>
          <p className="mt-1 text-sm text-admin-muted">配置 Crypto bridge 最终入账链、代币和平台收款地址。</p>
        </div>
        <Button disabled={loading || saving} onClick={save}>
          <Save size={15} />
          {saving ? "保存中" : "保存配置"}
        </Button>
      </div>

      {loadError ? <InlineNotice tone="danger">收单配置刷新失败：{loadError}</InlineNotice> : null}

      <Card className="p-4">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Wallet size={18} className="text-admin-cyan" />
          <span className="font-medium text-admin-text">当前有效收单配置</span>
          <Badge variant={form.active && form.enabled ? "success" : "warning"}>{form.active && form.enabled ? "已启用" : "未启用"}</Badge>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <label className="space-y-2">
            <span className="text-sm text-admin-muted">平台入账链</span>
            <select
              className="focus-ring h-10 w-full rounded-md border border-admin-line bg-black/20 px-3 text-sm text-admin-text"
              value={form.chain}
              onChange={(event) => updateChain(event.target.value)}
            >
              {chainOptions.map((item) => (
                <option key={item.chain} value={item.chain}>{item.label}</option>
              ))}
            </select>
          </label>

          <label className="space-y-2">
            <span className="text-sm text-admin-muted">平台入账代币</span>
            <select
              className="focus-ring h-10 w-full rounded-md border border-admin-line bg-black/20 px-3 text-sm text-admin-text"
              value={form.token}
              onChange={(event) => updateToken(event.target.value)}
            >
              {selectedChain.tokens.map((item) => (
                <option key={item.bridgeCurrency} value={item.token}>{item.token}</option>
              ))}
            </select>
          </label>

          <label className="space-y-2">
            <span className="text-sm text-admin-muted">Bridge 币种代码</span>
            <Input value={form.bridgeCurrency} placeholder="选择入账链和代币后自动生成" readOnly aria-readonly="true" className="cursor-not-allowed text-admin-muted" />
          </label>

          <label className="space-y-2">
            <span className="text-sm text-admin-muted">状态</span>
            <span className="flex h-10 items-center gap-4 rounded-md border border-admin-line bg-black/20 px-3 text-sm text-admin-text">
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={form.enabled} onChange={(event) => setForm((current) => ({ ...current, enabled: event.target.checked }))} />
                启用
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={form.active} onChange={(event) => setForm((current) => ({ ...current, active: event.target.checked }))} />
                设为当前有效
              </label>
            </span>
          </label>

          <label className="space-y-2 lg:col-span-2">
            <span className="text-sm text-admin-muted">平台最终收款地址</span>
            <Input value={form.receiveAddress} placeholder="填写平台最终收款地址，例如 TRON USDT 收款地址" onChange={(event) => setForm((current) => ({ ...current, receiveAddress: event.target.value }))} />
          </label>

          <label className="space-y-2 lg:col-span-2">
            <span className="text-sm text-admin-muted">备注</span>
            <textarea
              className="focus-ring min-h-24 w-full rounded-md border border-admin-line bg-black/20 px-3 py-2 text-sm text-admin-text placeholder:text-admin-muted"
              value={form.remark}
              placeholder="填写内部备注，例如 主收单线路、备用线路、限额或维护说明"
              onChange={(event) => setForm((current) => ({ ...current, remark: event.target.value }))}
            />
          </label>
        </div>
      </Card>
    </div>
  );
}
