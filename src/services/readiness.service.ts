import mongoose from "mongoose";
import { env } from "../config/env.js";
import {
  AgreementModel,
  AppConfigModel,
  CryptoAcquiringSettingModel,
  GenerationProviderConfigModel,
  ModelCapabilityModel,
  PaymentProviderConfigModel,
  PromptCaseModel,
  ProviderJobModel,
  ProviderModel,
  ProviderModelRawModel,
  ToolCategoryModel,
  ToolModel,
  UserModel
} from "../models/index.js";
import { getOssRuntimeStatus } from "../providers/storage.provider.js";
import { testNewApiProviderConfig } from "../providers/newapi.provider.js";
import { testPaymentProviderConfig } from "./payment-provider-test.service.js";

type ReadinessStatus = "ready" | "warning" | "blocked";

type ReadinessItem = {
  key: string;
  label: string;
  status: ReadinessStatus;
  message: string;
  owner: string;
  action: string;
};

type ReadinessSection = {
  key: string;
  title: string;
  status: ReadinessStatus;
  readyCount: number;
  total: number;
  blockers: number;
  warnings: number;
  items: ReadinessItem[];
};

const paymentRuntimeRequirements = [
  { runtime: "wechat-miniapp", label: "微信小程序", providers: ["wechat-pay"] },
  { runtime: "alipay-miniapp", label: "支付宝小程序", providers: ["alipay"] },
  { runtime: "douyin-miniapp", label: "抖音小程序", providers: ["douyin-pay"] },
  { runtime: "qq-miniapp", label: "QQ 小程序", providers: ["qq-pay"] },
  { runtime: "telegram-tma", label: "Telegram Mini App", providers: ["telegram-stars", "crypto_bridge"] },
  { runtime: "h5-google", label: "H5 Google", providers: ["crypto_bridge"] },
  { runtime: "h5-x", label: "H5 X", providers: ["crypto_bridge"] }
];

const requiredAppConfigKeys = [
  "brand.name",
  "brand.logoUrl",
  "home.videoUrl",
  "home.posterUrl",
  "home.videoFixed",
  "home.videoMuted",
  "home.videoLoop",
  "home.overlayOpacity",
  "home.mainCardOpacity",
  "feature.generationEnabled",
  "feature.rechargeEnabled",
  "feature.galleryEnabled",
  "feature.agentEnabled",
  "generation.maxActiveTasksPerUser",
  "generation.resultCount",
  "customer.wechat",
  "customer.telegram",
  "customer.email",
  "customer.note",
  "legal.operatorName",
  "legal.contactEmail",
  "legal.contactAddress",
  "legal.jurisdiction"
];

const agreementTypes = ["user", "privacy", "creator", "agent"];

function hasText(value?: string) {
  return Boolean(String(value || "").trim());
}

function isPlaceholder(value?: string) {
  const normalized = String(value || "").trim().toLowerCase();
  return (
    !normalized ||
    normalized.includes("<") ||
    normalized.includes(">") ||
    normalized.includes("change-me") ||
    normalized.includes("change_me") ||
    normalized.includes("replace-with") ||
    normalized.includes("replace_with") ||
    normalized.includes("placeholder") ||
    normalized.includes("example") ||
    normalized.includes("your_") ||
    normalized.includes("your-")
  );
}

function hasCredential(value?: string) {
  return !isPlaceholder(value);
}

function hasValidBridgeApiKeys(value?: string) {
  if (!hasText(value)) return false;
  return String(value).split(",").every((entry) => {
    const [apiKey, apiSecret, ...rest] = entry.split(":");
    return rest.length === 0 && hasCredential(apiKey) && hasCredential(apiSecret);
  });
}

function isHttpsUrl(value?: string) {
  try {
    return new URL(String(value || "")).protocol === "https:";
  } catch {
    return false;
  }
}

function item(
  key: string,
  label: string,
  ok: boolean,
  message: string,
  owner: string,
  action: string,
  statusWhenFailed: ReadinessStatus = "blocked"
): ReadinessItem {
  return {
    key,
    label,
    status: ok ? "ready" : statusWhenFailed,
    message,
    owner,
    action
  };
}

function section(key: string, title: string, items: ReadinessItem[]): ReadinessSection {
  const blockers = items.filter((entry) => entry.status === "blocked").length;
  const warnings = items.filter((entry) => entry.status === "warning").length;
  const readyCount = items.filter((entry) => entry.status === "ready").length;
  return {
    key,
    title,
    status: blockers ? "blocked" : warnings ? "warning" : "ready",
    readyCount,
    total: items.length,
    blockers,
    warnings,
    items
  };
}

