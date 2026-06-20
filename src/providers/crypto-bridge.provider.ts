import { createHmac } from "node:crypto";
import { env } from "../config/env.js";
import { ApiError } from "../utils/apiError.js";

export type CryptoChainCode =
  | "ethereum"
  | "bsc"
  | "polygon"
  | "arbitrum"
  | "base"
  | "solana"
  | "tron"
  | "ton";

export type CryptoTokenCode = "USDT" | "USDC";

export const CRYPTO_RECHARGE_OPTIONS = [
  {
    chain: "ethereum",
    label: "Ethereum",
    network: "ERC20",
    tokens: [
      { token: "USDT", bridgeCurrency: "USDT" },
      { token: "USDC", bridgeCurrency: "USDCETH" }
    ]
  },
  {
    chain: "bsc",
    label: "BNB Smart Chain",
    network: "BEP20",
    tokens: [
      { token: "USDT", bridgeCurrency: "USDTBSC" },
      { token: "USDC", bridgeCurrency: "USDCBSC" }
    ]
  },
  {
    chain: "polygon",
    label: "Polygon",
    network: "Polygon",
    tokens: [
      { token: "USDT", bridgeCurrency: "USDTMATIC" },
      { token: "USDC", bridgeCurrency: "USDCMATIC" }
    ]
  },
  {
    chain: "arbitrum",
    label: "Arbitrum",
    network: "Arbitrum One",
    tokens: [
      { token: "USDT", bridgeCurrency: "USDTARBITRUM" },
      { token: "USDC", bridgeCurrency: "USDCARBITRUM" }
    ]
  },
  {
    chain: "base",
    label: "Base",
    network: "Base",
    tokens: [
      { token: "USDT", bridgeCurrency: "USDTBASE" },
      { token: "USDC", bridgeCurrency: "USDCBASE" }
    ]
  },
  {
    chain: "solana",
    label: "Solana",
    network: "Solana",
    tokens: [
      { token: "USDT", bridgeCurrency: "USDTSOL" },
      { token: "USDC", bridgeCurrency: "USDCSOL" }
    ]
  },
  {
    chain: "tron",
    label: "TRON",
    network: "TRC20",
    tokens: [{ token: "USDT", bridgeCurrency: "USDTTRC" }]
  },
  {
    chain: "ton",
    label: "TON",
    network: "TON",
    tokens: [{ token: "USDT", bridgeCurrency: "USDTTON" }]
  }
] as const;

export type BridgeOrderResponse = {
  id?: string;
  orderId?: string;
  token?: string;
  fromAddress?: string;
  depositAddress?: string;
  fromCcy?: string;
  toCcy?: string;
  amount?: string | number;
  fromAmount?: string | number;
  receiveAmount?: string | number;
  toAmount?: string | number;
  status?: string;
  expiresAt?: string;
  data?: Record<string, unknown>;
};

export class PaymentError extends Error {
  constructor(
    public code: string,
    message: string,
    public details?: unknown
  ) {
    super(message);
  }
}

export function parseBridgeApiKeys(value?: string) {
  if (!value?.trim()) {
    throw new PaymentError("bridge_api_keys_missing", "Bridge API keys are missing");
  }

  const keys = value.split(",").map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const [apiKey, apiSecret] = entry.split(":");
    if (!apiKey?.trim() || !apiSecret?.trim()) {
      throw new PaymentError("bridge_api_keys_invalid", "Bridge API key format must be apiKey:apiSecret");
    }
    return { apiKey: apiKey.trim(), apiSecret: apiSecret.trim() };
  });

  if (!keys.length) {
    throw new PaymentError("bridge_api_keys_missing", "Bridge API keys are missing");
  }
  return keys;
}

export function pickBridgeKey(value: string) {
  return parseBridgeApiKeys(value)[0];
}

let bridgeKeyCursor = 0;

function pickBridgeKeysForAttempt(value: string) {
  const keys = parseBridgeApiKeys(value);
  const maxAttempts = Math.min(keys.length, 5);
  const start = bridgeKeyCursor % keys.length;
  bridgeKeyCursor = (bridgeKeyCursor + 1) % keys.length;
  return Array.from({ length: maxAttempts }, (_item, index) => keys[(start + index) % keys.length]);
}

export function signPayload(payload: string, apiSecret: string) {
  return createHmac("sha256", apiSecret).update(payload).digest("hex");
}

function toApiError(error: unknown, fallbackCode: string, fallbackMessage: string) {
  if (error instanceof PaymentError) {
    const exposedCode = ["bridge_api_keys_missing", "bridge_api_keys_invalid"].includes(error.code)
      ? error.code
      : fallbackCode;
    const statusCode = exposedCode === "bridge_api_keys_missing"
      ? 500
      : exposedCode === "bridge_api_keys_invalid"
        ? 422
        : 502;
    return new ApiError(statusCode, exposedCode, paymentMessage(exposedCode), {
      retryable: true,
      action: "retry"
    });
  }
  if (error instanceof ApiError) return error;
  return new ApiError(502, fallbackCode, fallbackMessage, { retryable: true, action: "retry" });
}

