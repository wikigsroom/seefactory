import crypto from "node:crypto";
import mongoose, { Types, type ClientSession } from "mongoose";
import { nanoid } from "nanoid";
import { BUSINESS_LIMITS, PUBLIC_DOWNLOAD_DEFAULT } from "../config/business.js";
import {
  AssetModel,
  GenerationQuoteModel,
  GenerationTaskModel,
  ModelCapabilityModel,
  ProviderJobModel,
  ToolModel,
  UserModel,
  WorkModel,
  type User
} from "../models/index.js";
import { runNewApiGeneration } from "../providers/newapi.provider.js";
import { pollGenerationProviderJob, runGenerationWithModel } from "./provider.service.js";
import { ApiError, assertFound } from "../utils/apiError.js";
import { assertAppFeatureEnabled } from "./app-config.service.js";
import { adjustCredits } from "./credit.service.js";
import { getCreditPolicy } from "./credit-config.service.js";

const DEFAULT_PARAM_OPTIONS: Record<string, string[]> = {
  styles: ["深空电影感", "冷调商业摄影", "品牌漫画", "赛博霓虹"],
  ratios: ["1:1", "3:4", "9:16", "16:9"],
  resolutions: ["1024x1024", "1024x1365", "1024x1792", "1792x1024"],
  durations: ["5 秒", "8 秒", "12 秒"],
  models: []
};

const ASSET_LIMITS: Record<string, { label: string; maxSize: number }> = {
  image: { label: "图片", maxSize: 20 * 1024 * 1024 },
  video: { label: "视频", maxSize: 500 * 1024 * 1024 },
  audio: { label: "音频", maxSize: 100 * 1024 * 1024 },
  file: { label: "文件", maxSize: 100 * 1024 * 1024 }
};

const RESULT_DOWNLOAD_MAX_ATTEMPTS = 6;
const RESULT_DOWNLOAD_RETRY_DELAYS_MS = [
  30 * 1000,
  60 * 1000,
  2 * 60 * 1000,
  5 * 60 * 1000,
  10 * 60 * 1000,
  15 * 60 * 1000
];

function resultDownloadRetryDelay(attempts: number) {
  return RESULT_DOWNLOAD_RETRY_DELAYS_MS[
    Math.min(Math.max(0, attempts - 1), RESULT_DOWNLOAD_RETRY_DELAYS_MS.length - 1)
  ];
}

function resultDownloadFailureReason(error: unknown, attempts: number) {
  const message = String(error || "生成结果下载失败").trim();
  return `生成结果下载失败（已重试 ${attempts} 次）：${message}`;
}

function isTransactionUnsupported(error: unknown) {
  const value = error as { code?: number; codeName?: string; message?: string };
  return (
    value?.code === 20 ||
    value?.codeName === "IllegalOperation" ||
    String(value?.message || "").includes("Transaction numbers are only allowed")
  );
}

async function withOptionalTransaction<T>(callback: (session?: ClientSession) => Promise<T>) {
  const session = await mongoose.startSession();
  try {
    try {
      return await session.withTransaction(() => callback(session));
    } catch (error) {
      if (!isTransactionUnsupported(error)) throw error;
      return callback(undefined);
    }
  } finally {
    await session.endSession();
  }
}

function writeOptions(session?: ClientSession) {
  return session ? { session } : undefined;
}

function toolFields(tool: any) {
  return Array.isArray(tool.fields) ? tool.fields.map((field: unknown) => String(field)) : [];
}

function toolOptions(tool: any) {
  return tool.options && typeof tool.options === "object" ? tool.options as Record<string, unknown> : {};
}

function asStringList(value: unknown) {
  return ([] as unknown[]).concat(value as any || []).map((item) => String(item || "").trim()).filter(Boolean);
}

function asModeList(tool: any) {
  return Array.isArray(tool.modes) ? tool.modes.filter((mode: any) => mode && typeof mode === "object") : [];
}

function modeKeyOf(mode: any) {
  return String(mode.modeKey || mode.key || mode.id || "").trim();
}

function selectToolMode(tool: any, modeKey?: string) {
  const modes = asModeList(tool).filter((mode: any) => mode.enabled !== false);
  if (!modes.length) return undefined;
  const requested = String(modeKey || "").trim();
  if (requested) {
    return modes.find((mode: any) => modeKeyOf(mode) === requested);
  }
  return modes.find((mode: any) => mode.default === true) || modes[0];
}

function modeFields(tool: any, mode: any) {
  const fields = Array.isArray(mode?.fields) ? mode.fields : tool.fields;
  return Array.isArray(fields) ? fields.map((field: unknown) => String(field)) : [];
}

function modeOptions(tool: any, mode: any) {
  const modeOptionValue = mode?.options && typeof mode.options === "object" ? mode.options : {};
  const modeModelOptions: Record<string, unknown> = {};
  const allowedModels = asStringList(mode?.allowedModels);
  if (allowedModels.length) modeModelOptions.models = allowedModels;
  if (mode?.defaultModelKey) modeModelOptions.defaultModelKey = mode.defaultModelKey;
  return {
    ...toolOptions(tool),
    ...modeModelOptions,
    ...(modeOptionValue as Record<string, unknown>)
  };
}

function toolForMode(tool: any, mode: any) {
  if (!mode) return tool;
  const base = typeof tool.toObject === "function" ? tool.toObject() : tool;
  return {
    ...base,
    fields: modeFields(tool, mode),
    options: modeOptions(tool, mode),
    cost: mode.costPoints ?? mode.cost ?? tool.cost,
    category: mode.outputType || tool.category
  };
}

function modeAssetSlots(tool: any, mode: any) {
  const slots = Array.isArray(mode?.assetSlots) ? mode.assetSlots : Array.isArray(tool.assetSlots) ? tool.assetSlots : [];
  return slots
    .filter((slot: any) => slot && typeof slot === "object")
    .map((slot: any) => ({
      ...slot,
      slotKey: String(slot.slotKey || slot.key || slot.name || "").trim()
    }))
    .filter((slot: any) => slot.slotKey);
}

function slotLabel(slot: any) {
  return String(slot.label || slot.name || slot.slotKey || "素材");
}

function normalizedCostPoints(value: unknown) {
  return Math.max(0, Math.ceil(Number(value || 0)));
}

function slotMinCount(slot: any) {
  if (slot.required === false) return Number(slot.minCount ?? slot.min ?? 0) || 0;
  return Math.max(1, Number(slot.minCount ?? slot.min ?? 1) || 1);
}

function slotMaxCount(slot: any) {
  const fallback = slot.multiple ? 6 : 1;
  return Math.max(slotMinCount(slot), Number(slot.maxCount ?? slot.max ?? fallback) || fallback);
}

function slotAcceptTypes(slot: any) {
  const explicit = asStringList(slot.acceptTypes || slot.types || slot.type).map((item) => item.toLowerCase());
  return explicit.length ? explicit : ["image"];
}

function normalizeResolution(value: unknown) {
  const text = String(value || "").trim().toLowerCase().replace(/[×*]/g, "x");
  const quality = text.match(/^(480|720|1080)p$/);
  if (quality) return `${quality[1]}P`;
  const match = text.match(/^(\d{2,5})x(\d{2,5})$/);
  if (!match) return "";
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height)) return "";
  if (width < 64 || height < 64 || width > 8192 || height > 8192) return "";
  return `${Math.floor(width)}x${Math.floor(height)}`;
}

function parseRatio(value: unknown) {
  const match = String(value || "").trim().match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
  if (!match) return undefined;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return undefined;
  return width / height;
}

function parseResolutionRatio(value: unknown) {
  const normalized = normalizeResolution(value);
  if (!normalized || !normalized.includes("x")) return undefined;
  const [width, height] = normalized.split("x").map(Number);
  return width / height;
}

function optionList(tool: any, key: "styles" | "ratios" | "resolutions" | "durations" | "models") {
  const options = toolOptions(tool);
  const configured = Array.isArray(options[key]) ? options[key].map((item) => String(item)).filter(Boolean) : [];
  return configured.length ? configured : DEFAULT_PARAM_OPTIONS[key];
}

export function publicGenerationToolOptions(tool: any) {
  const options = toolOptions(tool);
  const modes = asModeList(tool).filter((mode: any) => mode.enabled !== false);
  const fields = new Set([
    ...toolFields(tool),
    ...modes.flatMap((mode: any) => modeFields(tool, mode))
  ]);
  const next: Record<string, unknown> = { ...options };
  for (const [field, key] of [
    ["style", "styles"],
    ["ratio", "ratios"],
    ["resolution", "resolutions"],
    ["duration", "durations"],
    ["model", "models"]
  ] as const) {
    if (fields.has(field) && !Array.isArray(next[key])) {
      next[key] = DEFAULT_PARAM_OPTIONS[key];
    }
  }
  return next;
}

