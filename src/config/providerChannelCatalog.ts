export type ProviderChannelType = "discount" | "stable";
export type ProviderModelModality = "image" | "video" | "text";
export type ProviderModelNodeType =
  | "text_to_text"
  | "text_to_image"
  | "text_image_to_image"
  | "text_to_video"
  | "text_image_to_video"
  | "image_to_video";

export type ProviderChannelDefinition = {
  prefix: string;
  type: ProviderChannelType;
  label: string;
  publicSort: number;
};

export type ProviderModelCatalogItem = {
  upstreamModelName: string;
  familyKey: string;
  familyName: string;
  variantName: string;
  modality: ProviderModelModality;
  nodeType: ProviderModelNodeType;
};

export const providerChannelDefinitions: ProviderChannelDefinition[] = [
  { prefix: "camel", type: "stable", label: "稳定渠道", publicSort: 200 },
  { prefix: "sidcloud", type: "discount", label: "优惠渠道", publicSort: 100 },
  { prefix: "sub2api", type: "discount", label: "优惠渠道", publicSort: 100 },
  { prefix: "tuzi", type: "stable", label: "稳定渠道", publicSort: 200 },
  { prefix: "weai", type: "stable", label: "稳定渠道", publicSort: 200 },
  { prefix: "xiaoji", type: "stable", label: "稳定渠道", publicSort: 200 }
];

function model(
  upstreamModelName: string,
  familyKey: string,
  familyName: string,
  variantName: string,
  modality: ProviderModelModality,
  nodeType: ProviderModelNodeType
): ProviderModelCatalogItem {
  return { upstreamModelName, familyKey, familyName, variantName, modality, nodeType };
}

export const providerModelCatalog: ProviderModelCatalogItem[] = [
  model("camel.doubao-seedance-2-0-fast-260128", "seedance-2-0", "Seedance 2.0", "Fast 260128", "video", "text_image_to_video"),
  model("camel.dreamina-seedance-2-0-fast-hc", "seedance-2-0", "Seedance 2.0", "Fast HC", "video", "text_image_to_video"),
  model("camel.gemini-3.5-flash", "gemini-general", "Gemini", "3.5 Flash", "text", "text_to_text"),
  model("camel.grok-imagine-image-pro", "grok-imagine-image-pro", "Grok Imagine Image Pro", "", "image", "text_image_to_image"),
  model("camel.happyhorse-1.1-i2v", "happyhorse", "HappyHorse", "1.1 I2V", "video", "image_to_video"),
  model("camel.kling-image", "kling-image", "Kling Image", "", "image", "text_image_to_image"),
  model("camel.kling-v2-6", "kling-video", "Kling Video", "V2.6", "video", "text_image_to_video"),
  model("camel.kling-v3", "kling-video", "Kling Video", "V3", "video", "text_image_to_video"),
  model("camel.kling-video", "kling-video", "Kling Video", "", "video", "text_image_to_video"),
  model("camel.mj_imagine", "midjourney", "Midjourney", "Imagine", "image", "text_image_to_image"),
  model("camel.mj_video", "midjourney", "Midjourney", "Video", "video", "text_image_to_video"),
  model("camel.wan2.7-t2v", "wan-2-7", "Wan 2.7", "T2V", "video", "text_to_video"),

  model("sidcloud.HappyHorse 1.0", "happyhorse", "HappyHorse", "1.0", "video", "text_to_video"),
  model("sidcloud.Qwen-Image-2.0", "qwen-image", "Qwen Image", "2.0", "image", "text_image_to_image"),
  model("sidcloud.doubao", "doubao-general", "Doubao", "通用", "text", "text_to_text"),
  model("sidcloud.doubao-image", "doubao-image", "Doubao Image", "", "image", "text_image_to_image"),
  model("sidcloud.doubao-video", "doubao-video", "Doubao Video", "", "video", "text_image_to_video"),
  model("sidcloud.jimeng-image-5.0", "jimeng-image", "Jimeng Image", "5.0", "image", "text_image_to_image"),
  model("sidcloud.jimeng-video-seedance-2.0", "seedance-2-0", "Seedance 2.0", "Jimeng", "video", "text_image_to_video"),
  model("sidcloud.jimeng-video-seedance-2.0-fast", "seedance-2-0", "Seedance 2.0", "Jimeng Fast", "video", "text_image_to_video"),
  model("sidcloud.jimeng-video-seedance-2.0-mini", "seedance-2-0", "Seedance 2.0", "Jimeng Mini", "video", "text_image_to_video"),
  model("sidcloud.kling-image", "kling-image", "Kling Image", "", "image", "text_image_to_image"),
  model("sidcloud.kling-image-v2", "kling-image", "Kling Image", "V2", "image", "text_image_to_image"),
  model("sidcloud.kling-v3", "kling-video", "Kling Video", "V3", "video", "text_image_to_video"),
  model("sidcloud.nano-banana", "nano-banana", "Nano Banana", "", "image", "text_image_to_image"),
  model("sidcloud.seedance-2.0", "seedance-2-0", "Seedance 2.0", "", "video", "text_image_to_video"),
  model("sidcloud.seedance-2.0-fast", "seedance-2-0", "Seedance 2.0", "Fast", "video", "text_image_to_video"),
  model("sidcloud.seedance-2.0-mini", "seedance-2-0", "Seedance 2.0", "Mini", "video", "text_image_to_video"),
  model("sidcloud.tongyi-qwen3-max-model", "qwen3-max", "Qwen3 Max", "标准", "text", "text_to_text"),
  model("sidcloud.tongyi-qwen3-max-thinking", "qwen3-max", "Qwen3 Max", "Thinking", "text", "text_to_text"),
  model("sidcloud.veo-3.1", "veo-3-1", "Veo 3.1", "", "video", "text_image_to_video"),

  model("sub2api.gpt-5.5", "gpt-5-5", "GPT-5.5", "", "text", "text_to_text"),
  model("sub2api.gpt-image-2", "gpt-image-2", "GPT-Image 2", "", "image", "text_image_to_image"),

  model("tuzi.gemini-3-pro-preview", "gemini-general", "Gemini", "3 Pro Preview", "text", "text_to_text"),
  model("tuzi.gpt-image-2", "gpt-image-2", "GPT-Image 2", "", "image", "text_image_to_image"),
  model("tuzi.grok-imagine-image-pro", "grok-imagine-image-pro", "Grok Imagine Image Pro", "", "image", "text_image_to_image"),
  model("tuzi.kling_video", "kling-video", "Kling Video", "", "video", "text_image_to_video"),
  model("tuzi.nano-banana-2", "nano-banana", "Nano Banana", "2", "image", "text_image_to_image"),
  model("tuzi.pika-1.5", "pika-1-5", "Pika 1.5", "", "video", "text_image_to_video"),
  model("tuzi.sora-2", "sora-2", "Sora 2", "", "video", "text_image_to_video"),

  model("weai.gemini-3-pro-image", "gemini-image", "Gemini Image", "3 Pro", "image", "text_image_to_image"),
  model("weai.gemini-3-pro-image-preview", "gemini-image", "Gemini Image", "3 Pro Preview", "image", "text_image_to_image"),
  model("weai.gemini-3.0-pro-image", "gemini-image", "Gemini Image", "3.0 Pro", "image", "text_image_to_image"),
  model("weai.gemini-3.0-pro-image-preview", "gemini-image", "Gemini Image", "3.0 Pro Preview", "image", "text_image_to_image"),
  model("weai.gemini-3.1-flash-image", "gemini-image", "Gemini Image", "3.1 Flash", "image", "text_image_to_image"),
  model("weai.gemini-3.1-flash-image-preview", "gemini-image", "Gemini Image", "3.1 Flash Preview", "image", "text_image_to_image"),

  model("xiaoji.gemini-2.5-flash-image", "gemini-image", "Gemini Image", "2.5 Flash", "image", "text_image_to_image"),
  model("xiaoji.gemini-3.1-flash-image", "gemini-image", "Gemini Image", "3.1 Flash", "image", "text_image_to_image"),
  model("xiaoji.gemini-3.1-flash-lite-image", "gemini-image", "Gemini Image", "3.1 Flash Lite", "image", "text_image_to_image")
];

