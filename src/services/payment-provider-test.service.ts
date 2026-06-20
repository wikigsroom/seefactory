import { env, isProduction } from "../config/env.js";

type PaymentProviderConfig = {
  appId?: string;
  mchId?: string;
  merchantId?: string;
  privateKey?: string;
  certificateSerialNo?: string;
  notifyUrl?: string;
  callbackSecret?: string;
  gatewayUrl?: string;
  createOrderUrl?: string;
  requestTemplate?: Record<string, unknown>;
  responsePayParamsPath?: string;
  responseTradeNoPath?: string;
  responseOrderIdPath?: string;
  responseTokenPath?: string;
  headers?: Record<string, string>;
  botToken?: string;
  starCnyRate?: number;
  apiKey?: string;
  apiBaseUrl?: string;
  bridgeApiBaseUrl?: string;
  ipnSecret?: string;
  ipnCallbackUrl?: string;
  healthEndpoint?: string;
  healthMethod?: string;
  healthHeaders?: Record<string, string>;
  timeoutMs?: number;
};

type PaymentProviderCheck = {
  key: string;
  label: string;
  ok: boolean;
  required: boolean;
  source?: "admin_config" | "env" | "default" | "derived";
  message?: string;
};

export type PaymentProviderTestOptions = {
  dryRun?: boolean;
};

export type PaymentProviderTestResult = {
  ok: boolean;
  mode: "dry_run" | "health_endpoint" | "telegram_get_me";
  provider: string;
  providerKey?: string;
  providerName?: string;
  enabled?: boolean;
  clientRuntimeScope?: string[];
  checks: PaymentProviderCheck[];
  requestPreview?: Record<string, unknown>;
  healthEndpoint?: string;
  statusCode?: number;
  error?: string;
};

function asConfig(provider: any): PaymentProviderConfig {
  return (provider?.configEncrypted || {}) as PaymentProviderConfig;
}

function isPlaceholder(value?: string) {
  if (!value) return true;
  return [
    "change_me",
    "example.com",
    "PKCS8_PRIVATE_KEY",
    "APP_PRIVATE_KEY",
    "wx_app_id",
    "wechat_mch_id",
    "alipay_app_id"
  ].some((marker) => value.includes(marker));
}

function readString(
  config: PaymentProviderConfig,
  keys: Array<keyof PaymentProviderConfig>,
  fallback?: string,
  fallbackSource: PaymentProviderCheck["source"] = "env"
) {
  for (const key of keys) {
    const value = config[key];
    if (typeof value === "string" && value.trim()) {
      return { value: value.trim(), source: "admin_config" as const };
    }
  }
  if (fallback?.trim()) {
    return { value: fallback.trim(), source: fallbackSource };
  }
  return { value: "", source: undefined };
}

function makeCheck(
  checks: PaymentProviderCheck[],
  key: string,
  label: string,
  resolved: { value?: string; source?: PaymentProviderCheck["source"] },
  required = true
) {
  const ok = !isPlaceholder(resolved.value);
  checks.push({
    key,
    label,
    ok,
    required,
    source: resolved.source,
    message: ok ? undefined : `${label} 缺失或仍为占位值`
  });
  return ok;
}

function makeObjectCheck(
  checks: PaymentProviderCheck[],
  key: string,
  label: string,
  value: unknown,
  required = true
) {
  const ok = Boolean(value && typeof value === "object" && Object.keys(value as Record<string, unknown>).length);
  checks.push({
    key,
    label,
    ok,
    required,
    source: ok ? "admin_config" : undefined,
    message: ok ? undefined : `${label} 缺失或为空`
  });
  return ok;
}

function addEnabledCheck(checks: PaymentProviderCheck[], enabled?: boolean) {
  checks.push({
    key: "enabled",
    label: "渠道启用状态",
    ok: Boolean(enabled),
    required: false,
    source: "derived",
    message: enabled ? undefined : "渠道当前未启用，用户端不会选择该支付渠道"
  });
}

