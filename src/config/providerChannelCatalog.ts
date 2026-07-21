export type ProviderChannelType = "discount" | "stable";
export type ProviderModelModality = "image" | "video" | "text";
export type ProviderEndpointType = "openai" | "image-generation" | "openai-video" | "gemini";
export type ProviderProtocolAdapter =
  | "openai-chat-text"
  | "openai-chat-image"
  | "openai-chat-video"
  | "openai-image-generation"
  | "openai-video-generation"
  | "gemini-generate-content";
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
  endpointPolicy: ProviderModelEndpointPolicy;
};

export type ProviderModelEndpointPolicy = {
  endpointType: ProviderEndpointType;
  endpoint: string;
  source: "newapi_token_log" | "provider_family_contract" | "provider_protocol_contract" | "upstream_model_metadata";
  confidence: "observed" | "contract" | "declared";
};

export type ProviderEndpointRoute = {
  endpointType: ProviderEndpointType;
  endpoint: string;
  adapter: ProviderProtocolAdapter;
  protocolRoute: "openai_chat" | "openai_chat_media" | "openai_image_generation" | "openai_video" | "gemini";
  mediaChatAdapter: boolean;
  generationMode: "sync_result" | "async_polling";
  manualOverride: boolean;
};

const KNOWN_ENDPOINT_TYPES = new Set<ProviderEndpointType>([
  "openai",
  "image-generation",
  "openai-video",
  "gemini"
]);

const ENDPOINT_TYPE_ALIASES: Record<string, ProviderEndpointType> = {
  openai: "openai",
  "chat-completions": "openai",
  "chat_completion": "openai",
  "image-generation": "image-generation",
  "image_generation": "image-generation",
  images: "image-generation",
  "openai-video": "openai-video",
  "openai_video": "openai-video",
  video: "openai-video",
  gemini: "gemini"
};

function record(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function stringArray(value: unknown) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return value.split(",");
  return [];
}

export function normalizeProviderEndpointTypes(value: unknown): ProviderEndpointType[] {
  const normalized = stringArray(value)
    .map((item) => ENDPOINT_TYPE_ALIASES[String(item || "").trim().toLowerCase()])
    .filter((item): item is ProviderEndpointType => Boolean(item && KNOWN_ENDPOINT_TYPES.has(item)));
  return [...new Set(normalized)];
}

export function providerEndpointMetadataPresent(raw: unknown) {
  const source = record(raw);
  return Object.prototype.hasOwnProperty.call(source, "supported_endpoint_types")
    || Object.prototype.hasOwnProperty.call(source, "supportedEndpointTypes")
    || Object.prototype.hasOwnProperty.call(source, "endpoint_types")
    || Object.prototype.hasOwnProperty.call(source, "endpointTypes");
}

export function extractProviderEndpointTypes(raw: unknown): ProviderEndpointType[] {
  const source = record(raw);
  return normalizeProviderEndpointTypes(
    source.supported_endpoint_types
      ?? source.supportedEndpointTypes
      ?? source.endpoint_types
      ?? source.endpointTypes
  );
}

function routeForEndpointType(
  endpointType: ProviderEndpointType,
  modality: ProviderModelModality,
  manualOverride = false,
  endpointOverride = ""
): ProviderEndpointRoute | null {
  if (endpointType === "openai") {
    const adapter = modality === "image"
      ? "openai-chat-image"
      : modality === "video"
        ? "openai-chat-video"
        : "openai-chat-text";
    return {
      endpointType,
      endpoint: endpointOverride || "/v1/chat/completions",
      adapter,
      protocolRoute: modality === "text" ? "openai_chat" : "openai_chat_media",
      mediaChatAdapter: modality !== "text",
      generationMode: "sync_result",
      manualOverride
    };
  }
  if (endpointType === "image-generation" && modality === "image") {
    return {
      endpointType,
      endpoint: endpointOverride || "/v1/images/generations",
      adapter: "openai-image-generation",
      protocolRoute: "openai_image_generation",
      mediaChatAdapter: false,
      generationMode: "sync_result",
      manualOverride
    };
  }
  if (endpointType === "openai-video" && modality === "video") {
    return {
      endpointType,
      endpoint: endpointOverride || "/v1/video/generations",
      adapter: "openai-video-generation",
      protocolRoute: "openai_video",
      mediaChatAdapter: false,
      generationMode: "async_polling",
      manualOverride
    };
  }
  if (endpointType === "gemini") {
    // Gemini generateContent covers text and image media. Video generation uses
    // a long-running operation contract and must be advertised separately.
    if (modality === "video") return null;
    return {
      endpointType,
      endpoint: endpointOverride || "/v1beta/models/{{model}}:generateContent",
      adapter: "gemini-generate-content",
      protocolRoute: "gemini",
      mediaChatAdapter: false,
      generationMode: "sync_result",
      manualOverride
    };
  }
  return null;
}

