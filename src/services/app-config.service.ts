import { AppConfigModel } from "../models/index.js";
import { ApiError } from "../utils/apiError.js";

export type AppFeature = "generation" | "gallery" | "recharge" | "agent";

const FEATURE_LABELS: Record<AppFeature, string> = {
  generation: "生成服务",
  gallery: "作品广场",
  recharge: "充值功能",
  agent: "代理中心"
};

const FEATURE_ERROR_CODES: Record<AppFeature, string> = {
  generation: "FEATURE_GENERATION_DISABLED",
  gallery: "FEATURE_GALLERY_DISABLED",
  recharge: "FEATURE_RECHARGE_DISABLED",
  agent: "FEATURE_AGENT_DISABLED"
};

const FEATURE_KEYS: Record<AppFeature, string> = {
  generation: "feature.generationEnabled",
  gallery: "feature.galleryEnabled",
  recharge: "feature.rechargeEnabled",
  agent: "feature.agentEnabled"
};

function featureKey(feature: AppFeature) {
  return FEATURE_KEYS[feature];
}

function isExplicitlyDisabled(value: unknown) {
  if (value === false) return true;
  if (typeof value === "string") {
    return ["false", "0", "off", "disabled", "no"].includes(value.trim().toLowerCase());
  }
  return false;
}

export async function isAppFeatureEnabled(feature: AppFeature) {
  const config = await AppConfigModel.findOne({
    key: featureKey(feature),
    enabled: true,
    deletedAt: null
  }).select("value").lean() as { value?: unknown } | null;
  return !isExplicitlyDisabled(config?.value);
}

export async function assertAppFeatureEnabled(feature: AppFeature) {
  if (await isAppFeatureEnabled(feature)) return;
  throw new ApiError(403, FEATURE_ERROR_CODES[feature], `${FEATURE_LABELS[feature]}已由后台关闭`, {
    action: "feature_disabled",
    retryable: false
  });
}
