import crypto from "crypto";
import {
  ModelCapabilityModel,
  ProviderJobModel,
  ProviderModel,
  ProviderModelRawModel
} from "../models/index.js";
import { env } from "../config/env.js";
import { GENERATION_PROVIDER_REQUEST_TIMEOUT_MS } from "../config/generationTimeouts.js";
import {
  pollNewApiGenerationJob,
  runNewApiGenerationWithProvider,
  type NewApiAttemptResult,
  type NewApiGenerationInput
} from "../providers/newapi.provider.js";
import { ApiError, assertFound } from "../utils/apiError.js";
import {
  filterProviderModelsByChannelPrefix,
  normalizeModelChannelPrefixes
} from "../utils/providerModelChannels.js";
import {
  extractProviderEndpointTypes,
  providerEndpointMetadataPresent,
  selectProviderEndpointRoute,
  type ProviderModelModality
} from "../config/providerChannelCatalog.js";

const ENCRYPTION_PREFIX = "enc:v1:";

type ExtractedProviderModel = {
  id: string;
  raw: unknown;
};

type ProviderTestResult = {
  ok: boolean;
  responseMs: number;
  modelCount: number;
  sampleModels: string[];
  models?: ExtractedProviderModel[];
  raw?: unknown;
  error?: string;
};

function providerCryptoKey() {
  return crypto
    .createHash("sha256")
    .update(env.JWT_ACCESS_SECRET || "dev-provider-key-secret")
    .digest();
}

export function encryptProviderApiKey(value?: string) {
  const text = String(value || "").trim();
  if (!text) return undefined;
  if (text.startsWith(ENCRYPTION_PREFIX)) return text;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", providerCryptoKey(), iv);
  const encrypted = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENCRYPTION_PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptProviderApiKey(value?: string) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (!text.startsWith(ENCRYPTION_PREFIX)) return text;
  const [iv, tag, encrypted] = text.slice(ENCRYPTION_PREFIX.length).split(":");
  if (!iv || !tag || !encrypted) return "";
  const decipher = crypto.createDecipheriv("aes-256-gcm", providerCryptoKey(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, "base64")),
    decipher.final()
  ]).toString("utf8");
}

function trimSlash(value: string) {
  return value.replace(/\/+$/, "");
}