function normalizedOptionList(tool: any, key: "styles" | "ratios" | "resolutions" | "durations" | "models") {
  const list = optionList(tool, key);
  if (key !== "resolutions") return list;
  return list.map((item) => normalizeResolution(item)).filter(Boolean);
}

function numberOption(tool: any, keys: string[], fallback: number) {
  const options = toolOptions(tool);
  for (const key of keys) {
    const value = Number(options[key]);
    if (Number.isFinite(value) && value >= 0) return value;
  }
  return fallback;
}

function stringListOption(tool: any, keys: string[], fallback: string[]) {
  const options = toolOptions(tool);
  for (const key of keys) {
    if (Array.isArray(options[key])) {
      const list = options[key].map((item) => String(item)).filter(Boolean);
      if (list.length) return list;
    }
  }
  return fallback;
}

async function resolvePublicChannelOffer(channelOfferId: string | undefined) {
  const id = String(channelOfferId || "").trim();
  if (!id) return undefined;
  if (!Types.ObjectId.isValid(id)) {
    throw new ApiError(400, "GENERATION_CHANNEL_INVALID", "生成渠道不合法", {
      fieldErrors: { channelOfferId: "请选择有效的生成渠道" },
      action: "refresh_quote"
    });
  }
  const capability: any = await ModelCapabilityModel.findOne({
    _id: new Types.ObjectId(id),
    status: "online",
    publicVisible: true,
    publicEnabled: { $ne: false },
    "schema.pricingPending": { $ne: true },
    $or: [
      { providerKey: { $ne: "newapi" } },
      { "schema.endpointRoutable": true }
    ],
    deletedAt: null
  }).lean();
  if (!capability) {
    throw new ApiError(409, "GENERATION_CHANNEL_UNAVAILABLE", "所选生成渠道暂不可用", {
      fieldErrors: { channelOfferId: "请重新选择生成渠道" },
      action: "refresh_quote"
    });
  }
  return capability;
}

async function resolveTaskModel(tool: any, params: Record<string, unknown>, selectedCapability?: any) {
  const options = toolOptions(tool);
  const allowedModels = Array.from(new Set([
    ...asStringList(options.models),
    ...asStringList(options.defaultModelKey)
  ]));
  const requested = String(params.modelKey || params.model || options.defaultModelKey || allowedModels[0] || "").trim();
  if (!requested) return {};
  if ((selectedCapability || allowedModels.length) && !allowedModels.includes(requested)) {
    throw new ApiError(400, "MODEL_NOT_ALLOWED_FOR_TOOL", "当前工具不允许使用该模型", {
      fieldErrors: { modelKey: "请选择当前工具允许的模型" },
      action: "fix_form"
    });
  }
  const capability: any = selectedCapability
    || await ModelCapabilityModel.findOne({ modelKey: requested, deletedAt: null }).lean();
  if (!capability) {
    throw new ApiError(400, "MODEL_NOT_CONFIGURED", "当前模型尚未完成平台映射，暂不能用于生成", {
      fieldErrors: { model: "请选择已上线的平台模型" },
      action: "fix_form"
    });
  }
  if (capability.status !== "online") {
    throw new ApiError(400, "MODEL_OFFLINE", "模型未上线，暂不能用于生成", {
      fieldErrors: { modelKey: "请选择已上线模型" },
      action: "fix_form"
    });
  }
  if (String(capability.providerKey || capability.provider || "") === "newapi"
    && capability.schema?.endpointRoutable !== true) {
    throw new ApiError(409, "PROVIDER_ENDPOINT_UNROUTABLE", "上游接口协议暂不支持", {
      fieldErrors: { modelKey: "当前模型暂时没有可用的上游接口协议" },
      action: "refresh_quote"
    });
  }
  return {
    modelKey: capability.modelKey,
    capabilityKey: capability.capabilityKey,
    providerKey: capability.providerKey,
    upstreamModelName: capability.upstreamModelName,
    nodeType: capability.nodeType,
    inputModalities: asStringList(capability.inputModalities),
    outputModalities: asStringList(capability.outputModalities),
    costPoints: Number(capability.pricePoints ?? capability.priceCents ?? 0),
    channelOfferId: capability._id,
    pricingVersion: Math.max(1, Number(capability.pricingVersion || 1))
  };
}

function inferAcceptedAssetTypes(tool: any, fields: string[]) {
  const text = `${tool.toolKey || ""} ${tool.category || ""} ${tool.name || ""}`.toLowerCase();
  if (fields.includes("multiUpload")) return ["image"];
  if (text.includes("audio") || text.includes("音")) return ["audio", "video", "image"];
  if (text.includes("portrait") || text.includes("头像") || text.includes("写真")) return ["image"];
  if (text.includes("image-to-video") || text.includes("图生")) return ["image"];
  if (text.includes("video") || text.includes("视频")) return ["video", "image"];
  return ["image"];
}

function allowsOptionalReferenceAssets(tool: any, mode: any) {
  const options = toolOptions(tool);
  const modeOptions = mode?.options && typeof mode.options === "object" ? mode.options as Record<string, unknown> : {};
  return options.allowReferenceUpload === true || modeOptions.allowReferenceUpload === true;
}

function labelForField(field: "style" | "ratio" | "resolution" | "duration" | "model") {
  if (field === "ratio") return "画面比例";
  if (field === "resolution") return "分辨率";
  if (field === "duration") return "视频时长";
  if (field === "model") return "模型";
  return "风格";
}

function allowedResolutionsForRatio(tool: any, ratio: string) {
  const options = toolOptions(tool);
  const maps = [options.ratioResolutionMap, options.ratioResolutions];
  for (const candidate of maps) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const list = (candidate as Record<string, unknown>)[ratio];
    if (Array.isArray(list)) {
      return list.map((item) => normalizeResolution(item)).filter(Boolean);
    }
  }
  return undefined;
}

function resolutionParts(value: unknown) {
  const normalized = normalizeResolution(value);
  if (!normalized || !normalized.includes("x")) return undefined;
  const [width, height] = normalized.split("x").map(Number);
  return { normalized, width, height };
}