function buildPaymentCoverage(providers: any[]) {
  return paymentRuntimeRequirements.map((requirement) => {
    const matchedProviders = providers.filter((provider) => {
      const providerName = String(provider.provider || provider.key || "");
      const scope = Array.isArray(provider.clientRuntimeScope) ? provider.clientRuntimeScope : [];
      return requirement.providers.includes(providerName) && scope.includes(requirement.runtime);
    });
    return {
      ...requirement,
      ok: matchedProviders.length > 0,
      matchedProviders: matchedProviders.map((provider) => ({
        key: provider.key,
        name: provider.name,
        provider: provider.provider
      }))
    };
  });
}

function compactFailedProviderChecks(result: Awaited<ReturnType<typeof testPaymentProviderConfig>>) {
  return result.checks
    .filter((check) => check.required && !check.ok)
    .map((check) => `${check.label}${check.message ? `：${check.message}` : ""}`);
}

export async function getDeploymentReadiness() {
  const [
    superAdmins,
    appConfigMatches,
    toolCategories,
    enabledTools,
    publicPromptCases,
    publishedAgreements,
    enabledPaymentProviders,
    enabledNewApiProviders,
    enabledModelProviders,
    onlineModelCapabilities,
    unmappedProviderModels,
    activeProviderJobs,
    failedProviderJobs,
    enabledCryptoRoutes,
    activeCryptoRoutes
  ] = await Promise.all([
    UserModel.countDocuments({ role: "super_admin", status: "active", deletedAt: null }),
    AppConfigModel.countDocuments({ key: { $in: requiredAppConfigKeys }, enabled: true, deletedAt: null }),
    ToolCategoryModel.countDocuments({ enabled: true, deletedAt: null }),
    ToolModel.countDocuments({ enabled: true, deletedAt: null }),
    PromptCaseModel.countDocuments({ public: true, deletedAt: null }),
    AgreementModel.countDocuments({ type: { $in: agreementTypes }, status: "published", deletedAt: null }),
    PaymentProviderConfigModel.find({ enabled: true, deletedAt: null }).sort({ sort: 1 }).lean(),
    GenerationProviderConfigModel.find({ provider: "newapi", enabled: true, deletedAt: null }).sort({ sort: 1 }).lean(),
    ProviderModel.countDocuments({ status: { $in: ["enabled", "testing"] }, deletedAt: null }),
    ModelCapabilityModel.countDocuments({ status: "online", deletedAt: null }),
    ProviderModelRawModel.countDocuments({ status: "available", deletedAt: null }),
    ProviderJobModel.countDocuments({ status: { $in: ["queued", "processing"] }, deletedAt: null }),
    ProviderJobModel.countDocuments({ status: "failed", deletedAt: null }),
    CryptoAcquiringSettingModel.countDocuments({ bridgeProvider: "crypto_bridge", enabled: true, deletedAt: null }),
    CryptoAcquiringSettingModel.find({ bridgeProvider: "crypto_bridge", enabled: true, active: true, deletedAt: null })
      .select("key chainName token bridgeCurrency payCurrency receiveAddress healthStatus")
      .sort({ priority: -1, sort: 1 })
      .lean()
  ]);

  const [paymentProviderTests, newApiProviderTests] = await Promise.all([
    Promise.all(enabledPaymentProviders.map((provider) => testPaymentProviderConfig(provider, { dryRun: true }))),
    Promise.all(enabledNewApiProviders.map((provider) => testNewApiProviderConfig(provider, { dryRun: true })))
  ]);

  const oss = getOssRuntimeStatus();
  const paymentCoverage = buildPaymentCoverage(enabledPaymentProviders);
  const activeCryptoRoute = activeCryptoRoutes[0] as any;
  const paymentFailures = paymentProviderTests.flatMap(compactFailedProviderChecks);
  const newApiFailures = newApiProviderTests.filter((result) => !result.ok).map((result) => result.error || `${result.providerName || result.providerKey} 配置未通过`);
  const legacyNewApiEnvReady = hasCredential(env.NEWAPI_BASE_URL) && (hasCredential(env.NEWAPI_API_KEY) || hasCredential(env.NEWAPI_KEYS));
  const modelCenterReady = enabledModelProviders > 0 && onlineModelCapabilities > 0;
  const generationProviderReady = enabledNewApiProviders.length > 0 || modelCenterReady;
  const generationDryRunReady = enabledNewApiProviders.length > 0
    ? newApiProviderTests.every((result) => result.ok)
    : modelCenterReady;

  const sections = [
    section("runtime", "运行基础", [
      item("database", "MongoDB 连接", mongoose.connection.readyState === 1, "数据库连接必须处于 connected 状态。", "后端/运维", "检查 MONGODB_URI 和 MongoDB 服务状态。"),
      item("super_admin", "超级管理员", superAdmins > 0, "至少需要一个启用状态的超级管理员账号。", "运维/Admin", "运行 bootstrap-admin 或在 Admin 创建超级管理员。"),
      item("jwt_access_secret", "Access Token 密钥", hasCredential(env.JWT_ACCESS_SECRET) && env.JWT_ACCESS_SECRET.length >= 32, "JWT_ACCESS_SECRET 必须是非占位且不少于 32 位。", "后端/运维", "在后端运行环境配置强随机密钥。"),
      item("jwt_refresh_secret", "Refresh Token 密钥", hasCredential(env.JWT_REFRESH_SECRET) && env.JWT_REFRESH_SECRET.length >= 32, "JWT_REFRESH_SECRET 必须是非占位且不少于 32 位。", "后端/运维", "在后端运行环境配置强随机密钥。")
    ]),
    section("credentials", "外部凭据", [
      item("telegram_bot", "Telegram Bot", hasCredential(env.TELEGRAM_BOT_TOKEN), "TMA 登录与 Telegram Stars 需要 Bot Token。", "运营/后端", "配置 TELEGRAM_BOT_TOKEN。"),
      item("wechat_login", "微信小程序登录", hasCredential(env.WECHAT_MINIAPP_APP_ID) && hasCredential(env.WECHAT_MINIAPP_APP_SECRET), "微信小程序需要 App ID 与 App Secret。", "运营/后端", "配置 WECHAT_MINIAPP_APP_ID 和 WECHAT_MINIAPP_APP_SECRET。"),
      item("alipay_login", "支付宝小程序登录", hasCredential(env.ALIPAY_APP_ID) && hasCredential(env.ALIPAY_APP_PRIVATE_KEY) && isHttpsUrl(env.ALIPAY_GATEWAY_URL), "支付宝小程序需要 App ID、私钥和 HTTPS 网关。", "运营/后端", "配置 ALIPAY_APP_ID、ALIPAY_APP_PRIVATE_KEY 和 ALIPAY_GATEWAY_URL。"),
      item("douyin_login", "抖音小程序登录", hasCredential(env.DOUYIN_MINIAPP_APP_ID) && hasCredential(env.DOUYIN_MINIAPP_APP_SECRET) && isHttpsUrl(env.DOUYIN_CODE2SESSION_URL), "抖音小程序需要 App ID、App Secret 和 HTTPS code2session URL。", "运营/后端", "配置 DOUYIN_MINIAPP_APP_ID、DOUYIN_MINIAPP_APP_SECRET 和 DOUYIN_CODE2SESSION_URL。"),
      item("qq_login", "QQ 小程序登录", hasCredential(env.QQ_MINIAPP_APP_ID) && hasCredential(env.QQ_MINIAPP_APP_SECRET), "QQ 小程序需要 App ID 与 App Secret。", "运营/后端", "配置 QQ_MINIAPP_APP_ID 和 QQ_MINIAPP_APP_SECRET。"),
      item("google_login", "Google H5 登录", hasCredential(env.GOOGLE_CLIENT_ID), "H5 Google 登录需要 Google Client ID。", "运营/后端", "配置 GOOGLE_CLIENT_ID。"),
      item("x_login", "X H5 登录", hasCredential(env.X_CLIENT_ID) && hasCredential(env.X_CLIENT_SECRET) && isHttpsUrl(env.X_REDIRECT_URI), "H5 X 登录需要 Client ID、Client Secret 和 HTTPS Redirect URI。", "运营/后端", "配置 X_CLIENT_ID、X_CLIENT_SECRET 和 X_REDIRECT_URI。"),
      item("bridge_keys", "Crypto bridge 密钥", hasValidBridgeApiKeys(env.BRIDGE_API_KEYS), "Crypto bridge 需要环境变量注入 apiKey:apiSecret。", "后端/运维", "仅在运行环境配置 BRIDGE_API_KEYS，不写入仓库。")
    ]),
    section("business_config", "运营配置", [
      item("app_config", "AppConfig 基础配置", appConfigMatches >= requiredAppConfigKeys.length, `已配置 ${appConfigMatches}/${requiredAppConfigKeys.length} 个必需键。`, "运营/Admin", "在 Admin 应用配置中补齐品牌、首页、客服、法务、功能开关和生成配置。"),
      item("tool_categories", "工具分类", toolCategories > 0, "至少需要一个启用工具分类。", "运营/Admin", "导入初始配置或在 Admin 创建分类。"),
      item("tools", "启用工具", enabledTools > 0, "至少需要一个启用工具。", "运营/Admin", "导入初始配置或在 Admin 创建工具。"),
      item("prompt_cases", "公开案例", publicPromptCases > 0, "至少需要一个公开提示词案例支撑创作中心。", "运营/Admin", "导入初始案例或在 Admin 创建公开案例。"),
      item("agreements", "已发布协议", publishedAgreements >= agreementTypes.length, `已发布 ${publishedAgreements}/${agreementTypes.length} 类协议。`, "法务/Admin", "发布用户、隐私、创作者和代理协议。")
    ]),
    section("generation", "生成链路", [
      item("newapi_env", "NewAPI 环境变量/模型中心供应方", legacyNewApiEnvReady || modelCenterReady, modelCenterReady ? "模型中心供应方已接管生成配置；旧 NewAPI 环境变量可作为兼容兜底。" : "生成服务需要 NewAPI Base URL 与至少一个密钥，或在模型中心配置可用供应方与在线模型。", "后端/运维", "配置 NEWAPI_BASE_URL 与 NEWAPI_API_KEY/NEWAPI_KEYS，或在 Admin 模型接入中配置供应方并上线模型能力。"),
      item("newapi_providers", "生成供应方配置", generationProviderReady, `模型中心供应方 ${enabledModelProviders} 个，旧 NewAPI 渠道 ${enabledNewApiProviders.length} 个。`, "运营/Admin", "在 Admin 模型接入中配置至少一个可用供应方，或配置旧 NewAPI 渠道作为兼容兜底。"),
      item("model_providers", "模型供应方", enabledModelProviders > 0 || enabledNewApiProviders.length > 0, `模型中心供应方 ${enabledModelProviders} 个，旧 NewAPI 渠道 ${enabledNewApiProviders.length} 个。`, "运营/Admin", "在 Admin 模型接入中配置至少一个可用供应方，或保留旧 NewAPI 渠道作为兼容兜底。"),
      item("online_models", "在线模型能力", onlineModelCapabilities > 0 || enabledNewApiProviders.length > 0, `已上线 ${onlineModelCapabilities} 个模型能力。`, "运营/Admin", "同步上游模型并映射为在线模型能力；旧 NewAPI 渠道仅作为过渡兜底。"),
      item("unmapped_provider_models", "未映射上游模型", unmappedProviderModels === 0, `当前仍有 ${unmappedProviderModels} 个上游模型未映射。`, "运营/Admin", "在上游模型页面完成映射、禁用或保留待处理。", "warning"),
      item("provider_jobs", "Provider 任务积压", failedProviderJobs === 0, `处理中 ${activeProviderJobs} 个，失败 ${failedProviderJobs} 个。`, "后端/Admin", "在 Provider 任务页手动刷新、排查或重试关联生成任务。", "warning"),
      item("newapi_dry_run", "生成渠道 dry-run", generationDryRunReady, enabledNewApiProviders.length > 0 ? (newApiFailures.length ? newApiFailures.join("；") : "全部启用旧 NewAPI 渠道 dry-run 通过。") : "无旧 NewAPI 渠道，已按模型中心供应方与在线模型能力判定可用；真实生成由 smoke 校验。", "后端/运营", "修复旧 NewAPI 渠道 Base URL、Key、模型和请求模板，或完成模型中心供应方、在线模型和真实生成 smoke。"),
      item("generation_worker", "生成 Worker", env.GENERATION_WORKER_ENABLED, "生成 Worker 必须开启，才能处理排队任务。", "后端/运维", "设置 GENERATION_WORKER_ENABLED=true。")
    ]),
    section("payments", "支付链路", [
      item("payment_coverage", "支付端覆盖", paymentCoverage.every((entry) => entry.ok), `已覆盖 ${paymentCoverage.filter((entry) => entry.ok).length}/${paymentCoverage.length} 个运行端。`, "运营/Admin", "为每个端配置对应启用支付渠道与 clientRuntimeScope。"),
      item("payment_dry_run", "支付渠道 dry-run", paymentProviderTests.length > 0 && paymentProviderTests.every((result) => result.ok), paymentFailures.length ? paymentFailures.join("；") : "全部启用支付渠道 dry-run 通过。", "后端/运营", "修复支付渠道商户参数、回调地址、Telegram Bot 或 Crypto bridge 环境变量。"),
      item("crypto_active_route", "Crypto active 收单路线", activeCryptoRoutes.length === 1, `当前 active 路线数量为 ${activeCryptoRoutes.length}。`, "运营/Admin", "保持唯一 active Crypto bridge 收单配置。"),
      item("crypto_receive_address", "Crypto 收款地址", Boolean(activeCryptoRoute?.receiveAddress), "active Crypto 收单路线必须配置平台最终收款地址。", "运营/Admin", "在 Crypto 收单配置中填写 receiveAddress。"),
      item("crypto_poller", "Crypto 轮询器", env.CRYPTO_PAYMENT_POLLER_ENABLED && env.CRYPTO_PAYMENT_PROVIDER === "crypto_bridge", "Crypto 轮询必须开启且 provider 为 crypto_bridge。", "后端/运维", "设置 CRYPTO_PAYMENT_POLLER_ENABLED=true 和 CRYPTO_PAYMENT_PROVIDER=crypto_bridge。")
    ]),
    section("storage_delivery", "存储与交付", [
      item("oss_status", "阿里云 OSS", oss.status === "ok", "OSS 上传和下载签名依赖阿里云 OSS 配置。", "后端/运维", "配置 ALIYUN_OSS_BUCKET、AccessKey、公开或 CDN URL。"),
      item("oss_public_url", "OSS 公开访问域名", hasCredential(env.ALIYUN_OSS_PUBLIC_BASE_URL) || hasCredential(env.ALIYUN_OSS_CDN_BASE_URL), "作品、素材、首页视频和导出文件需要公开或 CDN URL。", "后端/运维", "配置 ALIYUN_OSS_PUBLIC_BASE_URL 或 ALIYUN_OSS_CDN_BASE_URL。"),
      item("download_ttl", "下载签名有效期", env.ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS > 0 && env.ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS <= 86400, "下载签名有效期必须在 1 到 86400 秒之间。", "后端/运维", "调整 ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS。")
    ])
  ];

  const blockers = sections.reduce((sum, entry) => sum + entry.blockers, 0);
  const warnings = sections.reduce((sum, entry) => sum + entry.warnings, 0);
  const total = sections.reduce((sum, entry) => sum + entry.total, 0);
  const readyCount = sections.reduce((sum, entry) => sum + entry.readyCount, 0);

  return {
    status: blockers ? "blocked" : warnings ? "warning" : "ready",
    checkedAt: new Date().toISOString(),
    environment: env.NODE_ENV,
    summary: {
      readyCount,
      total,
      blockers,
      warnings
    },
    sections,
    coverage: {
      paymentRuntimeRequirements,
      paymentCoverage,
      enabledPaymentProviders: enabledPaymentProviders.length,
      enabledNewApiProviders: enabledNewApiProviders.length,
      enabledModelProviders,
      onlineModelCapabilities,
      unmappedProviderModels,
      providerJobs: {
        active: activeProviderJobs,
        failed: failedProviderJobs
      },
      enabledCryptoRoutes,
      activeCryptoRoutes: activeCryptoRoutes.map((route: any) => ({
        key: route.key,
        chainName: route.chainName,
        token: route.token,
        bridgeCurrency: route.bridgeCurrency,
        payCurrency: route.payCurrency,
        receiveAddressConfigured: Boolean(route.receiveAddress),
        healthStatus: route.healthStatus
      }))
    },
    manualAcceptanceRequired: [
      "各小程序与 H5 真机登录",
      "各支付渠道沙箱或生产小额下单、回调和入账",
      "NewAPI 真实模型生成成功并落 OSS",
      "作品保存/下载、上传和首页视频在目标端真机验收",
      "正式协议、法务主体、客服和首页素材复核"
    ]
  };
}
