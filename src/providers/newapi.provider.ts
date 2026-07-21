import { GenerationProviderConfigModel } from "../models/index.js";
import { env } from "../config/env.js";
import {
  GENERATION_PROVIDER_POLL_TIMEOUT_MS,
  GENERATION_PROVIDER_REQUEST_TIMEOUT_MS
} from "../config/generationTimeouts.js";
import { ApiError } from "../utils/apiError.js";
import { createGenerationObjectKey, putObjectToOss } from "./storage.provider.js";

export type NewApiGenerationInput = {
  taskId: string;
  toolKey: string;
  prompt: string;
  params: Record<string, unknown>;
  inputAssets?: Array<{
    id?: string;
    url: string;
    type?: string;
    mimeType?: string;
  }>;
  inputAssetSlots?: Record<string, Array<{
    id?: string;
    url: string;
    type?: string;
    mimeType?: string;
  }>>;
  resultCount: 1;
};

export type NewApiAttemptResult = {
  ok: boolean;
  pending?: boolean;
  providerMode?: "sync" | "async";
  providerKey?: string;
  requestId?: string;
  model?: string;
  attempt: number;
  upstreamJobId?: string;
  pollingUrl?: string;
  requestPayload?: unknown;
  responsePayload?: unknown;
  upstreamHttpStatus?: number;
  upstreamStatus?: string;
  resultSourceUrl?: string;
  resultDownloadFailed?: boolean;
  retryable?: boolean;
  resultUrls?: string[];
  resultFiles?: Array<{
    url: string;
    ossKey: string;
    mimeType: string;
    size: number;
    type: "image" | "video" | "audio" | "file";
  }>;
  coverUrl?: string;
  error?: string;
};

type ProviderConfig = {
  apiKey?: string;
  baseUrl?: string;
  endpoint?: string;
  healthEndpoint?: string;
  healthMethod?: string;
  method?: string;
  model?: string;
  modelMap?: Record<string, string>;
  timeoutMs?: number;
  requestTemplate?: Record<string, unknown>;
  responseUrlPath?: string;
  resultUrlPath?: string;
  createEndpoint?: string;
  pollEndpoint?: string;
  pollUrlPath?: string;
  generationMode?: "sync_result" | "async_polling";
  taskIdPath?: string;
  statusPath?: string;
  pendingStatuses?: string[];
  successStatuses?: string[];
  failedStatuses?: string[];
  nodeType?: string;
  modality?: string;
  capabilityKey?: string;
  endpointType?: string;
  endpointTypes?: string[];
  supportedEndpointTypes?: string[];
  supported_endpoint_types?: string[];
  protocolRoute?: string;
  mediaChatAdapter?: boolean;
  chatEndpoint?: string;
  headers?: Record<string, string>;
};

type GeneratedPayload = {
  bytes: Buffer;
  contentType: string;
};

type ResultDownloadOptions = {
  authorizationHeader?: string;
  baseUrl?: string;
};

const MAX_NEWAPI_ATTEMPTS = 5;

export type NewApiProviderTestOptions = {
  dryRun?: boolean;
  model?: string;
  prompt?: string;
  toolKey?: string;
  params?: Record<string, unknown>;
  inputAssets?: NewApiGenerationInput["inputAssets"];
  inputAssetSlots?: NewApiGenerationInput["inputAssetSlots"];
};

export type NewApiProviderTestResult = {
  ok: boolean;
  mode: "dry_run" | "health_endpoint";
  providerKey?: string;
  providerName?: string;
  model?: string;
  method?: string;
  endpoint?: string;
  healthEndpoint?: string;
  baseUrlOrigin?: string;
  timeoutMs?: number;
  hasApiKey?: boolean;
  requestPreview?: unknown;
  statusCode?: number;
  error?: string;
};

export async function getEnabledNewApiProviders() {
  return GenerationProviderConfigModel.find({
    provider: "newapi",
    enabled: true,
    deletedAt: null
  }).sort({ sort: 1 }).lean();
}

function configuredMaxAttempts(provider: any) {
  const value = Number(provider?.maxAttempts);
  if (!Number.isFinite(value) || value <= 0) return MAX_NEWAPI_ATTEMPTS;
  return Math.min(MAX_NEWAPI_ATTEMPTS, Math.max(1, Math.floor(value)));
}

function resolveMaxAttempts(providers: any[]) {
  return Math.min(
    MAX_NEWAPI_ATTEMPTS,
    Math.max(1, Math.min(...providers.map((provider) => configuredMaxAttempts(provider))))
  );
}

function asConfig(provider: any): ProviderConfig {
  return (provider?.configEncrypted || {}) as ProviderConfig;
}

function trimSlash(value: string) {
  return value.replace(/\/+$/, "");
}