function customResolutionConfig(tool: any) {
  const options = toolOptions(tool);
  const raw = options.customResolution && typeof options.customResolution === "object"
    ? options.customResolution as Record<string, unknown>
    : {};
  const enabled = options.allowCustomResolution === true || raw.enabled === true;
  if (!enabled) return undefined;
  const numberValue = (key: string, fallback: number) => {
    const value = Number(raw[key]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };
  return {
    minWidth: numberValue("minWidth", 64),
    maxWidth: numberValue("maxWidth", 8192),
    minHeight: numberValue("minHeight", 64),
    maxHeight: numberValue("maxHeight", 8192),
    maxPixels: numberValue("maxPixels", 8192 * 8192),
    step: numberValue("step", 1),
    ratioTolerance: numberValue("ratioTolerance", 0.04)
  };
}

function validateCustomResolution(tool: any, resolution: unknown, ratio?: unknown) {
  const config = customResolutionConfig(tool);
  if (!config) return "当前工具不支持自定义分辨率";
  const parsed = resolutionParts(resolution);
  if (!parsed) return "请输入有效分辨率，例如 1024x1024";
  if (
    parsed.width < config.minWidth ||
    parsed.width > config.maxWidth ||
    parsed.height < config.minHeight ||
    parsed.height > config.maxHeight
  ) {
    return `自定义分辨率需在 ${config.minWidth}x${config.minHeight} 到 ${config.maxWidth}x${config.maxHeight} 范围内`;
  }
  if (parsed.width * parsed.height > config.maxPixels) {
    return `自定义分辨率像素总量不能超过 ${config.maxPixels}`;
  }
  if (config.step > 1 && (parsed.width % config.step !== 0 || parsed.height % config.step !== 0)) {
    return `自定义分辨率宽高需为 ${config.step} 的整数倍`;
  }
  const expected = parseRatio(ratio);
  const actual = parseResolutionRatio(parsed.normalized);
  if (expected && actual && Math.abs(expected - actual) / expected > config.ratioTolerance) {
    return `${parsed.normalized} 与 ${ratio} 不匹配，请调整宽高或切换比例`;
  }
  return "";
}

function validateResolutionMatchesRatio(input: {
  fieldErrors: Record<string, string>;
  tool: any;
  ratio?: unknown;
  resolution?: unknown;
}) {
  const ratio = String(input.ratio || "").trim();
  const resolution = normalizeResolution(input.resolution);
  if (!ratio || !resolution) return;

  const mapped = allowedResolutionsForRatio(input.tool, ratio);
  if (mapped && mapped.length) {
    if (!mapped.includes(resolution)) {
      input.fieldErrors.resolution = `${resolution} 不适用于 ${ratio}，请选择该比例允许的分辨率`;
    }
    return;
  }

  const expected = parseRatio(ratio);
  const actual = parseResolutionRatio(resolution);
  if (!expected || !actual) return;
  if (Math.abs(expected - actual) / expected > 0.04) {
    input.fieldErrors.resolution = `${resolution} 与 ${ratio} 不匹配，请选择同一画面比例下的分辨率`;
  }
}

function validateOptionParam(input: {
  fieldErrors: Record<string, string>;
  validatedParams: Record<string, unknown>;
  rawParams: Record<string, unknown>;
  tool: any;
  field: "style" | "ratio" | "resolution" | "duration" | "model";
  optionKey: "styles" | "ratios" | "resolutions" | "durations" | "models";
}) {
  const rawValue = input.field === "resolution"
    ? input.rawParams.resolution || input.rawParams.size
    : input.rawParams[input.field];
  const value = input.field === "resolution"
    ? normalizeResolution(rawValue)
    : String(rawValue || "").trim();
  const allowed = normalizedOptionList(input.tool, input.optionKey);
  if (!value) {
    input.fieldErrors[input.field] = `请选择${labelForField(input.field)}`;
    return;
  }
  if (!allowed.includes(value)) {
    input.fieldErrors[input.field] = `${value} 不在当前工具允许选项内`;
    return;
  }
  if (!value) {
    input.fieldErrors[input.field] = `请选择${input.field === "ratio" ? "画面比例" : input.field === "duration" ? "视频时长" : input.field === "model" ? "模型" : "风格"}`;
    return;
  }
  if (!allowed.includes(value)) {
    input.fieldErrors[input.field] = `${value} 不在当前工具允许选项内`;
    return;
  }
  input.validatedParams[input.field] = value;
  if (input.field === "resolution") {
    input.validatedParams.size = value;
  }
}

async function validateModeAssets(input: {
  userId: Types.ObjectId;
  tool: any;
  mode: any;
  inputAssetIds?: Types.ObjectId[];
  inputAssets?: Record<string, Types.ObjectId[]>;
  fieldErrors: Record<string, string>;
}) {
  const slots = modeAssetSlots(input.tool, input.mode);
  if (!slots.length) {
    if (Object.keys(input.inputAssets || {}).length) {
      input.fieldErrors.inputAssets = "当前模式不支持按槽位提交素材";
      return {
        inputAssets: {},
        inputAssetIds: []
      };
    }
    return undefined;
  }

  const normalizedInputAssets: Record<string, Types.ObjectId[]> = {};
  const allowedSlotKeys = new Set(slots.map((slot: any) => slot.slotKey));
  for (const [slotKey, ids] of Object.entries(input.inputAssets || {})) {
    if (!allowedSlotKeys.has(slotKey)) {
      input.fieldErrors[`inputAssets.${slotKey}`] = "当前模式不支持该素材槽位";
      continue;
    }
    normalizedInputAssets[slotKey] = ([] as Types.ObjectId[]).concat(ids || []);
  }

  const legacyIds = input.inputAssetIds || [];
  if (!Object.keys(normalizedInputAssets).length && legacyIds.length) {
    if (slots.length === 1) {
      normalizedInputAssets[slots[0].slotKey] = legacyIds;
    } else {
      input.fieldErrors.inputAssets = "当前模式需要按素材槽位上传，不能只提交通用素材列表";
    }
  }

  const seen = new Set<string>();
  const flatIds: Types.ObjectId[] = [];
  for (const slot of slots) {
    const ids = normalizedInputAssets[slot.slotKey] || [];
    const min = slotMinCount(slot);
    const max = slotMaxCount(slot);
    if (ids.length < min) {
      input.fieldErrors[`inputAssets.${slot.slotKey}`] = `请上传${slotLabel(slot)}`;
    }
    if (ids.length > max) {
      input.fieldErrors[`inputAssets.${slot.slotKey}`] = `${slotLabel(slot)}最多上传 ${max} 个素材`;
    }
    for (const id of ids) {
      const text = id.toString();
      if (seen.has(text)) {
        input.fieldErrors[`inputAssets.${slot.slotKey}`] = "同一素材不能重复绑定到多个槽位";
        continue;
      }
      seen.add(text);
      flatIds.push(id);
    }
  }

  let assets: any[] = [];
  if (flatIds.length) {
    assets = await AssetModel.find({
      _id: { $in: flatIds },
      userId: input.userId,
      deletedAt: null
    }).lean();
    if (assets.length !== flatIds.length) {
      input.fieldErrors.inputAssets = "素材不存在、已删除或不属于当前用户";
    }
  }

  const assetById = new Map(assets.map((asset) => [String(asset._id), asset]));
  for (const slot of slots) {
    const ids = normalizedInputAssets[slot.slotKey] || [];
    const acceptedTypes = slotAcceptTypes(slot);
    for (const id of ids) {
      const asset = assetById.get(id.toString());
      if (!asset) continue;
      if (!acceptedTypes.includes(String(asset.type || "").toLowerCase())) {
        input.fieldErrors[`inputAssets.${slot.slotKey}`] = `${slotLabel(slot)}不支持${ASSET_LIMITS[asset.type]?.label || "该类型"}素材`;
        continue;
      }
      const limit = ASSET_LIMITS[asset.type];
      if (limit && Number(asset.size || 0) > limit.maxSize) {
        input.fieldErrors[`inputAssets.${slot.slotKey}`] = `${slotLabel(slot)}超过大小限制`;
      }
    }
  }

  return {
    inputAssets: normalizedInputAssets,
    inputAssetIds: flatIds,
    inputAssetTypes: Array.from(new Set(assets.map((asset) => String(asset.type || "").toLowerCase()).filter(Boolean)))
  };
}

async function validateGenerationInput(options: {
  userId: Types.ObjectId;
  tool: any;
  prompt: string;
  modeKey?: string;
  params?: Record<string, unknown>;
  inputAssetIds?: Types.ObjectId[];
  inputAssets?: Record<string, Types.ObjectId[]>;
}) {
  const selectedMode = selectToolMode(options.tool, options.modeKey);
  const requestedModeKey = String(options.modeKey || "").trim();
  const fieldErrors: Record<string, string> = {};
  if (requestedModeKey && !selectedMode && asModeList(options.tool).length) {
    fieldErrors.modeKey = "请选择当前工具支持的生成模式";
  }
  const activeTool = toolForMode(options.tool, selectedMode);
  const fields = selectedMode ? modeFields(options.tool, selectedMode) : toolFields(options.tool);
  const rawParams = options.params || {};
  const validatedParams: Record<string, unknown> = {};

  for (const [field, optionKey] of [
    ["style", "styles"],
    ["ratio", "ratios"],
    ["resolution", "resolutions"],
    ["duration", "durations"],
    ["model", "models"]
  ] as const) {
    if (fields.includes(field)) {
      validateOptionParam({ fieldErrors, validatedParams, rawParams, tool: activeTool, field, optionKey });
    }
  }
  if (fields.includes("ratio") && fields.includes("resolution")) {
    validateResolutionMatchesRatio({
      fieldErrors,
      tool: activeTool,
      ratio: validatedParams.ratio,
      resolution: validatedParams.resolution
    });
  }

  const modeAssets = await validateModeAssets({
    userId: options.userId,
    tool: options.tool,
    mode: selectedMode,
    inputAssetIds: options.inputAssetIds,
    inputAssets: options.inputAssets,
    fieldErrors
  });

  if (modeAssets) {
    if (Object.keys(fieldErrors).length) {
      throw new ApiError(400, "GENERATION_INPUT_INVALID", "生成参数校验不通过", {
        fieldErrors,
        action: "fix_form"
      });
    }
    const modeKey = selectedMode ? modeKeyOf(selectedMode) : undefined;
    return {
      mode: selectedMode,
      modeKey,
      tool: activeTool,
      outputType: selectedMode?.outputType,
      params: {
        ...validatedParams,
        ...(modeKey ? { modeKey } : {}),
        count: BUSINESS_LIMITS.generationResultCount
      },
      inputAssetIds: modeAssets.inputAssetIds,
      inputAssets: modeAssets.inputAssets,
      inputAssetTypes: modeAssets.inputAssetTypes
    };
  }

  const requiresUpload = fields.includes("upload") || fields.includes("multiUpload");
  const rawAssetIds = options.inputAssetIds || [];
  const uniqueAssetIds = [...new Map(rawAssetIds.map((id) => [id.toString(), id])).values()];
  const optionalReferenceUpload = !requiresUpload && uniqueAssetIds.length > 0 && allowsOptionalReferenceAssets(activeTool, selectedMode);
  if (uniqueAssetIds.length !== rawAssetIds.length) {
    fieldErrors.inputAssetIds = "素材不能重复选择";
  }

  const minAssets = fields.includes("multiUpload")
    ? numberOption(activeTool, ["uploadMin", "minUploadCount", "minAssetCount"], 2)
    : fields.includes("upload")
      ? numberOption(activeTool, ["uploadMin", "minUploadCount", "minAssetCount"], 1)
      : 0;
  const maxAssets = optionalReferenceUpload
    ? numberOption(activeTool, ["referenceUploadMax", "maxReferenceUploadCount"], 1)
    : fields.includes("multiUpload")
    ? numberOption(activeTool, ["uploadMax", "maxUploadCount", "maxAssetCount"], 6)
    : fields.includes("upload")
      ? numberOption(activeTool, ["uploadMax", "maxUploadCount", "maxAssetCount"], 1)
      : 0;

  if (!requiresUpload && uniqueAssetIds.length && !optionalReferenceUpload) {
    fieldErrors.inputAssetIds = "当前工具不需要上传素材";
  }
  if (requiresUpload && uniqueAssetIds.length < minAssets) {
    fieldErrors.inputAssetIds = `请至少上传 ${minAssets} 个有效素材`;
  }
  if ((requiresUpload || optionalReferenceUpload) && uniqueAssetIds.length > maxAssets) {
    fieldErrors.inputAssetIds = `最多上传 ${maxAssets} 个素材`;
  }

  let assets: any[] = [];
  if (uniqueAssetIds.length) {
    assets = await AssetModel.find({
      _id: { $in: uniqueAssetIds },
      userId: options.userId,
      deletedAt: null
    }).lean();
    if (assets.length !== uniqueAssetIds.length) {
      fieldErrors.inputAssetIds = "素材不存在、已删除或不属于当前用户";
    }
  }

  if ((requiresUpload || optionalReferenceUpload) && assets.length) {
    const acceptedTypes = stringListOption(
      activeTool,
      optionalReferenceUpload
        ? ["referenceAcceptAssetTypes", "referenceAssetTypes"]
        : ["acceptAssetTypes", "assetTypes", "uploadTypes"],
      optionalReferenceUpload ? ["image"] : inferAcceptedAssetTypes(activeTool, fields)
    );
    const invalidAsset = assets.find((asset) => !acceptedTypes.includes(asset.type));
    if (invalidAsset) {
      fieldErrors.inputAssetIds = `当前工具不支持${ASSET_LIMITS[invalidAsset.type]?.label || "该类型"}素材`;
    }
    const oversizedAsset = assets.find((asset) => {
      const limit = ASSET_LIMITS[asset.type];
      return limit && Number(asset.size || 0) > limit.maxSize;
    });
    if (oversizedAsset) {
      const limit = ASSET_LIMITS[oversizedAsset.type];
      fieldErrors.inputAssetIds = `${limit.label}素材超过大小限制`;
    }
  }

  if (Object.keys(fieldErrors).length) {
    throw new ApiError(400, "GENERATION_INPUT_INVALID", "生成参数校验不通过", {
      fieldErrors,
      action: "fix_form"
    });
  }

  return {
    mode: selectedMode,
    modeKey: selectedMode ? modeKeyOf(selectedMode) : undefined,
    tool: activeTool,
    outputType: selectedMode?.outputType,
    params: {
      ...validatedParams,
      ...(selectedMode ? { modeKey: modeKeyOf(selectedMode) } : {}),
      count: BUSINESS_LIMITS.generationResultCount
    },
    inputAssetIds: uniqueAssetIds,
    inputAssets: {},
    inputAssetTypes: Array.from(new Set(assets.map((asset) => String(asset.type || "").toLowerCase()).filter(Boolean)))
  };
}

export function requiredInputModalitiesForValidatedTask(validated: {
  inputAssetTypes?: string[];
}) {
  return Array.from(new Set(
    (validated.inputAssetTypes || [])
      .map((type) => String(type || "").trim().toLowerCase())
      .filter(Boolean)
  ));
}

function assertModelSupportsInputAssets(modelMeta: any, validated: {
  inputAssetTypes?: string[];
}) {
  const required = requiredInputModalitiesForValidatedTask(validated);
  if (!required.length || !modelMeta?.modelKey) return;
  const supported = new Set(asStringList(modelMeta.inputModalities).map((item) => item.toLowerCase()));
  const missing = required.find((item) => !supported.has(item));
  if (!missing) return;
  throw new ApiError(400, "MODEL_INPUT_MODALITY_UNSUPPORTED", "当前模型不支持该模式所需的素材输入", {
    fieldErrors: {
      model: `当前模型不支持 ${missing} 输入，请切换支持该素材输入的模型或生成模式`
    },
    action: "fix_form"
  });
}

function stableQuoteValue(value: unknown): unknown {
  if (value instanceof Types.ObjectId) return value.toString();
  if (Array.isArray(value)) return value.map(stableQuoteValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => [key, stableQuoteValue(entry)])
  );
}

