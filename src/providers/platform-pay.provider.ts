import { createSign } from "node:crypto";
import { nanoid } from "nanoid";
import { env, isProduction } from "../config/env.js";
import { ApiError } from "../utils/apiError.js";

type PlatformPayProvider = "wechat-pay" | "alipay" | "douyin-pay" | "qq-pay";

type PlatformPayConfig = {
  appId?: string;
  mchId?: string;
  merchantId?: string;
  privateKey?: string;
  certificateSerialNo?: string;
  notifyUrl?: string;
  gatewayUrl?: string;
  opAppId?: string;
  productCode?: string;
  createOrderUrl?: string;
  method?: string;
  headers?: Record<string, string>;
  requestTemplate?: Record<string, unknown>;
  responsePayParamsPath?: string;
  responseTradeNoPath?: string;
  responseOrderIdPath?: string;
  responseTokenPath?: string;
  timeoutMs?: number;
};

type PlatformPayInput = {
  provider: PlatformPayProvider;
  orderNo: string;
  amountCents: number;
  subject: string;
  openId?: string;
  config?: PlatformPayConfig;
};

type PlatformPayResult = {
  provider: PlatformPayProvider;
  configured: boolean;
  invokeType: "wechat-request-payment" | "alipay-trade-pay" | "douyin-pay" | "qq-request-payment" | "template-payment" | "dev-preview";
  providerTradeNo?: string;
  payParams: Record<string, unknown>;
  raw?: Record<string, unknown>;
  expiresAt?: Date;
};

function normalizedPrivateKey(privateKey?: string) {
  if (!privateKey) return "";
  return privateKey.includes("BEGIN")
    ? privateKey.replace(/\\n/g, "\n")
    : `-----BEGIN PRIVATE KEY-----\n${privateKey.match(/.{1,64}/g)?.join("\n") || privateKey}\n-----END PRIVATE KEY-----`;
}

function signRsaSha256(message: string, privateKey?: string) {
  const key = normalizedPrivateKey(privateKey);
  if (!key) {
    throw new ApiError(503, "PAYMENT_PRIVATE_KEY_MISSING", "支付渠道缺少私钥配置");
  }
  return createSign("RSA-SHA256").update(message).sign(key, "base64");
}

function formatAlipayTimestamp(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function applyAlipayBuyerIdentity(bizContent: Record<string, unknown>, buyerIdentifier?: string) {
  const normalized = String(buyerIdentifier || "").trim();
  if (!normalized) return;
  if (/^\d{16,20}$/.test(normalized)) {
    bizContent.buyer_id = normalized;
    return;
  }
  bizContent.buyer_open_id = normalized;
}

function sortedQuery(params: Record<string, string>) {
  return Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
}

function trimSlash(value: string) {
  return value.replace(/\/+$/, "");
}

function requireConfig(provider: PlatformPayProvider, config?: PlatformPayConfig) {
  if (!config && isProduction) {
    throw new ApiError(503, "PAYMENT_PROVIDER_CONFIG_MISSING", `${provider} 支付渠道缺少生产配置`);
  }
  return config || {};
}

function isPlaceholder(value?: string) {
  if (!value) return true;
  return ["change_me", "example.com", "PKCS8_PRIVATE_KEY", "APP_PRIVATE_KEY", "wx_app_id", "wechat_mch_id", "alipay_app_id"]
    .some((marker) => value.includes(marker));
}

function previewOrConfigError(input: PlatformPayInput, message: string) {
  if (!isProduction) return devPreview(input);
  throw new ApiError(503, "PAYMENT_PROVIDER_CONFIG_INCOMPLETE", message);
}

function devPreview(input: PlatformPayInput): PlatformPayResult {
  if (isProduction) {
    throw new ApiError(503, "PAYMENT_PROVIDER_CONFIG_MISSING", `${input.provider} 支付渠道缺少生产配置`);
  }
  return {
    provider: input.provider,
    configured: false,
    invokeType: "dev-preview",
    providerTradeNo: `DEV-${input.orderNo}`,
    payParams: {
      orderNo: input.orderNo,
      amountCents: input.amountCents,
      message: "开发环境支付预览，生产环境必须配置真实支付渠道"
    },
    expiresAt: new Date(Date.now() + 30 * 60 * 1000)
  };
}

function replaceTemplate(value: unknown, context: Record<string, unknown>): unknown {
  if (Array.isArray(value)) return value.map((item) => replaceTemplate(item, context));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, replaceTemplate(item, context)])
    );
  }
  if (typeof value !== "string") return value;
  const whole = value.match(/^\{\{([^}]+)\}\}$/);
  if (whole) return context[whole[1].trim()];
  return value.replace(/\{\{([^}]+)\}\}/g, (_match, key) => {
    const resolved = context[String(key).trim()];
    return resolved === undefined || resolved === null ? "" : String(resolved);
  });
}