function joinUrl(baseUrl: string, path = "/v1/models") {
  if (/^https?:\/\//.test(path)) return path;
  const normalizedBaseUrl = trimSlash(baseUrl);
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  if (normalizedBaseUrl.endsWith("/v1") && normalizedPath.startsWith("/v1/")) {
    return `${normalizedBaseUrl}${normalizedPath.slice(3)}`;
  }
  return `${normalizedBaseUrl}${normalizedPath}`;
}

function extractModels(payload: unknown): ExtractedProviderModel[] {
  const value = payload as any;
  const list = Array.isArray(value?.data) ? value.data : Array.isArray(value) ? value : [];
  return list
    .map((item: any) => ({
      id: String(item?.id || item?.name || item?.model || "").trim(),
      raw: item
    }))
    .filter((item: ExtractedProviderModel) => item.id);
}

function safeJson(value: unknown) {
  if (!value || typeof value !== "object") return {};
  return value as Record<string, unknown>;
}

function nodeDefaults(nodeType: string) {
  if (nodeType === "text_to_text") {
    return { capabilityKey: "text.dialogue", modality: "text", inputModalities: ["text"], outputModalities: ["text"] };
  }
  if (nodeType === "image_to_text") {
    return { capabilityKey: "vision.describe", modality: "text", inputModalities: ["image", "text"], outputModalities: ["text"] };
  }
  if (nodeType === "text_to_video") {
    return { capabilityKey: "video.generate", modality: "video", inputModalities: ["text"], outputModalities: ["video"] };
  }
  if (nodeType === "text_image_to_video") {
    return { capabilityKey: "video.generate", modality: "video", inputModalities: ["text", "image"], outputModalities: ["video"] };
  }
  if (nodeType === "image_to_video") {
    return { capabilityKey: "video.image.animate", modality: "video", inputModalities: ["image", "text"], outputModalities: ["video"] };
  }
  if (nodeType === "text_image_to_image" || nodeType === "image_to_image") {
    return { capabilityKey: "image.generate", modality: "image", inputModalities: ["text", "image"], outputModalities: ["image"] };
  }
  return { capabilityKey: "image.generate", modality: "image", inputModalities: ["text"], outputModalities: ["image"] };
}

function generationRuntimeDefaults(capability: any) {
  const schema = safeJson(capability.schema);
  const nodeType = String(capability.nodeType || schema.nodeType || "");
  const modality = String(capability.modality || "");
  const capabilityKey = String(capability.capabilityKey || schema.capabilityKey || "");
  const isVideo = modality === "video" || nodeType.includes("video") || capabilityKey.includes("video");
  const normalizedModality: ProviderModelModality = isVideo ? "video" : modality === "text" ? "text" : "image";
  const endpointTypes = schema.endpointTypes ?? schema.supportedEndpointTypes ?? safeJson(schema.upstreamPricing).supportedEndpointTypes;
  const selectedRoute = selectProviderEndpointRoute({
    modality: normalizedModality,
    endpointTypes,
    schema
  });
  if (selectedRoute) {
    const common = {
      endpointType: selectedRoute.endpointType,
      endpointTypes,
      protocolRoute: selectedRoute.protocolRoute,
      mediaChatAdapter: selectedRoute.mediaChatAdapter,
      chatEndpoint: selectedRoute.endpointType === "openai" ? selectedRoute.endpoint : undefined,
      generationMode: selectedRoute.generationMode,
      endpoint: selectedRoute.endpoint
    };
    if (selectedRoute.generationMode === "async_polling") {
      return {
        ...common,
        createEndpoint: selectedRoute.endpoint,
        pollEndpoint: "/v1/video/generations/{{task_id}}",
        taskIdPath: "task_id",
        statusPath: "status",
        resultUrlPath: "url",
        pendingStatuses: ["queued", "pending", "processing", "running", "in_progress", "created"],
        successStatuses: ["success", "succeeded", "completed", "complete", "done"],
        failedStatuses: ["failed", "failure", "error", "cancelled", "canceled", "expired"]
      };
    }
    return {
      ...common,
      responseUrlPath: selectedRoute.endpointType === "image-generation" ? "data.0.url" : undefined
    };
  }
  throw new ApiError(
    503,
    "PROVIDER_ENDPOINT_UNROUTABLE",
    "The upstream model does not declare a supported endpoint protocol."
  );
}

function newApiRuntimeConfig(provider: any, capability: any) {
  const settings = safeJson(provider.settings);
  const schema = safeJson(capability.schema);
  const schemaRuntime = safeJson(schema.newApi || schema.runtime || schema.providerRuntime);
  const configuredTimeoutMs = Number(
    schemaRuntime.timeoutMs ??
    settings.generationTimeoutMs ??
    settings.timeoutMs ??
    GENERATION_PROVIDER_REQUEST_TIMEOUT_MS
  );
  const generationTimeoutMs = Number.isFinite(configuredTimeoutMs) && configuredTimeoutMs > 0
    ? configuredTimeoutMs
    : GENERATION_PROVIDER_REQUEST_TIMEOUT_MS;
  return {
    ...settings,
    ...generationRuntimeDefaults(capability),
    ...schemaRuntime,
    timeoutMs: generationTimeoutMs,
    apiKey: decryptProviderApiKey(provider.apiKeyEncrypted) || settings.apiKey,
    baseUrl: provider.endpointBaseUrl,
    model: capability.upstreamModelName || capability.modelKey,
    nodeType: capability.nodeType || schema.nodeType,
    modality: capability.modality,
    capabilityKey: capability.capabilityKey
  };
}

function numericOption(options: Record<string, unknown>, preferredKey: string, fallbackKey: string, fallback: number) {
  const value = options[preferredKey] ?? options[fallbackKey] ?? fallback;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

export function inferNodeTypeFromProviderModel(providerModel: any) {
  const raw = safeJson(providerModel.raw);
  const text = [
    providerModel.upstreamModelName,
    raw.id,
    raw.name,
    raw.model,
    raw.object,
    raw.capability,
    JSON.stringify(raw.capabilities || raw.modalities || raw.output_modalities || "")
  ].join(" ").toLowerCase();
  const hasVideo = /video|sora|veo|kling|wan|seedance|hailuo|runway|luma/.test(text);
  const hasImage = /image|img|vision|vl|multimodal|flux|sdxl|stable|dall|midjourney|mj/.test(text);
  if (hasVideo && hasImage) return "text_image_to_video";
  if (hasVideo) return "text_to_video";
  if (/vision|vl|multimodal|image[-_ ]?to[-_ ]?text|describe/.test(text)) return "image_to_text";
  if (hasImage) return "text_to_image";
  if (/chat|text|gpt|llm|claude|gemini|qwen|deepseek/.test(text)) return "text_to_text";
  return "text_to_image";
}

export async function createProvider(body: Record<string, unknown>) {
  const apiKey = typeof body.apiKey === "string" ? body.apiKey : undefined;
  const doc = await ProviderModel.create({
    providerKey: body.providerKey,
    name: body.name,
    type: body.type || "newapi",
    endpointBaseUrl: body.endpointBaseUrl,
    logoUrl: body.logoUrl || "",
    apiKeyEncrypted: encryptProviderApiKey(apiKey),
    status: body.status || "testing",
    weight: body.weight ?? 1,
    priority: body.priority ?? 100,
    settings: body.settings || {},
    modelMapping: body.modelMapping || {}
  });
  return doc;
}

export async function updateProvider(provider: any, body: Record<string, unknown>) {
  const update: Record<string, unknown> = { ...body };
  delete update.apiKey;
  if (typeof body.apiKey === "string" && body.apiKey.trim()) {
    update.apiKeyEncrypted = encryptProviderApiKey(body.apiKey);
  }
  Object.assign(provider, update);
  await provider.save();
  return provider;
}

export async function testProvider(provider: any): Promise<ProviderTestResult> {
  const startedAt = Date.now();
  const settings = safeJson(provider.settings);
  const modelsEndpoint = String(settings.modelsEndpoint || "/v1/models");
  const baseUrl = String(provider.endpointBaseUrl || "").trim();
  const apiKey = decryptProviderApiKey(provider.apiKeyEncrypted) || env.NEWAPI_API_KEY || env.NEWAPI_KEYS?.split(",").find(Boolean) || "";
  if (!baseUrl) {
    return { ok: false, responseMs: 0, modelCount: 0, sampleModels: [], error: "供应方缺少接口地址" };
  }
  if (baseUrl.startsWith("local://")) {
    return { ok: true, responseMs: 0, modelCount: 0, sampleModels: [] };
  }
  if (!apiKey) {
    return { ok: false, responseMs: 0, modelCount: 0, sampleModels: [], error: "供应方缺少 API Key" };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(settings.timeoutMs || 30000));
  try {
    const response = await fetch(joinUrl(baseUrl, modelsEndpoint), {
      headers: {
        authorization: `Bearer ${apiKey}`,
        ...(safeJson(settings.headers) as Record<string, string>)
      },
      signal: controller.signal
    });
    const text = await response.text();
    let payload: unknown = {};
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      return { ok: false, responseMs: Date.now() - startedAt, modelCount: 0, sampleModels: [], error: "供应方模型响应不是合法 JSON" };
    }
    if (!response.ok) {
      return { ok: false, responseMs: Date.now() - startedAt, modelCount: 0, sampleModels: [], raw: payload, error: `供应方测试失败：${response.status}` };
    }
    const models = extractModels(payload);
    return {
      ok: true,
      responseMs: Date.now() - startedAt,
      modelCount: models.length,
      sampleModels: models.slice(0, 12).map((item: ExtractedProviderModel) => item.id),
      models,
      raw: payload
    };
  } catch (error) {
    return {
      ok: false,
      responseMs: Date.now() - startedAt,
      modelCount: 0,
      sampleModels: [],
      error: error instanceof Error ? error.message : "供应方测试异常"
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function syncProviderModels(provider: any) {
  const result = await testProvider(provider);
  if (!result.ok) return { ...result, syncedCount: 0 };
  const settings = safeJson(provider.settings);
  const channelPrefixes = normalizeModelChannelPrefixes(settings.modelChannelPrefixes);
  const models = filterProviderModelsByChannelPrefix(result.models || [], channelPrefixes);
  for (const item of models) {
    await ProviderModelRawModel.updateOne(
      { providerKey: provider.providerKey, upstreamModelName: item.id },
      {
        $set: {
          raw: item.raw,
          syncedAt: new Date()
        },
        $setOnInsert: {
          status: "available"
        }
      },
      { upsert: true }
    );
  }
  if (channelPrefixes.length > 0) {
    await ProviderModelRawModel.deleteMany({
      providerKey: provider.providerKey,
      upstreamModelName: { $nin: models.map((item: ExtractedProviderModel) => item.id) }
    });
  }
  const filteredRaw = Array.isArray(result.raw)
    ? models.map((item: ExtractedProviderModel) => item.raw)
    : { ...safeJson(result.raw), data: models.map((item: ExtractedProviderModel) => item.raw) };
  provider.modelsRaw = channelPrefixes.length > 0
    ? filteredRaw
    : result.raw || filteredRaw;
  provider.lastTestAt = new Date();
  provider.lastResponseMs = result.responseMs;
  provider.failureReason = undefined;
  if (provider.status === "testing" || provider.status === "failed") provider.status = "enabled";
  await provider.save();
  return {
    ...result,
    modelCount: models.length,
    sampleModels: models.slice(0, 12).map((item: ExtractedProviderModel) => item.id),
    models,
    raw: provider.modelsRaw,
    syncedCount: models.length
  };
}

export async function saveProviderTestResult(provider: any, result: { ok: boolean; responseMs?: number; error?: string }) {
  provider.lastTestAt = new Date();
  provider.lastResponseMs = result.responseMs;
  provider.failureReason = result.ok ? undefined : result.error || "供应方测试失败";
  if (result.ok && provider.status === "failed") provider.status = "testing";
  if (!result.ok) provider.status = "failed";
  await provider.save();
}

export async function mapProviderModelToCapability(providerModel: any, options: Record<string, unknown> = {}) {
  if (providerModel.status === "disabled") {
    throw new ApiError(400, "PROVIDER_MODEL_DISABLED", "上游模型已禁用，不能映射为平台模型");
  }
  const nodeType = String(options.nodeType || inferNodeTypeFromProviderModel(providerModel));
  const defaults = nodeDefaults(nodeType);
  const modelKey = String(options.modelKey || `${providerModel.providerKey}.${providerModel.upstreamModelName}`)
    .replace(/[^a-z0-9._-]/gi, "-")
    .slice(0, 120);
  const existingCapability: any = await ModelCapabilityModel.findOne({ modelKey, deletedAt: null })
    .select("publicName publicVisible publicEnabled qualityLabel pricingVersion publicSort pricePoints priceCents schema")
    .lean();
  const requestedSchema = safeJson(options.schema);
  const effectiveSchema = { ...safeJson(existingCapability?.schema), ...requestedSchema };
  const modality = String(options.modality || defaults.modality) as ProviderModelModality;
  const endpointTypes = extractProviderEndpointTypes(providerModel.raw);
  const selectedRoute = selectProviderEndpointRoute({ modality, endpointTypes, schema: effectiveSchema });
  const schema = {
    protocol: "QuantumNous/new-api-compatible",
    nodeType,
    upstreamModelName: providerModel.upstreamModelName,
    capabilityKey: options.capabilityKey || defaults.capabilityKey,
    inputModalities: defaults.inputModalities,
    outputModalities: defaults.outputModalities,
    ...effectiveSchema,
    endpointTypes,
    supportedEndpointTypes: endpointTypes,
    selectedEndpointType: selectedRoute?.endpointType || null,
    selectedEndpoint: selectedRoute?.endpoint || null,
    endpointType: selectedRoute?.endpointType || null,
    protocolRoute: selectedRoute?.protocolRoute || null,
    mediaChatAdapter: selectedRoute?.mediaChatAdapter || false,
    endpointMetadataPresent: providerEndpointMetadataPresent(providerModel.raw),
    endpointRoutable: Boolean(selectedRoute),
    endpointRoutingError: selectedRoute ? null : "upstream_endpoint_not_supported",
    disabledReason: selectedRoute ? effectiveSchema.disabledReason : "上游接口协议暂不支持"
  };
  const priceCents = numericOption(options, "priceCents", "pricePoints", 0);
  const latencyMs = numericOption(options, "latencyMs", "latencyMs", 1000);
  const existingPrice = Number(existingCapability?.pricePoints ?? existingCapability?.priceCents ?? priceCents);
  const pricingVersion = options.pricingVersion !== undefined
    ? Math.max(1, numericOption(options, "pricingVersion", "pricingVersion", 1))
    : existingCapability
      ? Math.max(1, Number(existingCapability.pricingVersion || 1)) + (existingPrice !== priceCents ? 1 : 0)
      : 1;
  const modelUpdate: Record<string, unknown> = {
    name: options.name || providerModel.upstreamModelName,
    modality,
    providerKey: providerModel.providerKey,
    provider: providerModel.providerKey,
    upstreamModelName: providerModel.upstreamModelName,
    capabilityKey: options.capabilityKey || defaults.capabilityKey,
    nodeType,
    inputModalities: defaults.inputModalities,
    outputModalities: defaults.outputModalities,
    priceCents,
    pricePoints: priceCents,
    latencyMs,
    publicName: typeof options.publicName === "string" ? options.publicName.trim() : existingCapability?.publicName || options.name || providerModel.upstreamModelName,
    publicVisible: options.publicVisible !== undefined ? options.publicVisible !== false : existingCapability?.publicVisible !== false,
    publicEnabled: Boolean(selectedRoute) && (options.publicEnabled !== undefined ? options.publicEnabled !== false : existingCapability?.publicEnabled !== false),
    qualityLabel: typeof options.qualityLabel === "string" ? options.qualityLabel.trim() : existingCapability?.qualityLabel || "",
    pricingVersion,
    publicSort: options.publicSort !== undefined ? numericOption(options, "publicSort", "publicSort", 0) : Number(existingCapability?.publicSort || 0),
    status: selectedRoute ? options.status || "online" : "testing",
    schema
  };
  if (typeof options.logoUrl === "string") {
    modelUpdate.logoUrl = options.logoUrl.trim();
  }
  const doc = await ModelCapabilityModel.findOneAndUpdate(
    { modelKey },
    {
      $set: modelUpdate
    },
    { upsert: true, new: true }
  );
  providerModel.status = "mapped";
  await providerModel.save();
  return doc;
}

export async function runGenerationWithModel(input: NewApiGenerationInput & { modelKey?: string }): Promise<NewApiAttemptResult> {
  const modelKey = String(input.modelKey || input.params.modelKey || input.params.model || "").trim();
  if (!modelKey) {
    throw new ApiError(400, "MODEL_KEY_REQUIRED", "生成任务缺少平台模型");
  }
  const capability = assertFound(
    await ModelCapabilityModel.findOne({ modelKey, status: "online", deletedAt: null }).lean(),
    "模型不存在或未上线"
  ) as any;
  const providerKey = capability.providerKey || capability.provider;
  const provider = assertFound(
    await ProviderModel.findOne({ providerKey, status: "enabled", deletedAt: null }).lean(),
    "模型供应方不可用"
  ) as any;
  const legacyProvider = {
    _id: provider._id,
    key: provider.providerKey,
    name: provider.name,
    maxAttempts: 1,
    configEncrypted: newApiRuntimeConfig(provider, capability)
  };
  return runNewApiGenerationWithProvider({
    ...input,
    params: {
      ...input.params,
      model: capability.modelKey,
      modelKey: capability.modelKey,
      capabilityKey: capability.capabilityKey
    }
  }, legacyProvider);
}

export async function refreshProviderJob(providerJobId: string) {
  const job = assertFound(await ProviderJobModel.findById(providerJobId), "上游任务不存在");
  if (!job.pollingUrl) {
    throw new ApiError(400, "PROVIDER_JOB_POLLING_URL_MISSING", "上游任务缺少轮询地址");
  }
  job.lastPolledAt = new Date();
  await job.save();
  return job;
}

export async function pollGenerationProviderJob(job: any): Promise<NewApiAttemptResult> {
  const providerKey = String(job.providerKey || "").trim();
  const provider = assertFound(
    await ProviderModel.findOne({ providerKey, status: "enabled", deletedAt: null }).lean(),
    "Provider is not available"
  ) as any;
  const capability = await ModelCapabilityModel.findOne({
    modelKey: job.modelKey,
    deletedAt: null
  }).lean() as any;
  const legacyProvider = {
    _id: provider._id,
    key: provider.providerKey,
    name: provider.name,
    maxAttempts: 1,
    configEncrypted: newApiRuntimeConfig(provider, capability || {
      modelKey: job.modelKey,
      upstreamModelName: job.upstreamModelName,
      modality: "video",
      nodeType: "text_to_video",
      capabilityKey: "video.generate",
      schema: { endpointTypes: ["openai-video"] }
    })
  };
  return pollNewApiGenerationJob(legacyProvider, job);
}