function joinUrl(baseUrl: string, endpoint = "/v1/images/generations") {
  if (/^https?:\/\//.test(endpoint)) return endpoint;
  const normalizedBaseUrl = trimSlash(baseUrl);
  const normalizedEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  if (normalizedBaseUrl.endsWith("/v1") && normalizedEndpoint.startsWith("/v1/")) {
    return `${normalizedBaseUrl}${normalizedEndpoint.slice(3)}`;
  }
  if (normalizedBaseUrl.endsWith("/v1") && normalizedEndpoint.startsWith("/v1beta/")) {
    return `${normalizedBaseUrl.slice(0, -3)}${normalizedEndpoint}`;
  }
  return `${normalizedBaseUrl}${normalizedEndpoint}`;
}

function safeOrigin(url: string) {
  try {
    return new URL(url).origin;
  } catch {
    return trimSlash(url);
  }
}

function stringList(value: unknown, fallback: string[]) {
  if (!Array.isArray(value)) return fallback;
  const list = value.map((item) => String(item).trim()).filter(Boolean);
  return list.length ? list : fallback;
}

function isVideoConfig(config: ProviderConfig) {
  return (
    config.modality === "video" ||
    String(config.nodeType || "").includes("video") ||
    String(config.capabilityKey || "").includes("video")
  );
}

function resolveGenerationMode(config: ProviderConfig) {
  if (config.generationMode === "async_polling" || config.generationMode === "sync_result") {
    return config.generationMode;
  }
  return isVideoConfig(config) ? "async_polling" : "sync_result";
}

type NewApiEndpointType = "openai" | "image-generation" | "openai-video" | "gemini" | "custom";

function normalizeEndpointType(value: unknown): NewApiEndpointType | undefined {
  const normalized = String(value || "").trim().toLowerCase().replace(/_/g, "-");
  if (normalized === "openai" || normalized === "chat" || normalized === "chat-completions") return "openai";
  if (normalized === "image-generation" || normalized === "images") return "image-generation";
  if (normalized === "openai-video" || normalized === "video-generation" || normalized === "videos") return "openai-video";
  if (normalized === "gemini" || normalized === "google-gemini") return "gemini";
  if (normalized === "custom") return "custom";
  return undefined;
}

function resolveEndpointType(config: ProviderConfig): NewApiEndpointType {
  const protocolRoute = String(config.protocolRoute || "").trim().toLowerCase();
  if (protocolRoute === "openai_chat_media" || protocolRoute === "openai_chat") return "openai";
  if (protocolRoute === "image_generation" || protocolRoute === "openai_image_generation") return "image-generation";
  if (protocolRoute === "openai_video") return "openai-video";
  if (protocolRoute === "gemini_media" || protocolRoute === "gemini") return "gemini";
  const explicit = normalizeEndpointType(config.endpointType);
  if (explicit) return explicit;
  if (config.mediaChatAdapter === true) return "openai";
  const advertised = [
    ...(Array.isArray(config.endpointTypes) ? config.endpointTypes : []),
    ...(Array.isArray(config.supportedEndpointTypes) ? config.supportedEndpointTypes : []),
    ...(Array.isArray(config.supported_endpoint_types) ? config.supported_endpoint_types : [])
  ].map(normalizeEndpointType).filter((item): item is NewApiEndpointType => Boolean(item));
  if (isVideoConfig(config)) {
    if (advertised.includes("openai-video")) return "openai-video";
    if (advertised.includes("openai")) return "openai";
    if (advertised.includes("gemini")) return "gemini";
  } else {
    if (advertised.includes("image-generation")) return "image-generation";
    if (advertised.includes("openai")) return "openai";
    if (advertised.includes("gemini")) return "gemini";
  }
  if (config.endpoint || config.createEndpoint) return "custom";
  return isVideoConfig(config) ? "openai-video" : "image-generation";
}

function resolveCreateEndpoint(config: ProviderConfig, model?: string) {
  const endpointType = resolveEndpointType(config);
  // The endpoint advertised by the model is authoritative. This also overrides
  // stale modality-derived endpoints persisted before endpoint metadata existed.
  if (endpointType === "openai") return config.chatEndpoint || "/v1/chat/completions";
  const endpoint = endpointType === "image-generation"
    ? config.endpoint || "/v1/images/generations"
    : endpointType === "openai-video"
      ? config.createEndpoint || config.endpoint || "/v1/video/generations"
      : endpointType === "gemini"
        ? config.endpoint || "/v1beta/models/{{model}}:generateContent"
        : config.createEndpoint || config.endpoint || (
          resolveGenerationMode(config) === "async_polling" ? "/v1/video/generations" : "/v1/images/generations"
        );
  return model ? renderEndpointTemplate(endpoint, { model }) : endpoint;
}

function resolvePollEndpoint(config: ProviderConfig) {
  return config.pollEndpoint || "/v1/video/generations/{{task_id}}";
}

function normalizeStatus(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

function pendingStatuses(config: ProviderConfig) {
  return stringList(config.pendingStatuses, ["queued", "pending", "processing", "running", "in_progress", "created"]);
}

function successStatuses(config: ProviderConfig) {
  return stringList(config.successStatuses, ["success", "succeeded", "completed", "complete", "done"]);
}

function failedStatuses(config: ProviderConfig) {
  return stringList(config.failedStatuses, ["failed", "failure", "error", "cancelled", "canceled", "expired"]);
}

function secondsFromDuration(value: unknown) {
  const match = String(value || "").match(/\d+(?:\.\d+)?/);
  if (!match) return undefined;
  const seconds = Number(match[0]);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

function ratioToImageSize(ratio?: unknown) {
  const text = String(ratio || "");
  if (text === "4:3") return "1365x1024";
  if (text === "9:16") return "1024x1792";
  if (text === "16:9") return "1792x1024";
  if (text === "3:4") return "1024x1365";
  return "1024x1024";
}

function normalizeVideoQuality(value: unknown) {
  const match = String(value || "").trim().toLowerCase().match(/^(480|720|1080)p$/);
  return match ? `${match[1]}P` : "";
}

function parseRatioParts(value: unknown) {
  const match = String(value || "").trim().match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
  if (!match) return { width: 16, height: 9 };
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 16, height: 9 };
  }
  return { width, height };
}

function even(value: number) {
  const rounded = Math.round(value);
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

function videoSizeFromQuality(ratio: unknown, resolution: unknown) {
  const quality = normalizeVideoQuality(resolution);
  if (!quality) return undefined;
  const base = Number(quality.replace("P", ""));
  const parts = parseRatioParts(ratio);
  if (parts.width >= parts.height) {
    const height = base;
    const width = even((height * parts.width) / parts.height);
    return { size: `${width}x${height}`, width, height, quality };
  }
  const width = base;
  const height = even((width * parts.height) / parts.width);
  return { size: `${width}x${height}`, width, height, quality };
}

function normalizeResolution(value: unknown) {
  const text = String(value || "").trim().toLowerCase().replace(/[×*]/g, "x");
  const match = text.match(/^(\d{2,5})x(\d{2,5})$/);
  if (!match) return undefined;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height)) return undefined;
  if (width < 64 || height < 64 || width > 8192 || height > 8192) return undefined;
  return {
    size: `${Math.floor(width)}x${Math.floor(height)}`,
    width: Math.floor(width),
    height: Math.floor(height)
  };
}

function resolveImageSize(params: Record<string, unknown>) {
  return (
    videoSizeFromQuality(params.ratio, params.resolution || params.size) ||
    normalizeResolution(params.resolution || params.size) ||
    normalizeResolution(ratioToImageSize(params.ratio))!
  );
}

function resolveModel(config: ProviderConfig, params: Record<string, unknown>) {
  const requested = String(params.model || "");
  return (requested && config.modelMap?.[requested]) || config.model || requested || "gpt-image-1";
}

function uniqueInputAssetUrls(input: NewApiGenerationInput) {
  const urls = [
    ...(input.inputAssets || []).map((asset) => asset.url),
    ...Object.values(input.inputAssetSlots || {}).flatMap((assets) => assets.map((asset) => asset.url))
  ].map((url) => String(url || "").trim()).filter(Boolean);
  return [...new Set(urls)];
}

function googleImageSize(params: Record<string, unknown>, actualSize: string) {
  const explicit = String(params.imageSize || params.image_size || "").trim().toUpperCase();
  if (["1K", "2K", "4K"].includes(explicit)) return explicit;
  const dimensions = normalizeResolution(params.resolution || params.size) || normalizeResolution(actualSize);
  const longestSide = Math.max(dimensions?.width || 1024, dimensions?.height || 1024);
  if (longestSide >= 3072) return "4K";
  if (longestSide >= 1536) return "2K";
  return "1K";
}

function isNanoOrGeminiImageModel(model: string, config: ProviderConfig) {
  if (expectedAssetTypeFromConfig(config) !== "image") return false;
  return /(nano[-_. ]?banana|gemini)/i.test(model);
}