function valueAtPath(source: unknown, path?: string): unknown {
  if (!path) return undefined;
  return path.split(".").reduce((current: any, segment) => {
    if (current === undefined || current === null) return undefined;
    if (/^\d+$/.test(segment)) return current[Number(segment)];
    return current[segment];
  }, source as any);
}

async function fetchJson(url: string, init: RequestInit, errorMessage: string) {
  const response = await fetch(url, init);
  const text = await response.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(502, "PAYMENT_PROVIDER_BAD_RESPONSE", `${errorMessage}：响应不是合法 JSON`);
  }
  if (!response.ok) {
    throw new ApiError(502, "PAYMENT_PROVIDER_REQUEST_FAILED", json?.message || json?.sub_msg || errorMessage);
  }
  return json;
}

async function createWechatPay(input: PlatformPayInput): Promise<PlatformPayResult> {
  const config = requireConfig(input.provider, input.config);
  const appId = config.appId || env.WECHAT_MINIAPP_APP_ID;
  const mchId = config.mchId || config.merchantId;
  const privateKey = config.privateKey;
  const serialNo = config.certificateSerialNo;
  const notifyUrl = config.notifyUrl;
  if (
    isPlaceholder(appId) ||
    isPlaceholder(mchId) ||
    isPlaceholder(privateKey) ||
    isPlaceholder(serialNo) ||
    isPlaceholder(notifyUrl) ||
    !input.openId
  ) {
    return previewOrConfigError(input, "微信支付渠道缺少完整 appId、mchId、privateKey、certificateSerialNo、notifyUrl 或 openId");
  }

  const path = "/v3/pay/transactions/jsapi";
  const url = `https://api.mch.weixin.qq.com${path}`;
  const body = JSON.stringify({
    appid: appId,
    mchid: mchId,
    description: input.subject,
    out_trade_no: input.orderNo,
    notify_url: notifyUrl,
    amount: { total: input.amountCents, currency: "CNY" },
    payer: { openid: input.openId }
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = nanoid(32);
  const requestSignature = signRsaSha256(`POST\n${path}\n${timestamp}\n${nonce}\n${body}\n`, privateKey);
  const json = await fetchJson(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      authorization: `WECHATPAY2-SHA256-RSA2048 mchid="${mchId}",nonce_str="${nonce}",signature="${requestSignature}",timestamp="${timestamp}",serial_no="${serialNo}"`
    },
    body
  }, "微信支付预下单失败");
  if (!json.prepay_id) {
    throw new ApiError(502, "WECHAT_PREPAY_ID_MISSING", "微信支付预下单未返回 prepay_id");
  }
  const payNonce = nanoid(32);
  const payTimestamp = String(Math.floor(Date.now() / 1000));
  const payPackage = `prepay_id=${json.prepay_id}`;
  const paySign = signRsaSha256(`${appId}\n${payTimestamp}\n${payNonce}\n${payPackage}\n`, privateKey);
  return {
    provider: input.provider,
    configured: true,
    invokeType: "wechat-request-payment",
    providerTradeNo: json.prepay_id,
    payParams: {
      timeStamp: payTimestamp,
      nonceStr: payNonce,
      package: payPackage,
      signType: "RSA",
      paySign
    },
    raw: { prepayId: json.prepay_id },
    expiresAt: new Date(Date.now() + 30 * 60 * 1000)
  };
}