export function providerModelPrefix(upstreamModelName: string) {
  const separator = upstreamModelName.indexOf(".");
  return separator > 0 ? upstreamModelName.slice(0, separator) : "";
}

export function providerChannelForModel(upstreamModelName: string) {
  const prefix = providerModelPrefix(upstreamModelName);
  return providerChannelDefinitions.find((channel) => channel.prefix === prefix);
}

export function providerModelKey(upstreamModelName: string) {
  return `newapi.${upstreamModelName}`.replace(/[^a-z0-9._-]/gi, "-").slice(0, 120);
}

export function providerModelPublicName(item: ProviderModelCatalogItem) {
  return [item.familyName, item.variantName].filter(Boolean).join(" ");
}

export function providerCapabilityDefaults(nodeType: ProviderModelNodeType) {
  if (nodeType === "text_to_text") {
    return { capabilityKey: "text.dialogue", inputModalities: ["text"], outputModalities: ["text"] };
  }
  if (nodeType === "text_to_image") {
    return { capabilityKey: "image.generate", inputModalities: ["text"], outputModalities: ["image"] };
  }
  if (nodeType === "text_image_to_image") {
    return { capabilityKey: "image.generate", inputModalities: ["text", "image"], outputModalities: ["image"] };
  }
  if (nodeType === "text_to_video") {
    return { capabilityKey: "video.generate", inputModalities: ["text"], outputModalities: ["video"] };
  }
  if (nodeType === "image_to_video") {
    return { capabilityKey: "video.image.animate", inputModalities: ["image", "text"], outputModalities: ["video"] };
  }
  return { capabilityKey: "video.generate", inputModalities: ["text", "image"], outputModalities: ["video"] };
}

export function providerModelFamilyCatalog() {
  const families = new Map<string, {
    key: string;
    name: string;
    models: Array<{
      upstreamModelName: string;
      variantName: string;
      channelPrefix: string;
      channelType: ProviderChannelType;
      channelLabel: string;
      modality: ProviderModelModality;
    }>;
  }>();

  for (const item of providerModelCatalog) {
    const channel = providerChannelForModel(item.upstreamModelName);
    if (!channel) throw new Error(`Channel definition missing for ${item.upstreamModelName}`);
    const family = families.get(item.familyKey) || { key: item.familyKey, name: item.familyName, models: [] };
    family.models.push({
      upstreamModelName: item.upstreamModelName,
      variantName: item.variantName,
      channelPrefix: channel.prefix,
      channelType: channel.type,
      channelLabel: channel.label,
      modality: item.modality
    });
    families.set(item.familyKey, family);
  }

  return [...families.values()];
}
