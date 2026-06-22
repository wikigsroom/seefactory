export const BUSINESS_LIMITS = {
  maxActiveTasksPerUser: 5,
  generationResultCount: 1,
  pointRate: 7,
  defaultCnyUsdRate: 7,
  promptMaxLength: 500
} as const;

export const CLIENT_RUNTIMES = [
  "telegram-tma",
  "wechat-miniapp",
  "alipay-miniapp",
  "douyin-miniapp",
  "qq-miniapp",
  "h5-google",
  "h5-x",
  "dev"
] as const;

export const PAYMENT_RUNTIME_PROVIDER: Record<string, string[]> = {
  "wechat-miniapp": ["wechat-pay"],
  "alipay-miniapp": ["alipay"],
  "douyin-miniapp": ["douyin-pay"],
  "qq-miniapp": ["qq-pay"],
  "telegram-tma": ["telegram-stars", "crypto_bridge"],
  "h5-google": ["crypto_bridge"],
  "h5-x": ["crypto_bridge"],
  dev: ["mock"]
};

export const DEFAULT_AUTHOR_NAME = "seeFactory 用户";

export const PUBLIC_DOWNLOAD_DEFAULT = true;