function paymentMessage(code: string) {
  const messages: Record<string, string> = {
    bridge_api_keys_missing: "Bridge API Key 尚未配置，无法创建真实充值订单",
    bridge_api_keys_invalid: "Bridge API Key 格式错误，应为 apiKey:apiSecret",
    bridge_order_create_failed: "创建充值订单失败，请稍后重试",
    bridge_status_fetch_failed: "查询充值订单状态失败，请稍后重试"
  };
  return messages[code] || "支付服务异常，请稍后重试";
}

async function postBridge<T>(path: string, payload: unknown): Promise<T> {
  try {
    const apiKeys = env.BRIDGE_API_KEYS || "";
    const body = JSON.stringify(payload);
    const keys = pickBridgeKeysForAttempt(apiKeys);
    let lastError: unknown;

    for (const [index, { apiKey, apiSecret }] of keys.entries()) {
      try {
        const response = await fetch(`${env.BRIDGE_API_BASE_URL.replace(/\/$/, "")}${path}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-API-KEY": apiKey,
            "X-API-SIGN": signPayload(body, apiSecret)
          },
          body
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new PaymentError("bridge_http_failed", `Bridge request failed: ${response.status}`, {
            status: response.status,
            attempt: index + 1,
            data
          });
        }
        return data as T;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new PaymentError("bridge_http_failed", "Bridge request failed");
  } catch (error) {
    throw toApiError(error, path.endsWith("/order") ? "bridge_status_fetch_failed" : "bridge_order_create_failed", paymentMessage(path.endsWith("/order") ? "bridge_status_fetch_failed" : "bridge_order_create_failed"));
  }
}

export function findCryptoToken(chain: string, token: string) {
  const chainOption = CRYPTO_RECHARGE_OPTIONS.find((item) => item.chain === chain);
  const tokenOption = chainOption?.tokens.find((item) => item.token === token);
  if (!chainOption || !tokenOption) {
    throw new ApiError(422, "unsupported_crypto_route", "不支持的支付链或支付代币组合", {
      fieldErrors: {
        chain: "请选择支持的支付链",
        token: "请选择该链支持的支付代币"
      },
      action: "fix_form"
    });
  }
  return {
    chain: chainOption.chain,
    label: chainOption.label,
    network: chainOption.network,
    token: tokenOption.token,
    bridgeCurrency: tokenOption.bridgeCurrency
  };
}

function responseRoot<T extends Record<string, unknown>>(response: T): T | Record<string, unknown> {
  return (response.data && typeof response.data === "object" ? response.data : response) as T | Record<string, unknown>;
}

export function normalizeBridgeOrderResponse(response: BridgeOrderResponse) {
  const root = responseRoot(response) as Record<string, unknown>;
  const orderId = String(root.id || root.orderId || "");
  const token = String(root.token || "");
  const depositAddress = String(root.fromAddress || root.depositAddress || "");
  if (!orderId || !token || !depositAddress) {
    throw new ApiError(502, "bridge_order_create_failed", "Bridge 创建订单响应缺少订单号、token 或打币地址", { retryable: true, action: "retry" });
  }
  return {
    orderId,
    token,
    depositAddress,
    fromCcy: String(root.fromCcy || ""),
    toCcy: String(root.toCcy || ""),
    payAmount: String(root.amount || root.fromAmount || ""),
    receiveAmount: root.receiveAmount === undefined && root.toAmount === undefined ? undefined : String(root.receiveAmount || root.toAmount),
    status: String(root.status || "pending"),
    expiresAt: root.expiresAt ? new Date(String(root.expiresAt)) : new Date(Date.now() + env.BRIDGE_ORDER_TTL_MS),
    raw: response
  };
}

export async function createBridgeOrder(input: {
  fromCurrency: string;
  toCurrency: string;
  amount: string;
  receiveAddress: string;
}) {
  const response = await postBridge<BridgeOrderResponse>("/api/v2/create", {
    fromCcy: input.fromCurrency,
    toCcy: input.toCurrency,
    amount: input.amount,
    direction: "from",
    type: "fixed",
    toAddress: input.receiveAddress,
    refCode: env.BRIDGE_REF_CODE || "",
    affTax: env.BRIDGE_AFF_TAX
  });
  return normalizeBridgeOrderResponse(response);
}

export async function fetchBridgeOrderStatus(input: {
  orderId: string;
  token: string;
}) {
  return postBridge<BridgeOrderResponse>("/api/v2/order", {
    id: input.orderId,
    token: input.token
  });
}

export function mapBridgeStatus(status?: string): "pending" | "processing" | "paid" | "expired" | "failed" {
  const normalized = String(status || "").toUpperCase();
  if (normalized === "DONE") return "paid";
  if (normalized === "EXPIRED") return "expired";
  if (normalized === "TIMEOUT") return "expired";
  if (["FAILED", "CANCELLED", "CANCELED", "REFUNDED"].includes(normalized)) return "failed";
  if (normalized) return "processing";
  return "pending";
}