function buildOpenAiMediaRequestBody(
  input: NewApiGenerationInput,
  config: ProviderConfig,
  model: string,
  inputAssetUrls: string[],
  imageSize: ReturnType<typeof resolveImageSize>
) {
  const content = inputAssetUrls.length
    ? [
      { type: "text", text: input.prompt },
      ...inputAssetUrls.map((url) => ({ type: "image_url", image_url: { url } }))
    ]
    : input.prompt;
  const body: Record<string, unknown> = {
    model,
    messages: [{ role: "user", content }],
    stream: false
  };
  if (isNanoOrGeminiImageModel(model, config)) {
    body.extra_body = {
      google: {
        image_config: {
          aspect_ratio: String(input.params.ratio || "1:1"),
          image_size: googleImageSize(input.params, imageSize.size)
        }
      }
    };
  }
  return body;
}

function buildGeminiMediaRequestBody(
  input: NewApiGenerationInput,
  config: ProviderConfig,
  imageSize: ReturnType<typeof resolveImageSize>
) {
  const seen = new Set<string>();
  const assets = [
    ...(input.inputAssets || []),
    ...Object.values(input.inputAssetSlots || {}).flat()
  ].filter((asset) => {
    const url = String(asset.url || "").trim();
    if (!url || seen.has(url)) return false;
    seen.add(url);
    return true;
  });
  const expectedType = expectedAssetTypeFromConfig(config);
  const parts: Array<Record<string, unknown>> = [
    { text: input.prompt },
    ...assets.map((asset) => ({
      fileData: {
        fileUri: asset.url,
        mimeType: asset.mimeType || inferContentTypeFromUrl(asset.url)
      }
    }))
  ];
  const generationConfig: Record<string, unknown> = {
    responseModalities: ["TEXT", expectedType === "video" ? "VIDEO" : "IMAGE"]
  };
  if (expectedType === "image") {
    generationConfig.imageConfig = {
      aspectRatio: String(input.params.ratio || "1:1"),
      imageSize: googleImageSize(input.params, imageSize.size)
    };
  }
  return {
    contents: [{ role: "user", parts }],
    generationConfig
  };
}

function replaceTemplate(value: unknown, context: Record<string, unknown>): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => replaceTemplate(item, context));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, replaceTemplate(item, context)])
    );
  }
  if (typeof value !== "string") return value;
  const whole = value.match(/^\{\{([^}]+)\}\}$/);
  if (whole) return valueAtPath(context, whole[1].trim()) ?? context[whole[1].trim()];
  return value.replace(/\{\{([^}]+)\}\}/g, (_match, key) => {
    const path = String(key).trim();
    const resolved = valueAtPath(context, path) ?? context[path];
    return resolved === undefined || resolved === null ? "" : String(resolved);
  });
}

function buildRequestBody(input: NewApiGenerationInput, config: ProviderConfig, model: string) {
  const inputAssetUrls = uniqueInputAssetUrls(input);
  const assetSlots = Object.fromEntries(
    Object.entries(input.inputAssetSlots || {}).map(([slotKey, assets]) => [
      slotKey,
      {
        ...(assets[0] || {}),
        items: assets,
        urls: assets.map((asset) => asset.url).filter(Boolean)
      }
    ])
  );
  const imageSize = resolveImageSize(input.params);
  const duration = secondsFromDuration(input.params.duration);
  const quality = (imageSize as { quality?: string }).quality || normalizeVideoQuality(input.params.resolution || input.params.size);
  const requestedResolution = quality || imageSize.size;
  const context = {
    ...input.params,
    taskId: input.taskId,
    toolKey: input.toolKey,
    prompt: input.prompt,
    model,
    count: input.resultCount,
    resolution: requestedResolution,
    actualResolution: imageSize.size,
    size: imageSize.size,
    width: imageSize.width,
    height: imageSize.height,
    quality,
    duration,
    assetSlots,
    inputAssetSlots: assetSlots,
    inputImageUrl: inputAssetUrls[0],
    inputAssetUrls
  };
  if (config.requestTemplate) {
    return replaceTemplate(config.requestTemplate, context);
  }
  if (resolveEndpointType(config) === "openai") {
    return buildOpenAiMediaRequestBody(input, config, model, inputAssetUrls, imageSize);
  }
  if (resolveEndpointType(config) === "gemini") {
    return buildGeminiMediaRequestBody(input, config, imageSize);
  }
  if (resolveGenerationMode(config) === "async_polling") {
    return {
      model,
      prompt: input.prompt,
      n: input.resultCount,
      response_format: "url",
      width: imageSize.width,
      height: imageSize.height,
      resolution: requestedResolution,
      aspect_ratio: input.params.ratio,
      ...(duration ? { duration } : {}),
      ...(inputAssetUrls.length ? {
        input_images: inputAssetUrls,
        image_urls: inputAssetUrls,
        image: inputAssetUrls[0],
        image_url: inputAssetUrls[0],
        input_image: inputAssetUrls[0],
        input_image_url: inputAssetUrls[0]
      } : {}),
      metadata: {
        toolKey: input.toolKey,
        style: input.params.style,
        ratio: input.params.ratio,
        resolution: requestedResolution,
        actualResolution: imageSize.size
      }
    };
  }
  return {
    model,
    prompt: input.prompt,
    n: input.resultCount,
    size: imageSize.size,
    response_format: "url",
    ...(inputAssetUrls.length ? {
      input_images: inputAssetUrls,
      image_urls: inputAssetUrls,
      image: inputAssetUrls[0],
      image_url: inputAssetUrls[0]
    } : {})
  };
}

function valueAtPath(source: unknown, path?: string): unknown {
  if (!path) return undefined;
  return path.split(".").reduce((current: any, segment) => {
    if (current === undefined || current === null) return undefined;
    if (/^\d+$/.test(segment)) return current[Number(segment)];
    return current[segment];
  }, source as any);
}

const directResultUrlKeys = ["video_url", "image_url", "file_url", "download_url", "output_url", "url"];
const fallbackResultUrlKeys = ["result_url", "cover_url", "coverUrl"];
const nonResultUrlKeyFragments = [
  "conversation",
  "chat",
  "poll",
  "callback",
  "redirect",
  "webhook",
  "login",
  "auth",
  "homepage",
  "dashboard",
  "browser"
];

