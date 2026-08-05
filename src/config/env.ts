import dotenv from "dotenv";
import { z } from "zod";
import { GENERATION_PROCESSING_STALE_TIMEOUT_MS } from "./generationTimeouts.js";

dotenv.config();

function envBoolean(defaultValue: boolean) {
  return z.preprocess((value) => {
    if (value === undefined || value === "") return undefined;
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      if (["true", "1", "yes", "y", "on"].includes(normalized)) return true;
      if (["false", "0", "no", "n", "off"].includes(normalized)) return false;
    }
    return value;
  }, z.boolean().default(defaultValue));
}

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(10087),
  API_PREFIX: z.string().default("/api/v1"),
  PUBLIC_API_BASE_URL: z.string().optional(),
  PUBLIC_H5_APP_URL: z.string().default("https://app.seefactory.xyz"),
  MONGODB_URI: z.string().default("mongodb://127.0.0.1:27017/seefactory"),
  JWT_ACCESS_SECRET: z.string().default("dev-access-secret-change-me"),
  JWT_REFRESH_SECRET: z.string().default("dev-refresh-secret-change-me"),
  JWT_ACCESS_EXPIRES_IN: z.string().default("2h"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("30d"),
  ALLOW_DEV_LOGIN: envBoolean(false),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(60000),
  RATE_LIMIT_MAX: z.coerce.number().default(120),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().default(30),
  RATE_LIMIT_ADMIN_AUTH_MAX: z.coerce.number().default(20),
  RATE_LIMIT_UPLOAD_MAX: z.coerce.number().default(60),
  RATE_LIMIT_GENERATION_MAX: z.coerce.number().default(20),
  SUPER_ADMIN_ACCOUNT: z.string().default("admin@seefactory.ai"),
  SUPER_ADMIN_PASSWORD: z.string().optional(),
  SUPER_ADMIN_NICKNAME: z.string().default("超级管理员"),
  SUPER_ADMIN_BOOTSTRAP_TOKEN: z.string().optional(),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_BOT_USERNAME: z.string().default("seefactory_bot"),
  TELEGRAM_AUTH_MAX_AGE_SECONDS: z.coerce.number().default(86400),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional(),
  WECHAT_MINIAPP_APP_ID: z.string().optional(),
  WECHAT_MINIAPP_APP_SECRET: z.string().optional(),
  ALIPAY_APP_ID: z.string().optional(),
  ALIPAY_APP_PRIVATE_KEY: z.string().optional(),
  ALIPAY_PUBLIC_KEY: z.string().optional(),
  ALIPAY_GATEWAY_URL: z.string().default("https://openapi.alipay.com/gateway.do"),
  DOUYIN_MINIAPP_APP_ID: z.string().optional(),
  DOUYIN_MINIAPP_APP_SECRET: z.string().optional(),
  DOUYIN_CODE2SESSION_URL: z.string().default("https://developer.toutiao.com/api/apps/v2/jscode2session"),
  QQ_MINIAPP_APP_ID: z.string().optional(),
  QQ_MINIAPP_APP_SECRET: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().optional(),
  X_CLIENT_ID: z.string().optional(),
  X_CLIENT_SECRET: z.string().optional(),
  X_REDIRECT_URI: z.string().optional(),
  NEWAPI_API_KEY: z.string().optional(),
  NEWAPI_KEYS: z.string().optional(),
  NEWAPI_BASE_URL: z.string().optional(),
  GENERATION_WORKER_ENABLED: envBoolean(true),
  GENERATION_WORKER_INTERVAL_MS: z.coerce.number().default(4000),
  GENERATION_WORKER_BATCH_SIZE: z.coerce.number().default(2),
  GENERATION_PROCESSING_TIMEOUT_MS: z.coerce.number().default(GENERATION_PROCESSING_STALE_TIMEOUT_MS),
  PAYMENT_PROVIDER: z.string().default("crypto_bridge"),
  ALLOW_PRODUCTION_MOCK_RECHARGE: envBoolean(false),
  CRYPTO_PAYMENT_PROVIDER: z.string().default("crypto_bridge"),
  BRIDGE_API_BASE_URL: z.string().default("https://ff.io"),
  BRIDGE_API_KEYS: z.string().optional(),
  BRIDGE_REF_CODE: z.string().default(""),
  BRIDGE_AFF_TAX: z.coerce.number().default(0),
  CRYPTO_PAYMENT_POLLER_ENABLED: envBoolean(true),
  BRIDGE_POLL_INTERVAL_MS: z.coerce.number().default(10000),
  BRIDGE_ORDER_TTL_MS: z.coerce.number().default(1800000),
  WALLET_CURRENCY: z.string().default("USD"),
  WALLET_MIN_RECHARGE_AMOUNT: z.coerce.number().default(10),
  MIN_WITHDRAWAL_AMOUNT: z.coerce.number().default(10),
  CNY_USD_RATE: z.coerce.number().default(7),
  ALIYUN_OSS_REGION: z.string().default("oss-cn-hangzhou"),
  ALIYUN_OSS_BUCKET: z.string().optional(),
  ALIYUN_OSS_ACCESS_KEY_ID: z.string().optional(),
  ALIYUN_OSS_ACCESS_KEY_SECRET: z.string().optional(),
  ALIYUN_OSS_SECURITY_TOKEN: z.string().optional(),
  ALIYUN_OSS_UPLOAD_URL: z.string().optional(),
  ALIYUN_OSS_PUBLIC_BASE_URL: z.string().optional(),
  ALIYUN_OSS_CDN_BASE_URL: z.string().optional(),
  ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS: z.coerce.number().default(900),
  LOCAL_STORAGE_ROOT: z.string().optional()
});