function generationRequestHash(input: {
  toolKey: string;
  prompt: string;
  modeKey?: string;
  channelOfferId?: Types.ObjectId;
  params: Record<string, unknown>;
  inputAssetIds?: Types.ObjectId[];
  inputAssets?: Record<string, Types.ObjectId[]>;
}) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(stableQuoteValue(input)))
    .digest("hex");
}

const GENERATION_QUOTE_TTL_MS = 10 * 60 * 1000;

async function resolveGenerationQuote(options: {
  userId: Types.ObjectId;
  toolKey: string;
  prompt: string;
  modeKey?: string;
  params?: Record<string, unknown>;
  modelKey?: string;
  channelOfferId?: string;
  inputAssetIds?: Types.ObjectId[];
  inputAssets?: Record<string, Types.ObjectId[]>;
}) {
  await assertAppFeatureEnabled("generation");

  const tool = assertFound(
    await ToolModel.findOne({ toolKey: options.toolKey, enabled: true, deletedAt: null }),
    "工具不存在或已下架"
  );

  const prompt = options.prompt.trim();
  if (!prompt || prompt.length > BUSINESS_LIMITS.promptMaxLength) {
    throw new ApiError(400, "PROMPT_INVALID", "提示词长度需为 1 到 500 字", {
      fieldErrors: { prompt: "提示词长度需为 1 到 500 字" },
      action: "fix_form"
    });
  }

  const selectedCapability = await resolvePublicChannelOffer(options.channelOfferId);
  const selectedModelKey = String(selectedCapability?.modelKey || options.modelKey || "").trim();
  const validated = await validateGenerationInput({
    userId: options.userId,
    tool,
    prompt,
    modeKey: options.modeKey,
    params: {
      ...(options.params || {}),
      ...(selectedModelKey ? { model: selectedModelKey, modelKey: selectedModelKey } : {})
    },
    inputAssetIds: options.inputAssetIds,
    inputAssets: options.inputAssets
  });
  const modelMeta: any = await resolveTaskModel(validated.tool, validated.params, selectedCapability);
  assertModelSupportsInputAssets(modelMeta, validated);
  const costPoints = normalizedCostPoints(modelMeta.costPoints ?? validated.tool.cost ?? tool.cost ?? 0);
  const outputType = String(validated.outputType || validated.tool.category || tool.category || "image");
  const channelOfferId = selectedCapability?._id as Types.ObjectId | undefined;
  const requestHash = generationRequestHash({
    toolKey: String(tool.toolKey),
    prompt,
    modeKey: validated.modeKey,
    channelOfferId,
    params: validated.params,
    inputAssetIds: validated.inputAssetIds,
    inputAssets: validated.inputAssets
  });

  return {
    tool,
    prompt,
    validated,
    modelMeta,
    costPoints,
    outputType,
    channelOfferId,
    requestHash
  };
}