function endpointTypeFromOverride(override: Record<string, unknown>) {
  const explicit = normalizeProviderEndpointTypes(
    override.endpointType ?? override.selectedEndpointType
  )[0];
  if (explicit) return explicit;

  const protocolRoute = String(override.protocolRoute || "").trim().toLowerCase();
  if (protocolRoute === "openai_chat" || protocolRoute === "openai_chat_media") return "openai";
  if (protocolRoute === "image_generation" || protocolRoute === "openai_image_generation") return "image-generation";
  if (protocolRoute === "openai_video") return "openai-video";
  if (protocolRoute === "gemini" || protocolRoute === "gemini_media") return "gemini";

  const endpoint = String(override.chatEndpoint || override.createEndpoint || override.endpoint || "").trim().toLowerCase();
  if (/\/chat\/completions(?:$|\?)/.test(endpoint)) return "openai";
  if (/\/images\/generations(?:$|\?)/.test(endpoint)) return "image-generation";
  if (/\/video\/generations(?:$|\?|\/)/.test(endpoint)) return "openai-video";
  if (/\/v1beta\/models\//.test(endpoint) || /:generatecontent(?:$|\?)/.test(endpoint)) return "gemini";
  return undefined;
}

function endpointOverrideValue(override: Record<string, unknown>) {
  for (const value of [override.chatEndpoint, override.createEndpoint, override.endpoint]) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

export function selectProviderEndpointRoute(input: {
  modality: ProviderModelModality;
  endpointTypes: unknown;
  schema?: unknown;
}): ProviderEndpointRoute | null {
  const schema = record(input.schema);
  const overrides = [
    record(schema.endpointRoutingOverride),
    record(schema.newApi),
    record(schema.runtime),
    record(schema.providerRuntime)
  ];
  for (const override of overrides) {
    const overrideType = endpointTypeFromOverride(override);
    if (!overrideType) continue;
    const route = routeForEndpointType(
      overrideType,
      input.modality,
      true,
      endpointOverrideValue(override)
    );
    if (route) return route;
  }

  const endpointTypes = normalizeProviderEndpointTypes(input.endpointTypes);
  const priorities: Record<ProviderModelModality, ProviderEndpointType[]> = {
    text: ["openai", "gemini"],
    image: ["image-generation", "openai", "gemini"],
    video: ["openai-video", "openai", "gemini"]
  };
  for (const endpointType of priorities[input.modality]) {
    if (!endpointTypes.includes(endpointType)) continue;
    const route = routeForEndpointType(endpointType, input.modality);
    if (route) return route;
  }
  return null;
}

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
  return {
    upstreamModelName,
    familyKey,
    familyName,
    variantName,
    modality,
    nodeType,
    endpointPolicy: providerCatalogEndpointPolicy(upstreamModelName, modality)
  };
}

const NATIVE_IMAGE_ENDPOINT_MODELS = new Set([
  "camel.grok-imagine-image-pro",
  "camel.kling-image",
  "camel.mj_imagine",
  "sidcloud.Qwen-Image-2.0",
  "sidcloud.doubao-image",
  "sidcloud.jimeng-image-5.0",
  "sidcloud.kling-image",
  "sidcloud.kling-image-v2",
  "sub2api.gpt-image-2",
  "tuzi.grok-imagine-image-pro"
]);

const CHAT_MEDIA_ENDPOINT_MODELS = new Set([
  "sidcloud.nano-banana",
  "tuzi.gpt-image-2",
  "tuzi.nano-banana-2",
  "weai.gemini-3-pro-image",
  "weai.gemini-3-pro-image-preview",
  "weai.gemini-3.0-pro-image",
  "weai.gemini-3.0-pro-image-preview",
  "weai.gemini-3.1-flash-image",
  "weai.gemini-3.1-flash-image-preview",
  "xiaoji.gemini-2.5-flash-image",
  "xiaoji.gemini-3.1-flash-image",
  "xiaoji.gemini-3.1-flash-lite-image"
]);

export function providerCatalogEndpointPolicy(
  upstreamModelName: string,
  modality: ProviderModelModality
): ProviderModelEndpointPolicy {
  if (modality === "text") {
    return {
      endpointType: "openai",
      endpoint: "/v1/chat/completions",
      source: "provider_protocol_contract",
      confidence: "contract"
    };
  }
  if (modality === "video") {
    return {
      endpointType: "openai",
      endpoint: "/v1/chat/completions",
      source: "upstream_model_metadata",
      confidence: "declared"
    };
  }
  if (NATIVE_IMAGE_ENDPOINT_MODELS.has(upstreamModelName)) {
    return {
      endpointType: "image-generation",
      endpoint: "/v1/images/generations",
      source: upstreamModelName === "sub2api.gpt-image-2"
        ? "newapi_token_log"
        : "provider_protocol_contract",
      confidence: upstreamModelName === "sub2api.gpt-image-2" ? "observed" : "contract"
    };
  }
  if (CHAT_MEDIA_ENDPOINT_MODELS.has(upstreamModelName)) {
    return {
      endpointType: "openai",
      endpoint: "/v1/chat/completions",
      source: upstreamModelName === "tuzi.gpt-image-2"
        ? "newapi_token_log"
        : "provider_family_contract",
      confidence: upstreamModelName === "tuzi.gpt-image-2" ? "observed" : "contract"
    };
  }
  throw new Error(`Endpoint policy missing for image model ${upstreamModelName}`);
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
