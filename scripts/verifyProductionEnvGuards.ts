import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const tsxCliPath = resolve(backendRoot, "node_modules", "tsx", "dist", "cli.mjs");

const validProductionEnv: Record<string, string> = {
  NODE_ENV: "production",
  PORT: "10087",
  API_PREFIX: "/api/v1",
  PUBLIC_API_BASE_URL: "https://api.seefactory.xyz/api/v1",
  MONGODB_URI: "mongodb://127.0.0.1:27017/seefactory-production-guard",
  JWT_ACCESS_SECRET: "prodAccessSecretValue000000000000000000",
  JWT_REFRESH_SECRET: "prodRefreshSecretValue0000000000000000",
  ALLOW_DEV_LOGIN: "false",
  SUPER_ADMIN_ACCOUNT: "admin@seefactory.ai",
  TELEGRAM_BOT_TOKEN: "prodTelegramBotTokenValue0000000000",
  TELEGRAM_BOT_USERNAME: "seefactory_bot",
  TELEGRAM_AUTH_MAX_AGE_SECONDS: "86400",
  TELEGRAM_WEBHOOK_SECRET: "prodTelegramWebhookSecret000000",
  WECHAT_MINIAPP_APP_ID: "wechatMiniappProdId000000",
  WECHAT_MINIAPP_APP_SECRET: "wechatMiniappProdSecret000000",
  ALIPAY_APP_ID: "alipayProdAppId000000",
  ALIPAY_APP_PRIVATE_KEY: "alipayPrivateKeyProdValue000000",
  ALIPAY_PUBLIC_KEY: "alipayPublicKeyProdValue000000",
  ALIPAY_GATEWAY_URL: "https://openapi.alipay.com/gateway.do",
  DOUYIN_MINIAPP_APP_ID: "douyinMiniappProdId000000",
  DOUYIN_MINIAPP_APP_SECRET: "douyinMiniappProdSecret000000",
  DOUYIN_CODE2SESSION_URL: "https://developer.toutiao.com/api/apps/v2/jscode2session",
  QQ_MINIAPP_APP_ID: "qqMiniappProdId000000",
  QQ_MINIAPP_APP_SECRET: "qqMiniappProdSecret000000",
  GOOGLE_CLIENT_ID: "googleClientIdProdValue000000",
  GOOGLE_REDIRECT_URI: "https://api.seefactory.xyz/api/v1/auth/h5/google-callback",
  X_CLIENT_ID: "xClientIdProdValue000000",
  X_CLIENT_SECRET: "xClientSecretProdValue000000",
  X_REDIRECT_URI: "https://h5.seefactory.ai/oauth/x/callback",
  PAYMENT_PROVIDER: "crypto_bridge",
  ALLOW_PRODUCTION_MOCK_RECHARGE: "false",
  CRYPTO_PAYMENT_PROVIDER: "crypto_bridge",
  BRIDGE_API_BASE_URL: "https://ff.io",
  BRIDGE_API_KEYS: "bridgeProdKey:bridgeProdSecret",
  CRYPTO_PAYMENT_POLLER_ENABLED: "true",
  BRIDGE_POLL_INTERVAL_MS: "10000",
  BRIDGE_ORDER_TTL_MS: "1800000",
  WALLET_MIN_RECHARGE_AMOUNT: "10",
  MIN_WITHDRAWAL_AMOUNT: "10",
  ALIYUN_OSS_REGION: "oss-cn-hangzhou",
  ALIYUN_OSS_BUCKET: "seefactory-prod-bucket",
  ALIYUN_OSS_ACCESS_KEY_ID: "aliyunAccessKeyIdProd000000",
  ALIYUN_OSS_ACCESS_KEY_SECRET: "aliyunAccessKeySecretProd000000",
  ALIYUN_OSS_PUBLIC_BASE_URL: "https://cdn.seefactory.ai",
  ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS: "900"
};