async function createAlipay(input: PlatformPayInput): Promise<PlatformPayResult> {
  const config = requireConfig(input.provider, input.config);
  const appId = config.appId || env.ALIPAY_APP_ID;
  const privateKey = config.privateKey || env.ALIPAY_APP_PRIVATE_KEY;
  if (isPlaceholder(appId) || isPlaceholder(privateKey)) {
    return previewOrConfigError(input, "支付宝支付渠道缺少完整 appId 或 privateKey");
  }
  const resolvedAppId = appId as string;
  const resolvedPrivateKey = privateKey as string;
  const bizContent: Record<string, unknown> = {
    out_trade_no: input.orderNo,
    total_amount: (input.amountCents / 100).toFixed(2),
    subject: input.subject,
    product_code: config.productCode || "JSAPI_PAY",
    op_app_id: config.opAppId || resolvedAppId
  };
  applyAlipayBuyerIdentity(bizContent, input.openId);
  const params: Record<string, string> = {
    app_id: resolvedAppId,
    method: "alipay.trade.create",
    format: "JSON",
    charset: "utf-8",
    sign_type: "RSA2",
    timestamp: formatAlipayTimestamp(),
    version: "1.0",
    biz_content: JSON.stringify(bizContent)
  };
  if (config.notifyUrl) {
    params.notify_url = config.notifyUrl;
  }
  params.sign = signRsaSha256(sortedQuery(params), resolvedPrivateKey);
  const form = new URLSearchParams(params);
  const json = await fetchJson(config.gatewayUrl || env.ALIPAY_GATEWAY_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded;charset=utf-8" },
    body: form.toString()
  }, "支付宝预下单失败");
  const response = json.alipay_trade_create_response || {};
  if (response.code !== "10000" || !response.trade_no) {
    throw new ApiError(502, "ALIPAY_TRADE_CREATE_FAILED", response.sub_msg || response.msg || "支付宝预下单失败");
  }
  return {
    provider: input.provider,
    configured: true,
    invokeType: "alipay-trade-pay",
    providerTradeNo: response.trade_no,
    payParams: {
      tradeNO: response.trade_no
    },
    raw: { tradeNo: response.trade_no },
    expiresAt: new Date(Date.now() + 30 * 60 * 1000)
  };
}

async function createTemplatePayment(input: PlatformPayInput): Promise<PlatformPayResult> {
  const config = requireConfig(input.provider, input.config);
  if (isPlaceholder(config.createOrderUrl)) {
    return previewOrConfigError(input, `${input.provider} 支付渠道缺少完整 createOrderUrl`);
  }
  const createOrderUrl = config.createOrderUrl as string;
  const context = {
    provider: input.provider,
    orderNo: input.orderNo,
    amountCents: input.amountCents,
    amountYuan: (input.amountCents / 100).toFixed(2),
    subject: input.subject,
    openId: input.openId,
    appId: config.appId,
    mchId: config.mchId || config.merchantId,
    notifyUrl: config.notifyUrl,
    timestamp: Math.floor(Date.now() / 1000)
  };
  const body = replaceTemplate(config.requestTemplate || {
    out_order_no: "{{orderNo}}",
    total_amount: "{{amountCents}}",
    subject: "{{subject}}",
    open_id: "{{openId}}",
    notify_url: "{{notifyUrl}}"
  }, context);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs || 30000);
  try {
    const json = await fetchJson(createOrderUrl, {
      method: config.method || "POST",
      headers: {
        "content-type": "application/json",
        ...(config.headers || {})
      },
      body: JSON.stringify(body),
      signal: controller.signal
    }, `${input.provider} 预下单失败`);
    const payParams = (valueAtPath(json, config.responsePayParamsPath) || json.payParams || json) as Record<string, unknown>;
    const tradeNo = String(
      valueAtPath(json, config.responseTradeNoPath) ||
      valueAtPath(json, config.responseOrderIdPath) ||
      valueAtPath(json, config.responseTokenPath) ||
      json.trade_no ||
      json.order_id ||
      json.orderNo ||
      ""
    );
    return {
      provider: input.provider,
      configured: true,
      invokeType: input.provider === "qq-pay" ? "qq-request-payment" : input.provider === "douyin-pay" ? "douyin-pay" : "template-payment",
      providerTradeNo: tradeNo || input.orderNo,
      payParams,
      raw: {
        providerOrderId: tradeNo || undefined
      },
      expiresAt: new Date(Date.now() + 30 * 60 * 1000)
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function createPlatformPayment(input: PlatformPayInput): Promise<PlatformPayResult> {
  if (input.provider === "wechat-pay") return createWechatPay(input);
  if (input.provider === "alipay") return createAlipay(input);
  if (input.provider === "douyin-pay" || input.provider === "qq-pay") return createTemplatePayment(input);
  throw new ApiError(400, "PAYMENT_PROVIDER_UNSUPPORTED", "暂不支持该平台支付渠道");
}