function buildPreview(provider: string, config: PaymentProviderConfig) {
  const base = {
    provider,
    orderNo: "SF_ADMIN_TEST",
    amountCents: 100,
    subject: "seeFactory payment provider test"
  };
  if (provider === "wechat-pay") {
    return {
      ...base,
      invokeType: "wechat-request-payment",
      endpoint: "https://api.mch.weixin.qq.com/v3/pay/transactions/jsapi",
      notifyUrlConfigured: Boolean(config.notifyUrl)
    };
  }
  if (provider === "alipay") {
    return {
      ...base,
      invokeType: "alipay-trade-pay",
      endpoint: config.gatewayUrl || env.ALIPAY_GATEWAY_URL,
      notifyUrlConfigured: Boolean(config.notifyUrl)
    };
  }
  if (provider === "douyin-pay" || provider === "qq-pay") {
    return {
      ...base,
      invokeType: provider === "qq-pay" ? "qq-request-payment" : "douyin-pay",
      endpoint: config.createOrderUrl,
      requestTemplate: config.requestTemplate || null
    };
  }
  if (provider === "telegram-stars") {
    return {
      ...base,
      invokeType: "telegram-stars-invoice",
      currency: "XTR",
      starCnyRate: config.starCnyRate || env.TELEGRAM_STARS_CNY_RATE
    };
  }
  if (provider === "crypto_bridge") {
    return {
      ...base,
      invokeType: "crypto-bridge",
      bridgeProvider: "crypto_bridge",
      apiBaseUrl: env.BRIDGE_API_BASE_URL,
      walletCurrency: env.WALLET_CURRENCY
    };
  }
  return base;
}

function checksForProvider(provider: string, config: PaymentProviderConfig) {
  const checks: PaymentProviderCheck[] = [];

  if (provider === "wechat-pay") {
    makeCheck(checks, "appId", "微信 AppID", readString(config, ["appId"], env.WECHAT_MINIAPP_APP_ID));
    makeCheck(checks, "mchId", "微信商户号", readString(config, ["mchId", "merchantId"]));
    makeCheck(checks, "privateKey", "微信支付私钥", readString(config, ["privateKey"]));
    makeCheck(checks, "certificateSerialNo", "微信支付证书序列号", readString(config, ["certificateSerialNo"]));
    makeCheck(checks, "notifyUrl", "微信支付回调地址", readString(config, ["notifyUrl"]));
    makeCheck(checks, "callbackSecret", "平台回调转发密钥", readString(config, ["callbackSecret"]));
  } else if (provider === "alipay") {
    makeCheck(checks, "appId", "支付宝 AppID", readString(config, ["appId"], env.ALIPAY_APP_ID));
    makeCheck(checks, "privateKey", "支付宝应用私钥", readString(config, ["privateKey"], env.ALIPAY_APP_PRIVATE_KEY));
    makeCheck(checks, "gatewayUrl", "支付宝网关地址", readString(config, ["gatewayUrl"], env.ALIPAY_GATEWAY_URL, "default"));
    makeCheck(checks, "notifyUrl", "支付宝回调地址", readString(config, ["notifyUrl"]));
    makeCheck(checks, "callbackSecret", "平台回调转发密钥", readString(config, ["callbackSecret"]));
  } else if (provider === "douyin-pay" || provider === "qq-pay") {
    makeCheck(checks, "createOrderUrl", "预下单接口地址", readString(config, ["createOrderUrl"]));
    makeObjectCheck(checks, "requestTemplate", "预下单请求模板", config.requestTemplate);
    makeCheck(checks, "callbackSecret", "平台回调转发密钥", readString(config, ["callbackSecret"]));
    makeCheck(checks, "responsePayParamsPath", "支付参数响应路径", readString(config, ["responsePayParamsPath"]), false);
    makeCheck(checks, "responseTradePath", "三方订单号响应路径", readString(config, ["responseTradeNoPath", "responseOrderIdPath", "responseTokenPath"]), false);
  } else if (provider === "telegram-stars") {
    makeCheck(checks, "botToken", "Telegram Bot Token", readString(config, ["botToken"], env.TELEGRAM_BOT_TOKEN));
    checks.push({
      key: "starCnyRate",
      label: "Stars/CNY 折算",
      ok: Number(config.starCnyRate || env.TELEGRAM_STARS_CNY_RATE) > 0,
      required: true,
      source: config.starCnyRate ? "admin_config" : "env"
    });
  } else if (provider === "crypto_bridge") {
    makeCheck(checks, "bridgeApiKeys", "Bridge API Keys", readString({}, [], env.BRIDGE_API_KEYS));
    makeCheck(checks, "bridgeApiBaseUrl", "Bridge API Base URL", readString({}, [], env.BRIDGE_API_BASE_URL, "default"));
    checks.push({
      key: "pollInterval",
      label: "Bridge 轮询间隔",
      ok: env.BRIDGE_POLL_INTERVAL_MS > 0,
      required: false,
      source: "env",
      message: env.BRIDGE_POLL_INTERVAL_MS > 0 ? undefined : "Bridge 轮询间隔必须大于 0"
    });
  } else if (provider === "mock") {
    checks.push({
      key: "mockPolicy",
      label: "Mock 渠道策略",
      ok: !isProduction,
      required: true,
      source: "derived",
      message: isProduction ? "生产环境禁止启用 mock 支付渠道" : undefined
    });
  } else if (provider === "disabled") {
    checks.push({
      key: "disabledPolicy",
      label: "关闭渠道策略",
      ok: true,
      required: false,
      source: "derived"
    });
  } else {
    checks.push({
      key: "provider",
      label: "支付渠道类型",
      ok: false,
      required: true,
      source: "derived",
      message: `暂不支持测试 ${provider} 渠道`
    });
  }

  return checks;
}