function runEnv(overrides: Record<string, string | undefined>) {
  const env = {
    ...process.env,
    ...validProductionEnv,
    ...overrides
  };
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) {
      delete env[key];
    }
  }

  return spawnSync(
    process.execPath,
    [tsxCliPath, "scripts/verifyProductionEnvImport.ts"],
    {
      cwd: backendRoot,
      env: env as NodeJS.ProcessEnv,
      encoding: "utf8"
    }
  );
}

function combinedOutput(result: ReturnType<typeof runEnv>) {
  return `${result.stdout || ""}\n${result.stderr || ""}\n${result.error?.message || ""}`;
}

function assertPass(name: string, overrides: Record<string, string | undefined> = {}) {
  const result = runEnv(overrides);
  assert.equal(result.status, 0, `${name} should pass production env validation.\n${combinedOutput(result)}`);
  assert.match(result.stdout || "", /env-ok/, `${name} should import env successfully.`);
}

function assertFail(name: string, overrides: Record<string, string | undefined>, expectedMessage: string) {
  const result = runEnv(overrides);
  assert.notEqual(result.status, 0, `${name} should fail production env validation.`);
  assert.match(
    combinedOutput(result),
    new RegExp(expectedMessage.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    `${name} should mention ${expectedMessage}.`
  );
}

assertPass("valid production environment");
assertPass("false-like booleans stay disabled", {
  ALLOW_DEV_LOGIN: "false",
  ALLOW_PRODUCTION_MOCK_RECHARGE: "0",
  CRYPTO_PAYMENT_POLLER_ENABLED: "yes"
});

assertFail("unsafe JWT access secret", {
  JWT_ACCESS_SECRET: "dev-access-secret-change-me"
}, "JWT_ACCESS_SECRET must be a non-placeholder value");

assertFail("unsafe JWT refresh secret", {
  JWT_REFRESH_SECRET: "dev-refresh-secret-change-me"
}, "JWT_REFRESH_SECRET must be a non-placeholder value");

assertFail("development login enabled", {
  ALLOW_DEV_LOGIN: "true"
}, "ALLOW_DEV_LOGIN must be false in production.");

assertFail("wrong payment provider", {
  PAYMENT_PROVIDER: "mock"
}, "PAYMENT_PROVIDER must be crypto_bridge in production.");

assertFail("production mock recharge enabled", {
  ALLOW_PRODUCTION_MOCK_RECHARGE: "true"
}, "ALLOW_PRODUCTION_MOCK_RECHARGE must be false in production.");

assertFail("crypto poller disabled", {
  CRYPTO_PAYMENT_POLLER_ENABLED: "false"
}, "CRYPTO_PAYMENT_POLLER_ENABLED must be true in production.");

assertFail("wrong crypto payment provider", {
  CRYPTO_PAYMENT_PROVIDER: "mock"
}, "CRYPTO_PAYMENT_PROVIDER must be crypto_bridge in production.");

assertFail("bridge base url must be https", {
  BRIDGE_API_BASE_URL: "http://ff.io"
}, "BRIDGE_API_BASE_URL must be a valid https URL.");

assertFail("missing bridge keys", {
  BRIDGE_API_KEYS: ""
}, "BRIDGE_API_KEYS must be configured as non-placeholder apiKey:apiSecret.");

assertFail("placeholder bridge keys", {
  BRIDGE_API_KEYS: "<API_KEY>:<API_SECRET>"
}, "BRIDGE_API_KEYS must be configured as non-placeholder apiKey:apiSecret.");

assertFail("bridge poll interval positive", {
  BRIDGE_POLL_INTERVAL_MS: "0"
}, "BRIDGE_POLL_INTERVAL_MS must be greater than 0.");

assertFail("bridge order ttl positive", {
  BRIDGE_ORDER_TTL_MS: "0"
}, "BRIDGE_ORDER_TTL_MS must be greater than 0.");

assertFail("wallet minimum recharge positive", {
  WALLET_MIN_RECHARGE_AMOUNT: "0"
}, "WALLET_MIN_RECHARGE_AMOUNT must be greater than 0.");

assertFail("minimum withdrawal positive", {
  MIN_WITHDRAWAL_AMOUNT: "0"
}, "MIN_WITHDRAWAL_AMOUNT must be greater than 0.");

assertFail("telegram token missing", {
  TELEGRAM_BOT_TOKEN: ""
}, "TELEGRAM_BOT_TOKEN must be configured in production.");

assertFail("telegram token placeholder", {
  TELEGRAM_BOT_TOKEN: "your-telegram-token"
}, "TELEGRAM_BOT_TOKEN must be configured in production.");

assertFail("telegram auth age positive", {
  TELEGRAM_AUTH_MAX_AGE_SECONDS: "0"
}, "TELEGRAM_AUTH_MAX_AGE_SECONDS must be greater than 0.");

assertFail("telegram webhook secret missing", {
  TELEGRAM_WEBHOOK_SECRET: ""
}, "TELEGRAM_WEBHOOK_SECRET must be configured in production.");

assertFail("wechat app id missing", {
  WECHAT_MINIAPP_APP_ID: ""
}, "WECHAT_MINIAPP_APP_ID must be configured in production.");

assertFail("wechat app secret placeholder", {
  WECHAT_MINIAPP_APP_SECRET: "replace-with-wechat-secret"
}, "WECHAT_MINIAPP_APP_SECRET must be configured in production.");

assertFail("alipay app id missing", {
  ALIPAY_APP_ID: ""
}, "ALIPAY_APP_ID must be configured in production.");

assertFail("alipay private key placeholder", {
  ALIPAY_APP_PRIVATE_KEY: "your_alipay_private_key"
}, "ALIPAY_APP_PRIVATE_KEY must be configured in production.");

assertFail("alipay public key missing", {
  ALIPAY_PUBLIC_KEY: ""
}, "ALIPAY_PUBLIC_KEY must be configured in production.");

assertFail("alipay public key placeholder", {
  ALIPAY_PUBLIC_KEY: "your_alipay_public_key"
}, "ALIPAY_PUBLIC_KEY must be configured in production.");

assertFail("alipay gateway must be https", {
  ALIPAY_GATEWAY_URL: "http://openapi.alipay.com/gateway.do"
}, "ALIPAY_GATEWAY_URL must be a valid https URL.");

assertFail("douyin app id missing", {
  DOUYIN_MINIAPP_APP_ID: ""
}, "DOUYIN_MINIAPP_APP_ID must be configured in production.");

assertFail("douyin app secret placeholder", {
  DOUYIN_MINIAPP_APP_SECRET: "placeholder-douyin-secret"
}, "DOUYIN_MINIAPP_APP_SECRET must be configured in production.");

assertFail("douyin code2session must be https", {
  DOUYIN_CODE2SESSION_URL: "http://developer.toutiao.com/api/apps/v2/jscode2session"
}, "DOUYIN_CODE2SESSION_URL must be a valid https URL.");

assertFail("qq app id missing", {
  QQ_MINIAPP_APP_ID: ""
}, "QQ_MINIAPP_APP_ID must be configured in production.");

assertFail("qq app secret placeholder", {
  QQ_MINIAPP_APP_SECRET: "example-qq-secret"
}, "QQ_MINIAPP_APP_SECRET must be configured in production.");

assertFail("google client id missing", {
  GOOGLE_CLIENT_ID: ""
}, "GOOGLE_CLIENT_ID must be configured in production.");

assertFail("google client id placeholder", {
  GOOGLE_CLIENT_ID: "your-google-client-id"
}, "GOOGLE_CLIENT_ID must be configured in production.");

assertFail("google redirect missing", {
  GOOGLE_REDIRECT_URI: ""
}, "GOOGLE_REDIRECT_URI must be configured in production.");

assertFail("google redirect must be https", {
  GOOGLE_REDIRECT_URI: "seefactory://auth/google/callback"
}, "GOOGLE_REDIRECT_URI must be a valid https URL.");

assertFail("x client id missing", {
  X_CLIENT_ID: ""
}, "X_CLIENT_ID must be configured in production.");

assertFail("x client secret placeholder", {
  X_CLIENT_SECRET: "replace_with_x_secret"
}, "X_CLIENT_SECRET must be configured in production.");

assertFail("x redirect missing", {
  X_REDIRECT_URI: ""
}, "X_REDIRECT_URI must be configured in production.");

assertFail("x redirect must be https", {
  X_REDIRECT_URI: "http://h5.seefactory.ai/oauth/x/callback"
}, "X_REDIRECT_URI must be a valid https URL.");

assertFail("oss bucket missing", {
  ALIYUN_OSS_BUCKET: ""
}, "ALIYUN_OSS_BUCKET must be configured in production.");

assertFail("oss access key id missing", {
  ALIYUN_OSS_ACCESS_KEY_ID: ""
}, "ALIYUN_OSS_ACCESS_KEY_ID must be configured in production.");

assertFail("oss access key secret missing", {
  ALIYUN_OSS_ACCESS_KEY_SECRET: ""
}, "ALIYUN_OSS_ACCESS_KEY_SECRET must be configured in production.");

assertFail("oss public or cdn url required", {
  ALIYUN_OSS_PUBLIC_BASE_URL: "",
  ALIYUN_OSS_CDN_BASE_URL: ""
}, "ALIYUN_OSS_PUBLIC_BASE_URL or ALIYUN_OSS_CDN_BASE_URL must be configured in production.");

assertFail("oss public url must be https", {
  ALIYUN_OSS_PUBLIC_BASE_URL: "http://cdn.seefactory.ai"
}, "ALIYUN_OSS_PUBLIC_BASE_URL must be a valid https URL.");

assertFail("oss cdn url must be https", {
  ALIYUN_OSS_PUBLIC_BASE_URL: "",
  ALIYUN_OSS_CDN_BASE_URL: "http://cdn.seefactory.ai"
}, "ALIYUN_OSS_CDN_BASE_URL must be a valid https URL.");

assertFail("oss upload url must be https", {
  ALIYUN_OSS_UPLOAD_URL: "http://oss-upload.seefactory.ai"
}, "ALIYUN_OSS_UPLOAD_URL must be a valid https URL.");

assertFail("oss signed download ttl must be positive", {
  ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS: "0"
}, "ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS must be between 1 and 86400.");

assertFail("oss signed download ttl must not exceed one day", {
  ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS: "86401"
}, "ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS must be between 1 and 86400.");

console.log(JSON.stringify({
  checked: [
    "valid production env imports successfully",
    "explicit boolean parsing for false and yes",
    "unsafe JWT access secret rejection",
    "unsafe JWT refresh secret rejection",
    "ALLOW_DEV_LOGIN production rejection",
    "PAYMENT_PROVIDER production rejection",
    "ALLOW_PRODUCTION_MOCK_RECHARGE production rejection",
    "CRYPTO_PAYMENT_POLLER_ENABLED production rejection",
    "CRYPTO_PAYMENT_PROVIDER production rejection",
    "BRIDGE_API_BASE_URL HTTPS validation",
    "BRIDGE_API_KEYS missing rejection",
    "BRIDGE_API_KEYS placeholder rejection",
    "positive bridge poll interval and order ttl",
    "positive wallet minimum recharge and withdrawal amounts",
    "Telegram credential production rejection",
    "Telegram credential and auth age validation",
    "WeChat production credential rejection",
    "Alipay production credential and HTTPS rejection",
    "Douyin production credential and HTTPS rejection",
    "QQ production credential rejection",
    "Google production credential rejection",
    "X production credential rejection",
    "X redirect HTTPS validation",
    "OSS bucket production rejection",
    "OSS access key production rejection",
    "OSS public or CDN URL production rejection",
    "OSS public, CDN and upload URL HTTPS validation"
  ]
}, null, 2));