type RuntimeEnv = z.infer<typeof schema>;

function isUnsafeSecret(value: string, unsafeValues: string[]) {
  const normalized = value.trim().toLowerCase();
  return (
    normalized.length < 32 ||
    unsafeValues.includes(normalized) ||
    normalized.includes("change-me") ||
    normalized.includes("change_me") ||
    normalized.includes("replace-with") ||
    normalized.includes("replace_with")
  );
}

function isValidHttpsUrl(value: string) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function hasText(value?: string) {
  return Boolean(value?.trim());
}

function isPlaceholderCredential(value?: string) {
  const normalized = String(value || "").trim().toLowerCase();
  return (
    !normalized ||
    normalized.includes("<") ||
    normalized.includes(">") ||
    normalized.includes("change_me") ||
    normalized.includes("change-me") ||
    normalized.includes("replace_with") ||
    normalized.includes("replace-with") ||
    normalized.includes("placeholder") ||
    normalized.includes("example") ||
    normalized.includes("your_") ||
    normalized.includes("your-")
  );
}

function hasProductionCredential(value?: string) {
  return !isPlaceholderCredential(value);
}

function hasValidBridgeApiKeys(value?: string) {
  if (!value?.trim()) return false;
  const isPlaceholder = (item?: string) => {
    const normalized = String(item || "").trim().toLowerCase();
    return (
      !normalized ||
      normalized.includes("<") ||
      normalized.includes(">") ||
      normalized.includes("api_key") ||
      normalized.includes("api-secret") ||
      normalized.includes("api_secret") ||
      normalized.includes("change_me") ||
      normalized.includes("change-me") ||
      normalized.includes("replace_with") ||
      normalized.includes("replace-with") ||
      normalized.includes("example")
    );
  };
  return value.split(",").every((entry) => {
    const [apiKey, apiSecret, ...rest] = entry.split(":");
    return rest.length === 0 && !isPlaceholder(apiKey) && !isPlaceholder(apiSecret);
  });
}