export async function createGenerationQuote(options: {
  userId: Types.ObjectId;
  toolKey: string;
  prompt: string;
  modeKey?: string;
  params?: Record<string, unknown>;
  channelOfferId: string;
  inputAssetIds?: Types.ObjectId[];
  inputAssets?: Record<string, Types.ObjectId[]>;
}) {
  const quote = await resolveGenerationQuote(options);
  if (!quote.channelOfferId || !quote.modelMeta.modelKey) {
    throw new ApiError(400, "GENERATION_CHANNEL_REQUIRED", "请选择生成渠道后再获取报价", {
      fieldErrors: { channelOfferId: "请选择生成渠道" },
      action: "fix_form"
    });
  }
  const expiresAt = new Date(Date.now() + GENERATION_QUOTE_TTL_MS);
  const row = await GenerationQuoteModel.create({
    userId: options.userId,
    channelOfferId: quote.channelOfferId,
    toolKey: quote.tool.toolKey,
    modeKey: quote.validated.modeKey,
    requestHash: quote.requestHash,
    pricePoints: quote.costPoints,
    pricingVersion: quote.modelMeta.pricingVersion || 1,
    modelKey: quote.modelMeta.modelKey,
    capabilityKey: quote.modelMeta.capabilityKey,
    providerKey: quote.modelMeta.providerKey,
    upstreamModelName: quote.modelMeta.upstreamModelName,
    expiresAt,
    purgeAt: expiresAt
  });
  return {
    quoteId: row._id.toString(),
    channelOfferId: quote.channelOfferId.toString(),
    toolKey: quote.tool.toolKey,
    modeKey: quote.validated.modeKey,
    pricePoints: quote.costPoints,
    pricingVersion: quote.modelMeta.pricingVersion || 1,
    expiresAt
  };
}

export async function quoteGenerationCost(options: {
  userId: Types.ObjectId;
  toolKey: string;
  prompt: string;
  modeKey?: string;
  params?: Record<string, unknown>;
  modelKey?: string;
  channelOfferId?: string;
  inputAssetIds?: Types.ObjectId[];
  inputAssets?: Record<string, Types.ObjectId[]>;
}) {
  const quote = await resolveGenerationQuote(options);
  return {
    tool: quote.tool,
    modeKey: quote.validated.modeKey,
    modelKey: quote.modelMeta.modelKey,
    channelOfferId: quote.channelOfferId?.toString(),
    pricingVersion: quote.modelMeta.pricingVersion,
    outputType: quote.outputType,
    costPoints: quote.costPoints
  };
}

export async function createGenerationTask(options: {
  user: User & { _id: Types.ObjectId };
  toolKey: string;
  prompt: string;
  modeKey?: string;
  params?: Record<string, unknown>;
  modelKey?: string;
  channelOfferId?: string;
  quoteId?: string;
  inputAssetIds?: Types.ObjectId[];
  inputAssets?: Record<string, Types.ObjectId[]>;
  retryFromTaskId?: Types.ObjectId;
  creditMode?: "immediate" | "external";
}) {
  const resolvedQuote = await resolveGenerationQuote({
    userId: options.user._id,
    toolKey: options.toolKey,
    prompt: options.prompt,
    modeKey: options.modeKey,
    params: options.params,
    modelKey: options.modelKey,
    channelOfferId: options.channelOfferId,
    inputAssetIds: options.inputAssetIds,
    inputAssets: options.inputAssets
  });
  const {
    tool,
    prompt,
    validated,
    modelMeta,
    outputType
  } = resolvedQuote;

  let lockedQuote: any = null;
  let costPoints = resolvedQuote.costPoints;
  if (resolvedQuote.channelOfferId) {
    if (!options.quoteId || !Types.ObjectId.isValid(options.quoteId)) {
      throw new ApiError(409, "GENERATION_QUOTE_REQUIRED", "请先确认当前渠道报价", {
        action: "refresh_quote"
      });
    }
    lockedQuote = await GenerationQuoteModel.findOne({
      _id: new Types.ObjectId(options.quoteId),
      userId: options.user._id,
      deletedAt: null
    }).lean();
    if (!lockedQuote) {
      throw new ApiError(409, "GENERATION_QUOTE_NOT_FOUND", "生成报价不存在，请重新获取", {
        action: "refresh_quote"
      });
    }
    if (lockedQuote.consumedAt) {
      throw new ApiError(409, "GENERATION_QUOTE_CONSUMED", "该生成报价已经使用，请重新获取", {
        action: "refresh_quote"
      });
    }
    if (new Date(lockedQuote.expiresAt).getTime() <= Date.now()) {
      throw new ApiError(409, "GENERATION_QUOTE_EXPIRED", "生成报价已过期，请重新确认", {
        action: "refresh_quote"
      });
    }
    if (
      String(lockedQuote.channelOfferId) !== String(resolvedQuote.channelOfferId)
      || lockedQuote.requestHash !== resolvedQuote.requestHash
      || lockedQuote.modelKey !== modelMeta.modelKey
    ) {
      throw new ApiError(409, "GENERATION_QUOTE_MISMATCH", "生成参数或渠道已变化，请重新确认报价", {
        action: "refresh_quote"
      });
    }
    costPoints = normalizedCostPoints(lockedQuote.pricePoints);
  } else if (options.quoteId) {
    throw new ApiError(400, "GENERATION_QUOTE_CHANNEL_REQUIRED", "报价必须与生成渠道一起提交", {
      action: "refresh_quote"
    });
  }

  let taskResult: any = null;
  let workResult: any = null;
  const taskId = new Types.ObjectId();
  try {
    await withOptionalTransaction(async (session) => {
      const activeCountQuery = GenerationTaskModel.countDocuments({
        userId: options.user._id,
        status: { $in: ["queued", "processing"] },
        deletedAt: null
      });
      if (session) activeCountQuery.session(session);
      const activeCount = await activeCountQuery;
      if (activeCount >= BUSINESS_LIMITS.maxActiveTasksPerUser) {
        throw new ApiError(429, "ACTIVE_TASK_LIMIT", "当前生成任务较多，请稍后再试", {
          retryable: true,
          action: "retry"
        });
      }

      if (lockedQuote) {
        const claimedQuote = await GenerationQuoteModel.findOneAndUpdate(
          {
            _id: lockedQuote._id,
            userId: options.user._id,
            requestHash: resolvedQuote.requestHash,
            consumedAt: { $exists: false },
            expiresAt: { $gt: new Date() },
            deletedAt: null
          },
          {
            $set: { consumedAt: new Date(), taskId },
            $unset: { purgeAt: 1 }
          },
          { new: true, ...(session ? { session } : {}) }
        );
        if (!claimedQuote) {
          throw new ApiError(409, "GENERATION_QUOTE_UNAVAILABLE", "生成报价已失效或正在使用，请重新获取", {
            action: "refresh_quote"
          });
        }
      }

      const consume = options.creditMode === "external"
        ? null
        : await adjustCredits({
          userId: options.user._id,
          type: "consume",
          amount: -costPoints,
          reason: "generation_task",
          relatedId: taskId,
          idempotencyKey: `generation_consume:${taskId.toString()}`,
          session
        });

      const taskRows = await GenerationTaskModel.create([{
        _id: taskId,
        userId: options.user._id,
        toolKey: options.toolKey,
        prompt,
        params: {
          ...validated.params,
          ...(modelMeta.modelKey ? { modelKey: modelMeta.modelKey } : {})
        },
        modeKey: validated.modeKey,
        inputAssetIds: validated.inputAssetIds,
        inputAssets: validated.inputAssets,
        status: "queued",
        costPoints,
        quoteId: lockedQuote?._id,
        channelOfferId: resolvedQuote.channelOfferId,
        pricingVersion: lockedQuote?.pricingVersion || modelMeta.pricingVersion,
        consumedTransactionId: consume?._id,
        retryFromTaskId: options.retryFromTaskId,
        modelKey: modelMeta.modelKey,
        capabilityKey: modelMeta.capabilityKey,
        providerKey: modelMeta.providerKey,
        upstreamModelName: modelMeta.upstreamModelName,
        maxAttempts: 5,
        providerAttempts: 0
      }], writeOptions(session));

      const workRows = await WorkModel.create([{
        userId: options.user._id,
        generationTaskId: taskRows[0]._id,
        toolKey: options.toolKey,
        title: prompt.slice(0, 32),
        prompt,
        params: {
          ...validated.params,
          ...(modelMeta.modelKey ? { modelKey: modelMeta.modelKey } : {})
        },
        modeKey: validated.modeKey,
        inputAssetIds: validated.inputAssetIds,
        inputAssets: validated.inputAssets,
        quoteId: lockedQuote?._id,
        channelOfferId: resolvedQuote.channelOfferId,
        modelKey: modelMeta.modelKey,
        capabilityKey: modelMeta.capabilityKey,
        providerKey: modelMeta.providerKey,
        type: outputType === "video" ? "video" : outputType === "audio" ? "audio" : "image",
        status: "queued",
        downloadEnabled: PUBLIC_DOWNLOAD_DEFAULT,
        galleryVisible: false,
        galleryStatus: "private",
        shareTicket: nanoid(24)
      }], writeOptions(session));
      taskResult = taskRows[0];
      workResult = workRows[0];
    });
  } catch (error) {
    if (lockedQuote && !(await GenerationTaskModel.exists({ _id: taskId }))) {
      const releaseUpdate: Record<string, unknown> = {
        $unset: { consumedAt: 1, taskId: 1 }
      };
      if (!lockedQuote.paymentOrderId) {
        releaseUpdate.$set = { purgeAt: lockedQuote.expiresAt };
      }
      await GenerationQuoteModel.updateOne(
        { _id: lockedQuote._id, taskId },
        releaseUpdate
      ).catch(() => undefined);
    }
    throw error;
  }

  return { task: taskResult, work: workResult };
}