function buildBaseResult(providerDoc: any, checks: PaymentProviderCheck[]): PaymentProviderTestResult {
  const provider = String(providerDoc.provider || providerDoc.key || "");
  return {
    ok: checks.every((check) => !check.required || check.ok),
    mode: "dry_run",
    provider,
    providerKey: providerDoc.key,
    providerName: providerDoc.name,
    enabled: providerDoc.enabled,
    clientRuntimeScope: providerDoc.clientRuntimeScope || [],
    checks,
    requestPreview: buildPreview(provider, asConfig(providerDoc))
  };
}

async function callTelegramGetMe(token: string, result: PaymentProviderTestResult) {
  const response = await fetch(`https://api.telegram.org/bot${token}/getMe`);
  const json = await response.json().catch(() => ({})) as { ok?: boolean; description?: string };
  return {
    ...result,
    ok: Boolean(response.ok && json.ok),
    mode: "telegram_get_me" as const,
    statusCode: response.status,
    error: response.ok && json.ok ? undefined : json.description || "Telegram Bot getMe 校验失败"
  };
}

async function callHealthEndpoint(config: PaymentProviderConfig, result: PaymentProviderTestResult) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.min(config.timeoutMs || 30000, 30000));
  try {
    const response = await fetch(config.healthEndpoint!, {
      method: config.healthMethod || "GET",
      headers: config.healthHeaders || {},
      signal: controller.signal
    });
    return {
      ...result,
      ok: response.ok,
      mode: "health_endpoint" as const,
      healthEndpoint: config.healthEndpoint,
      statusCode: response.status,
      error: response.ok ? undefined : `支付渠道健康检查失败：${response.status}`
    };
  } catch (error) {
    return {
      ...result,
      mode: "health_endpoint" as const,
      healthEndpoint: config.healthEndpoint,
      error: error instanceof Error ? error.message : "支付渠道健康检查异常"
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function testPaymentProviderConfig(providerDoc: any, options: PaymentProviderTestOptions = {}) {
  const config = asConfig(providerDoc);
  const provider = String(providerDoc.provider || providerDoc.key || "");
  const checks = checksForProvider(provider, config);
  addEnabledCheck(checks, providerDoc.enabled);
  const result = buildBaseResult(providerDoc, checks);

  if (options.dryRun !== false || !result.ok) {
    return result;
  }

  if (config.healthEndpoint) {
    return callHealthEndpoint(config, result);
  }

  if (provider === "telegram-stars") {
    const token = readString(config, ["botToken"], env.TELEGRAM_BOT_TOKEN).value;
    if (token) return callTelegramGetMe(token, result);
  }

  return result;
}