function validateProductionEnv(runtimeEnv: RuntimeEnv) {
  if (runtimeEnv.NODE_ENV !== "production") return runtimeEnv;

  const errors: string[] = [];
  const assertProduction = (condition: boolean, message: string) => {
    if (!condition) errors.push(message);
  };

  assertProduction(
    !isUnsafeSecret(runtimeEnv.JWT_ACCESS_SECRET, ["dev-access-secret-change-me"]),
    "JWT_ACCESS_SECRET must be a non-placeholder value with at least 32 characters."
  );
  assertProduction(
    !isUnsafeSecret(runtimeEnv.JWT_REFRESH_SECRET, ["dev-refresh-secret-change-me"]),
    "JWT_REFRESH_SECRET must be a non-placeholder value with at least 32 characters."
  );
  assertProduction(!runtimeEnv.ALLOW_DEV_LOGIN, "ALLOW_DEV_LOGIN must be false in production.");
  assertProduction(
    hasProductionCredential(runtimeEnv.TELEGRAM_BOT_TOKEN),
    "TELEGRAM_BOT_TOKEN must be configured in production."
  );
  assertProduction(
    hasProductionCredential(runtimeEnv.TELEGRAM_BOT_USERNAME),
    "TELEGRAM_BOT_USERNAME must be configured in production."
  );
  assertProduction(runtimeEnv.TELEGRAM_AUTH_MAX_AGE_SECONDS > 0, "TELEGRAM_AUTH_MAX_AGE_SECONDS must be greater than 0.");
  assertProduction(
    hasProductionCredential(runtimeEnv.TELEGRAM_WEBHOOK_SECRET) && runtimeEnv.TELEGRAM_WEBHOOK_SECRET!.trim().length >= 16,
    "TELEGRAM_WEBHOOK_SECRET must be configured in production."
  );
  if (hasText(runtimeEnv.PUBLIC_API_BASE_URL)) {
    assertProduction(isValidHttpsUrl(runtimeEnv.PUBLIC_API_BASE_URL!), "PUBLIC_API_BASE_URL must be a valid https URL.");
  }
  assertProduction(
    hasProductionCredential(runtimeEnv.WECHAT_MINIAPP_APP_ID),
    "WECHAT_MINIAPP_APP_ID must be configured in production."
  );
  assertProduction(
    hasProductionCredential(runtimeEnv.WECHAT_MINIAPP_APP_SECRET),
    "WECHAT_MINIAPP_APP_SECRET must be configured in production."
  );
  assertProduction(hasProductionCredential(runtimeEnv.ALIPAY_APP_ID), "ALIPAY_APP_ID must be configured in production.");
  assertProduction(
    hasProductionCredential(runtimeEnv.ALIPAY_APP_PRIVATE_KEY),
    "ALIPAY_APP_PRIVATE_KEY must be configured in production."
  );
  assertProduction(
    hasProductionCredential(runtimeEnv.ALIPAY_PUBLIC_KEY),
    "ALIPAY_PUBLIC_KEY must be configured in production."
  );
  assertProduction(isValidHttpsUrl(runtimeEnv.ALIPAY_GATEWAY_URL), "ALIPAY_GATEWAY_URL must be a valid https URL.");
  assertProduction(
    hasProductionCredential(runtimeEnv.DOUYIN_MINIAPP_APP_ID),
    "DOUYIN_MINIAPP_APP_ID must be configured in production."
  );
  assertProduction(
    hasProductionCredential(runtimeEnv.DOUYIN_MINIAPP_APP_SECRET),
    "DOUYIN_MINIAPP_APP_SECRET must be configured in production."
  );
  assertProduction(
    isValidHttpsUrl(runtimeEnv.DOUYIN_CODE2SESSION_URL),
    "DOUYIN_CODE2SESSION_URL must be a valid https URL."
  );
  assertProduction(
    hasProductionCredential(runtimeEnv.QQ_MINIAPP_APP_ID),
    "QQ_MINIAPP_APP_ID must be configured in production."
  );
  assertProduction(
    hasProductionCredential(runtimeEnv.QQ_MINIAPP_APP_SECRET),
    "QQ_MINIAPP_APP_SECRET must be configured in production."
  );
  assertProduction(
    hasProductionCredential(runtimeEnv.GOOGLE_CLIENT_ID),
    "GOOGLE_CLIENT_ID must be configured in production."
  );
  assertProduction(
    hasProductionCredential(runtimeEnv.GOOGLE_REDIRECT_URI),
    "GOOGLE_REDIRECT_URI must be configured in production."
  );
  assertProduction(
    isValidHttpsUrl(runtimeEnv.GOOGLE_REDIRECT_URI || ""),
    "GOOGLE_REDIRECT_URI must be a valid https URL."
  );
  assertProduction(
    hasProductionCredential(runtimeEnv.X_CLIENT_ID),
    "X_CLIENT_ID must be configured in production."
  );
  assertProduction(
    hasProductionCredential(runtimeEnv.X_CLIENT_SECRET),
    "X_CLIENT_SECRET must be configured in production."
  );
  assertProduction(
    hasProductionCredential(runtimeEnv.X_REDIRECT_URI),
    "X_REDIRECT_URI must be configured in production."
  );
  assertProduction(isValidHttpsUrl(runtimeEnv.X_REDIRECT_URI || ""), "X_REDIRECT_URI must be a valid https URL.");
  assertProduction(
    runtimeEnv.PAYMENT_PROVIDER === "crypto_bridge",
    "PAYMENT_PROVIDER must be crypto_bridge in production."
  );
  assertProduction(
    runtimeEnv.CRYPTO_PAYMENT_PROVIDER === "crypto_bridge",
    "CRYPTO_PAYMENT_PROVIDER must be crypto_bridge in production."
  );
  assertProduction(
    !runtimeEnv.ALLOW_PRODUCTION_MOCK_RECHARGE,
    "ALLOW_PRODUCTION_MOCK_RECHARGE must be false in production."
  );
  assertProduction(isValidHttpsUrl(runtimeEnv.BRIDGE_API_BASE_URL), "BRIDGE_API_BASE_URL must be a valid https URL.");
  assertProduction(
    hasValidBridgeApiKeys(runtimeEnv.BRIDGE_API_KEYS),
    "BRIDGE_API_KEYS must be configured as non-placeholder apiKey:apiSecret."
  );
  assertProduction(runtimeEnv.CRYPTO_PAYMENT_POLLER_ENABLED, "CRYPTO_PAYMENT_POLLER_ENABLED must be true in production.");
  assertProduction(runtimeEnv.BRIDGE_POLL_INTERVAL_MS > 0, "BRIDGE_POLL_INTERVAL_MS must be greater than 0.");
  assertProduction(runtimeEnv.BRIDGE_ORDER_TTL_MS > 0, "BRIDGE_ORDER_TTL_MS must be greater than 0.");
  assertProduction(runtimeEnv.WALLET_MIN_RECHARGE_AMOUNT > 0, "WALLET_MIN_RECHARGE_AMOUNT must be greater than 0.");
  assertProduction(runtimeEnv.MIN_WITHDRAWAL_AMOUNT > 0, "MIN_WITHDRAWAL_AMOUNT must be greater than 0.");
  assertProduction(hasText(runtimeEnv.ALIYUN_OSS_BUCKET), "ALIYUN_OSS_BUCKET must be configured in production.");
  assertProduction(hasText(runtimeEnv.ALIYUN_OSS_ACCESS_KEY_ID), "ALIYUN_OSS_ACCESS_KEY_ID must be configured in production.");
  assertProduction(hasText(runtimeEnv.ALIYUN_OSS_ACCESS_KEY_SECRET), "ALIYUN_OSS_ACCESS_KEY_SECRET must be configured in production.");
  assertProduction(
    hasText(runtimeEnv.ALIYUN_OSS_PUBLIC_BASE_URL) || hasText(runtimeEnv.ALIYUN_OSS_CDN_BASE_URL),
    "ALIYUN_OSS_PUBLIC_BASE_URL or ALIYUN_OSS_CDN_BASE_URL must be configured in production."
  );
  if (hasText(runtimeEnv.ALIYUN_OSS_PUBLIC_BASE_URL)) {
    assertProduction(isValidHttpsUrl(runtimeEnv.ALIYUN_OSS_PUBLIC_BASE_URL!), "ALIYUN_OSS_PUBLIC_BASE_URL must be a valid https URL.");
  }
  if (hasText(runtimeEnv.ALIYUN_OSS_CDN_BASE_URL)) {
    assertProduction(isValidHttpsUrl(runtimeEnv.ALIYUN_OSS_CDN_BASE_URL!), "ALIYUN_OSS_CDN_BASE_URL must be a valid https URL.");
  }
  if (hasText(runtimeEnv.ALIYUN_OSS_UPLOAD_URL)) {
    assertProduction(isValidHttpsUrl(runtimeEnv.ALIYUN_OSS_UPLOAD_URL!), "ALIYUN_OSS_UPLOAD_URL must be a valid https URL.");
  }
  assertProduction(
    runtimeEnv.ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS > 0 && runtimeEnv.ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS <= 86400,
    "ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS must be between 1 and 86400."
  );

  if (errors.length) {
    throw new Error(`Invalid production environment:\n- ${errors.join("\n- ")}`);
  }

  return runtimeEnv;
}

export const env = validateProductionEnv(schema.parse(process.env));

export const isProduction = env.NODE_ENV === "production";