function objectIdList(value: unknown) {
  return ([] as unknown[])
    .concat((value || []) as any)
    .map((item) => String(item || "").trim())
    .filter((item) => Types.ObjectId.isValid(item));
}

export async function prepareWorkReuseContext(options: {
  work: any;
  userId: Types.ObjectId;
}) {
  const sourceTask: any = options.work.generationTaskId
    ? await GenerationTaskModel.findOne({ _id: options.work.generationTaskId, deletedAt: null }).lean()
    : null;
  const sourceInputAssets = options.work.inputAssets && typeof options.work.inputAssets === "object"
    ? options.work.inputAssets as Record<string, unknown>
    : sourceTask?.inputAssets && typeof sourceTask.inputAssets === "object"
      ? sourceTask.inputAssets as Record<string, unknown>
      : {};
  const flatIds = objectIdList(
    Array.isArray(options.work.inputAssetIds) && options.work.inputAssetIds.length
      ? options.work.inputAssetIds
      : sourceTask?.inputAssetIds
  );
  const orderedSourceIds = Array.from(new Set([
    ...flatIds,
    ...Object.values(sourceInputAssets).flatMap(objectIdList)
  ]));
  const sourceAssets = orderedSourceIds.length
    ? await AssetModel.find({
      _id: { $in: orderedSourceIds.map((id) => new Types.ObjectId(id)) },
      userId: options.work.userId,
      deletedAt: null
    }).lean()
    : [];
  const sourceAssetById = new Map(sourceAssets.map((asset: any) => [String(asset._id), asset]));
  const targetAssetBySourceId = new Map<string, any>();
  const sameOwner = String(options.work.userId) === options.userId.toString();

  for (const sourceId of orderedSourceIds) {
    const sourceAsset: any = sourceAssetById.get(sourceId);
    if (!sourceAsset) continue;
    if (sameOwner) {
      targetAssetBySourceId.set(sourceId, sourceAsset);
      continue;
    }
    let cloned: any;
    try {
      cloned = await AssetModel.findOneAndUpdate(
        { userId: options.userId, sourceAssetId: sourceAsset._id },
        {
          $setOnInsert: {
            userId: options.userId,
            sourceAssetId: sourceAsset._id,
            sourceWorkId: options.work._id,
            type: sourceAsset.type,
            url: sourceAsset.url,
            ossKey: sourceAsset.ossKey,
            mimeType: sourceAsset.mimeType,
            size: sourceAsset.size,
            width: sourceAsset.width,
            height: sourceAsset.height,
            duration: sourceAsset.duration
          }
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    } catch (error: any) {
      if (error?.code !== 11000) throw error;
      cloned = await AssetModel.findOne({ userId: options.userId, sourceAssetId: sourceAsset._id });
    }
    if (cloned) targetAssetBySourceId.set(sourceId, cloned.toObject ? cloned.toObject() : cloned);
  }

  const remapIds = (value: unknown) => objectIdList(value)
    .map((sourceId) => targetAssetBySourceId.get(sourceId)?._id)
    .filter(Boolean)
    .map((id) => String(id));
  const inputAssetIds = remapIds(flatIds.length ? flatIds : orderedSourceIds);
  const inputAssets = Object.fromEntries(
    Object.entries(sourceInputAssets).map(([slotKey, ids]) => [slotKey, remapIds(ids)])
  );
  const assets = orderedSourceIds
    .map((sourceId) => targetAssetBySourceId.get(sourceId))
    .filter(Boolean)
    .map((asset: any) => ({
      id: String(asset._id),
      type: asset.type || "image",
      url: asset.url || "",
      mimeType: asset.mimeType || "",
      size: asset.size ?? 0,
      width: asset.width,
      height: asset.height,
      duration: asset.duration
    }));

  return {
    sourceWorkId: String(options.work._id),
    toolKey: options.work.toolKey,
    prompt: options.work.prompt || "",
    params: options.work.params || {},
    modeKey: options.work.modeKey || options.work.params?.modeKey,
    modelKey: options.work.modelKey || sourceTask?.modelKey || options.work.params?.modelKey,
    channelOfferId: options.work.channelOfferId ? String(options.work.channelOfferId) : undefined,
    inputAssetIds,
    inputAssets,
    assets
  };
}

export async function retryGenerationTask(taskId: Types.ObjectId, options: { userId?: Types.ObjectId } = {}) {
  const query: Record<string, unknown> = {
    _id: taskId,
    status: "failed",
    deletedAt: null
  };
  if (options.userId) {
    query.userId = options.userId;
  }

  const task: any = assertFound(
    await GenerationTaskModel.findOne(query),
    "任务不可重试"
  );
  const user = assertFound(
    await UserModel.findOne({ _id: task.userId, deletedAt: null }),
    "用户不存在"
  );

  const channelOfferId = task.channelOfferId ? String(task.channelOfferId) : undefined;
  const retryQuote = channelOfferId
    ? await createGenerationQuote({
      userId: task.userId,
      toolKey: task.toolKey,
      prompt: task.prompt,
      modeKey: task.modeKey,
      params: task.params as Record<string, unknown>,
      channelOfferId,
      inputAssetIds: task.inputAssetIds as Types.ObjectId[],
      inputAssets: task.inputAssets as Record<string, Types.ObjectId[]>
    })
    : undefined;

  return createGenerationTask({
    user: user as any,
    toolKey: task.toolKey,
    prompt: task.prompt,
    modeKey: task.modeKey,
    params: task.params as Record<string, unknown>,
    modelKey: channelOfferId ? undefined : task.modelKey,
    channelOfferId,
    quoteId: retryQuote?.quoteId,
    inputAssetIds: task.inputAssetIds as Types.ObjectId[],
    inputAssets: task.inputAssets as Record<string, Types.ObjectId[]>,
    retryFromTaskId: task._id
  });
}

export async function requeueStaleGenerationTasks(timeoutMs: number) {
  const before = new Date(Date.now() - timeoutMs);
  return GenerationTaskModel.updateMany(
    {
      status: "processing",
      processingStartedAt: { $lt: before },
      deletedAt: null,
      $or: [
        { providerJobId: { $exists: false } },
        { providerJobId: null }
      ]
    },
    {
      $set: { status: "queued" },
      $unset: { processingStartedAt: 1, failureReason: 1 }
    }
  );
}

export async function claimNextGenerationTask() {
  return GenerationTaskModel.findOneAndUpdate(
    {
      status: "queued",
      deletedAt: null
    },
    {
      $set: {
        status: "processing",
        processingStartedAt: new Date(),
        lastAttemptAt: new Date()
      },
      $unset: { failureReason: 1 }
    },
    {
      new: true,
      sort: { createdAt: 1 }
    }
  );
}

export async function rollbackTask(taskId: Types.ObjectId, reason: string) {
  const task = assertFound(await GenerationTaskModel.findById(taskId), "生成任务不存在");
  if (task.rollbackTransactionId || !task.consumedTransactionId || !task.costPoints) {
    return task;
  }
  const policy = await getCreditPolicy();
  if (!policy.generationFailureRollback) {
    return task;
  }
  const rollback = await adjustCredits({
    userId: task.userId,
    type: "rollback",
    amount: task.costPoints,
    reason,
    relatedId: task._id,
    idempotencyKey: `generation_rollback:${task._id.toString()}`
  });
  task.rollbackTransactionId = rollback._id;
  await task.save();
  return task;
}

async function failProcessingTask(task: any, input: {
  failureReason: string;
  rollbackReason: string;
  providerAttempts?: number;
  providerKey?: string;
  newApiModel?: string;
  providerRequestId?: string;
  providerJobId?: Types.ObjectId;
}) {
  const failedTask = await GenerationTaskModel.findOneAndUpdate(
    { _id: task._id, status: "processing" },
    {
      $set: {
        status: "failed",
        providerAttempts: input.providerAttempts ?? task.providerAttempts ?? 0,
        providerKey: input.providerKey,
        newApiModel: input.newApiModel,
        providerRequestId: input.providerRequestId,
        ...(input.providerJobId ? { providerJobId: input.providerJobId } : {}),
        failureReason: input.failureReason,
        finishedAt: new Date()
      },
      $unset: { processingStartedAt: 1 }
    },
    { new: true }
  );
  if (!failedTask) {
    return assertFound(await GenerationTaskModel.findById(task._id), "生成任务不存在");
  }
  if (failedTask.providerJobId) {
    await ProviderJobModel.updateOne(
      { _id: failedTask.providerJobId },
      {
        $set: {
          status: "failed",
          errorMessage: failedTask.failureReason,
          finishedAt: new Date()
        },
        $unset: { nextResultDownloadAt: 1 }
      }
    );
  }
  await WorkModel.updateOne(
    { generationTaskId: task._id },
    {
      status: "failed",
      failureReason: failedTask.failureReason
    }
  );
  await rollbackTask(failedTask._id, input.rollbackReason);
  return failedTask;
}

class TaskNoLongerProcessingError extends Error {}

async function createProviderJobRecord(task: any, result: any, status: "processing" | "succeeded" | "failed", session?: ClientSession) {
  const rows = await ProviderJobModel.create([{
    userId: task.userId,
    providerKey: result.providerKey || task.providerKey || "newapi",
    modelKey: task.modelKey || result.model || task.upstreamModelName || "newapi",
    upstreamModelName: result.model || task.upstreamModelName,
    upstreamJobId: result.upstreamJobId || result.requestId,
    localRefType: "generation_task",
    localRefId: task._id,
    mode: result.providerMode === "async" ? "polling" : "sync",
    status,
    pollingUrl: result.pollingUrl,
    requestPayload: result.requestPayload || {},
    responsePayload: result.responsePayload || {},
    providerRequestId: result.requestId,
    upstreamHttpStatus: result.upstreamHttpStatus,
    upstreamStatus: result.upstreamStatus,
    resultUrl: result.resultSourceUrl || result.resultUrls?.[0],
    resultDownloadAttempts: result.resultDownloadFailed ? 1 : 0,
    nextResultDownloadAt: result.resultDownloadFailed
      ? new Date(Date.now() + resultDownloadRetryDelay(1))
      : undefined,
    errorMessage: result.error,
    lastPolledAt: result.providerMode === "async" ? new Date() : undefined,
    finishedAt: status === "processing" ? undefined : new Date()
  }], writeOptions(session));
  return rows[0];
}

async function recordFailedProviderAttempt(task: any, result: any) {
  try {
    return await createProviderJobRecord(task, result, "failed");
  } catch {
    return null;
  }
}

async function attachPendingProviderJob(task: any, result: any) {
  let updatedTask: any = null;
  await withOptionalTransaction(async (session) => {
    const job = await createProviderJobRecord(task, result, "processing", session);
    updatedTask = await GenerationTaskModel.findOneAndUpdate(
      { _id: task._id, status: "processing" },
      {
        $set: {
          providerJobId: job._id,
          providerMode: "async",
          providerAttempts: result.attempt,
          providerKey: result.providerKey || task.providerKey,
          newApiModel: result.model,
          providerRequestId: result.requestId || result.upstreamJobId,
          lastAttemptAt: new Date()
        },
        $unset: { processingStartedAt: 1, failureReason: 1 }
      },
      session ? { new: true, session } : { new: true }
    );
    if (!updatedTask) {
      throw new TaskNoLongerProcessingError();
    }
    await WorkModel.updateOne(
      { generationTaskId: task._id },
      {
        $set: {
          status: "processing",
          modelKey: task.modelKey,
          capabilityKey: task.capabilityKey,
          providerKey: result.providerKey || task.providerKey
        },
        $unset: { failureReason: 1 }
      },
      writeOptions(session)
    );
  });
  return updatedTask || assertFound(await GenerationTaskModel.findById(task._id), "Generation task not found");
}

async function completeProcessingTask(task: any, result: any) {
  let finishedTask: any = null;
  await withOptionalTransaction(async (session) => {
    let resultAssetIds: Types.ObjectId[] = [];
    if (result.resultFiles?.length) {
      const resultAssets = await AssetModel.create(result.resultFiles.map((file: any) => ({
        userId: task.userId,
        type: file.type,
        url: file.url,
        ossKey: file.ossKey,
        mimeType: file.mimeType,
        size: file.size
      })), writeOptions(session));
      resultAssetIds = resultAssets.map((asset) => asset._id);
    }

    let providerJobId = task.providerJobId;
    if (providerJobId) {
      await ProviderJobModel.updateOne(
        { _id: providerJobId },
        {
          $set: {
            status: "succeeded",
            responsePayload: result.responsePayload || {},
            providerRequestId: result.requestId,
            upstreamHttpStatus: result.upstreamHttpStatus,
            upstreamStatus: result.upstreamStatus,
            resultUrl: result.resultSourceUrl || result.resultUrls?.[0],
            finishedAt: new Date()
          },
          $unset: { errorMessage: 1, nextResultDownloadAt: 1 }
        },
        writeOptions(session)
      );
    } else {
      const job = await createProviderJobRecord(task, result, "succeeded", session);
      providerJobId = job._id;
    }

    finishedTask = await GenerationTaskModel.findOneAndUpdate(
      { _id: task._id, status: "processing" },
      {
        $set: {
          status: "success",
          providerJobId,
          providerAttempts: result.attempt,
          modelKey: task.modelKey,
          capabilityKey: task.capabilityKey,
          providerKey: result.providerKey || task.providerKey,
          upstreamModelName: task.upstreamModelName,
          providerMode: result.providerMode === "async" ? "async" : "sync",
          newApiModel: result.model,
          providerRequestId: result.requestId || result.upstreamJobId,
          resultAssetIds,
          resultUrls: result.resultUrls || [],
          coverUrl: result.coverUrl,
          finishedAt: new Date()
        },
        $unset: { processingStartedAt: 1, failureReason: 1 }
      },
      session ? { new: true, session } : { new: true }
    );
    if (!finishedTask) {
      throw new TaskNoLongerProcessingError();
    }

    await WorkModel.updateOne(
      { generationTaskId: task._id },
      {
        $set: {
          status: "success",
          modelKey: task.modelKey,
          capabilityKey: task.capabilityKey,
          providerKey: result.providerKey || task.providerKey,
          resultAssetIds,
          resultUrls: finishedTask.resultUrls,
          coverUrl: finishedTask.coverUrl
        },
        $unset: { failureReason: 1 }
      },
      writeOptions(session)
    );
  });
  return finishedTask || assertFound(await GenerationTaskModel.findById(task._id), "Generation task not found");
}

export async function pollPendingGenerationProviderJobs(limit = 10, minAgeMs = 5000) {
  const now = new Date();
  const before = new Date(Date.now() - minAgeMs);
  const jobs = await ProviderJobModel.find({
    localRefType: "generation_task",
    status: { $in: ["queued", "processing"] },
    deletedAt: null,
    $and: [
      {
        $or: [
          { lastPolledAt: { $exists: false } },
          { lastPolledAt: null },
          { lastPolledAt: { $lt: before } }
        ]
      },
      {
        $or: [
          { nextResultDownloadAt: { $exists: false } },
          { nextResultDownloadAt: null },
          { nextResultDownloadAt: { $lte: now } }
        ]
      }
    ]
  })
    .sort({ updatedAt: 1 })
    .limit(limit);

  const results = [];
  for (const job of jobs) {
    const task: any = await GenerationTaskModel.findOne({
      _id: job.localRefId,
      status: "processing",
      deletedAt: null
    });
    if (!task) {
      job.status = "cancelled";
      job.errorMessage = "Local generation task is no longer processing";
      job.finishedAt = new Date();
      await job.save();
      results.push(job);
      continue;
    }

    job.status = "processing";
    job.lastPolledAt = new Date();
    await job.save();

    let result;
    try {
      result = await pollGenerationProviderJob(job);
    } catch (error) {
      result = {
        ok: false,
        pending: true,
        providerMode: "async",
        providerKey: job.providerKey,
        model: job.upstreamModelName || job.modelKey,
        attempt: 1,
        upstreamJobId: job.upstreamJobId,
        error: error instanceof Error ? error.message : "ProviderJob poll failed"
      };
    }

    if (result.pending) {
      job.responsePayload = result.responsePayload || job.responsePayload || {};
      job.providerRequestId = result.requestId || job.providerRequestId;
      job.upstreamHttpStatus = result.upstreamHttpStatus ?? job.upstreamHttpStatus;
      job.upstreamStatus = result.upstreamStatus || job.upstreamStatus;
      if (result.resultSourceUrl) {
        job.resultUrl = result.resultSourceUrl;
      }
      if (result.pollingUrl) {
        job.pollingUrl = result.pollingUrl;
      }
      job.errorMessage = result.error;
      if (result.resultDownloadFailed) {
        const attempts = Number(job.resultDownloadAttempts || 0) + 1;
        job.resultDownloadAttempts = attempts;
        if (attempts >= RESULT_DOWNLOAD_MAX_ATTEMPTS) {
          const failureReason = resultDownloadFailureReason(result.error, attempts);
          job.status = "failed";
          job.errorMessage = failureReason;
          job.finishedAt = new Date();
          job.nextResultDownloadAt = undefined;
          await job.save();
          results.push(await failProcessingTask(task, {
            failureReason,
            rollbackReason: "generation_result_download_failed",
            providerAttempts: task.providerAttempts || result.attempt,
            providerKey: result.providerKey || job.providerKey,
            newApiModel: result.model || job.upstreamModelName,
            providerRequestId: result.requestId || result.upstreamJobId || job.upstreamJobId
          }));
          continue;
        }
        job.nextResultDownloadAt = new Date(Date.now() + resultDownloadRetryDelay(attempts));
      } else {
        job.nextResultDownloadAt = undefined;
      }
      await job.save();
      results.push(job);
      continue;
    }

    if (result.ok) {
      results.push(await completeProcessingTask(task, result));
      continue;
    }

    job.status = "failed";
    job.responsePayload = result.responsePayload || job.responsePayload || {};
    job.providerRequestId = result.requestId || job.providerRequestId;
    job.upstreamHttpStatus = result.upstreamHttpStatus ?? job.upstreamHttpStatus;
    job.upstreamStatus = result.upstreamStatus || job.upstreamStatus;
    if (result.resultSourceUrl) {
      job.resultUrl = result.resultSourceUrl;
    }
    job.errorMessage = result.error || "ProviderJob failed";
    job.finishedAt = new Date();
    job.nextResultDownloadAt = undefined;
    await job.save();
    results.push(await failProcessingTask(task, {
      failureReason: result.error || "ProviderJob failed",
      rollbackReason: "generation_provider_job_failed",
      providerAttempts: task.providerAttempts || result.attempt,
      providerKey: result.providerKey || job.providerKey,
      newApiModel: result.model || job.upstreamModelName,
      providerRequestId: result.requestId || result.upstreamJobId || job.upstreamJobId
    }));
  }
  return results;
}

export async function processGenerationTask(taskId: Types.ObjectId, options: { alreadyClaimed?: boolean } = {}) {
  const task = options.alreadyClaimed
    ? assertFound(
      await GenerationTaskModel.findOne({ _id: taskId, status: "processing", deletedAt: null }),
      "生成任务不存在"
    )
    : await GenerationTaskModel.findOneAndUpdate(
      { _id: taskId, status: "queued", deletedAt: null },
      {
        $set: {
          status: "processing",
          processingStartedAt: new Date(),
          lastAttemptAt: new Date()
        },
        $unset: { failureReason: 1 }
      },
      { new: true }
    );
  if (!task) {
    return assertFound(await GenerationTaskModel.findById(taskId), "生成任务不存在");
  }

  await WorkModel.updateOne(
    { generationTaskId: task._id },
    { $set: { status: "processing" }, $unset: { failureReason: 1 } }
  );

  const expectedAssetCount = task.inputAssetIds?.length || 0;
  const inputAssets = task.inputAssetIds?.length
    ? await AssetModel.find({ _id: { $in: task.inputAssetIds }, userId: task.userId, deletedAt: null }).select("url type mimeType size").lean()
    : [];
  if (expectedAssetCount && inputAssets.length !== expectedAssetCount) {
    return failProcessingTask(task, {
      failureReason: "输入素材已失效，请重新提交任务",
      rollbackReason: "generation_input_asset_missing"
    });
  }

  let result;
  try {
    const assetPayloads = inputAssets.map((asset: any) => ({
      id: String(asset._id),
      url: asset.url,
      type: asset.type,
      mimeType: asset.mimeType
    }));
    const assetById = new Map(assetPayloads.map((asset: any) => [asset.id, asset]));
    const inputAssetSlots = Object.fromEntries(
      Object.entries(task.inputAssets || {}).map(([slotKey, ids]) => [
        slotKey,
        ([] as unknown[]).concat(ids as any || [])
          .map((id) => assetById.get(String(id)))
          .filter(Boolean)
      ])
    );
    const generationInput = {
      taskId: task._id.toString(),
      toolKey: task.toolKey,
      prompt: task.prompt,
      params: task.params as Record<string, unknown>,
      inputAssets: assetPayloads,
      inputAssetSlots,
      resultCount: 1
    } as const;
    result = task.modelKey
      ? await runGenerationWithModel({
        ...generationInput,
        modelKey: task.modelKey
      })
      : await runNewApiGeneration(generationInput);
  } catch (error) {
    return failProcessingTask(task, {
      failureReason: error instanceof Error ? error.message : "生成服务异常",
      rollbackReason: "generation_exception"
    });
  }

  if (result.pending) {
    try {
      return await attachPendingProviderJob(task, result);
    } catch (error) {
      if (error instanceof TaskNoLongerProcessingError) {
        return assertFound(await GenerationTaskModel.findById(task._id), "Generation task not found");
      }
      return failProcessingTask(task, {
        failureReason: error instanceof Error ? error.message : "ProviderJob create failed",
        rollbackReason: "generation_provider_job_create_failed",
        providerAttempts: result.attempt,
        providerKey: result.providerKey,
        newApiModel: result.model,
        providerRequestId: result.requestId || result.upstreamJobId
      });
    }
  }

  if (result.ok) {
    try {
      return await completeProcessingTask(task, result);
    } catch (error) {
      if (error instanceof TaskNoLongerProcessingError) {
        return assertFound(await GenerationTaskModel.findById(task._id), "Generation task not found");
      }
      return failProcessingTask(task, {
        failureReason: error instanceof Error ? `generation result persist failed: ${error.message}` : "generation result persist failed",
        rollbackReason: "generation_result_asset_create_failed",
        providerAttempts: result.attempt,
        providerKey: result.providerKey,
        newApiModel: result.model,
        providerRequestId: result.requestId || result.upstreamJobId
      });
    }
  }

  if (result.ok) {
    let finishedTask: any = null;
    try {
      await withOptionalTransaction(async (session) => {
        let resultAssetIds: Types.ObjectId[] = [];
        if (result.resultFiles?.length) {
          const resultAssets = await AssetModel.create(result.resultFiles.map((file) => ({
            userId: task.userId,
            type: file.type,
            url: file.url,
            ossKey: file.ossKey,
            mimeType: file.mimeType,
            size: file.size
          })), writeOptions(session));
          resultAssetIds = resultAssets.map((asset) => asset._id);
        }

        finishedTask = await GenerationTaskModel.findOneAndUpdate(
          { _id: task._id, status: "processing" },
          {
            $set: {
              status: "success",
              providerAttempts: result.attempt,
              modelKey: task.modelKey,
              capabilityKey: task.capabilityKey,
              providerKey: result.providerKey || task.providerKey,
              upstreamModelName: task.upstreamModelName,
              providerMode: "sync",
              newApiModel: result.model,
              providerRequestId: result.requestId,
              resultAssetIds,
              resultUrls: result.resultUrls || [],
              coverUrl: result.coverUrl,
              finishedAt: new Date()
            },
            $unset: { processingStartedAt: 1, failureReason: 1 }
          },
          session ? { new: true, session } : { new: true }
        );
        if (!finishedTask) {
          throw new TaskNoLongerProcessingError();
        }

        await WorkModel.updateOne(
          { generationTaskId: task._id },
          {
            $set: {
              status: "success",
              modelKey: task.modelKey,
              capabilityKey: task.capabilityKey,
              providerKey: result.providerKey || task.providerKey,
              resultAssetIds,
              resultUrls: finishedTask.resultUrls,
              coverUrl: finishedTask.coverUrl
            },
            $unset: { failureReason: 1 }
          },
          writeOptions(session)
        );
      });
      return finishedTask;
    } catch (error) {
      if (error instanceof TaskNoLongerProcessingError) {
        return assertFound(await GenerationTaskModel.findById(task._id), "生成任务不存在");
      }
      return failProcessingTask(task, {
        failureReason: error instanceof Error ? `生成结果素材记录创建失败：${error.message}` : "生成结果素材记录创建失败",
        rollbackReason: "generation_result_asset_create_failed",
        providerAttempts: result.attempt,
        providerKey: result.providerKey,
        newApiModel: result.model,
        providerRequestId: result.requestId
      });
    }
  }

  const failedProviderJob = await recordFailedProviderAttempt(task, result);
  return failProcessingTask(task, {
    failureReason: result.error || "生成服务暂不可用",
    rollbackReason: "generation_failed",
    providerAttempts: result.attempt,
    providerKey: result.providerKey,
    newApiModel: result.model,
    providerRequestId: result.requestId,
    providerJobId: failedProviderJob?._id
  });
}