function normalizeExtractedUrl(value: string) {
  const normalized = value.trim()
    .replace(/&amp;/g, "&")
    .replace(/&#38;/g, "&")
    .replace(/&quot;/g, "\"");
  return /^https?:\/\//.test(normalized) ? normalized : undefined;
}

function embeddedHttpUrls(value: string) {
  const decoded = value.replace(/&amp;/g, "&").replace(/&#38;/g, "&").replace(/&quot;/g, "\"");
  const urls: string[] = [];
  const markdownPattern = /!?\[[^\]]*\]\((https?:\/\/[^\s<>]+?)\)/gi;
  for (const match of decoded.matchAll(markdownPattern)) {
    if (match[1]) urls.push(match[1]);
  }
  const httpPattern = /https?:\/\/[^\s<>"'`\])}]+/gi;
  for (const match of decoded.matchAll(httpPattern)) {
    if (match[0]) urls.push(match[0]);
  }
  return [...new Set(urls.map((url) => url.replace(/[.,;:!?]+$/, "")))];
}

function embeddedDataUrls(value: string) {
  return [...value.matchAll(/data:(image|video)\/[a-z0-9.+-]+;base64,[a-z0-9+/_=-]+/gi)]
    .map((match) => match[0]);
}

function isLikelyNonResultUrlKey(keyHint?: string) {
  const key = String(keyHint || "").toLowerCase();
  if (!key) return false;
  if (key === "download_url" || key === "output_url" || key === "file_url" || key === "video_url" || key === "image_url") {
    return false;
  }
  return nonResultUrlKeyFragments.some((fragment) => key.includes(fragment));
}

function isLikelyNonResultUrl(url: string) {
  const lowerUrl = url.toLowerCase();
  return (
    /\/chat(\/|\?|#|$)/.test(lowerUrl) ||
    /\/conversation(\/|\?|#|$)/.test(lowerUrl) ||
    lowerUrl.includes("conversation_url") ||
    lowerUrl.includes("poll_url") ||
    lowerUrl.includes("callback_url") ||
    lowerUrl.includes("redirect_uri")
  );
}

function scoreResultUrl(url: string, keyHint?: string, depth = 0) {
  const key = String(keyHint || "").toLowerCase();
  const lowerUrl = url.toLowerCase();
  let score = 0;

  if (key === "video_url") score += 1000;
  else if (key === "image_url") score += 950;
  else if (key === "file_url" || key === "download_url" || key === "output_url") score += 900;
  else if (key === "url") score += 800;
  else if (key === "result_url") score += 350;
  else if (key === "cover_url" || key === "coverurl") score += 120;
  else score += 500;

  if (/\.(mp4|mov|webm)(\?|#|$)/.test(lowerUrl) || lowerUrl.includes("mime_type=video_")) score += 220;
  if (/\.(png|jpg|jpeg|webp|gif)(\?|#|$)/.test(lowerUrl)) score += 180;
  if (/\/v1\/videos\/[^/]+\/content(\?|#|$)?/.test(lowerUrl)) score -= 650;
  if (key === "result_url" && /\/content(\?|#|$)?/.test(lowerUrl)) score -= 250;
  return score - depth * 5;
}

function collectUrlCandidates(
  value: unknown,
  candidates: Array<{ url: string; score: number; order: number }>,
  keyHint?: string,
  depth = 0
) {
  if (!value) return undefined;
  if (typeof value === "string") {
    if (isLikelyNonResultUrlKey(keyHint)) return undefined;
    const urls = [normalizeExtractedUrl(value), ...embeddedHttpUrls(value)].filter((url): url is string => Boolean(url));
    for (const url of [...new Set(urls)]) {
      if (!isLikelyNonResultUrl(url)) {
        candidates.push({
          url,
          score: scoreResultUrl(url, keyHint, depth),
          order: candidates.length
        });
      }
    }
    return undefined;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectUrlCandidates(item, candidates, keyHint, depth + 1);
    }
    return undefined;
  }
  if (typeof value === "object") {
    const object = value as Record<string, unknown>;
    for (const key of [...directResultUrlKeys, ...fallbackResultUrlKeys]) {
      collectUrlCandidates(object[key], candidates, key, depth + 1);
    }
    for (const [key, item] of Object.entries(object)) {
      if (directResultUrlKeys.includes(key) || fallbackResultUrlKeys.includes(key)) continue;
      collectUrlCandidates(item, candidates, key, depth + 1);
    }
  }
  return undefined;
}

function findFirstUrl(value: unknown): string | undefined {
  const candidates: Array<{ url: string; score: number; order: number }> = [];
  collectUrlCandidates(value, candidates);
  candidates.sort((left, right) => right.score - left.score || left.order - right.order);
  return candidates[0]?.url;
}

function normalizePollingEndpoint(value: unknown) {
  const text = String(value || "").trim().replace(/&amp;/g, "&").replace(/&#38;/g, "&");
  if (!text) return "";
  if (/^https?:\/\//.test(text) || text.startsWith("/")) return text;
  return "";
}

function pollingUrl(baseUrl: string, endpoint: string) {
  return /^https?:\/\//.test(endpoint) ? endpoint : joinUrl(baseUrl, endpoint);
}

function hasExplicitPollUrlPath(config: ProviderConfig) {
  return Boolean(String(config.pollUrlPath || "").trim());
}

function pollingEndpointMatchesJob(endpoint: unknown, upstreamJobId: unknown) {
  const id = String(upstreamJobId || "").trim();
  if (!id) return false;
  const text = String(endpoint || "");
  if (text.includes(id)) return true;
  try {
    return decodeURIComponent(text).includes(id);
  } catch {
    return false;
  }
}

function resolvePollingUrlForJob(input: {
  baseUrl: string;
  config: ProviderConfig;
  providerEndpoint?: string;
  fallbackEndpoint?: string;
  upstreamJobId?: string;
}) {
  const providerEndpoint = normalizePollingEndpoint(input.providerEndpoint);
  const fallbackEndpoint = normalizePollingEndpoint(input.fallbackEndpoint);
  if (
    providerEndpoint &&
    (hasExplicitPollUrlPath(input.config) || pollingEndpointMatchesJob(providerEndpoint, input.upstreamJobId) || !fallbackEndpoint)
  ) {
    return pollingUrl(input.baseUrl, providerEndpoint);
  }
  if (fallbackEndpoint) return pollingUrl(input.baseUrl, fallbackEndpoint);
  return providerEndpoint ? pollingUrl(input.baseUrl, providerEndpoint) : undefined;
}

function parsedStructuredString(value: string): unknown {
  const fenced = value.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)?.[1];
  const candidate = fenced || (/^\s*[\[{]/.test(value) ? value : "");
  if (!candidate) return undefined;
  try {
    return JSON.parse(candidate);
  } catch {
    return undefined;
  }
}

function findFirstValueForKeys(value: unknown, keys: string[]): unknown {
  if (!value) return undefined;
  if (typeof value === "string") {
    const parsed = parsedStructuredString(value);
    return parsed ? findFirstValueForKeys(parsed, keys) : undefined;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findFirstValueForKeys(item, keys);
      if (found !== undefined && found !== null && found !== "") return found;
    }
    return undefined;
  }
  if (typeof value !== "object") return undefined;
  const object = value as Record<string, unknown>;
  for (const key of keys) {
    const found = object[key];
    if (found !== undefined && found !== null && found !== "") return found;
  }
  for (const item of Object.values(object)) {
    const found = findFirstValueForKeys(item, keys);
    if (found !== undefined && found !== null && found !== "") return found;
  }
  return undefined;
}

function extractPollingEndpoint(json: any, config: ProviderConfig) {
  return normalizePollingEndpoint(firstString(
    valueAtPath(json, config.pollUrlPath),
    json?.poll_url,
    json?.pollUrl,
    json?.data?.poll_url,
    json?.data?.pollUrl,
    json?.data?.data?.poll_url,
    json?.data?.data?.pollUrl,
    json?.result?.poll_url,
    json?.result?.pollUrl,
    findFirstValueForKeys(json?.choices, ["poll_url", "pollUrl", "polling_url", "pollingUrl"])
  ));
}

function findFirstBase64(value: unknown, allowBare = false): string | undefined {
  if (!value) return undefined;
  if (typeof value === "string") {
    const dataUrl = embeddedDataUrls(value)[0];
    if (dataUrl) return dataUrl;
    if (allowBare && value.length > 128 && /^[A-Za-z0-9+/=_-]+$/.test(value)) return value;
    const fencedJson = value.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)?.[1];
    const jsonCandidate = fencedJson || (/^\s*[\[{]/.test(value) ? value : "");
    if (jsonCandidate) {
      try {
        return findFirstBase64(JSON.parse(jsonCandidate));
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findFirstBase64(item, allowBare);
      if (found) return found;
    }
    return undefined;
  }
  if (typeof value === "object") {
    const object = value as Record<string, unknown>;
    const structuredMimeType = String(object.mimeType || object.mime_type || "").trim().toLowerCase();
    if (
      structuredMimeType &&
      /^(image|video)\/[a-z0-9.+-]+$/.test(structuredMimeType) &&
      typeof object.data === "string" &&
      object.data.length > 0 &&
      /^[A-Za-z0-9+/=_-]+$/.test(object.data)
    ) {
      return `data:${structuredMimeType};base64,${object.data}`;
    }
    const preferredKeys = ["b64_json", "base64", "image_base64", "video_base64", "data", "content"];
    for (const key of preferredKeys) {
      const found = findFirstBase64(object[key], true);
      if (found) return found;
    }
    for (const [key, item] of Object.entries(object)) {
      if (preferredKeys.includes(key)) continue;
      const found = findFirstBase64(item);
      if (found) return found;
    }
  }
  return undefined;
}

function firstString(...values: unknown[]) {
  for (const value of values) {
    const text = String(value || "").trim();
    if (text) return text;
  }
  return "";
}

function extractTaskId(json: any, config: ProviderConfig) {
  return firstString(
    valueAtPath(json, config.taskIdPath),
    json?.task_id,
    json?.taskId,
    json?.id,
    json?.data?.task_id,
    json?.data?.taskId,
    json?.data?.id,
    json?.result?.task_id,
    json?.result?.id,
    findFirstValueForKeys(json?.choices, ["task_id", "taskId", "job_id", "jobId"])
  );
}

function extractStatus(json: any, config: ProviderConfig) {
  return normalizeStatus(firstString(
    valueAtPath(json, config.statusPath),
    json?.status,
    json?.state,
    json?.data?.status,
    json?.data?.state,
    json?.result?.status,
    json?.result?.state,
    findFirstValueForKeys(json?.choices, ["status", "state"])
  ));
}

export function inspectNewApiMediaResponse(payload: unknown, config: Record<string, unknown> = {}) {
  const providerConfig = config as ProviderConfig;
  const configured = valueAtPath(payload, providerConfig.responseUrlPath || providerConfig.resultUrlPath);
  return {
    resultUrl: findFirstUrl(configured) || findFirstUrl(payload),
    base64: findFirstBase64(configured) || findFirstBase64(payload),
    taskId: extractTaskId(payload, providerConfig),
    status: extractStatus(payload, providerConfig),
    pollingEndpoint: extractPollingEndpoint(payload, providerConfig)
  };
}

function renderEndpointTemplate(template: string, values: Record<string, unknown>) {
  return String(replaceTemplate(template, values));
}

function extFromContentType(contentType: string) {
  if (contentType.includes("png")) return "png";
  if (contentType.includes("webp")) return "webp";
  if (contentType.includes("gif")) return "gif";
  if (contentType.includes("mp4")) return "mp4";
  if (contentType.includes("quicktime")) return "mov";
  if (contentType.includes("webm")) return "webm";
  return "jpg";
}

function inferContentTypeFromUrl(url: string) {
  const pathname = (() => {
    try {
      return new URL(url).pathname.toLowerCase();
    } catch {
      return url.toLowerCase();
    }
  })();
  if (pathname.endsWith(".png")) return "image/png";
  if (pathname.endsWith(".webp")) return "image/webp";
  if (pathname.endsWith(".gif")) return "image/gif";
  if (pathname.endsWith(".mp4")) return "video/mp4";
  if (pathname.endsWith(".mov")) return "video/quicktime";
  if (pathname.endsWith(".webm")) return "video/webm";
  if (pathname.endsWith(".jpg") || pathname.endsWith(".jpeg")) return "image/jpeg";
  return "application/octet-stream";
}

function normalizeResultContentType(contentType: string | null, url: string) {
  const normalized = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (!normalized || normalized === "application/octet-stream" || normalized === "binary/octet-stream") {
    return inferContentTypeFromUrl(url);
  }
  return normalized;
}

function sameOrigin(url: string, baseUrl?: string) {
  if (!baseUrl) return false;
  try {
    return new URL(url).origin === new URL(baseUrl).origin;
  } catch {
    return false;
  }
}

function assetTypeFromContentType(contentType: string): "image" | "video" | "audio" | "file" {
  if (contentType.startsWith("image/")) return "image";
  if (contentType.startsWith("video/")) return "video";
  if (contentType.startsWith("audio/")) return "audio";
  return "file";
}

function expectedAssetTypeFromConfig(config: ProviderConfig): "image" | "video" | "audio" | "file" {
  const modality = String(config.modality || "").toLowerCase();
  const nodeType = String(config.nodeType || "").toLowerCase();
  const capabilityKey = String(config.capabilityKey || "").toLowerCase();
  const text = `${modality} ${nodeType} ${capabilityKey}`;
  if (text.includes("video")) return "video";
  if (text.includes("audio")) return "audio";
  if (text.includes("image") || text.includes("vision")) return "image";
  return "image";
}

function assertExpectedResultContentType(contentType: string, expectedType: "image" | "video" | "audio" | "file") {
  if (expectedType === "file") return;
  const actualType = assetTypeFromContentType(contentType);
  if (actualType === expectedType) return;
  throw new ApiError(
    502,
    "NEWAPI_RESULT_CONTENT_TYPE_MISMATCH",
    `NewAPI result content type mismatch: expected ${expectedType}, got ${contentType || "unknown"}`,
    { retryable: true, action: "retry" }
  );
}

async function fetchGeneratedUrl(url: string): Promise<GeneratedPayload> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new ApiError(502, "NEWAPI_RESULT_DOWNLOAD_FAILED", "生成结果下载失败", { retryable: true, action: "retry" });
  }
  const contentType = response.headers.get("content-type") || "image/jpeg";
  const bytes = Buffer.from(await response.arrayBuffer());
  return { bytes, contentType };
}

async function fetchGeneratedUrlForUpload(url: string, options: ResultDownloadOptions = {}): Promise<GeneratedPayload> {
  const attempts: Array<Record<string, string> | undefined> = [undefined];
  if (options.authorizationHeader && sameOrigin(url, options.baseUrl)) {
    attempts.push({ authorization: options.authorizationHeader });
  }

  let lastStatus = 0;
  let lastStatusText = "";
  for (const headers of attempts) {
    const response = await fetch(url, headers ? { headers } : undefined);
    lastStatus = response.status;
    lastStatusText = response.statusText;
    if (!response.ok) continue;
    const contentType = normalizeResultContentType(response.headers.get("content-type"), url);
    const bytes = Buffer.from(await response.arrayBuffer());
    return { bytes, contentType };
  }

  throw new ApiError(
    502,
    "NEWAPI_RESULT_DOWNLOAD_FAILED",
    `生成结果下载失败：HTTP ${lastStatus || "unknown"} ${lastStatusText}`.trim(),
    { retryable: true, action: "retry" }
  );
}

function decodeGeneratedBase64(base64: string): GeneratedPayload {
  const normalized = base64.includes(",") ? base64.split(",").pop() || "" : base64;
  const dataUrlType = base64.match(/^data:([^;]+);base64,/)?.[1];
  return {
    bytes: Buffer.from(normalized, "base64"),
    contentType: dataUrlType || "image/png"
  };
}

async function buildUploadedResult(input: {
  taskId: string;
  resultUrl?: string;
  base64?: string;
  downloadOptions?: ResultDownloadOptions;
  expectedType?: "image" | "video" | "audio" | "file";
}) {
  if (!input.resultUrl && !input.base64) return undefined;
  const generated = input.resultUrl
    ? await fetchGeneratedUrlForUpload(input.resultUrl, input.downloadOptions)
    : decodeGeneratedBase64(input.base64!);
  assertExpectedResultContentType(generated.contentType, input.expectedType || "image");
  const ossKey = createGenerationObjectKey(input.taskId, 0, extFromContentType(generated.contentType));
  const uploaded = await putObjectToOss(ossKey, generated.bytes, generated.contentType);
  return {
    resultUrls: [uploaded.publicUrl],
    resultFiles: [{
      url: uploaded.publicUrl,
      ossKey: uploaded.ossKey,
      mimeType: generated.contentType,
      size: generated.bytes.byteLength,
      type: assetTypeFromContentType(generated.contentType)
    }],
    coverUrl: uploaded.publicUrl
  };
}

function resultDownloadFailureResult(input: {
  providerKey: string;
  requestId?: string;
  model: string;
  upstreamJobId?: string;
  upstreamStatus?: string;
  responsePayload: unknown;
  resultUrl?: string;
  error: unknown;
}): NewApiAttemptResult {
  const message = input.error instanceof Error ? input.error.message : "生成结果下载失败";
  const retryable = input.error instanceof ApiError ? input.error.retryable !== false : true;
  return {
    ok: false,
    pending: retryable,
    providerMode: "async",
    providerKey: input.providerKey,
    requestId: input.requestId || input.upstreamJobId,
    model: input.model,
    attempt: 1,
    upstreamJobId: input.upstreamJobId,
    upstreamStatus: input.upstreamStatus,
    responsePayload: input.responsePayload,
    resultSourceUrl: input.resultUrl,
    resultDownloadFailed: true,
    retryable,
    error: message
  };
}

async function callProvider(input: NewApiGenerationInput, provider: any, attempt: number): Promise<NewApiAttemptResult> {
  const config = asConfig(provider);
  const apiKey = config.apiKey || env.NEWAPI_API_KEY || env.NEWAPI_KEYS?.split(",").find(Boolean);
  const baseUrl = config.baseUrl || env.NEWAPI_BASE_URL;
  if (!apiKey || !baseUrl) {
    return {
      ok: false,
      providerKey: provider.key,
      attempt,
      error: "NewAPI 渠道缺少 apiKey 或 baseUrl"
    };
  }

  const model = resolveModel(config, input.params);
  const body = buildRequestBody(input, config, model);
  const generationMode = resolveGenerationMode(config);
  const endpoint = resolveCreateEndpoint(config, model);
  const requestTimeoutMs = config.timeoutMs || GENERATION_PROVIDER_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
  try {
    const response = await fetch(joinUrl(baseUrl, endpoint), {
      method: config.method || "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        ...(config.headers || {})
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const requestId = response.headers.get("x-request-id") || response.headers.get("request-id") || undefined;
    const text = await response.text();
    let json: any = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      return {
        ok: false,
        providerKey: provider.key,
        requestId,
        model,
        attempt,
        requestPayload: body,
        responsePayload: { rawText: text.slice(0, 4096) },
        upstreamHttpStatus: response.status,
        error: `NewAPI HTTP ${response.status}: 响应不是合法 JSON`
      };
    }
    if (!response.ok) {
      const upstreamMessage = json?.error?.message || json?.message || "上游请求失败";
      return {
        ok: false,
        providerKey: provider.key,
        requestId,
        model,
        attempt,
        requestPayload: body,
        responsePayload: json,
        upstreamHttpStatus: response.status,
        error: `NewAPI HTTP ${response.status}: ${upstreamMessage}`
      };
    }

    const configuredUrl = valueAtPath(json, config.responseUrlPath || config.resultUrlPath);
    const resultUrl = findFirstUrl(configuredUrl) || findFirstUrl(json);
    const base64 = findFirstBase64(configuredUrl) || findFirstBase64(json);
    const downloadOptions = { authorizationHeader: `Bearer ${apiKey}`, baseUrl };
    const expectedType = expectedAssetTypeFromConfig(config);
    const upstreamJobId = extractTaskId(json, config);
    const upstreamStatus = extractStatus(json, config);
    const providerPollingEndpoint = extractPollingEndpoint(json, config);
    const chatReturnedAsyncJob = resolveEndpointType(config) === "openai" && !resultUrl && !base64 && Boolean(
      upstreamJobId || providerPollingEndpoint || pendingStatuses(config).includes(upstreamStatus)
    );
    if (generationMode === "async_polling" || chatReturnedAsyncJob) {
      const fallbackPollingEndpoint = upstreamJobId
        ? renderEndpointTemplate(resolvePollEndpoint(config), {
          task_id: upstreamJobId,
          taskId: upstreamJobId,
          id: upstreamJobId
        })
        : "";
      const resolvedPollingUrl = resolvePollingUrlForJob({
        baseUrl,
        config,
        providerEndpoint: providerPollingEndpoint,
        fallbackEndpoint: fallbackPollingEndpoint,
        upstreamJobId
      });
      if (failedStatuses(config).includes(upstreamStatus)) {
        return {
          ok: false,
          providerMode: "async",
          providerKey: provider.key,
          requestId: requestId || upstreamJobId,
          model,
          attempt,
          upstreamJobId,
          upstreamStatus,
          requestPayload: body,
          responsePayload: json,
          error: json?.error?.message || json?.message || `NewAPI async task failed: ${upstreamStatus}`
        };
      }
      if (upstreamStatus && pendingStatuses(config).includes(upstreamStatus)) {
        if (!upstreamJobId && !resolvedPollingUrl) {
          return {
            ok: false,
            providerMode: "async",
            providerKey: provider.key,
            requestId,
            model,
            attempt,
            requestPayload: body,
            responsePayload: json,
            upstreamStatus,
            error: "NewAPI async response missing task_id"
          };
        }
        return {
          ok: false,
          pending: true,
          providerMode: "async",
          providerKey: provider.key,
          requestId: requestId || upstreamJobId,
          model,
          attempt,
          upstreamJobId,
          upstreamStatus,
          pollingUrl: resolvedPollingUrl,
          requestPayload: body,
          responsePayload: json
        };
      }
      let uploaded;
      try {
        uploaded = await buildUploadedResult({ taskId: input.taskId, resultUrl, base64, downloadOptions, expectedType });
      } catch (error) {
        if (upstreamJobId) {
          return resultDownloadFailureResult({
            providerKey: provider.key,
            requestId: requestId || upstreamJobId,
            model,
            upstreamJobId,
            upstreamStatus,
            responsePayload: json,
            resultUrl,
            error
          });
        }
        return {
          ok: false,
          providerMode: "async",
          providerKey: provider.key,
          requestId,
          model,
          attempt,
          upstreamStatus,
          responsePayload: json,
          resultSourceUrl: resultUrl,
          resultDownloadFailed: true,
          retryable: error instanceof ApiError ? error.retryable !== false : true,
          error: error instanceof Error ? error.message : "生成结果下载失败"
        };
      }
      if (uploaded) {
        return {
          ok: true,
          providerMode: "async",
          providerKey: provider.key,
          requestId: requestId || upstreamJobId,
          model,
          attempt,
          upstreamJobId,
          upstreamStatus,
          requestPayload: body,
          responsePayload: json,
          ...uploaded
        };
      }
      if (successStatuses(config).includes(upstreamStatus)) {
        return {
          ok: false,
          providerMode: "async",
          providerKey: provider.key,
          requestId: requestId || upstreamJobId,
          model,
          attempt,
          upstreamJobId,
          upstreamStatus,
          requestPayload: body,
          responsePayload: json,
          error: "NewAPI async task completed without result url"
        };
      }
      if (!upstreamJobId) {
        return {
          ok: false,
          providerMode: "async",
          providerKey: provider.key,
          requestId,
          model,
          attempt,
          requestPayload: body,
          responsePayload: json,
          upstreamStatus,
          error: "NewAPI async response missing task_id"
        };
      }
      return {
        ok: false,
        pending: true,
        providerMode: "async",
        providerKey: provider.key,
        requestId: requestId || upstreamJobId,
        model,
        attempt,
        upstreamJobId,
        upstreamStatus,
        pollingUrl: resolvedPollingUrl,
        requestPayload: body,
        responsePayload: json
      };
    }
    if (!resultUrl && !base64) {
      return {
        ok: false,
        providerKey: provider.key,
        requestId,
        model,
        attempt,
        error: "NewAPI 响应中未找到生成结果"
      };
    }
    let uploaded;
    try {
      uploaded = await buildUploadedResult({ taskId: input.taskId, resultUrl, base64, downloadOptions, expectedType });
    } catch (error) {
      return {
        ok: false,
        providerKey: provider.key,
        requestId,
        model,
        attempt,
        responsePayload: json,
        resultSourceUrl: resultUrl,
        resultDownloadFailed: true,
        retryable: error instanceof ApiError ? error.retryable !== false : true,
        error: error instanceof Error ? error.message : "生成结果下载失败"
      };
    }
    return {
      ok: true,
      providerMode: "sync",
      providerKey: provider.key,
      requestId,
      model,
      attempt,
      requestPayload: body,
      responsePayload: json,
      ...(uploaded!)
    };
  } catch (error) {
    return {
      ok: false,
      providerKey: provider.key,
      model,
      attempt,
      error: error instanceof Error && error.name === "AbortError"
        ? `NewAPI generation request timed out after ${requestTimeoutMs}ms`
        : error instanceof Error
          ? error.message
          : "NewAPI 调用异常"
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function testNewApiProviderConfig(
  provider: any,
  options: NewApiProviderTestOptions = {}
): Promise<NewApiProviderTestResult> {
  const config = asConfig(provider);
  const apiKey = config.apiKey || env.NEWAPI_API_KEY || env.NEWAPI_KEYS?.split(",").find(Boolean);
  const baseUrl = config.baseUrl || env.NEWAPI_BASE_URL;
  const params = {
    ratio: "1:1",
    ...(options.params || {}),
    ...(options.model ? { model: options.model } : {})
  };
  const input: NewApiGenerationInput = {
    taskId: "admin-newapi-test",
    toolKey: options.toolKey || "admin-newapi-test",
    prompt: options.prompt || "seeFactory admin NewAPI test",
    params,
    inputAssets: options.inputAssets,
    inputAssetSlots: options.inputAssetSlots,
    resultCount: 1
  };
  const model = resolveModel(config, params);
  const timeoutMs = config.timeoutMs || GENERATION_PROVIDER_REQUEST_TIMEOUT_MS;
  const method = config.method || "POST";
  const requestPreview = buildRequestBody(input, config, model);
  const resultBase: NewApiProviderTestResult = {
    ok: false,
    mode: "dry_run",
    providerKey: provider.key,
    providerName: provider.name,
    model,
    method,
    endpoint: resolveCreateEndpoint(config, model),
    baseUrlOrigin: baseUrl ? safeOrigin(baseUrl) : undefined,
    timeoutMs,
    hasApiKey: Boolean(apiKey),
    requestPreview
  };

  if (!apiKey || !baseUrl) {
    return {
      ...resultBase,
      error: "NewAPI 渠道缺少 apiKey 或 baseUrl"
    };
  }

  if (options.dryRun !== false || !config.healthEndpoint) {
    return {
      ...resultBase,
      ok: true
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Math.min(timeoutMs, GENERATION_PROVIDER_POLL_TIMEOUT_MS)
  );
  try {
    const response = await fetch(joinUrl(baseUrl, config.healthEndpoint), {
      method: config.healthMethod || "GET",
      headers: {
        authorization: `Bearer ${apiKey}`,
        ...(config.headers || {})
      },
      signal: controller.signal
    });
    return {
      ...resultBase,
      ok: response.ok,
      mode: "health_endpoint",
      healthEndpoint: config.healthEndpoint,
      statusCode: response.status,
      error: response.ok ? undefined : `NewAPI 健康检查失败：${response.status}`
    };
  } catch (error) {
    return {
      ...resultBase,
      mode: "health_endpoint",
      healthEndpoint: config.healthEndpoint,
      error: error instanceof Error ? error.message : "NewAPI 健康检查异常"
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function runNewApiGenerationWithProvider(
  input: NewApiGenerationInput,
  provider: any
): Promise<NewApiAttemptResult> {
  return callProvider(input, provider, 1);
}

export async function pollNewApiGenerationJob(provider: any, job: any): Promise<NewApiAttemptResult> {
  const config = asConfig(provider);
  const apiKey = config.apiKey || env.NEWAPI_API_KEY || env.NEWAPI_KEYS?.split(",").find(Boolean);
  const baseUrl = config.baseUrl || env.NEWAPI_BASE_URL;
  const upstreamJobId = String(job.upstreamJobId || "").trim();
  const taskId = String(job.localRefId || "");
  const model = String(job.upstreamModelName || job.modelKey || config.model || "");
  if (!apiKey || !baseUrl) {
    return {
      ok: false,
      providerKey: provider.key,
      model,
      attempt: 1,
      upstreamJobId,
      error: "NewAPI provider missing apiKey or baseUrl"
    };
  }
  if (!upstreamJobId) {
    return {
      ok: false,
      providerKey: provider.key,
      model,
      attempt: 1,
      error: "ProviderJob missing upstreamJobId"
    };
  }

  const pollEndpoint = renderEndpointTemplate(resolvePollEndpoint(config), {
    task_id: upstreamJobId,
    taskId: upstreamJobId,
    id: upstreamJobId
  });
  const configuredPollingEndpoint = normalizePollingEndpoint(job.pollingUrl);
  const activePollingUrl = resolvePollingUrlForJob({
    baseUrl,
    config,
    providerEndpoint: configuredPollingEndpoint,
    fallbackEndpoint: pollEndpoint,
    upstreamJobId
  }) || pollingUrl(baseUrl, pollEndpoint);
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Math.min(
      config.timeoutMs || GENERATION_PROVIDER_REQUEST_TIMEOUT_MS,
      GENERATION_PROVIDER_POLL_TIMEOUT_MS
    )
  );
  try {
    const response = await fetch(activePollingUrl, {
      method: "GET",
      headers: {
        authorization: `Bearer ${apiKey}`,
        ...(config.headers || {})
      },
      signal: controller.signal
    });
    const requestId = response.headers.get("x-request-id") || response.headers.get("request-id") || upstreamJobId;
    const text = await response.text();
    let json: any = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      return {
        ok: false,
        providerMode: "async",
        providerKey: provider.key,
        requestId,
        model,
        attempt: 1,
        upstreamJobId,
        responsePayload: { rawText: text.slice(0, 4096) },
        upstreamHttpStatus: response.status,
        error: `NewAPI poll HTTP ${response.status}: response is not valid JSON`
      };
    }
    if (!response.ok) {
      const upstreamMessage = json?.error?.message || json?.message || "upstream poll failed";
      return {
        ok: false,
        providerMode: "async",
        providerKey: provider.key,
        requestId,
        model,
        attempt: 1,
        upstreamJobId,
        responsePayload: json,
        upstreamHttpStatus: response.status,
        error: `NewAPI poll HTTP ${response.status}: ${upstreamMessage}`
      };
    }

    const upstreamStatus = extractStatus(json, config);
    const configuredUrl = valueAtPath(json, config.responseUrlPath || config.resultUrlPath);
    const resultUrl = findFirstUrl(configuredUrl) || findFirstUrl(json);
    const base64 = findFirstBase64(configuredUrl) || findFirstBase64(json);
    const downloadOptions = { authorizationHeader: `Bearer ${apiKey}`, baseUrl };
    const expectedType = expectedAssetTypeFromConfig(config);
    const providerPollingEndpoint = extractPollingEndpoint(json, config);
    const nextPollingUrl = resolvePollingUrlForJob({
      baseUrl,
      config,
      providerEndpoint: providerPollingEndpoint,
      fallbackEndpoint: activePollingUrl,
      upstreamJobId
    }) || activePollingUrl;
    if (failedStatuses(config).includes(upstreamStatus)) {
      return {
        ok: false,
        providerMode: "async",
        providerKey: provider.key,
        requestId,
        model,
        attempt: 1,
        upstreamJobId,
        upstreamStatus,
        responsePayload: json,
        error: json?.error?.message || json?.message || `NewAPI async task failed: ${upstreamStatus}`
      };
    }

    if (upstreamStatus && pendingStatuses(config).includes(upstreamStatus)) {
      return {
        ok: false,
        pending: true,
        providerMode: "async",
        providerKey: provider.key,
        requestId,
        model,
        attempt: 1,
        upstreamJobId,
        upstreamStatus,
        pollingUrl: nextPollingUrl,
        responsePayload: json
      };
    }

    if (resultUrl || base64) {
      let uploaded;
      try {
        uploaded = await buildUploadedResult({ taskId, resultUrl, base64, downloadOptions, expectedType });
      } catch (error) {
        return resultDownloadFailureResult({
          providerKey: provider.key,
          requestId,
          model,
          upstreamJobId,
          upstreamStatus,
          responsePayload: json,
          resultUrl,
          error
        });
      }
      if (uploaded) {
        return {
          ok: true,
          providerMode: "async",
          providerKey: provider.key,
          requestId,
          model,
          attempt: 1,
          upstreamJobId,
          upstreamStatus,
          responsePayload: json,
          ...uploaded
        };
      }
    }
    if (successStatuses(config).includes(upstreamStatus)) {
      return {
        ok: false,
        providerMode: "async",
        providerKey: provider.key,
        requestId,
        model,
        attempt: 1,
        upstreamJobId,
        upstreamStatus,
        responsePayload: json,
        error: "NewAPI async task completed without result url"
      };
    }

    return {
      ok: false,
      pending: true,
      providerMode: "async",
      providerKey: provider.key,
      requestId,
      model,
      attempt: 1,
      upstreamJobId,
      upstreamStatus,
      pollingUrl: nextPollingUrl,
      responsePayload: json
    };
  } catch (error) {
    return {
      ok: false,
      pending: true,
      providerMode: "async",
      providerKey: provider.key,
      model,
      attempt: 1,
      upstreamJobId,
      error: error instanceof Error ? error.message : "NewAPI poll failed"
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function runNewApiGeneration(input: NewApiGenerationInput): Promise<NewApiAttemptResult> {
  const providers = await getEnabledNewApiProviders();
  if (!providers.length) {
    return {
      ok: false,
      attempt: 0,
      error: "未配置可用 NewAPI 渠道"
    };
  }

  const maxAttempts = resolveMaxAttempts(providers as any[]);
  let lastError = "NewAPI 渠道均不可用";
  for (let index = 0; index < maxAttempts; index += 1) {
    const provider = providers[index % providers.length] as any;
    const result = await callProvider(input, provider, index + 1);
    if (result.ok) {
      await GenerationProviderConfigModel.updateOne({ _id: provider._id }, { healthStatus: "ok" });
      return result;
    }
    lastError = result.error || lastError;
    await GenerationProviderConfigModel.updateOne({ _id: provider._id }, { healthStatus: "degraded" });
  }

  return {
    ok: false,
    attempt: maxAttempts,
    error: lastError
  };
}
