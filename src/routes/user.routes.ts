import { mkdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { nanoid } from "nanoid";
import { Types } from "mongoose";
import { z } from "zod";
import { BUSINESS_LIMITS, DEFAULT_AUTHOR_NAME } from "../config/business.js";
import { env } from "../config/env.js";
import { optionalAuth, requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import {
  AgentProfileModel,
  AgentCommissionModel,
  AgentRelationModel,
  AgreementModel,
  AppConfigModel,
  AssetModel,
  CaseContentModel,
  CaseFavoriteModel,
  ComponentDefinitionModel,
  CreditTransactionModel,
  CryptoPaymentModel,
  GenerationQuoteModel,
  GenerationTaskModel,
  ModelCapabilityModel,
  PaymentOrderModel,
  PaymentProviderConfigModel,
  PromptCaseModel,
  ProviderModel,
  TelegramStarsPaymentModel,
  ToolCategoryModel,
  ToolModel,
  UserModel,
  WalletTransactionModel,
  WalletWithdrawalModel,
  WorkFavoriteModel,
  WorkModel,
  WorkShareSnapshotModel,
  WorkflowCreatorIncomeModel,
  WorkflowManifestModel,
  WorkflowModel,
  WorkflowPurchaseModel,
  WorkflowRunModel,
  WorkflowVersionModel
} from "../models/index.js";
import { loginByProvider, refreshAuthSession, requireUser, revokeAuthSession } from "../services/auth.service.js";
import { assertAppFeatureEnabled, isAppFeatureEnabled } from "../services/app-config.service.js";
import { createGoogleAuthorizeUrl, createXAuthorizeUrl, readOAuthStatePayload, verifyPlatformLogin, type PlatformProvider } from "../services/platform-auth.service.js";
import { createGenerationQuote, createGenerationTask, prepareWorkReuseContext, publicGenerationToolOptions, quoteGenerationCost, retryGenerationTask, rollbackTask } from "../services/generation.service.js";
import { publicChannelAvailability } from "../utils/publicChannelAvailability.js";
import {
  cancelWorkflowRun,
  startWorkflowCaseRun,
  syncActiveWorkflowRuns,
  syncWorkflowRunStatus,
  toWorkflowRunNodePayload,
  toWorkflowRunPayload
} from "../services/workflow.service.js";
import { getWorkflowCreatorIncomeSummary, settleExpiredWorkflowCreatorIncomes } from "../services/workflow-income.service.js";
import { getWorkflowPublishPolicy, type WorkflowPublishPolicy } from "../services/workflow-policy.service.js";
import { syncPromptCaseContent, syncWorkCaseContent } from "../services/case-content.service.js";
import { adjustCredits } from "../services/credit.service.js";
import { allowedProvidersForRuntime, applyPlatformPaymentCallback, createCryptoOrder, createPaymentOrder, createPlatformPaymentOrder, createTelegramStarsOrder, handleTelegramStarsUpdate, syncCryptoPaymentStatus } from "../services/payment.service.js";
import {
  createCryptoWalletOrder,
  getRechargeOptions,
  getWalletOverview,
  getWithdrawalAddress,
  pollCryptoPaymentOnce,
  throwWalletWithdrawalClosed,
  walletPaymentMessages
} from "../services/wallet.service.js";
import { getCreditPolicy, getRechargePolicy } from "../services/credit-config.service.js";
import { findRecoveredWorkSnapshotById, findWorkShareSnapshot, upsertWorkShareSnapshot } from "../services/work-share.service.js";
import { cnyCentsForPoints, TELEGRAM_STARS_PER_POINT } from "../services/economy.service.js";
import {
  createUploadPolicy,
  getLocalStoredObject,
  localUploadTempDirectory,
  MAX_LOCAL_UPLOAD_BYTES,
  resolveDownloadUrl,
  storeLocalUploadedFile,
  validateUploadedAssetRecord,
  verifyLocalUploadToken
} from "../providers/storage.provider.js";
import { ApiError, assertFound } from "../utils/apiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { getPagination, regexKeyword } from "../utils/pagination.js";
import { created, ok, paged } from "../utils/response.js";

export const userRouter = Router();

const authRateLimit = rateLimit({
  scope: "user-auth",
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_AUTH_MAX
});

const uploadRateLimit = rateLimit({
  scope: "upload",
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_UPLOAD_MAX
});

mkdirSync(localUploadTempDirectory(), { recursive: true });

function localUploadToken(req: Request) {
  const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
  const raw = req.header("x-upload-token") || String(body["x-upload-token"] || "");
  return verifyLocalUploadToken(raw);
}

const localUploadMultipart = multer({
  storage: multer.diskStorage({
    destination: localUploadTempDirectory(),
    filename: (_req, _file, callback) => callback(null, `${Date.now()}-${nanoid(18)}.part`)
  }),
  limits: {
    fileSize: MAX_LOCAL_UPLOAD_BYTES,
    files: 1,
    fields: 16
  },
  fileFilter: (req, _file, callback) => {
    try {
      localUploadToken(req);
      callback(null, true);
    } catch (error) {
      callback(error as Error);
    }
  }
});

function parseLocalUploadMultipart(req: Request, res: Response, next: NextFunction) {
  localUploadMultipart.single("file")(req, res, (error) => {
    if (error instanceof multer.MulterError) {
      next(new ApiError(
        error.code === "LIMIT_FILE_SIZE" ? 413 : 422,
        error.code === "LIMIT_FILE_SIZE" ? "UPLOAD_FILE_TOO_LARGE" : "UPLOAD_MULTIPART_INVALID",
        error.code === "LIMIT_FILE_SIZE" ? "文件大小超过上传限制" : "上传文件表单无效"
      ));
      return;
    }
    if (error) {
      next(error);
      return;
    }
    try {
      localUploadToken(req);
      next();
    } catch (tokenError) {
      const tempFilePath = req.file?.path;
      if (!tempFilePath) {
        next(tokenError);
        return;
      }
      rm(tempFilePath, { force: true })
        .then(() => next(tokenError))
        .catch(next);
    }
  });
}

const generationRateLimit = rateLimit({
  scope: "generation",
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_GENERATION_MAX
});

function assertTelegramWebhookSecret(req: Request) {
  const expected = env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!expected) return;
  const raw = req.headers["x-telegram-bot-api-secret-token"];
  const actual = Array.isArray(raw) ? raw[0] : raw;
  if (actual !== expected) {
    throw new ApiError(401, "TELEGRAM_WEBHOOK_SECRET_INVALID", "Telegram webhook secret 校验失败");
  }
}

const generationAssetIdSchema = z.string().refine((id) => Types.ObjectId.isValid(id), "Invalid asset id.");
const generationInputAssetEntrySchema = z.object({
  slotKey: z.string().trim().min(1),
  assetId: generationAssetIdSchema,
  order: z.coerce.number().int().min(0).optional()
});
const generationInputAssetsSchema = z.union([
  z.record(z.union([generationAssetIdSchema, z.array(generationAssetIdSchema)])),
  z.array(generationInputAssetEntrySchema)
]);

userRouter.get("/files/*", asyncHandler(async (req, res) => {
  const file = await getLocalStoredObject(String(req.params[0] || ""));
  if (!file) {
    throw new ApiError(404, "FILE_NOT_FOUND", "文件不存在");
  }
  res.setHeader("content-type", file.contentType);
  res.setHeader("accept-ranges", "bytes");
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("cross-origin-resource-policy", "cross-origin");
  res.setHeader("cache-control", "public, max-age=14400");
  res.sendFile(file.filePath);
}));

const publicWorkViewWindowMs = 10 * 60 * 1000;
const publicWorkViewBuckets = new Map<string, number>();

function clientIp(req: Request) {
  const forwarded = req.header("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.ip || req.socket.remoteAddress || "unknown";
}

function publicWorkViewIdentity(req: Request) {
  return req.auth?.userId ? `user:${req.auth.userId}` : `ip:${clientIp(req)}`;
}

function toPublicAgreementPayload(agreement: any) {
  return {
    id: String(agreement._id || agreement.id),
    type: agreement.type,
    title: agreement.title,
    version: agreement.version,
    contentMarkdown: agreement.contentMarkdown,
    externalUrl: agreement.externalUrl,
    status: agreement.status,
    publishedAt: agreement.publishedAt,
    createdAt: agreement.createdAt,
    updatedAt: agreement.updatedAt
  };
}

function toPublicToolCategoryPayload(category: any) {
  return {
    id: String(category._id || category.id),
    key: category.key,
    name: category.name,
    sort: category.sort ?? 0,
    enabled: category.enabled !== false
  };
}

type PublicModelLogoMeta = {
  id: string;
  modelKey: string;
  label: string;
  logoUrl: string;
  providerKey: string;
  providerLogoUrl: string;
  publicName: string;
  publicVisible: boolean;
  publicEnabled: boolean;
  qualityLabel: string;
  pricePoints: number;
  pricingVersion: number;
  latencyMs: number;
  publicSort: number;
  status: string;
  schema: Record<string, unknown>;
};

type PublicModelLogoContext = Map<string, PublicModelLogoMeta>;

function publicModelKeysFromOptions(options: Record<string, unknown> | undefined) {
  const keys = new Set<string>();
  const modelList = Array.isArray(options?.models) ? options.models : [];
  for (const item of modelList) {
    const key = String(item || "").trim();
    if (key) keys.add(key);
  }
  const defaultModelKey = String(options?.defaultModelKey || "").trim();
  if (defaultModelKey) keys.add(defaultModelKey);
  if (modelList.length) return Array.from(keys);
  const modelLabels = options?.modelLabels && typeof options.modelLabels === "object" && !Array.isArray(options.modelLabels)
    ? options.modelLabels as Record<string, unknown>
    : {};
  for (const key of Object.keys(modelLabels)) {
    const normalized = String(key || "").trim();
    if (normalized) keys.add(normalized);
  }
  const modelLogos = options?.modelLogos && typeof options.modelLogos === "object" && !Array.isArray(options.modelLogos)
    ? options.modelLogos as Record<string, unknown>
    : {};
  for (const key of Object.keys(modelLogos)) {
    const normalized = String(key || "").trim();
    if (normalized) keys.add(normalized);
  }
  return Array.from(keys);
}

function publicToolModelKeys(tool: any) {
  const keys = new Set<string>();
  const baseOptions = tool?.options && typeof tool.options === "object" ? tool.options as Record<string, unknown> : {};
  for (const key of publicModelKeysFromOptions(baseOptions)) keys.add(key);
  const modes = Array.isArray(tool?.modes) ? tool.modes : [];
  for (const mode of modes) {
    const modeOptions = mode?.options && typeof mode.options === "object" ? mode.options as Record<string, unknown> : {};
    for (const key of publicModelKeysFromOptions(modeOptions)) keys.add(key);
    if (Array.isArray(mode?.allowedModels)) {
      for (const item of mode.allowedModels) {
        const key = String(item || "").trim();
        if (key) keys.add(key);
      }
    }
    const defaultModelKey = String(mode?.defaultModelKey || "").trim();
    if (defaultModelKey) keys.add(defaultModelKey);
  }
  return Array.from(keys);
}

async function buildPublicModelLogoContext(tools: any[]) {
  const modelKeys = Array.from(new Set(tools.flatMap(publicToolModelKeys))).filter(Boolean);
  if (!modelKeys.length) return new Map<string, PublicModelLogoMeta>();
  const models = await ModelCapabilityModel.find({ modelKey: { $in: modelKeys }, deletedAt: null })
    .select("modelKey name logoUrl provider providerKey publicName publicVisible publicEnabled qualityLabel pricePoints priceCents pricingVersion latencyMs publicSort status schema")
    .lean();
  const providerKeys = Array.from(new Set(models.map((model: any) => String(model.providerKey || model.provider || "").trim()).filter(Boolean)));
  const providers = providerKeys.length
    ? await ProviderModel.find({ providerKey: { $in: providerKeys }, deletedAt: null }).select("providerKey name logoUrl").lean()
    : [];
  const providerByKey = new Map(providers.map((provider: any) => [String(provider.providerKey), provider]));
  return new Map(models.map((model: any) => {
    const providerKey = String(model.providerKey || model.provider || "").trim();
    const provider = providerByKey.get(providerKey) as any;
    const logoUrl = String(model.logoUrl || provider?.logoUrl || "").trim();
    return [String(model.modelKey), {
      id: String(model._id),
      modelKey: String(model.modelKey),
      label: String(model.name || model.modelKey),
      logoUrl,
      providerKey,
      providerLogoUrl: String(provider?.logoUrl || "").trim(),
      publicName: String(model.publicName || model.name || "AI 渠道"),
      publicVisible: model.publicVisible === true,
      publicEnabled: model.publicEnabled !== false,
      qualityLabel: String(model.qualityLabel || ""),
      pricePoints: Math.max(0, Number(model.pricePoints ?? model.priceCents ?? 0)),
      pricingVersion: Math.max(1, Number(model.pricingVersion || 1)),
      latencyMs: Math.max(0, Number(model.latencyMs || 0)),
      publicSort: Number(model.publicSort || 0),
      status: String(model.status || "testing"),
      schema: model.schema && typeof model.schema === "object" ? model.schema : {}
    }];
  }));
}

function enrichPublicToolOptions(options: Record<string, unknown>, modelContext: PublicModelLogoContext) {
  const keys = publicModelKeysFromOptions(options);
  if (!keys.length) return options;
  const modelLabels = {
    ...(options.modelLabels && typeof options.modelLabels === "object" && !Array.isArray(options.modelLabels) ? options.modelLabels as Record<string, unknown> : {})
  };
  const modelLogos = {
    ...(options.modelLogos && typeof options.modelLogos === "object" && !Array.isArray(options.modelLogos) ? options.modelLogos as Record<string, unknown> : {})
  };
  const modelMeta = {
    ...(options.modelMeta && typeof options.modelMeta === "object" && !Array.isArray(options.modelMeta) ? options.modelMeta as Record<string, unknown> : {})
  };
  for (const key of keys) {
    const meta = modelContext.get(key);
    if (!meta) continue;
    if (!modelLabels[key]) modelLabels[key] = meta.label;
    if (!modelLogos[key] && meta.logoUrl) modelLogos[key] = meta.logoUrl;
    modelMeta[key] = {
      ...(modelMeta[key] && typeof modelMeta[key] === "object" && !Array.isArray(modelMeta[key]) ? modelMeta[key] as Record<string, unknown> : {}),
      modelKey: meta.modelKey,
      label: String((modelMeta[key] as any)?.label || meta.label),
      logoUrl: String((modelMeta[key] as any)?.logoUrl || meta.logoUrl || ""),
      providerKey: meta.providerKey,
      providerLogoUrl: meta.providerLogoUrl
    };
  }
  const defaultModelKey = String(options.defaultModelKey || keys[0] || "").trim();
  const channelOffers = keys
    .map((key) => modelContext.get(key))
    .filter((meta): meta is PublicModelLogoMeta => meta?.publicVisible === true)
    .sort((a, b) => (b.publicSort - a.publicSort) || (a.pricePoints - b.pricePoints) || a.publicName.localeCompare(b.publicName))
    .map((meta) => {
      const availability = publicChannelAvailability(meta as unknown as Record<string, unknown>);
      return {
        id: meta.id,
        name: meta.publicName,
        logoUrl: meta.logoUrl,
        pricePoints: meta.pricePoints,
        pricingVersion: meta.pricingVersion,
        latencyMs: meta.latencyMs,
        qualityLabel: meta.qualityLabel,
        ...availability,
        recommended: availability.selectable && meta.modelKey === defaultModelKey
      };
    });
  const defaultChannelOfferId = channelOffers.find((offer) => offer.recommended)?.id
    || channelOffers.find((offer) => offer.selectable)?.id
    || "";
  return {
    ...options,
    modelLabels,
    modelLogos,
    modelMeta,
    channelOffers,
    defaultChannelOfferId
  };
}

function enrichPublicToolModelDisplay(tool: any, modelContext: PublicModelLogoContext) {
  if (!modelContext.size) return tool;
  const baseOptions = tool?.options && typeof tool.options === "object" ? tool.options as Record<string, unknown> : {};
  const modes = Array.isArray(tool?.modes)
    ? tool.modes.map((mode: any) => {
      const modeOptions = mode?.options && typeof mode.options === "object" ? mode.options as Record<string, unknown> : {};
      return {
        ...mode,
        options: enrichPublicToolOptions({
          ...baseOptions,
          ...(Array.isArray(mode?.allowedModels) ? { models: mode.allowedModels } : {}),
          ...(mode?.defaultModelKey ? { defaultModelKey: mode.defaultModelKey } : {}),
          ...modeOptions
        }, modelContext)
      };
    })
    : [];
  return {
    ...tool,
    options: enrichPublicToolOptions(baseOptions, modelContext),
    modes
  };
}

function defaultPublicToolModelMeta(tool: any, options: Record<string, unknown>, modelContext: PublicModelLogoContext) {
  const candidate = String(options.defaultModelKey || "").trim()
    || (Array.isArray(options.models) ? String(options.models[0] || "").trim() : "")
    || publicToolModelKeys(tool)[0]
    || "";
  return candidate ? modelContext.get(candidate) : undefined;
}

function toPublicToolPayload(tool: any, modelContext: PublicModelLogoContext = new Map()) {
  const displayTool = enrichPublicToolModelDisplay(tool, modelContext);
  const options = publicGenerationToolOptions(displayTool);
  const defaultModelMeta = defaultPublicToolModelMeta(displayTool, options as Record<string, unknown>, modelContext);
  return {
    id: String(tool._id || tool.id),
    toolKey: tool.toolKey,
    name: tool.name,
    category: tool.category,
    description: tool.description || "",
    icon: tool.icon || "sparkles",
    cost: tool.cost ?? 0,
    fields: tool.fields || [],
    logoUrl: defaultModelMeta?.logoUrl || "",
    defaultModelKey: defaultModelMeta?.modelKey || "",
    defaultModelLogoUrl: defaultModelMeta?.logoUrl || "",
    modes: Array.isArray(displayTool.modes) ? displayTool.modes : [],
    assetSlots: Array.isArray(tool.assetSlots) ? tool.assetSlots : [],
    outputTypes: Array.isArray(tool.outputTypes) ? tool.outputTypes : [],
    homeTabs: Array.isArray(tool.homeTabs) ? tool.homeTabs : [],
    homeRecommended: Boolean(tool.homeRecommended),
    homeSort: tool.homeSort ?? tool.sort ?? 0,
    searchKeywords: Array.isArray(tool.searchKeywords) ? tool.searchKeywords : [],
    options,
    featured: Boolean(tool.featured),
    enabled: tool.enabled !== false,
    sort: tool.sort ?? 0,
    createdAt: tool.createdAt,
    updatedAt: tool.updatedAt
  };
}

function toPublicComponentDefinitionPayload(component: any) {
  return {
    id: String(component._id || component.id),
    componentKey: component.componentKey,
    displayName: component.displayName || component.label,
    label: component.label || component.displayName,
    category: component.category,
    description: component.description || "",
    modelKey: component.modelKey || "",
    inputSchema: component.inputSchema || {},
    outputSchema: component.outputSchema || {},
    uiSchema: component.uiSchema || {},
    supportedPlatforms: Array.isArray(component.supportedPlatforms) ? component.supportedPlatforms : [],
    allowedInLinear: component.allowedInLinear !== false,
    allowedPublishModes: Array.isArray(component.allowedPublishModes) ? component.allowedPublishModes : [],
    ratioResolutionMap: component.ratioResolutionMap || component.uiSchema?.ratioResolutionMap || {},
    videoQualityOptions: component.videoQualityOptions || component.uiSchema?.videoQualityOptions || [],
    timeoutSeconds: component.timeoutSeconds ?? 0,
    retryPolicy: component.retryPolicy || {},
    enabled: component.enabled !== false,
    createdAt: component.createdAt,
    updatedAt: component.updatedAt
  };
}

function toPublicPromptCasePayload(promptCase: any) {
  return {
    id: String(promptCase._id || promptCase.id),
    title: promptCase.title,
    coverUrl: promptCase.coverUrl || "",
    outputUrl: promptCase.outputUrl || "",
    contentType: promptCase.contentType || "image",
    toolKey: promptCase.toolKey,
    prompt: promptCase.prompt,
    params: promptCase.params || {},
    tags: promptCase.tags || [],
    category: promptCase.category || "",
    public: promptCase.public !== false,
    sort: promptCase.sort ?? 0,
    viewCount: promptCase.viewCount ?? 0,
    useCount: promptCase.useCount ?? 0,
    createdAt: promptCase.createdAt,
    updatedAt: promptCase.updatedAt
  };
}

function normalizedWorkflowGraph(graph: any) {
  return graph && typeof graph === "object"
    ? {
        schemaVersion: graph.schemaVersion || "seeFactory.workflow.v1",
        nodes: Array.isArray(graph.nodes) ? graph.nodes : [],
        edges: Array.isArray(graph.edges) ? graph.edges : []
      }
    : { schemaVersion: "seeFactory.workflow.v1", nodes: [], edges: [] };
}

const seeflowBlockedKeyFragments = [
  "apikey",
  "apisecret",
  "accesskey",
  "secret",
  "password",
  "token",
  "authorization",
  "cookie",
  "headers",
  "configencrypted",
  "providerconfig",
  "providerkey",
  "newapimodel",
  "newapiprovider",
  "upstreammodel",
  "upstreamrequesttemplate",
  "requesttemplate",
  "internalcost",
  "baseurl",
  "endpoint",
  "rawcreateresponse",
  "rawstatusresponse"
];

const seeflowBlockedExactKeys = new Set(["cost", "costpoints", "price", "pricepoints"]);

function normalizedSeeflowKey(key: string) {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isBlockedSeeflowKey(key: string) {
  const normalized = normalizedSeeflowKey(key);
  if (seeflowBlockedExactKeys.has(normalized)) return true;
  return seeflowBlockedKeyFragments.some((fragment) => normalized.includes(fragment));
}

function isBinaryLikeSeeflowString(value: string) {
  return /^data:(image|video|audio|application)\/[a-z0-9.+-]+;base64,/i.test(value);
}

function sanitizeSeeflowValue(value: any): any {
  if (typeof value === "string") return isBinaryLikeSeeflowString(value) ? undefined : value;
  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeSeeflowValue(item))
      .filter((item) => item !== undefined);
  }
  if (!value || typeof value !== "object") return value;
  const sanitized: Record<string, any> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (isBlockedSeeflowKey(key)) continue;
    const next = sanitizeSeeflowValue(entry);
    if (next !== undefined) sanitized[key] = next;
  }
  return sanitized;
}

function sanitizeSeeflowGraph(graph: any) {
  return normalizedWorkflowGraph(sanitizeSeeflowValue(graph));
}

function sanitizeSeeflowManifest(manifest: any) {
  const sanitized = sanitizeSeeflowValue(manifest && typeof manifest === "object" ? manifest : {});
  return {
    format: "seefactory.workflow",
    schemaVersion: sanitized.schemaVersion || "seeFactory.workflow.v1",
    exportedAt: sanitized.exportedAt,
    importedAt: sanitized.importedAt,
    workflow: {
      title: String(sanitized.workflow?.title || "").trim(),
      description: String(sanitized.workflow?.description || "").trim(),
      editorMode: sanitized.workflow?.editorMode === "linear" ? "linear" : "graph"
    },
    graph: sanitizeSeeflowGraph(sanitized.graph),
    assets: Array.isArray(sanitized.assets)
      ? sanitized.assets.filter((asset: any) => asset && typeof asset === "object" && !Object.values(asset).some((item) => typeof item === "string" && isBinaryLikeSeeflowString(item)))
      : []
  };
}

function buildSeeflowExportManifest(input: {
  title: string;
  description?: string;
  editorMode?: string;
  graph: any;
}) {
  return sanitizeSeeflowManifest({
    format: "seefactory.workflow",
    schemaVersion: "seeFactory.workflow.v1",
    exportedAt: new Date().toISOString(),
    workflow: {
      title: input.title,
      description: input.description || "",
      editorMode: input.editorMode === "linear" ? "linear" : "graph"
    },
    graph: input.graph,
    assets: []
  });
}

function workflowNodeCount(graph: any) {
  return normalizedWorkflowGraph(graph).nodes.length;
}

function workflowModelNodeCount(graph: any) {
  return normalizedWorkflowGraph(graph).nodes.filter((node: any) => workflowNodeToolKey(node)).length;
}

function workflowEdgeSource(edge: any) {
  return String(edge?.source || edge?.from || edge?.sourceNodeId || "").trim();
}

function workflowEdgeTarget(edge: any) {
  return String(edge?.target || edge?.to || edge?.targetNodeId || "").trim();
}

function hasAdvancedLinearNodeConfig(node: any) {
  const config = workflowNodeConfig(node);
  const keywordSource = [
    node?.type,
    node?.nodeType,
    node?.componentKey,
    config.type,
    config.nodeType,
    config.componentKey
  ].map((item) => String(item || "").toLowerCase()).join(" ");
  if (/\b(condition|branch|switch|router|loop|for|foreach|while|parallel|dag)\b/.test(keywordSource)) return true;
  return Boolean(
    config.condition ||
    config.conditions ||
    config.branch ||
    config.branches ||
    config.loop ||
    config.loopConfig ||
    config.parallel ||
    config.expression
  );
}

function validateLinearWorkflowGraphShape(graphInput: any, policy: WorkflowPublishPolicy) {
  const graph = normalizedWorkflowGraph(graphInput);
  const errors: string[] = [];
  const warnings: string[] = [];
  const orderedNodeIds = graph.nodes.map((node: any, index: number) => workflowNodeId(node, index));
  const nodeCount = orderedNodeIds.length;
  const modelNodeCount = workflowModelNodeCount(graph);

  if (nodeCount > policy.maxLinearSteps) {
    errors.push(`小程序线性链最多允许 ${policy.maxLinearSteps} 个节点。`);
  }
  if (modelNodeCount > policy.maxLinearModelNodes) {
    errors.push(`小程序线性链最多允许 ${policy.maxLinearModelNodes} 个 AI 模型节点。`);
  }

  const expectedEdgeCount = Math.max(0, nodeCount - 1);
  if (graph.edges.length !== expectedEdgeCount) {
    errors.push(`小程序线性链必须按节点顺序一对一连接，当前需要 ${expectedEdgeCount} 条顺序连线。`);
  }

  graph.edges.forEach((edge: any, index: number) => {
    const expectedSource = orderedNodeIds[index];
    const expectedTarget = orderedNodeIds[index + 1];
    const source = workflowEdgeSource(edge);
    const target = workflowEdgeTarget(edge);
    if (source !== expectedSource || target !== expectedTarget) {
      errors.push(`第 ${index + 1} 条连线必须是 ${expectedSource || "-"} -> ${expectedTarget || "-"}。`);
    }
  });

  graph.nodes.forEach((node: any, index: number) => {
    if (hasAdvancedLinearNodeConfig(node)) {
      errors.push(`第 ${index + 1} 个节点包含分支、循环、条件或并行配置，小程序线性链暂不支持。`);
    }
  });

  return { errors, warnings };
}

async function validateWorkflowDraftShape(graphInput: any, editorMode: string) {
  const graph = normalizedWorkflowGraph(graphInput);
  const structure = validateWorkflowGraphStructure(graph);
  if (editorMode !== "linear" || graph.nodes.length === 0) {
    return {
      valid: structure.errors.length === 0,
      errors: structure.errors,
      warnings: structure.warnings
    };
  }
  const policy = await getWorkflowPublishPolicy();
  const linear = validateLinearWorkflowGraphShape(graph, policy);
  return {
    valid: structure.errors.length === 0 && linear.errors.length === 0,
    errors: [...structure.errors, ...linear.errors],
    warnings: [...structure.warnings, ...linear.warnings]
  };
}

function estimateWorkflowPoints(graph: any) {
  const nodes = normalizedWorkflowGraph(graph).nodes;
  return nodes.reduce((sum: number, node: any) => {
    const cost = Number(node?.config?.costPoints ?? node?.costPoints ?? 0);
    return sum + (Number.isFinite(cost) ? Math.max(0, Math.ceil(cost)) : 0);
  }, 0);
}

function workflowNodeId(node: any, index: number) {
  return String(node?.id || node?.nodeId || `node_${index + 1}`).trim();
}

function workflowNodeConfig(node: any) {
  return node?.config && typeof node.config === "object" ? node.config : {};
}

function workflowNodeToolKey(node: any) {
  const config = workflowNodeConfig(node);
  return String(node?.toolKey || config.toolKey || config.tool || "").trim();
}

function workflowNodeComponentKey(node: any) {
  const config = workflowNodeConfig(node);
  return String(node?.componentKey || node?.type || config.componentKey || "").trim();
}

function workflowNodeLabel(node: any, index: number) {
  const config = workflowNodeConfig(node);
  return String(node?.label || node?.name || config.label || config.name || workflowNodeId(node, index)).trim();
}

function workflowNodeModelKey(node: any) {
  const config = workflowNodeConfig(node);
  return String(node?.modelKey || config.modelKey || config.model || "").trim();
}

function validateWorkflowGraphStructure(graphInput: any) {
  const graph = normalizedWorkflowGraph(graphInput);
  const errors: string[] = [];
  const warnings: string[] = [];
  const nodeIds = new Set<string>();
  const duplicateNodeIds = new Set<string>();

  graph.nodes.forEach((node: any, index: number) => {
    const id = workflowNodeId(node, index);
    if (!id) {
      errors.push(`第 ${index + 1} 个节点缺少节点 ID。`);
      return;
    }
    if (nodeIds.has(id)) duplicateNodeIds.add(id);
    nodeIds.add(id);
  });

  for (const id of duplicateNodeIds) {
    errors.push(`节点 ID 重复：${id}。`);
  }

  graph.edges.forEach((edge: any, index: number) => {
    const source = String(edge?.source || edge?.from || edge?.sourceNodeId || "").trim();
    const target = String(edge?.target || edge?.to || edge?.targetNodeId || "").trim();
    if (!source || !target) {
      errors.push(`第 ${index + 1} 条连线缺少 source 或 target。`);
      return;
    }
    if (!nodeIds.has(source)) errors.push(`第 ${index + 1} 条连线的 source 不存在：${source}。`);
    if (!nodeIds.has(target)) errors.push(`第 ${index + 1} 条连线的 target 不存在：${target}。`);
    if (source && target && source === target) errors.push(`第 ${index + 1} 条连线不能连接节点自身。`);
  });

  const adjacency = new Map<string, string[]>();
  for (const id of nodeIds) adjacency.set(id, []);
  graph.edges.forEach((edge: any) => {
    const source = String(edge?.source || edge?.from || edge?.sourceNodeId || "").trim();
    const target = String(edge?.target || edge?.to || edge?.targetNodeId || "").trim();
    if (!source || !target || source === target || !nodeIds.has(source) || !nodeIds.has(target)) return;
    adjacency.get(source)?.push(target);
  });
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const cycleStack: string[] = [];
  const visit = (id: string): boolean => {
    if (visiting.has(id)) {
      cycleStack.push(id);
      return true;
    }
    if (visited.has(id)) return false;
    visiting.add(id);
    for (const next of adjacency.get(id) || []) {
      if (visit(next)) {
        cycleStack.push(id);
        return true;
      }
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  };
  for (const id of nodeIds) {
    if (visit(id)) break;
  }
  if (cycleStack.length) {
    errors.push(`Workflow 图结构必须是 DAG，当前存在循环依赖：${cycleStack.reverse().join(" -> ")}。`);
  }

  const executableNodes = graph.nodes.filter((node: any) => workflowNodeToolKey(node));
  if (!graph.nodes.length) errors.push("Workflow 至少需要一个节点。");
  if (!executableNodes.length) errors.push("Workflow 至少需要一个可执行生成节点。");
  const executableIds = new Set<string>(executableNodes.map((node: any, index: number) => workflowNodeId(node, graph.nodes.indexOf(node) >= 0 ? graph.nodes.indexOf(node) : index)));
  const nonTerminalExecutableIds = new Set<string>();
  graph.edges.forEach((edge: any) => {
    const source = workflowEdgeSource(edge);
    const target = workflowEdgeTarget(edge);
    if (executableIds.has(source) && nodeIds.has(target)) nonTerminalExecutableIds.add(source);
  });
  const terminalExecutableCount = [...executableIds].filter((id) => !nonTerminalExecutableIds.has(id)).length;
  if (executableNodes.length && !terminalExecutableCount) {
    errors.push("Workflow 至少需要一个最终输出生成节点。");
  }

  const missingModelCount = executableNodes.filter((node: any) => {
    const config = workflowNodeConfig(node);
    return !String(node?.modelKey || config.modelKey || config.model || "").trim();
  }).length;
  if (missingModelCount) warnings.push(`${missingModelCount} 个可执行节点未显式绑定模型，将依赖工具默认模型或后端模型映射。`);

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    nodeCount: graph.nodes.length,
    executableNodeCount: executableNodes.length,
    edgeCount: graph.edges.length,
    estimatedPoints: estimateWorkflowPoints(graph),
    toolKeys: [...new Set(executableNodes.map((node: any) => workflowNodeToolKey(node)).filter(Boolean))],
    componentKeys: [...new Set(graph.nodes.map((node: any) => workflowNodeComponentKey(node)).filter(Boolean))]
  };
}

function workflowComponentModalities(component: any, direction: "input" | "output") {
  const schema = direction === "input" ? component?.inputSchema : component?.outputSchema;
  const candidates = ([] as unknown[]).concat(
    schema?.modalities || [],
    schema?.[`${direction}Modalities`] || [],
    schema?.properties?.modalities?.enum || [],
    component?.[`${direction}Modalities`] || []
  );
  const explicit = candidates.map((item) => String(item || "").toLowerCase()).filter(Boolean);
  if (explicit.length) return new Set(explicit);
  const text = `${component?.componentKey || ""} ${component?.category || ""} ${component?.modelKey || ""}`.toLowerCase();
  if (/video|视频|i2v|t2v/.test(text)) return new Set([direction === "input" && /image_to_video|i2v|图生/.test(text) ? "image" : "text", "video"]);
  if (/image|photo|picture|图像|图片|生图/.test(text)) return new Set([direction === "input" ? "text" : "image"]);
  if (/audio|voice|music|音频|音乐/.test(text)) return new Set([direction === "input" ? "text" : "audio"]);
  return new Set(["text", "image", "video", "audio"]);
}

function validateWorkflowEdgeModalities(graphInput: any, componentsByKey: Map<string, any>) {
  const graph = normalizedWorkflowGraph(graphInput);
  const errors: string[] = [];
  const nodeById = new Map(graph.nodes.map((node: any, index: number) => [workflowNodeId(node, index), node]));
  for (const [index, edge] of graph.edges.entries()) {
    const sourceId = workflowEdgeSource(edge);
    const targetId = workflowEdgeTarget(edge);
    const sourceNode = nodeById.get(sourceId);
    const targetNode = nodeById.get(targetId);
    if (!sourceNode || !targetNode) continue;
    const sourceComponent = componentsByKey.get(workflowNodeComponentKey(sourceNode));
    const targetComponent = componentsByKey.get(workflowNodeComponentKey(targetNode));
    if (!sourceComponent || !targetComponent) continue;
    const sourceOutputs = workflowComponentModalities(sourceComponent, "output");
    const targetInputs = workflowComponentModalities(targetComponent, "input");
    const compatible = [...sourceOutputs].some((modality) => targetInputs.has(modality) || targetInputs.has("*"));
    if (!compatible) {
      errors.push(`第 ${index + 1} 条连线模态不兼容：${workflowNodeLabel(sourceNode, index)} 输出 ${[...sourceOutputs].join("/")}，但 ${workflowNodeLabel(targetNode, index)} 需要 ${[...targetInputs].join("/")}。`);
    }
  }
  return errors;
}

function validateWorkflowRunFormContract(runForm: unknown) {
  const errors: string[] = [];
  const fields = workflowRunFormFields(runForm);
  if (!fields.length) errors.push("Workflow 发布前至少需要开放一个运行表单字段。");
  const keys = new Set<string>();
  fields.forEach((field: any, index: number) => {
    const key = String(field.key || "").trim();
    if (!key) {
      errors.push(`运行表单第 ${index + 1} 个字段缺少 key。`);
      return;
    }
    if (keys.has(key)) errors.push(`运行表单字段重复：${key}。`);
    keys.add(key);
    if (isBlockedSeeflowKey(key)) errors.push(`运行表单字段 ${key} 涉及内部或敏感字段，不允许公开给用户。`);
    const type = workflowRunFieldType(field);
    if (isBlockedSeeflowKey(type)) errors.push(`运行表单字段 ${key} 的类型不允许暴露。`);
    if ((type === "select" || type === "radio") && !workflowRunFieldOptions(field).length) {
      errors.push(`运行表单字段 ${key} 是选择项，但没有配置可选值。`);
    }
  });
  return errors;
}

function executableWorkflowNodes(graphInput: any): ExecutableWorkflowDraftNode[] {
  const graph = normalizedWorkflowGraph(graphInput);
  return graph.nodes
    .map((node: any, index: number) => ({
      node,
      index,
      nodeId: workflowNodeId(node, index),
      label: workflowNodeLabel(node, index),
      componentKey: workflowNodeComponentKey(node),
      toolKey: workflowNodeToolKey(node),
      modelKey: workflowNodeModelKey(node)
    }))
    .filter((item: ExecutableWorkflowDraftNode) => item.toolKey);
}

async function workflowAvailabilityResult(
  graphInput: any,
  options: { editorMode?: "graph" | "linear"; policy?: WorkflowPublishPolicy } = {}
) {
  const result = validateWorkflowGraphStructure(graphInput);
  const editorMode = options.editorMode || "graph";
  if (editorMode === "linear") {
    const policy = options.policy || await getWorkflowPublishPolicy();
    const linear = validateLinearWorkflowGraphShape(graphInput, policy);
    if (linear.errors.length) {
      result.valid = false;
      result.errors.push(...linear.errors);
    }
    result.warnings.push(...linear.warnings);
  }
  const activeToolKeys = result.toolKeys.length
    ? await ToolModel.find({ toolKey: { $in: result.toolKeys }, enabled: true, deletedAt: null }).distinct("toolKey")
    : [];
  const missingToolKeys = result.toolKeys.filter((toolKey) => !activeToolKeys.includes(toolKey));
  if (missingToolKeys.length) {
    result.valid = false;
    result.errors.push(`以下工具未启用或不存在：${missingToolKeys.join("、")}。`);
  }

  const componentKeys = result.componentKeys.map((componentKey: unknown) => String(componentKey));
  const componentRows = componentKeys.length
    ? await ComponentDefinitionModel.find({ componentKey: { $in: componentKeys }, enabled: { $ne: false }, deletedAt: null })
      .select("componentKey category modelKey inputSchema outputSchema allowedInLinear")
      .lean()
    : [];
  const activeComponentKeys = componentRows.map((component: any) => String(component.componentKey));
  const missingComponentKeys = componentKeys.filter((componentKey) => !activeComponentKeys.includes(componentKey));
  if (missingComponentKeys.length) {
    result.warnings.push(`以下组件定义未启用或不存在：${missingComponentKeys.join("、")}。`);
  }

  if (editorMode === "linear" && missingComponentKeys.length) {
    result.valid = false;
    result.errors.push(`以下组件未启用或不存在，不能用于小程序线性链：${missingComponentKeys.join("、")}。`);
  }

  const disallowedLinearComponentKeys = editorMode === "linear"
    ? componentRows
      .filter((component: any) => component.allowedInLinear === false)
      .map((component: any) => String(component.componentKey))
    : [];
  if (disallowedLinearComponentKeys.length) {
    result.valid = false;
    result.errors.push(`以下组件未开放给小程序线性链：${disallowedLinearComponentKeys.join("、")}。`);
  }

  const compatibilityErrors = validateWorkflowEdgeModalities(
    graphInput,
    new Map(componentRows.map((component: any) => [String(component.componentKey), component]))
  );
  if (compatibilityErrors.length) {
    result.valid = false;
    result.errors.push(...compatibilityErrors);
  }

  return {
    ...result,
    missingToolKeys,
    missingComponentKeys,
    disallowedLinearComponentKeys
  };
}

function toWorkflowPayload(workflow: any) {
  return {
    id: String(workflow._id || workflow.id),
    title: workflow.title,
    description: workflow.description || "",
    coverUrl: workflow.coverUrl || "",
    graph: normalizedWorkflowGraph(workflow.graph),
    editorMode: workflow.editorMode || "graph",
    status: workflow.status || "draft",
    latestVersionId: workflow.latestVersionId ? String(workflow.latestVersionId) : undefined,
    lineageSourceWorkflowVersionId: workflow.lineageSourceWorkflowVersionId ? String(workflow.lineageSourceWorkflowVersionId) : undefined,
    isImportedFromSeeflow: Boolean(workflow.isImportedFromSeeflow),
    createdAt: workflow.createdAt,
    updatedAt: workflow.updatedAt
  };
}

function toWorkflowVersionPayload(version: any, options: { includeGraph?: boolean } = {}) {
  const includeGraph = Boolean(options.includeGraph);
  return {
    id: String(version._id || version.id),
    workflowId: version.workflowId ? String(version.workflowId) : undefined,
    creatorUserId: version.userId ? String(version.userId) : undefined,
    version: version.version ?? 1,
    title: version.title,
    summary: version.summary || "",
    coverUrl: version.coverUrl || "",
    tags: version.tags || [],
    category: version.category || "",
    graph: includeGraph ? normalizedWorkflowGraph(version.graph) : undefined,
    runForm: version.runForm || {},
    licenseMode: version.licenseMode || "open_free",
    pricePoints: version.pricePoints ?? 0,
    allowClone: Boolean(version.allowClone),
    allowExport: Boolean(version.allowExport),
    purchaseRequired: Boolean(version.purchaseRequired),
    editorMode: version.editorMode || "graph",
    visibility: version.visibility || "listed",
    versionStatus: version.versionStatus || "active",
    disabledReason: version.disabledReason || "",
    replacementAvailable: Boolean(version.replacementAvailable),
    lineageSourceWorkflowVersionId: version.lineageSourceWorkflowVersionId ? String(version.lineageSourceWorkflowVersionId) : undefined,
    isImportedFromSeeflow: Boolean(version.isImportedFromSeeflow),
    trialEnabled: Boolean(version.trialEnabled),
    trialLimitPerUser: version.trialLimitPerUser ?? 0,
    createdAt: version.createdAt,
    updatedAt: version.updatedAt
  };
}

function workflowVisibilityOf(caseContent: any) {
  const visibility = String(caseContent?.visibility || "").trim();
  const listingStatus = String(caseContent?.listingStatus || "").trim();
  if (visibility === "disabled" || listingStatus === "disabled") return "disabled";
  if (visibility === "hidden" || listingStatus === "hidden") return "hidden";
  return visibility || listingStatus || "listed";
}

function workflowCaseAccessState(
  caseContent: any,
  purchase?: any,
  version?: any,
  options: { versionChecked?: boolean } = {}
) {
  const visibility = workflowVisibilityOf(caseContent);
  const versionChecked = Boolean(options.versionChecked);
  const versionMissing = versionChecked && !version;
  const versionVisibility = versionMissing
    ? "disabled"
    : String(version?.visibility || "").trim();
  const versionStatus = versionMissing
    ? "disabled"
    : String(version?.versionStatus || "").trim();
  const normalizedVersionVisibility = versionVisibility === "disabled" || versionStatus === "disabled"
    ? "disabled"
    : versionVisibility === "hidden" || versionStatus === "hidden"
      ? "hidden"
      : versionVisibility || (versionStatus === "active" ? "listed" : versionStatus) || "listed";
  const purchased = Boolean(purchase);
  const requiresPurchase = caseContent?.licenseMode === "closed_paid";
  const purchaseDisabled = purchased && (purchase.status === "disabled" || purchase.runnable === false);
  const versionDisabled = versionChecked && normalizedVersionVisibility === "disabled";
  const disabled = visibility === "disabled" || purchaseDisabled || versionDisabled;
  const versionDisabledReason = versionMissing
    ? "Workflow 发布版本不存在或已不可用。"
    : String(version?.disabledReason || "").trim();
  const disabledReason = String(
    caseContent?.disabledReason ||
    versionDisabledReason ||
    purchase?.disabledReason ||
    ""
  ).trim();
  const hasReplacementModel = Boolean(caseContent?.replacementAvailable || version?.replacementAvailable || purchase?.replacementAvailable);
  const publiclyListed = visibility === "listed"
    && (!versionChecked || normalizedVersionVisibility === "listed")
    && caseContent?.public !== false
    && !caseContent?.deletedByAuthorAt;

  let canRun = false;
  let runBlockedReason = "";
  if (disabled) {
    runBlockedReason = disabledReason || "该 Workflow 当前已被禁用，暂不可运行。";
  } else if (requiresPurchase) {
    if (purchased) {
      canRun = true;
    } else if (publiclyListed) {
      runBlockedReason = "请先购买该 Workflow 模板后再运行。";
    } else {
      runBlockedReason = "该 Workflow 已停止公开购买。";
    }
  } else if (publiclyListed) {
    canRun = true;
  } else {
    runBlockedReason = "该 Workflow 已停止公开展示。";
  }

  return {
    purchased,
    canRun,
    runnable: canRun,
    runBlockedReason,
    disabled,
    disabledReason,
    hasReplacementModel,
    replacementAvailable: hasReplacementModel,
    versionVisibility: normalizedVersionVisibility,
    visibility,
    publiclyListed
  };
}

function toCaseContentPayload(caseContent: any, options: { includeGraph?: boolean; version?: any; purchase?: any; trialUsed?: number; favorited?: boolean } = {}) {
  const includeGraph = Boolean(options.includeGraph);
  const version = options.version;
  const canExposeGraph = includeGraph && caseContent.licenseMode === "open_free";
  const versionChecked = Object.prototype.hasOwnProperty.call(options, "version");
  const access = workflowCaseAccessState(caseContent, options.purchase, version, { versionChecked });
  return {
    id: String(caseContent._id || caseContent.id),
    caseType: caseContent.caseType,
    title: caseContent.title,
    coverUrl: caseContent.coverUrl || "",
    summary: caseContent.summary || "",
    tags: caseContent.tags || [],
    category: caseContent.category || "",
    sourceId: caseContent.sourceId ? String(caseContent.sourceId) : undefined,
    sourceVersionId: caseContent.sourceVersionId ? String(caseContent.sourceVersionId) : undefined,
    toolKey: caseContent.toolKey || "",
    workflowVersionId: caseContent.workflowVersionId ? String(caseContent.workflowVersionId) : undefined,
    creatorUserId: caseContent.creatorUserId ? String(caseContent.creatorUserId) : undefined,
    licenseMode: caseContent.licenseMode || "open_free",
    pricePoints: caseContent.pricePoints ?? 0,
    purchaseRequired: Boolean(caseContent.purchaseRequired),
    allowClone: Boolean(caseContent.allowClone),
    allowExport: Boolean(caseContent.allowExport),
    trialEnabled: Boolean(caseContent.trialEnabled),
    trialLimitPerUser: caseContent.trialLimitPerUser ?? 0,
    trialUsed: options.trialUsed ?? 0,
    trialRemaining: Math.max(0, Number(caseContent.trialLimitPerUser || 0) - Number(options.trialUsed || 0)),
    visibility: access.visibility,
    canRun: access.canRun,
    runnable: access.runnable,
    runBlockedReason: access.runBlockedReason,
    disabled: access.disabled,
    disabledReason: access.disabledReason,
    hasReplacementModel: access.hasReplacementModel,
    replacementAvailable: access.replacementAvailable,
    prompt: caseContent.prompt || "",
    params: caseContent.params || {},
    costPoints: caseContent.costPoints ?? 0,
    featured: Boolean(caseContent.featured),
    sort: caseContent.sort ?? 0,
    purchaseCount: caseContent.purchaseCount ?? 0,
    runCount: caseContent.runCount ?? 0,
    trialRunCount: caseContent.trialRunCount ?? 0,
    cloneCount: caseContent.cloneCount ?? 0,
    favoriteCount: caseContent.favoriteCount ?? 0,
    favorited: Boolean(options.favorited),
    purchased: access.purchased,
    graph: canExposeGraph && version ? normalizedWorkflowGraph(version.graph) : undefined,
    runForm: version?.runForm || {},
    public: caseContent.public !== false,
    listingStatus: caseContent.listingStatus || access.visibility,
    deletedByAuthorAt: caseContent.deletedByAuthorAt,
    createdAt: caseContent.createdAt,
    updatedAt: caseContent.updatedAt
  };
}

function toWorkflowPurchasePayload(
  purchase: any,
  version?: any,
  caseContent?: any,
  options: { versionChecked?: boolean; creator?: any; lastRun?: any } = {}
) {
  const access = caseContent ? workflowCaseAccessState(caseContent, purchase, version, {
    versionChecked: options.versionChecked || Boolean(version)
  }) : {
    canRun: Boolean(purchase.runnable) && purchase.status !== "disabled",
    runnable: Boolean(purchase.runnable) && purchase.status !== "disabled",
    runBlockedReason: purchase.disabledReason || "",
    disabled: purchase.status === "disabled" || purchase.runnable === false,
    disabledReason: purchase.disabledReason || "",
    hasReplacementModel: Boolean(purchase.replacementAvailable),
    replacementAvailable: Boolean(purchase.replacementAvailable)
  };
  return {
    id: String(purchase._id || purchase.id),
    workflowVersionId: String(purchase.workflowVersionId),
    caseContentId: String(purchase.caseContentId),
    creatorUserId: String(purchase.creatorUserId),
    pricePoints: purchase.pricePoints ?? 0,
    platformFeePoints: purchase.platformFeePoints ?? 0,
    creatorIncomePoints: purchase.creatorIncomePoints ?? 0,
    status: purchase.status || "active",
    purchasedAt: purchase.purchasedAt,
    canRun: access.canRun,
    runnable: access.runnable,
    runBlockedReason: access.runBlockedReason,
    disabled: access.disabled,
    disabledReason: access.disabledReason,
    hasReplacementModel: access.hasReplacementModel,
    replacementAvailable: access.replacementAvailable,
    creator: options.creator ? {
      id: String(options.creator._id || options.creator.id),
      nickname: options.creator.nickname || DEFAULT_AUTHOR_NAME,
      avatarUrl: options.creator.avatarUrl || ""
    } : undefined,
    versionLabel: version ? `v${version.version ?? 1}` : "",
    purchasedVersion: version ? {
      id: String(version._id || version.id),
      version: version.version ?? 1,
      title: version.title || ""
    } : undefined,
    lastRun: options.lastRun ? {
      id: String(options.lastRun._id || options.lastRun.id),
      status: options.lastRun.status || "",
      isTrial: Boolean(options.lastRun.isTrial),
      createdAt: options.lastRun.createdAt,
      finishedAt: options.lastRun.finishedAt,
      failureReason: options.lastRun.failureReason || ""
    } : undefined,
    lastRunAt: options.lastRun?.createdAt,
    lastRunStatus: options.lastRun?.status,
    case: caseContent ? toCaseContentPayload(caseContent, { version, purchase }) : undefined,
    version: version ? toWorkflowVersionPayload(version, { includeGraph: false }) : undefined,
    createdAt: purchase.createdAt,
    updatedAt: purchase.updatedAt
  };
}

function toPublicModelCapabilityPayload(model: any, providerMap: Map<string, any> = new Map()) {
  const schema = model.schema && typeof model.schema === "object" ? model.schema : {};
  const availability = publicChannelAvailability(model);
  const providerKey = String(model.providerKey || model.provider || "").trim();
  const provider = providerMap.get(providerKey);
  const providerLogoUrl = String(provider?.logoUrl || "").trim();
  const logoUrl = String(model.logoUrl || providerLogoUrl || "").trim();
  return {
    id: String(model._id || model.id),
    modelKey: model.modelKey,
    name: model.name,
    modality: model.modality,
    logoUrl,
    providerLogoUrl,
    providerKey,
    provider: model.provider || providerKey,
    nodeType: model.nodeType,
    capabilityKey: model.capabilityKey,
    inputModalities: model.inputModalities || [],
    outputModalities: model.outputModalities || [],
    pricePoints: model.pricePoints ?? model.priceCents ?? 0,
    latencyMs: model.latencyMs ?? 1000,
    status: model.status,
    publicVisible: model.publicVisible !== false,
    publicEnabled: model.publicEnabled !== false,
    ...availability,
    publicSchema: schema.publicSchema || schema.parameters || {},
    createdAt: model.createdAt,
    updatedAt: model.updatedAt
  };
}

const workflowGraphSchema = z.object({
  schemaVersion: z.string().default("seeFactory.workflow.v1"),
  nodes: z.array(z.any()).default([]),
  edges: z.array(z.any()).default([])
}).passthrough();

type ExecutableWorkflowDraftNode = {
  node: any;
  index: number;
  nodeId: string;
  label: string;
  componentKey: string;
  toolKey: string;
  modelKey: string;
};

const workflowDraftSchema = z.object({
  title: z.string().trim().min(1),
  description: z.string().trim().optional().default(""),
  coverUrl: z.string().trim().optional().default(""),
  graph: workflowGraphSchema.default({ schemaVersion: "seeFactory.workflow.v1", nodes: [], edges: [] }),
  editorMode: z.enum(["graph", "linear"]).optional().default("graph"),
  lineageSourceWorkflowVersionId: z.string().optional(),
  isImportedFromSeeflow: z.boolean().optional()
});

const workflowDraftPatchSchema = workflowDraftSchema.partial();

const workflowPublishSchema = z.object({
  title: z.string().trim().min(1).optional(),
  summary: z.string().trim().optional().default(""),
  coverUrl: z.string().trim().optional().default(""),
  tags: z.array(z.string().trim()).optional().default([]),
  category: z.string().trim().optional().default(""),
  licenseMode: z.enum(["open_free", "closed_paid"]).default("open_free"),
  pricePoints: z.coerce.number().int().min(0).optional().default(0),
  runForm: z.record(z.any()).optional().default({}),
  trialEnabled: z.boolean().optional().default(false),
  trialLimitPerUser: z.coerce.number().int().min(0).optional().default(0),
  publishAgreementAccepted: z.boolean().optional().default(false)
});

const workflowRunSchema = z.object({
  input: z.record(z.any()).optional().default({}),
  params: z.record(z.any()).optional().default({})
});

type WorkflowRunInputPayload = z.infer<typeof workflowRunSchema>;

function workflowRunFormFields(runForm: unknown) {
  const fields = runForm && typeof runForm === "object" && Array.isArray((runForm as any).fields)
    ? (runForm as any).fields
    : [];
  return fields.filter((field: any) => field && typeof field === "object" && String(field.key || "").trim());
}

function workflowRunFieldType(field: any) {
  const raw = String(field.type || field.component || field.inputType || "").toLowerCase();
  if (raw === "checkbox") return "boolean";
  if (raw === "radio") return "select";
  if (raw === "prompt") return "textarea";
  return raw || "text";
}

function workflowRunFieldLabel(field: any) {
  return String(field.label || field.title || field.name || field.key || "运行参数");
}

function workflowRunFieldOptions(field: any) {
  const source = Array.isArray(field.options)
    ? field.options
    : Array.isArray(field.enum)
      ? field.enum
      : Array.isArray(field.choices)
        ? field.choices
        : [];
  return source.map((item: any) => {
    if (item && typeof item === "object") return String(item.value ?? item.key ?? item.id ?? item.label ?? "");
    return String(item ?? "");
  }).filter(Boolean);
}

function isWorkflowRunUploadField(field: any) {
  return ["upload", "multiupload", "asset", "assets", "file", "image", "video", "audio", "media"].includes(workflowRunFieldType(field));
}

function workflowRunUploadMaxCount(field: any) {
  const raw = Number(field.maxCount ?? (field.multiple || workflowRunFieldType(field) === "multiupload" || workflowRunFieldType(field) === "assets" ? 6 : 1));
  return Number.isFinite(raw) ? Math.max(1, Math.min(12, Math.floor(raw))) : 1;
}

function workflowRunUploadMinCount(field: any) {
  const raw = Number(field.minCount ?? (field.required ? 1 : 0));
  return Number.isFinite(raw) ? Math.max(0, Math.min(workflowRunUploadMaxCount(field), Math.floor(raw))) : 0;
}

function workflowRunAssetSlotKey(field: any) {
  const key = String(field.key || "").trim();
  if (field.slotKey) return String(field.slotKey).trim();
  if (key.startsWith("inputAssets.")) return key.slice("inputAssets.".length);
  return key;
}

function workflowRunAssetIds(value: unknown) {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,，\s]+/)
      : [];
  return raw.map((item) => String(item || "").trim()).filter(Boolean);
}

function workflowRunDefaultValue(field: any) {
  if (field.defaultValue !== undefined) return field.defaultValue;
  if (field.default !== undefined) return field.default;
  return undefined;
}

function workflowRunRawValue(body: WorkflowRunInputPayload, field: any) {
  const key = String(field.key || "").trim();
  const nodeId = String(field.nodeId || field.targetNodeId || field.scopeNodeId || "").trim();
  const input = body.input || {};
  const params = body.params || {};
  if (nodeId) {
    const scopedInput = input[nodeId] && typeof input[nodeId] === "object" ? input[nodeId] : {};
    const scopedParams = params[nodeId] && typeof params[nodeId] === "object" ? params[nodeId] : {};
    return (scopedInput as any)[key] ?? (scopedParams as any)[key] ?? workflowRunDefaultValue(field);
  }
  return input[key] ?? params[key] ?? workflowRunDefaultValue(field);
}

function workflowRunValueIsEmpty(value: unknown) {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

function normalizeWorkflowRunValue(field: any, value: unknown) {
  const type = workflowRunFieldType(field);
  if (type === "number" || type === "range" || type === "integer") {
    if (workflowRunValueIsEmpty(value)) return "";
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      throw new ApiError(422, "WORKFLOW_RUN_FIELD_INVALID", `${workflowRunFieldLabel(field)} 必须是数字。`, {
        fieldErrors: { [String(field.key)]: "请输入有效数字" },
        action: "fix_form"
      });
    }
    return type === "integer" ? Math.trunc(parsed) : parsed;
  }
  if (type === "boolean") {
    if (typeof value === "string") return ["true", "1", "yes", "on"].includes(value.toLowerCase());
    return Boolean(value);
  }
  if (Array.isArray(value)) return value.map((item) => String(item || "").trim()).filter(Boolean);
  return typeof value === "string" ? value.trim() : value;
}

function assignWorkflowRunValue(target: Record<string, any>, field: any, value: unknown) {
  const key = String(field.key || "").trim();
  const nodeId = String(field.nodeId || field.targetNodeId || field.scopeNodeId || "").trim();
  if (!nodeId) {
    target[key] = value;
    return;
  }
  target[nodeId] = target[nodeId] && typeof target[nodeId] === "object" ? target[nodeId] : {};
  target[nodeId][key] = value;
}

function sanitizeWorkflowRunInputByRunForm(body: WorkflowRunInputPayload, runForm: unknown): WorkflowRunInputPayload {
  const input: Record<string, any> = {};
  const params: Record<string, any> = {};
  const inputAssets: Record<string, string[]> = {};
  for (const field of workflowRunFormFields(runForm)) {
    const key = String(field.key || "").trim();
    const label = workflowRunFieldLabel(field);
    const rawValue = workflowRunRawValue(body, field);
    if (isWorkflowRunUploadField(field)) {
      const ids = workflowRunAssetIds(rawValue);
      const minCount = workflowRunUploadMinCount(field);
      const maxCount = workflowRunUploadMaxCount(field);
      if (ids.length < minCount) {
        throw new ApiError(422, "WORKFLOW_RUN_FIELD_REQUIRED", `请上传${label}。`, {
          fieldErrors: { [key]: "请上传素材" },
          action: "fix_form"
        });
      }
      if (ids.length > maxCount) {
        throw new ApiError(422, "WORKFLOW_RUN_FIELD_INVALID", `${label}最多上传 ${maxCount} 个素材。`, {
          fieldErrors: { [key]: `最多上传 ${maxCount} 个素材` },
          action: "fix_form"
        });
      }
      const invalidId = ids.find((id) => !Types.ObjectId.isValid(id));
      if (invalidId) {
        throw new ApiError(422, "WORKFLOW_RUN_FIELD_INVALID", `${label}包含无效素材。`, {
          fieldErrors: { [key]: "素材 ID 无效" },
          action: "fix_form"
        });
      }
      if (!ids.length) continue;
      input[key] = ids;
      const slotKey = workflowRunAssetSlotKey(field);
      if (key === "inputAssetIds" || slotKey === "inputAssetIds") {
        input.inputAssetIds = Array.from(new Set([...(input.inputAssetIds || []), ...ids]));
      } else {
        inputAssets[slotKey] = ids;
      }
      continue;
    }

    const value = normalizeWorkflowRunValue(field, rawValue);
    if (field.required && workflowRunValueIsEmpty(value)) {
      throw new ApiError(422, "WORKFLOW_RUN_FIELD_REQUIRED", `请填写${label}。`, {
        fieldErrors: { [key]: "该字段必填" },
        action: "fix_form"
      });
    }
    if (workflowRunValueIsEmpty(value) && workflowRunFieldType(field) !== "boolean") continue;
    const options = workflowRunFieldOptions(field);
    if (options.length && !options.includes(String(value))) {
      throw new ApiError(422, "WORKFLOW_RUN_FIELD_INVALID", `${label}不在允许选项内。`, {
        fieldErrors: { [key]: "请选择允许的选项" },
        action: "fix_form"
      });
    }
    assignWorkflowRunValue(input, field, value);
    if (key !== "prompt") assignWorkflowRunValue(params, field, value);
  }
  if (Object.keys(inputAssets).length) input.inputAssets = inputAssets;
  return { input, params };
}

const workflowImportSchema = z.object({
  manifest: z.record(z.any()),
  title: z.string().trim().optional()
});

function stringifyObjectIds(ids: any[] | undefined) {
  return Array.isArray(ids) ? ids.map((id) => String(id)).filter(Boolean) : [];
}

function modeListOf(tool: any) {
  return Array.isArray(tool.modes) ? tool.modes.filter((mode: any) => mode && typeof mode === "object" && mode.enabled !== false) : [];
}

function modeKeyOf(mode: any) {
  return String(mode?.modeKey || mode?.key || mode?.id || "").trim();
}

function selectToolModeForRequest(tool: any, modeKey?: string) {
  const modes = modeListOf(tool);
  if (!modes.length) return undefined;
  const requested = String(modeKey || "").trim();
  if (requested) {
    const selected = modes.find((mode: any) => modeKeyOf(mode) === requested);
    if (!selected) {
      throw new ApiError(422, "GENERATION_MODE_INVALID", "请选择当前工具支持的生成模式", {
        fieldErrors: { modeKey: "请选择当前工具支持的生成模式" },
        action: "fix_form"
      });
    }
    return selected;
  }
  return modes.find((mode: any) => mode.default === true) || modes[0];
}

function costPointsForMode(tool: any, mode?: any) {
  return Math.max(0, Math.ceil(Number(mode?.costPoints ?? mode?.cost ?? tool.cost ?? 0)));
}

function normalizeGenerationInputAssetsPayload(inputAssets: unknown) {
  if (!inputAssets) return undefined;
  if (Array.isArray(inputAssets)) {
    const grouped: Record<string, Array<{ assetId: string; order: number; index: number }>> = {};
    inputAssets.forEach((entry: any, index) => {
      const slotKey = String(entry?.slotKey || "").trim();
      const assetId = String(entry?.assetId || "").trim();
      if (!slotKey || !assetId) return;
      grouped[slotKey] = grouped[slotKey] || [];
      grouped[slotKey].push({
        assetId,
        order: Number.isInteger(entry?.order) ? entry.order : index,
        index
      });
    });
    return Object.fromEntries(Object.entries(grouped).map(([slotKey, entries]) => [
      slotKey,
      entries
        .sort((a, b) => (a.order - b.order) || (a.index - b.index))
        .map((entry) => new Types.ObjectId(entry.assetId))
    ]));
  }
  return Object.fromEntries(Object.entries(inputAssets as Record<string, unknown>).map(([slotKey, value]) => [
    slotKey,
    ([] as string[]).concat(value as any).map((id) => new Types.ObjectId(id))
  ]));
}

function toPublicAssetPayload(asset: any) {
  return {
    id: String(asset._id || asset.id),
    type: asset.type || "image",
    url: asset.url || "",
    mimeType: asset.mimeType || "",
    size: asset.size ?? 0,
    width: asset.width,
    height: asset.height,
    duration: asset.duration,
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt
  };
}

function toPublicGenerationTaskPayload(task: any) {
  return {
    id: String(task._id || task.id),
    toolKey: task.toolKey,
    modelKey: task.modelKey || task.params?.modelKey || task.params?.model,
    capabilityKey: task.capabilityKey,
    prompt: task.prompt,
    params: task.params || {},
    modeKey: task.modeKey || task.params?.modeKey,
    inputAssetIds: stringifyObjectIds(task.inputAssetIds),
    inputAssets: task.inputAssets || {},
    status: task.status || "queued",
    resultAssetIds: stringifyObjectIds(task.resultAssetIds),
    resultUrls: task.resultUrls || [],
    coverUrl: task.coverUrl || "",
    costPoints: task.costPoints ?? 0,
    quoteId: task.quoteId ? String(task.quoteId) : undefined,
    channelOfferId: task.channelOfferId ? String(task.channelOfferId) : undefined,
    pricingVersion: task.pricingVersion,
    retryFromTaskId: task.retryFromTaskId ? String(task.retryFromTaskId) : undefined,
    failureReason: task.failureReason || "",
    processingStartedAt: task.processingStartedAt,
    lastAttemptAt: task.lastAttemptAt,
    finishedAt: task.finishedAt,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt
  };
}

function toPublicGenerationTaskSubmitPayload(result: { task: any; work: any }) {
  return {
    task: toPublicGenerationTaskPayload(result.task),
    work: toPublicWorkPayload(result.work)
  };
}

function toPublicPaymentProviderPayload(provider: any) {
  return {
    id: String(provider._id || provider.id),
    key: provider.key || provider.provider,
    name: provider.name || provider.provider,
    provider: provider.provider,
    enabled: provider.enabled !== false,
    sort: provider.sort ?? 0,
    clientRuntimeScope: provider.clientRuntimeScope || [],
    healthStatus: provider.healthStatus || "unknown"
  };
}

function toPublicPaymentOrderPayload(order: any) {
  return {
    id: String(order._id || order.id),
    orderNo: order.orderNo,
    provider: order.provider,
    clientRuntime: order.clientRuntime,
    amount: order.amount ?? 0,
    amountCents: order.amount ?? order.amountCents ?? 0,
    currency: order.currency || "CNY",
    points: order.points ?? 0,
    sourceCurrency: order.sourceCurrency,
    sourceAmount: order.sourceAmount,
    pointRate: order.pointRate,
    roundingMode: order.roundingMode,
    creditedPoints: order.creditedPoints,
    rateVersion: order.rateVersion,
    payScene: order.payScene || "recharge",
    generationTaskId: order.generationTaskId ? String(order.generationTaskId) : undefined,
    generationQuoteId: order.generationQuoteId ? String(order.generationQuoteId) : undefined,
    channelOfferId: order.channelOfferId ? String(order.channelOfferId) : undefined,
    status: order.status || "pending",
    paidAt: order.paidAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt
  };
}

function toPublicCryptoPaymentPayload(payment: any) {
  const id = String(payment._id || payment.id);
  const depositAddress = payment.depositAddress || payment.bridgeDepositAddress || "";
  return {
    id,
    paymentOrderId: payment.paymentOrderId ? String(payment.paymentOrderId) : undefined,
    bridgeProvider: payment.bridgeProvider || "crypto_bridge",
    configured: payment.configured ?? Boolean(depositAddress),
    amount: payment.amount ?? 0,
    amountCents: payment.amountCents ?? 0,
    currency: payment.currency || "USD",
    points: payment.points ?? 0,
    sourceCurrency: payment.sourceCurrency,
    sourceAmount: payment.sourceAmount,
    pointRate: payment.pointRate,
    roundingMode: payment.roundingMode,
    creditedPoints: payment.creditedPoints,
    rateVersion: payment.rateVersion,
    chainName: payment.chainName || "",
    token: payment.token || payment.payToken || "",
    payChain: payment.payChain || "",
    payToken: payment.payToken || payment.token || "",
    payBridgeCurrency: payment.payBridgeCurrency || payment.payCurrency || "",
    payCurrency: payment.payCurrency || payment.payBridgeCurrency || "",
    payAmount: payment.payAmount || "",
    depositAddress,
    bridgeDepositAddress: depositAddress,
    expiresAt: payment.expiresAt,
    status: payment.status || "pending",
    bridgeStatus: payment.bridgeStatus || "",
    paidAt: payment.paidAt,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt
  };
}

function toPublicTelegramStarsPaymentPayload(stars: any) {
  return {
    id: String(stars._id || stars.id),
    paymentOrderId: stars.paymentOrderId ? String(stars.paymentOrderId) : undefined,
    configured: stars.configured ?? Boolean(stars.invoiceLink),
    currency: "XTR",
    amountCents: stars.amountCents ?? 0,
    starsAmount: stars.starsAmount ?? 0,
    starsPerPoint: stars.starsPerPoint ?? TELEGRAM_STARS_PER_POINT,
    points: stars.points ?? stars.creditedPoints ?? 0,
    sourceCurrency: stars.sourceCurrency,
    sourceAmount: stars.sourceAmount,
    pointRate: stars.pointRate,
    roundingMode: stars.roundingMode,
    creditedPoints: stars.creditedPoints,
    rateVersion: stars.rateVersion,
    invoiceLink: stars.invoiceLink || "",
    expiresAt: stars.expiresAt,
    status: stars.status || "PENDING",
    createdAt: stars.createdAt,
    updatedAt: stars.updatedAt
  };
}

function toPublicPlatformPaymentPayload(platformPayment: any) {
  return {
    paymentOrderId: platformPayment.paymentOrderId ? String(platformPayment.paymentOrderId) : undefined,
    orderNo: platformPayment.orderNo,
    provider: platformPayment.provider,
    clientRuntime: platformPayment.clientRuntime,
    configured: Boolean(platformPayment.configured),
    invokeType: platformPayment.invokeType,
    payParams: platformPayment.payParams || {},
    expiresAt: platformPayment.expiresAt
  };
}

function toPublicWorkPayload(work: any, options: { favorited?: boolean } = {}) {
  const contentType = work.contentType || work.type || "image";
  return {
    id: String(work._id || work.id),
    generationTaskId: work.generationTaskId ? String(work.generationTaskId) : undefined,
    toolKey: work.toolKey || "",
    title: work.title || "",
    prompt: work.prompt || "",
    params: work.params || {},
    modeKey: work.modeKey || work.params?.modeKey,
    inputAssetIds: stringifyObjectIds(work.inputAssetIds),
    inputAssets: work.inputAssets || {},
    quoteId: work.quoteId ? String(work.quoteId) : undefined,
    channelOfferId: work.channelOfferId ? String(work.channelOfferId) : undefined,
    type: contentType,
    contentType,
    resultUrls: work.resultUrls || [],
    coverUrl: work.coverUrl || "",
    status: work.status || "queued",
    failureReason: work.failureReason || "",
    downloadEnabled: work.downloadEnabled !== false,
    shareTicket: work.shareTicket,
    galleryVisible: Boolean(work.galleryVisible),
    galleryStatus: work.galleryStatus || "private",
    galleryTitle: work.galleryTitle || work.title || "",
    gallerySummary: work.gallerySummary || "",
    galleryPublishedAt: work.galleryPublishedAt,
    galleryFeatured: Boolean(work.galleryFeatured),
    gallerySort: work.gallerySort ?? 0,
    sourceWorkflowVersionId: work.sourceWorkflowVersionId ? String(work.sourceWorkflowVersionId) : undefined,
    sourceCaseContentId: work.sourceCaseContentId ? String(work.sourceCaseContentId) : undefined,
    templateCreatorUserId: work.templateCreatorUserId ? String(work.templateCreatorUserId) : undefined,
    generatedByWorkflowRunId: work.generatedByWorkflowRunId ? String(work.generatedByWorkflowRunId) : undefined,
    isTrialOutput: Boolean(work.isTrialOutput),
    lockedUntilPurchase: Boolean(work.lockedUntilPurchase),
    isIntermediateOutput: Boolean(work.isIntermediateOutput),
    viewCount: work.viewCount ?? 0,
    likeCount: work.likeCount ?? 0,
    favorited: Boolean(options.favorited),
    createdAt: work.createdAt,
    updatedAt: work.updatedAt
  };
}

function toPublicGalleryWorkPayload(work: any, options: { favorited?: boolean } = {}) {
  return {
    ...toPublicWorkPayload(work, options),
    author: {
      nickname: work.userId?.nickname || DEFAULT_AUTHOR_NAME,
      avatarUrl: work.userId?.avatarUrl || ""
    }
  };
}

function toStoredSharePayload(snapshot: any) {
  return {
    ...(snapshot?.payload || {}),
    id: String(snapshot?.workId || snapshot?.payload?.id || ""),
    shareTicket: snapshot?.ticket || snapshot?.payload?.shareTicket,
    favorited: false
  };
}

async function persistCurrentWorkShareSnapshot(work: any, payload?: Record<string, unknown>) {
  if (!work?.shareTicket || work?.status !== "success") return;
  await upsertWorkShareSnapshot({
    ticket: work.shareTicket,
    workId: String(work._id || work.id),
    payload: payload || toPublicGalleryWorkPayload(work),
    source: "current_work"
  });
}

async function favoriteWorkIdSet(userId: Types.ObjectId | undefined, workIds: unknown[]) {
  if (!userId || !workIds.length) return new Set<string>();
  const rows = await WorkFavoriteModel.find({
    userId,
    workId: { $in: workIds },
    deletedAt: null
  }).select("workId").lean();
  return new Set(rows.map((row: any) => String(row.workId)));
}

function publicWorkFavoriteSource(req: Request): "library" | "gallery" | "share" {
  if (String(req.originalUrl || "").includes("/gallery/")) return "gallery";
  if (String(req.originalUrl || "").includes("/share/")) return "share";
  return "library";
}

function workIsPubliclyCollectable(work: any) {
  return Boolean(
    work?.status === "success"
    && work.galleryVisible
    && work.galleryStatus === "published"
    && !work.lockedUntilPurchase
    && !work.deletedAt
  );
}

function prunePublicWorkViewBuckets(now: number) {
  if (publicWorkViewBuckets.size < 5000) return;
  for (const [key, expiresAt] of publicWorkViewBuckets.entries()) {
    if (expiresAt <= now) publicWorkViewBuckets.delete(key);
  }
}

function shouldIncrementPublicWorkView(req: Request, workId: string, source: "gallery" | "share") {
  const now = Date.now();
  prunePublicWorkViewBuckets(now);
  const key = `${source}:${workId}:${publicWorkViewIdentity(req)}`;
  const expiresAt = publicWorkViewBuckets.get(key) || 0;
  if (expiresAt > now) return false;
  publicWorkViewBuckets.set(key, now + publicWorkViewWindowMs);
  return true;
}

function extractInviteCode(input: {
  inviteCode?: string;
  startParam?: string;
  scene?: string;
}) {
  const raw = input.inviteCode || input.startParam || input.scene || "";
  const text = String(raw).trim();
  if (!text) return undefined;
  if (text.includes("=")) {
    const params = new URLSearchParams(text.replace(/^\?/, ""));
    return params.get("inviteCode") || params.get("invite") || params.get("ref") || text;
  }
  return text;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeTelegramBotUsername() {
  return env.TELEGRAM_BOT_USERNAME.replace(/^@/, "").trim();
}

function publicApiBase(req: Request) {
  if (env.PUBLIC_API_BASE_URL) return env.PUBLIC_API_BASE_URL.replace(/\/+$/, "");
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  const protocol = forwardedProto || req.protocol;
  return `${protocol}://${req.get("host")}${env.API_PREFIX}`.replace(/\/+$/, "");
}

function safeTelegramReturnTo(raw?: string) {
  const fallback = "seefactory://auth/telegram/callback";
  if (!raw) return fallback;
  try {
    const url = new URL(raw);
    if (url.protocol === "seefactory:" && url.hostname === "auth" && url.pathname === "/telegram/callback") {
      return url.toString();
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function telegramBridgeHtml(botUsername: string, authUrl: string) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>seeFactory Telegram 登录</title>
  <style>
    :root { color-scheme: dark; background: #05070d; color: #f7fbff; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: radial-gradient(circle at 50% 0%, #123344 0, #05070d 52%); }
    main { width: min(88vw, 360px); padding: 28px 22px; border: 1px solid rgba(128, 231, 255, .26); border-radius: 22px; background: rgba(8, 13, 24, .78); box-shadow: 0 24px 80px rgba(0, 0, 0, .38); text-align: center; }
    h1 { margin: 0 0 10px; font-size: 22px; }
    p { margin: 0 0 22px; color: rgba(247, 251, 255, .68); line-height: 1.6; font-size: 14px; }
  </style>
</head>
<body>
  <main>
    <h1>seeFactory</h1>
    <p>请使用 Telegram 完成账户授权，授权成功后将自动返回应用。</p>
    <script async src="https://telegram.org/js/telegram-widget.js?22"
      data-telegram-login="${escapeHtml(botUsername)}"
      data-size="large"
      data-userpic="true"
      data-request-access="write"
      data-auth-url="${escapeHtml(authUrl)}"></script>
  </main>
</body>
</html>`;
}

function telegramCallbackHtml(targetUrl: string) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>正在返回 seeFactory</title>
</head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#05070d;color:#f7fbff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <p>正在返回 seeFactory...</p>
  <script>location.replace(${JSON.stringify(targetUrl)});</script>
</body>
</html>`;
}

function safeH5LoginReturnUrl(value?: string) {
  const fallback = new URL(env.PUBLIC_H5_APP_URL || "https://app.seefactory.xyz");
  fallback.hash = "/pages/login/index";
  if (!value) return fallback;
  try {
    const target = new URL(value);
    if (target.protocol !== "https:" || !["app.seefactory.xyz", "seefactory.xyz"].includes(target.hostname)) {
      return fallback;
    }
    target.hash = "/pages/login/index";
    return target;
  } catch {
    return fallback;
  }
}

function oauthH5CallbackUrl(provider: "google" | "x", query: Request["query"], returnUrl?: string) {
  const target = safeH5LoginReturnUrl(returnUrl);
  target.searchParams.set("authProvider", provider);
  for (const key of ["code", "state", "error", "error_description", "id_token", "idToken"]) {
    const value = query[key];
    if (typeof value === "string" && value) target.searchParams.set(key === "id_token" ? "idToken" : key, value);
  }
  return target.toString();
}

function oauthAppCallbackUrl(provider: "google" | "x", query: Request["query"]) {
  const state = typeof query.state === "string" ? query.state : undefined;
  if (state) {
    try {
      const parsed = readOAuthStatePayload(provider === "google" ? "h5-google" : "h5-x", state);
      if (parsed.callbackMode === "h5") {
        return oauthH5CallbackUrl(provider, query, parsed.h5ReturnUrl);
      }
    } catch {
      // Invalid state is handled later by the login exchange; keep the callback page deterministic.
    }
  }
  const target = new URL(`seefactory://auth/${provider}/callback`);
  target.searchParams.set("authProvider", provider);
  for (const key of ["code", "state", "error", "error_description", "id_token", "idToken"]) {
    const value = query[key];
    if (typeof value === "string" && value) target.searchParams.set(key === "id_token" ? "idToken" : key, value);
  }
  return target.toString();
}

function oauthCallbackHtml(targetUrl: string, options: { forwardHash?: boolean } = {}) {
  const forwardHash = options.forwardHash === true;
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>正在返回 seeFactory</title>
</head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#05070d;color:#f7fbff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <p>正在返回 seeFactory...</p>
  <script>
    (function () {
      var target = new URL(${JSON.stringify(targetUrl)});
      if (${JSON.stringify(forwardHash)}) {
        var hash = window.location.hash || "";
        if (hash.charAt(0) === "#") hash = hash.slice(1);
        var hashParams = new URLSearchParams(hash);
        hashParams.forEach(function (value, key) {
          target.searchParams.set(key === "id_token" ? "idToken" : key, value);
        });
      }
      location.replace(target.toString());
    })();
  </script>
</body>
</html>`;
}

function publicLogin(provider: PlatformProvider) {
  return asyncHandler(async (req, res) => {
    const body = z
      .object({
        providerUserId: z.string().optional(),
        code: z.string().optional(),
        authCode: z.string().optional(),
        initData: z.string().optional(),
        idToken: z.string().optional(),
        appId: z.string().optional(),
        nickname: z.string().optional(),
        avatarUrl: z.string().optional(),
        codeVerifier: z.string().optional(),
        redirectUri: z.string().optional(),
        state: z.string().optional(),
        telegramAuth: z.record(z.unknown()).optional(),
        inviteCode: z.string().optional(),
        startParam: z.string().optional(),
        scene: z.string().optional(),
        source: z.string().optional(),
        channel: z.string().optional()
      })
      .parse(req.body);
    const identity = await verifyPlatformLogin(provider, body);
    const result = await loginByProvider({
      provider: identity.provider,
      providerUserId: identity.providerUserId,
      appId: identity.appId,
      nickname: body.nickname || identity.nickname,
      avatarUrl: body.avatarUrl || identity.avatarUrl,
      inviteCode: extractInviteCode(body)
    });
    ok(res, result);
  });
}

userRouter.post("/auth/tma-login", authRateLimit, publicLogin("telegram-tma"));
userRouter.post("/auth/wechat-miniapp-login", authRateLimit, publicLogin("wechat-miniapp"));
userRouter.post("/auth/alipay-miniapp-login", authRateLimit, publicLogin("alipay-miniapp"));
userRouter.post("/auth/douyin-miniapp-login", authRateLimit, publicLogin("douyin-miniapp"));
userRouter.post("/auth/qq-miniapp-login", authRateLimit, publicLogin("qq-miniapp"));
userRouter.get("/auth/h5/google/authorize-url", authRateLimit, asyncHandler(async (req, res) => {
  const query = z.object({
    codeChallenge: z.string().optional(),
    redirectUri: z.string().url().optional(),
    responseType: z.enum(["code", "id_token"]).optional()
  }).parse(req.query);
  ok(res, await createGoogleAuthorizeUrl(query));
}));
userRouter.get("/auth/h5/google-callback", authRateLimit, asyncHandler(async (req, res) => {
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.setHeader("content-security-policy", "default-src 'self'; script-src 'unsafe-inline'; base-uri 'none'; object-src 'none'");
  res.send(oauthCallbackHtml(oauthAppCallbackUrl("google", req.query), { forwardHash: true }));
}));
userRouter.post("/auth/h5/google-login", authRateLimit, publicLogin("h5-google"));
userRouter.get("/auth/h5/telegram-bridge", authRateLimit, asyncHandler(async (req, res) => {
  const returnTo = safeTelegramReturnTo(String(req.query.returnTo || ""));
  const authUrl = new URL(`${publicApiBase(req)}/auth/h5/telegram-callback`);
  authUrl.searchParams.set("returnTo", returnTo);
  const botUsername = normalizeTelegramBotUsername();
  if (!botUsername) {
    throw new ApiError(500, "TELEGRAM_BOT_USERNAME_MISSING", "TELEGRAM_BOT_USERNAME is required.");
  }
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.setHeader(
    "content-security-policy",
    "default-src 'self'; script-src 'self' https://telegram.org; frame-src https://oauth.telegram.org https://telegram.org; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; object-src 'none'"
  );
  res.send(telegramBridgeHtml(botUsername, authUrl.toString()));
}));
userRouter.get("/auth/h5/telegram-callback", authRateLimit, asyncHandler(async (req, res) => {
  const returnTo = safeTelegramReturnTo(String(req.query.returnTo || ""));
  const target = new URL(returnTo);
  for (const key of ["id", "first_name", "last_name", "username", "photo_url", "auth_date", "hash"]) {
    const value = req.query[key];
    if (typeof value === "string" && value) target.searchParams.set(key, value);
  }
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.setHeader("content-security-policy", "default-src 'self'; script-src 'unsafe-inline'; base-uri 'none'; object-src 'none'");
  res.send(telegramCallbackHtml(target.toString()));
}));
userRouter.post("/auth/h5/telegram-login", authRateLimit, publicLogin("h5-telegram"));
userRouter.get("/auth/h5/x/authorize-url", authRateLimit, asyncHandler(async (req, res) => {
  const query = z.object({
    codeChallenge: z.string(),
    redirectUri: z.string().url().optional(),
    callbackMode: z.enum(["app", "h5"]).optional(),
    h5ReturnUrl: z.string().url().optional()
  }).parse(req.query);
  ok(res, await createXAuthorizeUrl(query));
}));
userRouter.get("/auth/h5/x-callback", authRateLimit, asyncHandler(async (req, res) => {
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.setHeader("content-security-policy", "default-src 'self'; script-src 'unsafe-inline'; base-uri 'none'; object-src 'none'");
  res.send(oauthCallbackHtml(oauthAppCallbackUrl("x", req.query)));
}));
userRouter.post("/auth/h5/x-login", authRateLimit, publicLogin("h5-x"));
userRouter.post(
  "/auth/dev-account-login",
  authRateLimit,
  asyncHandler(async (req, res) => {
    if (!env.ALLOW_DEV_LOGIN) {
      throw new ApiError(403, "DEV_LOGIN_DISABLED", "开发登录未启用");
    }
    const body = z.object({
      account: z.string(),
      nickname: z.string().optional(),
      inviteCode: z.string().optional(),
      startParam: z.string().optional(),
      scene: z.string().optional()
    }).parse(req.body);
    const result = await loginByProvider({
      provider: "dev",
      providerUserId: body.account,
      nickname: body.nickname || "开发用户",
      inviteCode: extractInviteCode(body)
    });
    ok(res, result);
  })
);

userRouter.post("/auth/refresh", authRateLimit, asyncHandler(async (req, res) => {
  const body = z.object({ refreshToken: z.string() }).parse(req.body);
  ok(res, await refreshAuthSession(body.refreshToken));
}));
userRouter.post("/auth/logout", optionalAuth, asyncHandler(async (req, res) => {
  const body = z.object({ refreshToken: z.string().optional() }).parse(req.body || {});
  await revokeAuthSession({
    refreshToken: body.refreshToken,
    sessionId: req.auth?.sessionId
  });
  ok(res, true);
}));
userRouter.get("/auth/me", optionalAuth, asyncHandler(async (req, res) => {
  if (!req.auth) {
    ok(res, { loggedIn: false, user: null });
    return;
  }
  const user = await UserModel.findById(req.auth.objectId);
  ok(res, { loggedIn: Boolean(user), user });
}));

userRouter.get("/app/config", asyncHandler(async (_req, res) => {
  const configs = await AppConfigModel.find({ enabled: true, deletedAt: null }).lean();
  const workflowPolicy = await getWorkflowPublishPolicy();
  const configMap = Object.fromEntries(configs.map((item) => [item.key, item.value]));
  ok(res, {
    brand: {
      name: configMap["brand.name"] || "seeFactory",
      logoUrl: configMap["brand.logoUrl"] || "https://sf-oss.sidcloud.cn/branding/seefactory/home/2026/07/lAJalmQyrdKWH7PXSK.png",
      faviconUrl: configMap["brand.faviconUrl"]
    },
    home: {
      videoUrl: configMap["home.videoUrl"],
      posterUrl: configMap["home.posterUrl"],
      fallbackMode: configMap["home.fallbackMode"] || "deep_motion_poster",
      videoFixed: configMap["home.videoFixed"] ?? true,
      videoMuted: configMap["home.videoMuted"] ?? true,
      videoLoop: configMap["home.videoLoop"] ?? true,
      overlayOpacity: configMap["home.overlayOpacity"] ?? 0.58,
      mainCardOpacity: configMap["home.mainCardOpacity"] ?? 0.46
    },
    feature: {
      generationEnabled: configMap["feature.generationEnabled"] ?? true,
      rechargeEnabled: configMap["feature.rechargeEnabled"] ?? true,
      galleryEnabled: configMap["feature.galleryEnabled"] ?? true,
      agentEnabled: configMap["feature.agentEnabled"] ?? true
    },
    customer: {
      wechat: configMap["customer.wechat"],
      telegram: configMap["customer.telegram"],
      email: configMap["customer.email"],
      qrCodeUrl: configMap["customer.qrCodeUrl"],
      note: configMap["customer.note"]
    },
    legal: {
      operatorName: configMap["legal.operatorName"] || "seeFactory 平台运营方",
      contactEmail: configMap["legal.contactEmail"] || "support@seefactory.ai",
      contactAddress: configMap["legal.contactAddress"] || "中国北京市海淀区 seeFactory 运营中心",
      jurisdiction: configMap["legal.jurisdiction"] || "中华人民共和国法律"
    },
    generation: {
      maxActiveTasksPerUser: BUSINESS_LIMITS.maxActiveTasksPerUser,
      resultCount: BUSINESS_LIMITS.generationResultCount
    },
    workflowPolicy
  });
}));

userRouter.get("/tools/categories", asyncHandler(async (_req, res) => {
  const list = await ToolCategoryModel.find({ enabled: true, deletedAt: null }).sort({ sort: -1 }).lean();
  ok(res, list.map(toPublicToolCategoryPayload));
}));

userRouter.get("/tools", asyncHandler(async (req, res) => {
  const query: Record<string, unknown> = { enabled: true, deletedAt: null };
  if (req.query.category) query.category = req.query.category;
  if (req.query.featured) query.featured = req.query.featured === "true";
  const list = await ToolModel.find(query).sort({ sort: -1 }).lean();
  const modelContext = await buildPublicModelLogoContext(list);
  ok(res, list.map((tool) => toPublicToolPayload(tool, modelContext)));
}));

userRouter.get("/tools/:toolKey", asyncHandler(async (req, res) => {
  const tool = assertFound(
    await ToolModel.findOne({ toolKey: req.params.toolKey, enabled: true, deletedAt: null }).lean(),
    "工具不存在或已下架"
  );
  const modelContext = await buildPublicModelLogoContext([tool]);
  ok(res, toPublicToolPayload(tool, modelContext));
}));

userRouter.get("/models", asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const query: Record<string, unknown> = { publicVisible: true, deletedAt: null };
  if (req.query.modality) query.modality = req.query.modality;
  if (req.query.capabilityKey) query.capabilityKey = req.query.capabilityKey;
  if (req.query.nodeType) query.nodeType = req.query.nodeType;
  const [list, total] = await Promise.all([
    ModelCapabilityModel.find(query).sort({ modality: 1, pricePoints: 1, updatedAt: -1 }).skip(skip).limit(pageSize).lean(),
    ModelCapabilityModel.countDocuments(query)
  ]);
  const providerKeys = Array.from(new Set(list.map((model: any) => String(model.providerKey || model.provider || "").trim()).filter(Boolean)));
  const providers = providerKeys.length
    ? await ProviderModel.find({ providerKey: { $in: providerKeys }, deletedAt: null }).select("providerKey logoUrl").lean()
    : [];
  const providerMap = new Map(providers.map((provider: any) => [String(provider.providerKey), provider]));
  paged(res, list.map((model) => toPublicModelCapabilityPayload(model, providerMap)), page, pageSize, total);
}));

userRouter.get("/components", asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const query: Record<string, unknown> = { deletedAt: null, enabled: { $ne: false } };
  if (req.query.category) query.category = req.query.category;
  if (req.query.modelKey) query.modelKey = req.query.modelKey;
  if (req.query.allowedInLinear === "true") query.allowedInLinear = { $ne: false };
  const runtime = typeof req.query.clientRuntime === "string" ? req.query.clientRuntime.trim() : "";
  if (runtime) {
    query.$or = [
      { supportedPlatforms: { $exists: false } },
      { supportedPlatforms: { $size: 0 } },
      { supportedPlatforms: runtime }
    ];
  }
  const [list, total] = await Promise.all([
    ComponentDefinitionModel.find(query).sort({ category: 1, componentKey: 1, updatedAt: -1 }).skip(skip).limit(pageSize).lean(),
    ComponentDefinitionModel.countDocuments(query)
  ]);
  paged(res, list.map(toPublicComponentDefinitionPayload), page, pageSize, total);
}));

userRouter.get("/prompt-cases", asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const keyword = regexKeyword(req.query.keyword);
  const query: Record<string, unknown> = { public: true, deletedAt: null };
  if (req.query.category) query.category = req.query.category;
  if (req.query.toolKey) query.toolKey = req.query.toolKey;
  if (keyword) query.$or = [{ title: keyword }, { prompt: keyword }, { tags: keyword }];
  const [list, total] = await Promise.all([
    PromptCaseModel.find(query).sort({ sort: -1, createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    PromptCaseModel.countDocuments(query)
  ]);
  paged(res, list.map(toPublicPromptCasePayload), page, pageSize, total);
}));

userRouter.get("/prompt-cases/:id", asyncHandler(async (req, res) => {
  const promptCase = assertFound(
    await PromptCaseModel.findOneAndUpdate(
      { _id: req.params.id, public: true, deletedAt: null },
      { $inc: { viewCount: 1 } },
      { new: true }
    ).lean(),
    "案例不存在或已下架"
  );
  ok(res, toPublicPromptCasePayload(promptCase));
}));

userRouter.post("/prompt-cases/:id/copy", optionalAuth, asyncHandler(async (req, res) => {
  const promptCase = await PromptCaseModel.findOneAndUpdate(
    { _id: req.params.id, public: true, deletedAt: null },
    { $inc: { useCount: 1 } },
    { new: true }
  );
  if (promptCase) await syncPromptCaseContent(promptCase);
  ok(res, { copied: true });
}));

userRouter.post("/prompt-cases/:id/use", requireAuth, asyncHandler(async (req, res) => {
  const promptCase = assertFound(
    await PromptCaseModel.findOne({ _id: req.params.id, public: true, deletedAt: null }).lean(),
    "案例不存在或已下架"
  ) as any;
  const updatedPromptCase = await PromptCaseModel.findByIdAndUpdate(promptCase._id, { $inc: { useCount: 1 } }, { new: true });
  if (updatedPromptCase) await syncPromptCaseContent(updatedPromptCase);
  ok(res, { toolKey: promptCase.toolKey, prompt: promptCase.prompt, params: promptCase.params });
}));

userRouter.get("/case-contents", optionalAuth, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const query: Record<string, unknown> = {
    public: true,
    visibility: "listed",
    deletedAt: null,
    deletedByAuthorAt: { $exists: false }
  };
  if (req.query.caseType) query.caseType = req.query.caseType;
  if (req.query.category) query.category = req.query.category;
  if (req.query.keyword) {
    const keyword = regexKeyword(String(req.query.keyword));
    query.$or = [{ title: keyword }, { summary: keyword }, { tags: keyword }, { prompt: keyword }];
  }
  const [rows, total] = await Promise.all([
    CaseContentModel.find(query).sort({ featured: -1, sort: -1, runCount: -1, purchaseCount: -1, createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    CaseContentModel.countDocuments(query)
  ]);
  const workflowVersionIds = rows.map((row: any) => row.workflowVersionId).filter(Boolean);
  const caseContentIds = rows.map((row: any) => row._id).filter(Boolean);
  const [versions, favorites] = await Promise.all([
    workflowVersionIds.length
      ? WorkflowVersionModel.find({ _id: { $in: workflowVersionIds } }).lean()
      : Promise.resolve([]),
    req.auth && caseContentIds.length
      ? CaseFavoriteModel.find({
        userId: req.auth.objectId,
        caseContentId: { $in: caseContentIds },
        deletedAt: null
      }).select("caseContentId").lean()
      : Promise.resolve([])
  ]);
  const versionMap = new Map(versions.map((version: any) => [String(version._id), version]));
  const favoriteSet = new Set(favorites.map((favorite: any) => String(favorite.caseContentId)));
  paged(res, rows.map((row: any) => toCaseContentPayload(
    row,
    {
      ...(row.workflowVersionId ? { version: versionMap.get(String(row.workflowVersionId)) || null } : {}),
      favorited: favoriteSet.has(String(row._id))
    }
  )), page, pageSize, total);
}));

userRouter.get("/case-contents/:id", optionalAuth, asyncHandler(async (req, res) => {
  const caseContent = assertFound(
    await CaseContentModel.findOne({ _id: req.params.id, public: true, visibility: "listed", deletedAt: null, deletedByAuthorAt: { $exists: false } }).lean(),
    "案例不存在或已下架"
  ) as any;
  const version = caseContent.workflowVersionId
    ? await WorkflowVersionModel.findById(caseContent.workflowVersionId).lean()
    : null;
  const purchase = req.auth && caseContent.workflowVersionId
    ? await WorkflowPurchaseModel.findOne({ workflowVersionId: caseContent.workflowVersionId, buyerUserId: req.auth.objectId, deletedAt: null }).lean()
    : null;
  const trialUsed = req.auth
    ? await WorkflowRunModel.countDocuments({ caseContentId: caseContent._id, userId: req.auth.objectId, isTrial: true, deletedAt: null })
    : 0;
  const favorite = req.auth
    ? await CaseFavoriteModel.findOne({ caseContentId: caseContent._id, userId: req.auth.objectId, deletedAt: null }).select("_id").lean()
    : null;
  ok(res, toCaseContentPayload(caseContent, {
    includeGraph: caseContent.licenseMode === "open_free",
    version,
    purchase,
    trialUsed,
    favorited: Boolean(favorite)
  }));
}));

userRouter.post("/case-contents/:id/favorite", requireAuth, asyncHandler(async (req, res) => {
  const caseContent = assertFound(
    await CaseContentModel.findOne({ _id: req.params.id, public: true, visibility: "listed", deletedAt: null, deletedByAuthorAt: { $exists: false } }),
    "Case content is not available."
  ) as any;
  const existing = await CaseFavoriteModel.findOne({
    userId: req.auth!.objectId,
    caseContentId: caseContent._id
  });
  let changed = false;
  if (existing) {
    if (existing.deletedAt) {
      existing.deletedAt = null;
      existing.deletedBy = null;
      existing.caseType = caseContent.caseType;
      existing.sourceId = caseContent.sourceId;
      await existing.save();
      changed = true;
    }
  } else {
    await CaseFavoriteModel.create({
      userId: req.auth!.objectId,
      caseContentId: caseContent._id,
      caseType: caseContent.caseType,
      sourceId: caseContent.sourceId
    });
    changed = true;
  }
  const previousFavoriteCount = Number(caseContent.favoriteCount || 0);
  const favoriteCount = await CaseFavoriteModel.countDocuments({ caseContentId: caseContent._id, deletedAt: null });
  caseContent.favoriteCount = favoriteCount;
  if (changed || previousFavoriteCount !== favoriteCount) await caseContent.save();
  ok(res, toCaseContentPayload(caseContent, { favorited: true }));
}));

userRouter.delete("/case-contents/:id/favorite", requireAuth, asyncHandler(async (req, res) => {
  const caseContent = assertFound(
    await CaseContentModel.findOne({ _id: req.params.id, public: true, visibility: "listed", deletedAt: null, deletedByAuthorAt: { $exists: false } }),
    "Case content is not available."
  ) as any;
  const favorite = await CaseFavoriteModel.findOne({
    userId: req.auth!.objectId,
    caseContentId: caseContent._id,
    deletedAt: null
  });
  if (favorite) {
    favorite.deletedAt = new Date();
    favorite.deletedBy = req.auth!.objectId;
    await favorite.save();
  }
  const favoriteCount = await CaseFavoriteModel.countDocuments({ caseContentId: caseContent._id, deletedAt: null });
  caseContent.favoriteCount = favoriteCount;
  await caseContent.save();
  ok(res, toCaseContentPayload(caseContent, { favorited: false }));
}));

userRouter.get("/workflow-cases", optionalAuth, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const query: Record<string, unknown> = {
    caseType: "workflow",
    public: true,
    visibility: "listed",
    deletedAt: null,
    deletedByAuthorAt: { $exists: false }
  };
  if (req.query.licenseMode) query.licenseMode = req.query.licenseMode;
  if (req.query.category) query.category = req.query.category;
  if (req.query.keyword) {
    const keyword = regexKeyword(String(req.query.keyword));
    query.$or = [{ title: keyword }, { summary: keyword }, { tags: keyword }];
  }
  const [rows, total] = await Promise.all([
    CaseContentModel.find(query).sort({ featured: -1, sort: -1, runCount: -1, purchaseCount: -1, createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    CaseContentModel.countDocuments(query)
  ]);
  const workflowVersionIds = rows.map((row: any) => row.workflowVersionId).filter(Boolean);
  const versions = workflowVersionIds.length
    ? await WorkflowVersionModel.find({ _id: { $in: workflowVersionIds } }).lean()
    : [];
  const versionMap = new Map(versions.map((version: any) => [String(version._id), version]));
  paged(res, rows.map((row: any) => toCaseContentPayload(
    row,
    { version: versionMap.get(String(row.workflowVersionId)) || null }
  )), page, pageSize, total);
}));

userRouter.get("/workflow-cases/mine", requireAuth, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const query: Record<string, unknown> = {
    caseType: "workflow",
    creatorUserId: req.auth!.objectId,
    deletedAt: null
  };
  if (req.query.licenseMode) query.licenseMode = req.query.licenseMode;
  if (req.query.visibility) query.visibility = req.query.visibility;
  if (req.query.keyword) {
    const keyword = regexKeyword(String(req.query.keyword));
    query.$or = [{ title: keyword }, { summary: keyword }, { tags: keyword }];
  }
  const [rows, total] = await Promise.all([
    CaseContentModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    CaseContentModel.countDocuments(query)
  ]);
  const workflowVersionIds = rows.map((row: any) => row.workflowVersionId).filter(Boolean);
  const versions = workflowVersionIds.length
    ? await WorkflowVersionModel.find({ _id: { $in: workflowVersionIds } }).lean()
    : [];
  const versionMap = new Map(versions.map((version: any) => [String(version._id), version]));
  paged(res, rows.map((row: any) => toCaseContentPayload(
    row,
    { version: versionMap.get(String(row.workflowVersionId)) || null }
  )), page, pageSize, total);
}));

userRouter.get("/workflow-cases/:id", optionalAuth, asyncHandler(async (req, res) => {
  const caseContent = assertFound(
    await CaseContentModel.findOne({ _id: req.params.id, caseType: "workflow", public: true, visibility: "listed", deletedAt: null, deletedByAuthorAt: { $exists: false } }).lean(),
    "Workflow 案例不存在或已下架"
  ) as any;
  const version = assertFound(
    await WorkflowVersionModel.findById(caseContent.workflowVersionId).lean(),
    "Workflow 版本不存在"
  ) as any;
  const purchase = req.auth
    ? await WorkflowPurchaseModel.findOne({ workflowVersionId: version._id, buyerUserId: req.auth.objectId, deletedAt: null }).lean()
    : null;
  const trialUsed = req.auth
    ? await WorkflowRunModel.countDocuments({ workflowVersionId: version._id, userId: req.auth.objectId, isTrial: true, deletedAt: null })
    : 0;
  ok(res, toCaseContentPayload(caseContent, {
    includeGraph: caseContent.licenseMode === "open_free",
    version,
    purchase,
    trialUsed
  }));
}));

userRouter.get("/workflow-cases/:id/purchase-status", requireAuth, asyncHandler(async (req, res) => {
  const caseContent = assertFound(
    await CaseContentModel.findOne({ _id: req.params.id, caseType: "workflow", deletedAt: null }).lean(),
    "Workflow 案例不存在"
  ) as any;
  const purchase = await WorkflowPurchaseModel.findOne({
    workflowVersionId: caseContent.workflowVersionId,
    buyerUserId: req.auth!.objectId,
    deletedAt: null
  }).lean() as any;
  const version = caseContent.workflowVersionId
    ? await WorkflowVersionModel.findById(caseContent.workflowVersionId).lean()
    : null;
  const trialUsed = await WorkflowRunModel.countDocuments({
    workflowVersionId: caseContent.workflowVersionId,
    userId: req.auth!.objectId,
    isTrial: true,
    deletedAt: null
  });
  const visibility = caseContent.visibility || caseContent.listingStatus || "listed";
  const access = workflowCaseAccessState(caseContent, purchase, version, { versionChecked: true });
  ok(res, {
    purchased: access.purchased,
    purchaseId: purchase ? String(purchase._id || purchase.id) : undefined,
    canRun: access.canRun,
    runnable: access.runnable,
    runBlockedReason: access.runBlockedReason,
    disabled: access.disabled,
    disabledReason: access.disabledReason,
    hasReplacementModel: access.hasReplacementModel,
    replacementAvailable: access.replacementAvailable,
    visibility: access.visibility || visibility,
    listingStatus: caseContent.listingStatus || access.visibility || visibility,
    public: caseContent.public !== false,
    deletedByAuthorAt: caseContent.deletedByAuthorAt,
    trialEnabled: Boolean(caseContent.trialEnabled),
    trialLimitPerUser: caseContent.trialLimitPerUser ?? 0,
    trialUsed,
    trialRemaining: Math.max(0, Number(caseContent.trialLimitPerUser || 0) - trialUsed)
  });
}));

userRouter.get("/workflows", requireAuth, asyncHandler(async (req, res) => {
  const rows = await WorkflowModel.find({ userId: req.auth!.objectId, deletedAt: null }).sort({ updatedAt: -1 }).lean();
  ok(res, rows.map(toWorkflowPayload));
}));

userRouter.post("/workflows", requireAuth, asyncHandler(async (req, res) => {
  const body = workflowDraftSchema.parse(req.body);
  const graph = normalizedWorkflowGraph(body.graph);
  const draftShape = await validateWorkflowDraftShape(graph, body.editorMode);
  if (!draftShape.valid) {
    throw new ApiError(422, "WORKFLOW_LINEAR_GRAPH_INVALID", draftShape.errors[0] || "小程序线性链结构不合法。", {
      fieldErrors: { graph: draftShape.errors.join("；") || "小程序线性链结构不合法。" },
      action: "fix_workflow"
    });
  }
  const workflow = await WorkflowModel.create({
    userId: req.auth!.objectId,
    title: body.title,
    description: body.description,
    coverUrl: body.coverUrl,
    graph,
    editorMode: body.editorMode,
    lineageSourceWorkflowVersionId: body.lineageSourceWorkflowVersionId && Types.ObjectId.isValid(body.lineageSourceWorkflowVersionId)
      ? new Types.ObjectId(body.lineageSourceWorkflowVersionId)
      : undefined,
    isImportedFromSeeflow: Boolean(body.isImportedFromSeeflow)
  });
  created(res, toWorkflowPayload(workflow));
}));

userRouter.get("/workflows/:id", requireAuth, asyncHandler(async (req, res) => {
  const workflow = assertFound(
    await WorkflowModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }).lean(),
    "Workflow 不存在"
  );
  ok(res, toWorkflowPayload(workflow));
}));

userRouter.put("/workflows/:id/draft", requireAuth, asyncHandler(async (req, res) => {
  const workflow = assertFound(
    await WorkflowModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }),
    "Workflow 不存在"
  ) as any;
  if (workflow.status === "published") {
    throw new ApiError(409, "WORKFLOW_VERSION_IMMUTABLE", "已发布 workflow 不允许直接更新，请一键克隆后再修改。");
  }
  const body = workflowDraftPatchSchema.parse(req.body);
  const nextEditorMode = body.editorMode || workflow.editorMode || "graph";
  const nextGraph = body.graph !== undefined ? normalizedWorkflowGraph(body.graph) : normalizedWorkflowGraph(workflow.graph);
  const draftShape = await validateWorkflowDraftShape(nextGraph, nextEditorMode);
  if (!draftShape.valid) {
    throw new ApiError(422, "WORKFLOW_LINEAR_GRAPH_INVALID", draftShape.errors[0] || "小程序线性链结构不合法。", {
      fieldErrors: { graph: draftShape.errors.join("；") || "小程序线性链结构不合法。" },
      action: "fix_workflow"
    });
  }
  if (body.title !== undefined) workflow.title = body.title;
  if (body.description !== undefined) workflow.description = body.description;
  if (body.coverUrl !== undefined) workflow.coverUrl = body.coverUrl;
  if (body.graph !== undefined) workflow.graph = nextGraph;
  if (body.editorMode !== undefined) workflow.editorMode = body.editorMode;
  await workflow.save();
  ok(res, toWorkflowPayload(workflow));
}));

userRouter.post("/workflows/:id/validate", requireAuth, asyncHandler(async (req, res) => {
  const workflow = assertFound(
    await WorkflowModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }).lean(),
    "Workflow 不存在"
  ) as any;
  const body = z.object({
    graph: workflowGraphSchema.optional()
  }).parse(req.body || {});
  ok(res, await workflowAvailabilityResult(body.graph || workflow.graph, {
    editorMode: workflow.editorMode || "graph"
  }));
}));

userRouter.post("/workflows/:id/estimate", requireAuth, asyncHandler(async (req, res) => {
  const workflow = assertFound(
    await WorkflowModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }).lean(),
    "Workflow 不存在"
  ) as any;
  const body = z.object({
    graph: workflowGraphSchema.optional()
  }).parse(req.body || {});
  const graph = normalizedWorkflowGraph(body.graph || workflow.graph);
  const validation = await workflowAvailabilityResult(graph, {
    editorMode: workflow.editorMode || "graph"
  });
  const executableNodes = executableWorkflowNodes(graph);
  const toolRows = executableNodes.length
    ? await ToolModel.find({ toolKey: { $in: executableNodes.map((node: ExecutableWorkflowDraftNode) => node.toolKey) }, enabled: true, deletedAt: null }).lean()
    : [];
  const toolMap = new Map(toolRows.map((tool: any) => [String(tool.toolKey), tool]));
  const nodeEstimates = executableNodes.map((node: ExecutableWorkflowDraftNode) => {
    const tool: any = toolMap.get(node.toolKey);
    const config = workflowNodeConfig(node.node);
    const fallbackCost = Number(config.costPoints ?? node.node?.costPoints ?? 0);
    const toolCost = Number(tool?.cost ?? tool?.costPoints ?? fallbackCost);
    const estimatedPoints = Number.isFinite(toolCost) ? Math.max(0, Math.ceil(toolCost)) : 0;
    return {
      nodeId: node.nodeId,
      label: node.label,
      componentKey: node.componentKey,
      toolKey: node.toolKey,
      toolName: tool?.name || "",
      modelKey: node.modelKey,
      outputType: tool?.category || "",
      estimatedPoints,
      available: Boolean(tool)
    };
  });
  const estimatedPoints = nodeEstimates.reduce((sum: number, node: { estimatedPoints: number }) => sum + node.estimatedPoints, 0);

  ok(res, {
    ...validation,
    estimatedPoints,
    minPoints: estimatedPoints,
    maxPoints: estimatedPoints,
    nodeEstimates
  });
}));

userRouter.post("/workflows/:id/run", requireAuth, generationRateLimit, asyncHandler(async (req, res) => {
  const body = workflowRunSchema.parse(req.body || {});
  const workflow = assertFound(
    await WorkflowModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }).lean(),
    "Workflow 不存在"
  ) as any;
  const graph = normalizedWorkflowGraph(workflow.graph);
  const validation = await workflowAvailabilityResult(graph, {
    editorMode: workflow.editorMode || "graph"
  });
  if (!validation.valid) {
    throw new ApiError(422, "WORKFLOW_GRAPH_INVALID", validation.errors[0] || "Workflow 校验未通过。", {
      fieldErrors: { graph: validation.errors.join("；") || "Workflow 校验未通过。" },
      action: "fix_workflow"
    });
  }
  const snapshotVersion = 100000 + (await WorkflowVersionModel.countDocuments({ workflowId: workflow._id }));
  const version = await WorkflowVersionModel.create({
    workflowId: workflow._id,
    userId: req.auth!.objectId,
    version: snapshotVersion,
    title: workflow.title,
    summary: workflow.description || "",
    coverUrl: workflow.coverUrl || "",
    graph,
    runForm: {},
    licenseMode: "open_free",
    pricePoints: 0,
    allowClone: false,
    allowExport: false,
    purchaseRequired: false,
    editorMode: workflow.editorMode || "graph",
    visibility: "hidden",
    versionStatus: "hidden",
    publishAgreementAcceptedAt: new Date()
  });
  const caseContent = await CaseContentModel.create({
    caseType: "workflow",
    title: `${workflow.title} 测试运行`,
    summary: workflow.description || "",
    coverUrl: workflow.coverUrl || "",
    sourceId: workflow._id,
    sourceVersionId: version._id,
    workflowVersionId: version._id,
    creatorUserId: req.auth!.objectId,
    licenseMode: "open_free",
    pricePoints: 0,
    purchaseRequired: false,
    allowClone: false,
    allowExport: false,
    visibility: "hidden",
    listingStatus: "hidden",
    public: false,
    costPoints: estimateWorkflowPoints(graph)
  });
  const user = await requireUser(req.auth!.objectId);
  const versionValidation = await workflowAvailabilityResult(version.graph, {
    editorMode: version.editorMode || "graph"
  });
  if (!versionValidation.valid) {
    throw new ApiError(422, "WORKFLOW_GRAPH_INVALID", versionValidation.errors[0] || "Workflow 校验未通过。", {
      fieldErrors: { graph: versionValidation.errors.join("；") || "Workflow 校验未通过。" },
      action: "fix_workflow"
    });
  }
  const result = await startWorkflowCaseRun({
    user: user as any,
    caseContent: caseContent.toObject ? caseContent.toObject() : caseContent,
    version: version.toObject ? version.toObject() : version,
    input: body,
    isTrial: false
  });
  await CaseContentModel.updateOne({ _id: caseContent._id }, { $inc: { runCount: 1 } });
  created(res, {
    run: toWorkflowRunPayload(result.run),
    nodes: result.nodes.map(toWorkflowRunNodePayload)
  });
}));

userRouter.post("/workflows/:id/clone", requireAuth, asyncHandler(async (req, res) => {
  const workflow = assertFound(
    await WorkflowModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }).lean(),
    "Workflow 不存在"
  ) as any;
  const cloned = await WorkflowModel.create({
    userId: req.auth!.objectId,
    title: `${workflow.title} 副本`,
    description: workflow.description || "",
    coverUrl: workflow.coverUrl || "",
    graph: normalizedWorkflowGraph(workflow.graph),
    editorMode: workflow.editorMode || "graph",
    lineageSourceWorkflowVersionId: workflow.latestVersionId,
    isImportedFromSeeflow: false
  });
  created(res, toWorkflowPayload(cloned));
}));

userRouter.post("/workflows/:id/publish-case", requireAuth, asyncHandler(async (req, res) => {
  const workflow = assertFound(
    await WorkflowModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }),
    "Workflow 不存在"
  ) as any;
  if (workflow.status === "published") {
    throw new ApiError(409, "WORKFLOW_ALREADY_PUBLISHED", "已发布 workflow 不允许更新，请克隆为新草稿后再发布。");
  }
  const body = workflowPublishSchema.parse(req.body);
  if (!body.publishAgreementAccepted) {
    throw new ApiError(422, "WORKFLOW_PUBLISH_AGREEMENT_REQUIRED", "发布前请确认你拥有素材、提示词和案例展示内容的使用权。");
  }
  const graph = normalizedWorkflowGraph(workflow.graph);
  if (!workflowNodeCount(graph)) {
    throw new ApiError(422, "WORKFLOW_GRAPH_EMPTY", "Workflow 至少需要一个节点。");
  }
  const policy = await getWorkflowPublishPolicy();
  const editorMode = workflow.editorMode || "graph";
  if (policy.publishMaxTotal > 0) {
    const totalPublished = await WorkflowVersionModel.countDocuments({
      userId: req.auth!.objectId,
      deletedAt: null
    });
    if (totalPublished >= policy.publishMaxTotal) {
      throw new ApiError(429, "WORKFLOW_PUBLISH_TOTAL_LIMIT_EXCEEDED", `当前账号最多发布 ${policy.publishMaxTotal} 个 Workflow 案例。`, {
        fieldErrors: { publishLimit: `最多发布 ${policy.publishMaxTotal} 个 Workflow 案例。` },
        action: "contact_support"
      });
    }
  }
  if (policy.publishMaxPerDay > 0) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentPublished = await WorkflowVersionModel.countDocuments({
      userId: req.auth!.objectId,
      createdAt: { $gte: since },
      deletedAt: null
    });
    if (recentPublished >= policy.publishMaxPerDay) {
      throw new ApiError(429, "WORKFLOW_PUBLISH_DAILY_LIMIT_EXCEEDED", `当前账号 24 小时内最多发布 ${policy.publishMaxPerDay} 个 Workflow 案例。`, {
        fieldErrors: { publishLimit: `24 小时内最多发布 ${policy.publishMaxPerDay} 个 Workflow 案例。` },
        action: "retry_later"
      });
    }
  }
  const availability = await workflowAvailabilityResult(graph, {
    editorMode,
    policy
  });
  if (!availability.valid) {
    throw new ApiError(422, "WORKFLOW_GRAPH_INVALID", availability.errors[0] || "Workflow 校验未通过。", {
      fieldErrors: { graph: availability.errors.join("；") || "Workflow 校验未通过。" },
      action: "fix_workflow"
    });
  }
  const runFormErrors = validateWorkflowRunFormContract(body.runForm);
  if (runFormErrors.length) {
    throw new ApiError(422, "WORKFLOW_RUN_FORM_INVALID", runFormErrors[0] || "Workflow 运行表单校验未通过。", {
      fieldErrors: { runForm: runFormErrors.join("；") },
      action: "fix_workflow"
    });
  }
  const maxNodes = editorMode === "linear" ? policy.maxLinearSteps : policy.maxGraphNodes;
  const maxModelNodes = editorMode === "linear" ? policy.maxLinearModelNodes : policy.maxGraphModelNodes;
  const nodeCount = workflowNodeCount(graph);
  const modelNodeCount = workflowModelNodeCount(graph);
  if (nodeCount > maxNodes) {
    throw new ApiError(422, "WORKFLOW_NODE_LIMIT_EXCEEDED", `当前 Workflow 最多允许 ${maxNodes} 个节点。`, {
      fieldErrors: { graph: `当前 Workflow 最多允许 ${maxNodes} 个节点。` }
    });
  }
  if (modelNodeCount > maxModelNodes) {
    throw new ApiError(422, "WORKFLOW_MODEL_NODE_LIMIT_EXCEEDED", `当前 Workflow 最多允许 ${maxModelNodes} 个 AI 模型节点。`, {
      fieldErrors: { graph: `当前 Workflow 最多允许 ${maxModelNodes} 个 AI 模型节点。` }
    });
  }
  const licenseMode = body.licenseMode;
  const pricePoints = licenseMode === "closed_paid" ? body.pricePoints : 0;
  if (licenseMode === "closed_paid" && (pricePoints < policy.priceMinPoints || pricePoints > policy.priceMaxPoints)) {
    throw new ApiError(
      422,
      "WORKFLOW_PRICE_OUT_OF_RANGE",
      `闭源付费 Workflow 售价需在 ${policy.priceMinPoints} - ${policy.priceMaxPoints} 点之间。`,
      {
        fieldErrors: {
          pricePoints: `售价需在 ${policy.priceMinPoints} - ${policy.priceMaxPoints} 点之间。`
        }
      }
    );
  }
  const trialLimitPerUser = licenseMode === "closed_paid" ? body.trialLimitPerUser : 0;
  if (trialLimitPerUser > policy.trialLimitMaxPerUser) {
    throw new ApiError(
      422,
      "WORKFLOW_TRIAL_LIMIT_TOO_HIGH",
      `购买前试运行次数不能超过 ${policy.trialLimitMaxPerUser} 次。`,
      {
        fieldErrors: {
          trialLimitPerUser: `试运行次数不能超过 ${policy.trialLimitMaxPerUser} 次。`
        }
      }
    );
  }
  const version = await WorkflowVersionModel.create({
    workflowId: workflow._id,
    userId: req.auth!.objectId,
    version: 1,
    title: body.title || workflow.title,
    summary: body.summary || workflow.description || "",
    coverUrl: body.coverUrl || workflow.coverUrl || "",
    tags: body.tags,
    category: body.category,
    graph,
    runForm: body.runForm,
    licenseMode,
    pricePoints,
    allowClone: licenseMode === "open_free",
    allowExport: licenseMode === "open_free",
    purchaseRequired: licenseMode === "closed_paid",
    commissionRate: policy.commissionRate,
    editorMode,
    lineageSourceWorkflowVersionId: workflow.lineageSourceWorkflowVersionId,
    isImportedFromSeeflow: Boolean(workflow.isImportedFromSeeflow),
    trialEnabled: licenseMode === "closed_paid" && body.trialEnabled,
    trialLimitPerUser,
    publishLimitPolicyRef: policy.publishLimitPolicyRef,
    priceLockedAt: new Date(),
    publishAgreementAcceptedAt: new Date()
  });
  const caseContent = await CaseContentModel.create({
    caseType: "workflow",
    title: version.title,
    coverUrl: version.coverUrl,
    summary: version.summary,
    tags: version.tags,
    category: version.category,
    sourceId: workflow._id,
    sourceVersionId: version._id,
    workflowVersionId: version._id,
    creatorUserId: req.auth!.objectId,
    licenseMode,
    pricePoints,
    purchaseRequired: licenseMode === "closed_paid",
    allowClone: licenseMode === "open_free",
    allowExport: licenseMode === "open_free",
    commissionRate: version.commissionRate,
    lineageSourceWorkflowVersionId: version.lineageSourceWorkflowVersionId,
    isImportedFromSeeflow: version.isImportedFromSeeflow,
    trialEnabled: version.trialEnabled,
    trialLimitPerUser: version.trialLimitPerUser,
    publishLimitPolicyRef: version.publishLimitPolicyRef,
    costPoints: estimateWorkflowPoints(graph),
    public: true
  });
  workflow.status = "published";
  workflow.latestVersionId = version._id;
  await workflow.save();
  created(res, {
    workflow: toWorkflowPayload(workflow),
    version: toWorkflowVersionPayload(version, { includeGraph: licenseMode === "open_free" }),
    case: toCaseContentPayload(caseContent, { includeGraph: licenseMode === "open_free", version })
  });
}));

userRouter.get("/workflows/:id/export", requireAuth, asyncHandler(async (req, res) => {
  const workflow = assertFound(
    await WorkflowModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }).lean(),
    "Workflow 不存在"
  ) as any;
  const manifest = buildSeeflowExportManifest({
    title: workflow.title,
    description: workflow.description,
    editorMode: workflow.editorMode,
    graph: workflow.graph
  });
  await WorkflowManifestModel.create({
    userId: req.auth!.objectId,
    workflowId: workflow._id,
    direction: "export",
    manifest
  });
  ok(res, manifest);
}));

userRouter.post("/workflows/import", requireAuth, asyncHandler(async (req, res) => {
  const body = workflowImportSchema.parse(req.body);
  const manifest = sanitizeSeeflowManifest(body.manifest);
  const graph = manifest.graph;
  const workflow = await WorkflowModel.create({
    userId: req.auth!.objectId,
    title: body.title || manifest.workflow?.title || "导入的 Workflow",
    description: manifest.workflow?.description || "",
    graph,
    editorMode: manifest.workflow?.editorMode === "linear" ? "linear" : "graph",
    isImportedFromSeeflow: true
  });
  await WorkflowManifestModel.create({
    userId: req.auth!.objectId,
    workflowId: workflow._id,
    direction: "import",
    manifest
  });
  created(res, toWorkflowPayload(workflow));
}));

userRouter.post("/workflow-cases/:id/clone", requireAuth, asyncHandler(async (req, res) => {
  const caseContent = assertFound(
    await CaseContentModel.findOne({ _id: req.params.id, caseType: "workflow", licenseMode: "open_free", deletedAt: null }).lean(),
    "仅开源免费 workflow 可克隆"
  ) as any;
  const version = assertFound(
    await WorkflowVersionModel.findById(caseContent.workflowVersionId).lean(),
    "Workflow 版本不存在"
  ) as any;
  const workflow = await WorkflowModel.create({
    userId: req.auth!.objectId,
    title: `${caseContent.title} 改造版`,
    description: caseContent.summary || "",
    coverUrl: caseContent.coverUrl || "",
    graph: normalizedWorkflowGraph(version.graph),
    editorMode: version.editorMode || "graph",
    lineageSourceWorkflowVersionId: version._id,
    isImportedFromSeeflow: false
  });
  await CaseContentModel.updateOne({ _id: caseContent._id }, { $inc: { cloneCount: 1 } });
  created(res, toWorkflowPayload(workflow));
}));

userRouter.get("/workflow-cases/:id/export", requireAuth, asyncHandler(async (req, res) => {
  const caseContent = assertFound(
    await CaseContentModel.findOne({ _id: req.params.id, caseType: "workflow", licenseMode: "open_free", deletedAt: null }).lean(),
    "仅开源免费 workflow 可导出"
  ) as any;
  const version = assertFound(
    await WorkflowVersionModel.findById(caseContent.workflowVersionId).lean(),
    "Workflow 版本不存在"
  ) as any;
  const manifest = buildSeeflowExportManifest({
    title: caseContent.title,
    description: caseContent.summary,
    editorMode: version.editorMode,
    graph: version.graph
  });
  await WorkflowManifestModel.create({
    userId: req.auth!.objectId,
    workflowVersionId: version._id,
    direction: "export",
    manifest
  });
  ok(res, manifest);
}));

userRouter.post("/workflow-cases/:id/delete", requireAuth, asyncHandler(async (req, res) => {
  const caseContent = assertFound(
    await CaseContentModel.findOne({ _id: req.params.id, caseType: "workflow", creatorUserId: req.auth!.objectId, deletedAt: null }),
    "Workflow 案例不存在"
  ) as any;
  caseContent.visibility = "hidden";
  caseContent.listingStatus = "hidden";
  caseContent.public = false;
  caseContent.deletedByAuthorAt = new Date();
  await caseContent.save();
  await WorkflowVersionModel.updateOne({ _id: caseContent.workflowVersionId }, { visibility: "hidden", deletedByAuthorAt: caseContent.deletedByAuthorAt });
  ok(res, toCaseContentPayload(caseContent));
}));

userRouter.post("/workflow-cases/:id/hide", requireAuth, asyncHandler(async (req, res) => {
  const caseContent = assertFound(
    await CaseContentModel.findOne({ _id: req.params.id, caseType: "workflow", creatorUserId: req.auth!.objectId, deletedAt: null }),
    "Workflow 案例不存在"
  ) as any;
  caseContent.visibility = "hidden";
  caseContent.listingStatus = "hidden";
  caseContent.public = false;
  await caseContent.save();
  await WorkflowVersionModel.updateOne({ _id: caseContent.workflowVersionId }, { visibility: "hidden" });
  ok(res, toCaseContentPayload(caseContent));
}));

userRouter.post("/workflow-cases/:id/purchase", requireAuth, asyncHandler(async (req, res) => {
  const caseContent = assertFound(
    await CaseContentModel.findOne({ _id: req.params.id, caseType: "workflow", licenseMode: "closed_paid", deletedAt: null }),
    "闭源付费 workflow 不存在"
  ) as any;
  if ((caseContent.visibility || caseContent.listingStatus) === "disabled") {
    throw new ApiError(409, "WORKFLOW_CASE_DISABLED", caseContent.disabledReason || "该 workflow 暂不可购买");
  }
  const purchaseVisibility = caseContent.visibility || caseContent.listingStatus || "listed";
  if (purchaseVisibility !== "listed" || caseContent.public === false || caseContent.deletedByAuthorAt) {
    throw new ApiError(403, "WORKFLOW_PURCHASE_UNAVAILABLE", "该 workflow 已停止公开购买");
  }
  const version = assertFound(
    await WorkflowVersionModel.findById(caseContent.workflowVersionId).lean(),
    "Workflow 版本不存在"
  ) as any;
  const purchaseAccess = workflowCaseAccessState(caseContent, null, version, { versionChecked: true });
  if (purchaseAccess.disabled) {
    throw new ApiError(409, "WORKFLOW_CASE_DISABLED", purchaseAccess.runBlockedReason || "该 workflow 暂不可购买");
  }
  if (!purchaseAccess.publiclyListed) {
    throw new ApiError(403, "WORKFLOW_PURCHASE_UNAVAILABLE", "该 workflow 已停止公开购买");
  }
  const existing = await WorkflowPurchaseModel.findOne({
    workflowVersionId: caseContent.workflowVersionId,
    buyerUserId: req.auth!.objectId,
    deletedAt: null
  });
  if (existing) {
    ok(res, toWorkflowPurchasePayload(existing, version, caseContent, { versionChecked: true }));
    return;
  }
  const pricePoints = Math.max(0, Number(caseContent.pricePoints || 0));
  if (pricePoints > 0) {
    await adjustCredits({
      userId: req.auth!.objectId,
      type: "consume",
      amount: -pricePoints,
      reason: "workflow_purchase",
      idempotencyKey: `workflow_purchase:${caseContent.workflowVersionId}:${req.auth!.userId}`
    });
  }
  const platformFeePoints = Math.floor(pricePoints * Number(caseContent.commissionRate ?? 0.15));
  const creatorIncomePoints = Math.max(0, pricePoints - platformFeePoints);
  const purchase = await WorkflowPurchaseModel.create({
    workflowVersionId: caseContent.workflowVersionId,
    caseContentId: caseContent._id,
    buyerUserId: req.auth!.objectId,
    creatorUserId: caseContent.creatorUserId,
    pricePoints,
    platformFeePoints,
    creatorIncomePoints,
    runnable: true,
    replacementAvailable: Boolean(caseContent.replacementAvailable || version.replacementAvailable)
  });
  const frozenUntil = new Date(Date.now() + 72 * 60 * 60 * 1000);
  await WorkflowCreatorIncomeModel.create({
    creatorUserId: caseContent.creatorUserId,
    sourceId: purchase._id,
    grossPoints: pricePoints,
    platformFeePoints,
    incomePoints: creatorIncomePoints,
    availablePoints: 0,
    status: "frozen",
    frozenUntil
  });
  await CaseContentModel.updateOne({ _id: caseContent._id }, { $inc: { purchaseCount: 1 } });
  await WorkModel.updateMany(
    {
      userId: req.auth!.objectId,
      sourceCaseContentId: caseContent._id,
      isTrialOutput: true,
      lockedUntilPurchase: true
    },
    { lockedUntilPurchase: false }
  );
  created(res, toWorkflowPurchasePayload(purchase, version, caseContent, { versionChecked: true }));
}));

userRouter.post("/workflow-cases/:id/trial-run", requireAuth, generationRateLimit, asyncHandler(async (req, res) => {
  const body = workflowRunSchema.parse(req.body || {});
  const caseContent = assertFound(
    await CaseContentModel.findOne({ _id: req.params.id, caseType: "workflow", licenseMode: "closed_paid", deletedAt: null }).lean(),
    "闭源付费 workflow 不存在"
  ) as any;
  const visibility = caseContent.visibility || caseContent.listingStatus || "listed";
  if (visibility !== "listed" || caseContent.public === false || caseContent.deletedByAuthorAt) {
    throw new ApiError(403, "WORKFLOW_TRIAL_UNAVAILABLE", "该 workflow 暂不开放购买前试运行。");
  }
  if (!caseContent.trialEnabled) {
    throw new ApiError(403, "WORKFLOW_TRIAL_DISABLED", "作者未开启购买前试运行。");
  }
  const purchased = await WorkflowPurchaseModel.exists({
    workflowVersionId: caseContent.workflowVersionId,
    buyerUserId: req.auth!.objectId,
    deletedAt: null
  });
  if (purchased) {
    throw new ApiError(409, "WORKFLOW_ALREADY_PURCHASED", "你已购买该 workflow，请直接运行正式任务。");
  }
  const trialUsed = await WorkflowRunModel.countDocuments({
    caseContentId: caseContent._id,
    userId: req.auth!.objectId,
    isTrial: true,
    deletedAt: null
  });
  if (trialUsed >= Number(caseContent.trialLimitPerUser || 0)) {
    throw new ApiError(403, "WORKFLOW_TRIAL_LIMIT_REACHED", "该 workflow 的试运行次数已用完。");
  }
  const version = assertFound(
    await WorkflowVersionModel.findById(caseContent.workflowVersionId).lean(),
    "Workflow 版本不存在"
  ) as any;
  const versionValidation = await workflowAvailabilityResult(version.graph, {
    editorMode: version.editorMode || "graph"
  });
  if (!versionValidation.valid) {
    throw new ApiError(422, "WORKFLOW_GRAPH_INVALID", versionValidation.errors[0] || "Workflow 校验未通过。", {
      fieldErrors: { graph: versionValidation.errors.join("；") || "Workflow 校验未通过。" },
      action: "fix_workflow"
    });
  }
  const trialAccess = workflowCaseAccessState(caseContent, null, version, { versionChecked: true });
  if (trialAccess.disabled || !trialAccess.publiclyListed) {
    throw new ApiError(403, "WORKFLOW_TRIAL_UNAVAILABLE", trialAccess.runBlockedReason || "该 workflow 暂不开放购买前试运行。");
  }
  const user = await requireUser(req.auth!.objectId);
  const runInput = sanitizeWorkflowRunInputByRunForm(body, version.runForm);
  const result = await startWorkflowCaseRun({
    user: user as any,
    caseContent,
    version,
    input: runInput,
    isTrial: true
  });
  await CaseContentModel.updateOne({ _id: caseContent._id }, { $inc: { trialRunCount: 1 } });
  created(res, {
    run: toWorkflowRunPayload(result.run),
    nodes: result.nodes.map(toWorkflowRunNodePayload)
  });
}));

userRouter.post("/workflow-cases/:id/run", requireAuth, generationRateLimit, asyncHandler(async (req, res) => {
  const body = workflowRunSchema.parse(req.body || {});
  const caseContent = assertFound(
    await CaseContentModel.findOne({ _id: req.params.id, caseType: "workflow", deletedAt: null }).lean(),
    "Workflow 案例不存在"
  ) as any;
  const purchaseRecord = caseContent.workflowVersionId
    ? await WorkflowPurchaseModel.findOne({
        workflowVersionId: caseContent.workflowVersionId,
        buyerUserId: req.auth!.objectId,
        deletedAt: null
      }).lean()
    : null;
  const access = workflowCaseAccessState(caseContent, purchaseRecord);
  if (!access.canRun) {
    const purchaseRequired = caseContent.licenseMode === "closed_paid" && !access.purchased;
    throw new ApiError(
      access.disabled ? 409 : purchaseRequired ? 402 : 403,
      access.disabled ? "WORKFLOW_CASE_DISABLED" : purchaseRequired ? "WORKFLOW_PURCHASE_REQUIRED" : "WORKFLOW_CASE_UNAVAILABLE",
      access.runBlockedReason || "\u8be5 workflow \u6682\u4e0d\u53ef\u8fd0\u884c\u3002",
      purchaseRequired ? { action: "purchase_workflow" } : undefined
    );
  }
  const visibility = caseContent.visibility || caseContent.listingStatus || "listed";
  if (visibility === "disabled") {
    throw new ApiError(409, "WORKFLOW_CASE_DISABLED", caseContent.disabledReason || "该 workflow 暂不可运行");
  }
  if (caseContent.licenseMode === "closed_paid") {
    const purchase = await WorkflowPurchaseModel.exists({
      workflowVersionId: caseContent.workflowVersionId,
      buyerUserId: req.auth!.objectId,
      deletedAt: null
    });
    if (!purchase) {
      throw new ApiError(402, "WORKFLOW_PURCHASE_REQUIRED", "请先购买该 workflow 模板后再运行。", {
        action: "purchase_workflow"
      });
    }
  } else if (visibility !== "listed" || caseContent.public === false || caseContent.deletedByAuthorAt) {
    throw new ApiError(403, "WORKFLOW_CASE_UNAVAILABLE", "该 workflow 暂不可运行");
  }
  const version = assertFound(
    await WorkflowVersionModel.findById(caseContent.workflowVersionId).lean(),
    "Workflow 版本不存在"
  ) as any;
  const versionValidation = await workflowAvailabilityResult(version.graph, {
    editorMode: version.editorMode || "graph"
  });
  if (!versionValidation.valid) {
    throw new ApiError(422, "WORKFLOW_GRAPH_INVALID", versionValidation.errors[0] || "Workflow 校验未通过。", {
      fieldErrors: { graph: versionValidation.errors.join("；") || "Workflow 校验未通过。" },
      action: "fix_workflow"
    });
  }
  const versionAccess = workflowCaseAccessState(caseContent, purchaseRecord, version, { versionChecked: true });
  if (!versionAccess.canRun) {
    const purchaseRequired = caseContent.licenseMode === "closed_paid" && !versionAccess.purchased;
    throw new ApiError(
      versionAccess.disabled ? 409 : purchaseRequired ? 402 : 403,
      versionAccess.disabled ? "WORKFLOW_CASE_DISABLED" : purchaseRequired ? "WORKFLOW_PURCHASE_REQUIRED" : "WORKFLOW_CASE_UNAVAILABLE",
      versionAccess.runBlockedReason || "\u8be5 workflow \u6682\u4e0d\u53ef\u8fd0\u884c\u3002",
      purchaseRequired ? { action: "purchase_workflow" } : undefined
    );
  }
  const user = await requireUser(req.auth!.objectId);
  const runInput = sanitizeWorkflowRunInputByRunForm(body, version.runForm);
  const result = await startWorkflowCaseRun({
    user: user as any,
    caseContent,
    version,
    input: runInput,
    isTrial: false
  });
  await CaseContentModel.updateOne({ _id: caseContent._id }, { $inc: { runCount: 1 } });
  created(res, {
    run: toWorkflowRunPayload(result.run),
    nodes: result.nodes.map(toWorkflowRunNodePayload)
  });
}));

userRouter.get("/workflow-purchases", requireAuth, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const [purchases, total] = await Promise.all([
    WorkflowPurchaseModel.find({ buyerUserId: req.auth!.objectId, deletedAt: null }).sort({ purchasedAt: -1 }).skip(skip).limit(pageSize).lean(),
    WorkflowPurchaseModel.countDocuments({ buyerUserId: req.auth!.objectId, deletedAt: null })
  ]);
  const versionIds = purchases.map((purchase: any) => purchase.workflowVersionId).filter(Boolean);
  const caseIds = purchases.map((purchase: any) => purchase.caseContentId).filter(Boolean);
  const creatorIds = purchases.map((purchase: any) => purchase.creatorUserId).filter(Boolean);
  const [versions, cases, creators, lastRuns] = await Promise.all([
    WorkflowVersionModel.find({ _id: { $in: versionIds } }).lean(),
    CaseContentModel.find({ _id: { $in: caseIds } }).lean(),
    UserModel.find({ _id: { $in: creatorIds }, deletedAt: null }).select("nickname avatarUrl").lean(),
    versionIds.length
      ? WorkflowRunModel.aggregate([
        { $match: { userId: req.auth!.objectId, workflowVersionId: { $in: versionIds }, deletedAt: null } },
        { $sort: { createdAt: -1 } },
        { $group: { _id: "$workflowVersionId", doc: { $first: "$$ROOT" } } }
      ])
      : []
  ]);
  const versionMap = new Map(versions.map((version: any) => [String(version._id), version]));
  const caseMap = new Map(cases.map((caseContent: any) => [String(caseContent._id), caseContent]));
  const creatorMap = new Map(creators.map((creator: any) => [String(creator._id), creator]));
  const lastRunMap = new Map(lastRuns.map((row: any) => [String(row._id), row.doc]));
  paged(res, purchases.map((purchase: any) => toWorkflowPurchasePayload(
    purchase,
    versionMap.get(String(purchase.workflowVersionId)),
    caseMap.get(String(purchase.caseContentId)),
    {
      versionChecked: true,
      creator: creatorMap.get(String(purchase.creatorUserId)),
      lastRun: lastRunMap.get(String(purchase.workflowVersionId))
    }
  )), page, pageSize, total);
}));

userRouter.get("/workflow-creator-income/summary", requireAuth, asyncHandler(async (req, res) => {
  await settleExpiredWorkflowCreatorIncomes({ creatorUserId: req.auth!.objectId, limit: 100 });
  ok(res, await getWorkflowCreatorIncomeSummary(req.auth!.objectId));
}));

userRouter.get("/workflow-creator-income", requireAuth, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  await settleExpiredWorkflowCreatorIncomes({ creatorUserId: req.auth!.objectId, limit: 100 });
  const query = { creatorUserId: req.auth!.objectId, deletedAt: null };
  const [rows, total] = await Promise.all([
    WorkflowCreatorIncomeModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    WorkflowCreatorIncomeModel.countDocuments(query)
  ]);
  paged(res, rows.map((row: any) => ({
    id: String(row._id),
    sourceType: row.sourceType,
    sourceId: String(row.sourceId),
    grossPoints: row.grossPoints ?? 0,
    platformFeePoints: row.platformFeePoints ?? 0,
    incomePoints: row.incomePoints ?? 0,
    availablePoints: row.availablePoints ?? 0,
    usedPoints: row.usedPoints ?? 0,
    status: row.status,
    frozenUntil: row.frozenUntil,
    settledAt: row.settledAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  })), page, pageSize, total);
}));

userRouter.get("/workflow-runs", requireAuth, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  await syncActiveWorkflowRuns({ userId: req.auth!.objectId, limit: 30 });
  const query: Record<string, unknown> = { userId: req.auth!.objectId, deletedAt: null };
  if (req.query.status) query.status = req.query.status;
  if (req.query.caseContentId && Types.ObjectId.isValid(String(req.query.caseContentId))) {
    query.caseContentId = new Types.ObjectId(String(req.query.caseContentId));
  }
  if (req.query.workflowVersionId && Types.ObjectId.isValid(String(req.query.workflowVersionId))) {
    query.workflowVersionId = new Types.ObjectId(String(req.query.workflowVersionId));
  }
  if (req.query.isTrial !== undefined) {
    query.isTrial = req.query.isTrial === "true";
  }
  const [rows, total] = await Promise.all([
    WorkflowRunModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    WorkflowRunModel.countDocuments(query)
  ]);
  paged(res, rows.map(toWorkflowRunPayload), page, pageSize, total);
}));

userRouter.get("/workflow-runs/:id", requireAuth, asyncHandler(async (req, res) => {
  if (!Types.ObjectId.isValid(req.params.id)) {
    throw new ApiError(400, "WORKFLOW_RUN_ID_INVALID", "Workflow 运行记录 ID 不合法");
  }
  const result = await syncWorkflowRunStatus(new Types.ObjectId(req.params.id), req.auth!.objectId);
  ok(res, {
    run: toWorkflowRunPayload(result.run),
    nodes: result.nodes.map(toWorkflowRunNodePayload)
  });
}));

userRouter.post("/workflow-runs/:id/cancel", requireAuth, asyncHandler(async (req, res) => {
  if (!Types.ObjectId.isValid(req.params.id)) {
    throw new ApiError(400, "WORKFLOW_RUN_ID_INVALID", "Workflow 运行记录 ID 不合法");
  }
  const result = await cancelWorkflowRun(new Types.ObjectId(req.params.id), req.auth!.objectId);
  ok(res, {
    run: toWorkflowRunPayload(result.run),
    nodes: result.nodes.map(toWorkflowRunNodePayload)
  });
}));

userRouter.get("/workflow-runs/:id/nodes", requireAuth, asyncHandler(async (req, res) => {
  if (!Types.ObjectId.isValid(req.params.id)) {
    throw new ApiError(400, "WORKFLOW_RUN_ID_INVALID", "Workflow 运行记录 ID 不合法");
  }
  const result = await syncWorkflowRunStatus(new Types.ObjectId(req.params.id), req.auth!.objectId);
  ok(res, result.nodes.map(toWorkflowRunNodePayload));
}));

userRouter.post(
  "/assets/local-upload",
  uploadRateLimit,
  parseLocalUploadMultipart,
  asyncHandler(async (req, res) => {
    const tempFilePath = req.file?.path;
    if (!req.file || !tempFilePath) {
      throw new ApiError(422, "UPLOAD_FILE_REQUIRED", "请选择需要上传的文件");
    }
    try {
      const grant = localUploadToken(req);
      const stored = await storeLocalUploadedFile({
        ossKey: grant.ossKey,
        tempFilePath,
        contentType: grant.contentType,
        mimeType: grant.mimeType,
        size: req.file.size,
        declaredSize: grant.declaredSize,
        maxSize: grant.maxSize
      });
      ok(res, stored);
    } finally {
      await rm(tempFilePath, { force: true });
    }
  })
);

userRouter.post("/assets/upload-token", requireAuth, uploadRateLimit, (req, res) => {
  const body = z.object({
    type: z.enum(["image", "video", "audio", "file"]).default("image"),
    filename: z.string().optional(),
    mimeType: z.string().optional(),
    size: z.number().optional()
  }).parse(req.body || {});
  ok(res, createUploadPolicy({
    userId: req.auth!.userId,
    clientRuntime: String(req.header("x-client-runtime") || ""),
    contentType: body.type,
    filename: body.filename,
    mimeType: body.mimeType,
    size: body.size
  }));
});

userRouter.post("/assets", requireAuth, uploadRateLimit, asyncHandler(async (req, res) => {
  const body = z.object({
    type: z.enum(["image", "video", "audio", "file"]).default("image"),
    url: z.string().url(),
    ossKey: z.string(),
    mimeType: z.string().optional(),
    size: z.number().optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    duration: z.number().nonnegative().optional()
  }).parse(req.body);
  const assetInput = validateUploadedAssetRecord({
    userId: req.auth!.userId,
    contentType: body.type,
    filename: body.ossKey,
    mimeType: body.mimeType,
    size: body.size,
    url: body.url,
    ossKey: body.ossKey
  });
  const asset = await AssetModel.create({
    type: body.type,
    url: assetInput.url,
    ossKey: assetInput.ossKey,
    mimeType: body.mimeType,
    size: body.size,
    width: body.width,
    height: body.height,
    duration: body.duration,
    userId: req.auth!.objectId
  });
  created(res, toPublicAssetPayload(asset));
}));

userRouter.get("/assets/:id", requireAuth, asyncHandler(async (req, res) => {
  const asset = assertFound(
    await AssetModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }).lean(),
    "素材不存在"
  );
  ok(res, toPublicAssetPayload(asset));
}));

userRouter.post("/generation-quotes", requireAuth, asyncHandler(async (req, res) => {
  const body = z.object({
    toolKey: z.string().trim().min(1),
    prompt: z.string(),
    modeKey: z.string().optional(),
    channelOfferId: generationAssetIdSchema,
    params: z.record(z.unknown()).optional(),
    inputAssetIds: z.array(generationAssetIdSchema).optional(),
    inputAssets: generationInputAssetsSchema.optional()
  }).parse(req.body);
  const quote = await createGenerationQuote({
    userId: req.auth!.objectId,
    toolKey: body.toolKey,
    prompt: body.prompt,
    modeKey: body.modeKey,
    channelOfferId: body.channelOfferId,
    params: body.params,
    inputAssetIds: body.inputAssetIds?.map((id) => new Types.ObjectId(id)),
    inputAssets: normalizeGenerationInputAssetsPayload(body.inputAssets)
  });
  created(res, quote);
}));

userRouter.post("/generation-tasks", requireAuth, generationRateLimit, asyncHandler(async (req, res) => {
  const body = z.object({
    toolKey: z.string(),
    prompt: z.string(),
    modeKey: z.string().optional(),
    modelKey: z.string().optional(),
    channelOfferId: generationAssetIdSchema.optional(),
    quoteId: generationAssetIdSchema.optional(),
    params: z.record(z.unknown()).optional(),
    inputAssetIds: z.array(generationAssetIdSchema).optional(),
    inputAssets: generationInputAssetsSchema.optional()
  }).parse(req.body);
  const inputAssets = normalizeGenerationInputAssetsPayload(body.inputAssets);
  const user = await requireUser(req.auth!.objectId);
  const result = await createGenerationTask({
    user: user as any,
    toolKey: body.toolKey,
    prompt: body.prompt,
    modeKey: body.modeKey,
    modelKey: body.modelKey,
    channelOfferId: body.channelOfferId,
    quoteId: body.quoteId,
    params: body.params,
    inputAssetIds: body.inputAssetIds?.map((id) => new Types.ObjectId(id)),
    inputAssets
  });
  created(res, toPublicGenerationTaskSubmitPayload(result));
}));

userRouter.get("/generation-tasks/:id", requireAuth, asyncHandler(async (req, res) => {
  const task = assertFound(
    await GenerationTaskModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }).lean(),
    "生成任务不存在"
  );
  ok(res, toPublicGenerationTaskPayload(task));
}));

userRouter.post("/generation-tasks/:id/cancel", requireAuth, asyncHandler(async (req, res) => {
  const task = assertFound(
    await GenerationTaskModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, status: { $in: ["queued", "processing"] } }),
    "任务不可取消"
  );
  task.status = "canceled";
  task.finishedAt = new Date();
  await task.save();
  await WorkModel.updateOne({ generationTaskId: task._id }, { status: "canceled" });
  await rollbackTask(task._id, "generation_canceled");
  ok(res, toPublicGenerationTaskPayload(task));
}));

userRouter.post("/generation-tasks/:id/retry", requireAuth, asyncHandler(async (req, res) => {
  const task = assertFound(
    await GenerationTaskModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, status: "failed" }),
    "任务不可重试"
  );
  const result = await retryGenerationTask(new Types.ObjectId(req.params.id), { userId: req.auth!.objectId });
  created(res, toPublicGenerationTaskSubmitPayload(result));
}));

userRouter.get("/works", requireAuth, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const query: Record<string, unknown> = { userId: req.auth!.objectId, deletedAt: null };
  if (req.query.status) query.status = req.query.status;
  if (req.query.toolKey) query.toolKey = req.query.toolKey;
  if (req.query.favorited === "true") {
    const favorites = await WorkFavoriteModel.find({ userId: req.auth!.objectId, deletedAt: null }).select("workId").lean();
    query._id = { $in: favorites.map((favorite: any) => favorite.workId) };
  }
  const [list, total] = await Promise.all([
    WorkModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    WorkModel.countDocuments(query)
  ]);
  const favoriteSet = await favoriteWorkIdSet(req.auth!.objectId, list.map((work: any) => work._id));
  paged(res, list.map((work: any) => toPublicWorkPayload(work, { favorited: favoriteSet.has(String(work._id)) })), page, pageSize, total);
}));

userRouter.get("/works/:id", requireAuth, asyncHandler(async (req, res) => {
  const work = assertFound(
    await WorkModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }).lean(),
    "作品不存在"
  );
  const favorite = await WorkFavoriteModel.findOne({ userId: req.auth!.objectId, workId: (work as any)._id, deletedAt: null }).select("_id").lean();
  ok(res, toPublicWorkPayload(work, { favorited: Boolean(favorite) }));
}));

userRouter.post("/works/:id/reuse-context", requireAuth, asyncHandler(async (req, res) => {
  const body = z.object({
    shareTicket: z.string().trim().max(128).optional()
  }).parse(req.body || {});
  let work: any = Types.ObjectId.isValid(req.params.id)
    ? await WorkModel.findOne({ _id: req.params.id, deletedAt: null }).lean()
    : null;
  if (!work && body.shareTicket) {
    const snapshot: any = await findWorkShareSnapshot(body.shareTicket);
    if (snapshot && snapshot.workId === req.params.id) {
      work = { ...(snapshot.payload || {}), _id: snapshot.workId, userId: null };
    }
  }
  work = assertFound(work, "作品不存在");
  const isOwner = String(work.userId) === req.auth!.userId;
  const isShared = Boolean(body.shareTicket && work.shareTicket && body.shareTicket === work.shareTicket);
  const isPublic = await isAppFeatureEnabled("gallery") && workIsPubliclyCollectable(work);
  if (!isOwner && !isShared && !isPublic) {
    throw new ApiError(403, "WORK_REUSE_FORBIDDEN", "当前作品不可用于同款创作");
  }
  if (work.lockedUntilPurchase) {
    throw new ApiError(403, "WORK_LOCKED_UNTIL_WORKFLOW_PURCHASE", "试运行作品购买模板后才可再次创作");
  }
  ok(res, await prepareWorkReuseContext({ work, userId: req.auth!.objectId }));
}));

userRouter.delete("/works/:id", requireAuth, asyncHandler(async (req, res) => {
  const work: any = await WorkModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null })
    .populate("userId", "nickname avatarUrl");
  if (work) await persistCurrentWorkShareSnapshot(work);
  await WorkModel.updateOne({ _id: req.params.id, userId: req.auth!.objectId }, { deletedAt: new Date(), deletedBy: req.auth!.objectId });
  ok(res, true);
}));

userRouter.post("/works/clear-failed", requireAuth, asyncHandler(async (req, res) => {
  const result = await WorkModel.updateMany({ userId: req.auth!.objectId, status: "failed" }, { deletedAt: new Date(), deletedBy: req.auth!.objectId });
  ok(res, { deleted: result.modifiedCount });
}));

userRouter.post("/works/:id/share-ticket", requireAuth, asyncHandler(async (req, res) => {
  const work = assertFound(
    await WorkModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, status: "success", deletedAt: null })
      .populate("userId", "nickname avatarUrl"),
    "仅成功作品可分享"
  );
  if (work.lockedUntilPurchase) {
    throw new ApiError(403, "WORK_LOCKED_UNTIL_WORKFLOW_PURCHASE", "试运行作品购买模板后才可分享");
  }
  work.shareTicket ||= nanoid(24);
  await work.save();
  await persistCurrentWorkShareSnapshot(work);
  ok(res, { shareTicket: work.shareTicket, shareUrl: `/share/${work.shareTicket}` });
}));

userRouter.get("/works/share/:ticket", optionalAuth, asyncHandler(async (req, res) => {
  const ticket = z.string().trim().min(8).parse(req.params.ticket);
  const work: any = await WorkModel.findOne({ shareTicket: ticket, status: "success", deletedAt: null })
    .populate("userId", "nickname avatarUrl");
  if (!work) {
    const snapshot: any = assertFound(
      await findWorkShareSnapshot(ticket),
      "分享作品不存在或已失效"
    );
    const payload: any = toStoredSharePayload(snapshot);
    if (payload.lockedUntilPurchase) {
      throw new ApiError(403, "WORK_LOCKED_UNTIL_WORKFLOW_PURCHASE", "试运行作品购买模板后才可分享");
    }
    if (shouldIncrementPublicWorkView(req, snapshot.workId, "share")) {
      await WorkShareSnapshotModel.updateOne(
        { _id: snapshot._id },
        { $inc: { "payload.viewCount": 1 }, $set: { lastResolvedAt: new Date() } }
      );
      payload.viewCount = Number(payload.viewCount || 0) + 1;
    }
    ok(res, payload);
    return;
  }
  if (work.lockedUntilPurchase) {
    throw new ApiError(403, "WORK_LOCKED_UNTIL_WORKFLOW_PURCHASE", "试运行作品购买模板后才可分享");
  }
  if (shouldIncrementPublicWorkView(req, work._id.toString(), "share")) {
    await WorkModel.updateOne({ _id: work._id }, { $inc: { viewCount: 1 } });
    work.viewCount = Number(work.viewCount || 0) + 1;
  }
  const favorite = req.auth
    ? await WorkFavoriteModel.findOne({ userId: req.auth.objectId, workId: work._id, deletedAt: null }).select("_id").lean()
    : null;
  const payload = toPublicGalleryWorkPayload(work, { favorited: Boolean(favorite) });
  await persistCurrentWorkShareSnapshot(work, payload);
  ok(res, payload);
}));

userRouter.post("/works/:id/favorite", requireAuth, asyncHandler(async (req, res) => {
  const work = assertFound(
    await WorkModel.findOne({ _id: req.params.id, deletedAt: null }),
    "Work is not available."
  ) as any;
  const isOwner = String(work.userId) === req.auth!.userId;
  if (!isOwner && !workIsPubliclyCollectable(work)) {
    throw new ApiError(403, "WORK_FAVORITE_FORBIDDEN", "该作品暂不支持收藏");
  }
  const existing = await WorkFavoriteModel.findOne({
    userId: req.auth!.objectId,
    workId: work._id
  });
  let changed = false;
  if (existing) {
    if (existing.deletedAt) {
      existing.deletedAt = null;
      existing.deletedBy = null;
      existing.workOwnerUserId = work.userId;
      existing.source = publicWorkFavoriteSource(req);
      await existing.save();
      changed = true;
    }
  } else {
    await WorkFavoriteModel.create({
      userId: req.auth!.objectId,
      workId: work._id,
      workOwnerUserId: work.userId,
      source: publicWorkFavoriteSource(req)
    });
    changed = true;
  }
  const previousLikeCount = Number(work.likeCount || 0);
  const likeCount = await WorkFavoriteModel.countDocuments({ workId: work._id, deletedAt: null });
  work.likeCount = likeCount;
  if (changed || previousLikeCount !== likeCount) await work.save();
  await syncWorkCaseContent(work);
  ok(res, toPublicWorkPayload(work, { favorited: true }));
}));

userRouter.delete("/works/:id/favorite", requireAuth, asyncHandler(async (req, res) => {
  const work = assertFound(
    await WorkModel.findOne({ _id: req.params.id, deletedAt: null }),
    "Work is not available."
  ) as any;
  const favorite = await WorkFavoriteModel.findOne({
    userId: req.auth!.objectId,
    workId: work._id,
    deletedAt: null
  });
  if (favorite) {
    favorite.deletedAt = new Date();
    favorite.deletedBy = req.auth!.objectId;
    await favorite.save();
  }
  const likeCount = await WorkFavoriteModel.countDocuments({ workId: work._id, deletedAt: null });
  work.likeCount = likeCount;
  await work.save();
  await syncWorkCaseContent(work);
  ok(res, toPublicWorkPayload(work, { favorited: false }));
}));

userRouter.get("/works/:id/download-url", requireAuth, asyncHandler(async (req, res) => {
  const query: Record<string, unknown> = { _id: req.params.id, deletedAt: null };
  const shareTicket = typeof req.query.shareTicket === "string" ? req.query.shareTicket : "";
  const work = Types.ObjectId.isValid(req.params.id) ? await WorkModel.findOne(query) : null;
  if (!work) {
    const snapshot: any = shareTicket ? await findWorkShareSnapshot(shareTicket) : null;
    const payload: any = snapshot && snapshot.workId === req.params.id ? toStoredSharePayload(snapshot) : null;
    if (!payload) throw new ApiError(404, "NOT_FOUND", "作品不存在");
    if (payload.lockedUntilPurchase || payload.downloadEnabled === false) {
      throw new ApiError(403, "DOWNLOAD_FORBIDDEN", "该作品暂不支持下载");
    }
    ok(res, resolveDownloadUrl({ url: payload.resultUrls?.[0] || payload.coverUrl }));
    return;
  }
  const isOwner = req.auth?.userId === work.userId.toString();
  const galleryEnabled = await isAppFeatureEnabled("gallery");
  const isPublic = galleryEnabled && work.galleryVisible && work.galleryStatus === "published" && work.downloadEnabled;
  const isShared = Boolean(shareTicket && work.shareTicket && shareTicket === work.shareTicket && work.downloadEnabled !== false);
  if (work.lockedUntilPurchase) {
    throw new ApiError(403, "WORK_LOCKED_UNTIL_WORKFLOW_PURCHASE", "试运行作品购买模板后才可下载");
  }
  if (!isOwner && !isPublic && !isShared) {
    throw new ApiError(403, "DOWNLOAD_FORBIDDEN", "该作品暂不支持下载");
  }
  const resultAssetIds = Array.isArray(work.resultAssetIds) ? work.resultAssetIds : [];
  const resultAsset = resultAssetIds.length
    ? await AssetModel.findOne({
      _id: { $in: resultAssetIds },
      userId: work.userId,
      deletedAt: null
    }).select("url ossKey").lean<{ url?: string; ossKey?: string }>()
    : null;
  ok(res, resolveDownloadUrl({
    url: resultAsset?.url || work.resultUrls?.[0] || work.coverUrl,
    ossKey: resultAsset?.ossKey
  }));
}));

userRouter.post("/works/:id/publish-gallery", requireAuth, asyncHandler(async (req, res) => {
  await assertAppFeatureEnabled("gallery");
  const work = assertFound(await WorkModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, status: "success" }), "仅成功作品可发布到广场");
  if (work.lockedUntilPurchase) {
    throw new ApiError(403, "WORK_LOCKED_UNTIL_WORKFLOW_PURCHASE", "试运行作品购买模板后才可发布");
  }
  work.galleryVisible = true;
  work.galleryStatus = "published";
  work.galleryPublishedAt = new Date();
  work.galleryTitle = work.galleryTitle || work.title;
  work.gallerySummary = work.gallerySummary || work.prompt.slice(0, 120);
  await work.save();
  await syncWorkCaseContent(work);
  const favorite = await WorkFavoriteModel.findOne({ userId: req.auth!.objectId, workId: work._id, deletedAt: null }).select("_id").lean();
  ok(res, toPublicWorkPayload(work, { favorited: Boolean(favorite) }));
}));

userRouter.post("/works/:id/unpublish-gallery", requireAuth, asyncHandler(async (req, res) => {
  const work = assertFound(await WorkModel.findOne({ _id: req.params.id, userId: req.auth!.objectId }), "作品不存在");
  work.galleryVisible = false;
  work.galleryStatus = "private";
  await work.save();
  await syncWorkCaseContent(work);
  const favorite = await WorkFavoriteModel.findOne({ userId: req.auth!.objectId, workId: work._id, deletedAt: null }).select("_id").lean();
  ok(res, toPublicWorkPayload(work, { favorited: Boolean(favorite) }));
}));

userRouter.get("/gallery/works", optionalAuth, asyncHandler(async (req, res) => {
  await assertAppFeatureEnabled("gallery");
  const { page, pageSize, skip } = getPagination(req);
  const query: Record<string, unknown> = { galleryVisible: true, galleryStatus: "published", status: "success", lockedUntilPurchase: { $ne: true }, deletedAt: null };
  if (req.query.toolKey) query.toolKey = req.query.toolKey;
  if (req.query.featured) query.galleryFeatured = req.query.featured === "true";
  const recoveredQuery: Record<string, unknown> = {
    source: "recovered_history",
    deletedAt: null,
    "payload.galleryVisible": true,
    "payload.galleryStatus": "published",
    "payload.status": "success",
    "payload.lockedUntilPurchase": { $ne: true }
  };
  if (req.query.toolKey) recoveredQuery["payload.toolKey"] = req.query.toolKey;
  if (req.query.featured) recoveredQuery["payload.galleryFeatured"] = req.query.featured === "true";
  const [works, liveTotal, recoveredRows] = await Promise.all([
    WorkModel.find(query).sort({ galleryFeatured: -1, gallerySort: -1, galleryPublishedAt: -1 }).limit(skip + pageSize).populate("userId", "nickname avatarUrl").lean(),
    WorkModel.countDocuments(query),
    WorkShareSnapshotModel.find(recoveredQuery).lean()
  ]);
  const recoveredIds = recoveredRows.map((row: any) => row.workId).filter((id: string) => Types.ObjectId.isValid(id));
  const existingRecoveredIds = recoveredIds.length
    ? await WorkModel.find({ _id: { $in: recoveredIds } }).select("_id").lean()
    : [];
  const existingSet = new Set(existingRecoveredIds.map((row: any) => String(row._id)));
  const recoveredPayloads = recoveredRows
    .filter((row: any) => !existingSet.has(row.workId))
    .map(toStoredSharePayload);
  const favoriteSet = await favoriteWorkIdSet(req.auth?.objectId, works.map((work: any) => work._id));
  const list = [
    ...works.map((work: any) => toPublicGalleryWorkPayload(work, { favorited: favoriteSet.has(String(work._id)) })),
    ...recoveredPayloads
  ].sort((left: any, right: any) => {
    const featured = Number(Boolean(right.galleryFeatured)) - Number(Boolean(left.galleryFeatured));
    if (featured) return featured;
    const sort = Number(right.gallerySort || 0) - Number(left.gallerySort || 0);
    if (sort) return sort;
    return new Date(right.galleryPublishedAt || right.createdAt || 0).getTime()
      - new Date(left.galleryPublishedAt || left.createdAt || 0).getTime();
  }).slice(skip, skip + pageSize);
  paged(res, list, page, pageSize, liveTotal + recoveredPayloads.length);
}));

userRouter.get("/gallery/works/:id", optionalAuth, asyncHandler(async (req, res) => {
  await assertAppFeatureEnabled("gallery");
  const work: any = Types.ObjectId.isValid(req.params.id)
    ? await WorkModel.findOne({ _id: req.params.id, galleryVisible: true, galleryStatus: "published", lockedUntilPurchase: { $ne: true }, deletedAt: null })
      .populate("userId", "nickname avatarUrl")
    : null;
  if (!work) {
    const snapshot: any = await findRecoveredWorkSnapshotById(req.params.id);
    const payload: any = snapshot ? toStoredSharePayload(snapshot) : null;
    if (!payload || !payload.galleryVisible || payload.galleryStatus !== "published" || payload.lockedUntilPurchase) {
      throw new ApiError(404, "NOT_FOUND", "公开作品不存在");
    }
    if (shouldIncrementPublicWorkView(req, snapshot.workId, "gallery")) {
      await WorkShareSnapshotModel.updateOne(
        { _id: snapshot._id },
        { $inc: { "payload.viewCount": 1 }, $set: { lastResolvedAt: new Date() } }
      );
      payload.viewCount = Number(payload.viewCount || 0) + 1;
    }
    ok(res, payload);
    return;
  }
  if (shouldIncrementPublicWorkView(req, work._id.toString(), "gallery")) {
    await WorkModel.updateOne({ _id: work._id }, { $inc: { viewCount: 1 } });
    work.viewCount = Number(work.viewCount || 0) + 1;
  }
  const favorite = req.auth
    ? await WorkFavoriteModel.findOne({ userId: req.auth.objectId, workId: work._id, deletedAt: null }).select("_id").lean()
    : null;
  ok(res, toPublicGalleryWorkPayload(work, { favorited: Boolean(favorite) }));
}));

userRouter.get("/credits/balance", requireAuth, asyncHandler(async (req, res) => {
  const [user, creditPolicy] = await Promise.all([
    requireUser(req.auth!.objectId),
    getCreditPolicy()
  ]);
  const balance = Number(user.creditBalance || 0);
  const frozen = Math.max(0, Number((user as any).creditFrozenBalance || 0));
  ok(res, {
    balance,
    frozenBalance: frozen,
    availableBalance: Math.max(0, balance - frozen),
    pointRate: creditPolicy.pointRate
  });
}));

userRouter.get("/credits/transactions", requireAuth, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const [list, total] = await Promise.all([
    CreditTransactionModel.find({ userId: req.auth!.objectId }).sort({ createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    CreditTransactionModel.countDocuments({ userId: req.auth!.objectId })
  ]);
  paged(res, list, page, pageSize, total);
}));

userRouter.get("/credits/recharge-settings", asyncHandler(async (_req, res) => {
  ok(res, await getRechargePolicy());
}));

userRouter.get("/wallet/account", requireAuth, asyncHandler(async (req, res) => {
  const overview = await getWalletOverview(req.auth!.objectId);
  const [recentTransactions, pendingWithdrawals] = await Promise.all([
    WalletTransactionModel.find({ userId: req.auth!.objectId, deletedAt: null }).sort({ createdAt: -1 }).limit(10).lean(),
    WalletWithdrawalModel.find({ userId: req.auth!.objectId, status: { $in: ["pending", "approved"] }, deletedAt: null }).sort({ createdAt: -1 }).lean()
  ]);
  ok(res, {
    ...overview,
    recentTransactions,
    pendingWithdrawals,
    messages: walletPaymentMessages()
  });
}));

userRouter.get("/wallet/recharge-options", asyncHandler(async (_req, res) => {
  ok(res, {
    ...await getRechargeOptions(),
    messages: walletPaymentMessages()
  });
}));

userRouter.post("/wallet/recharge/crypto/order", requireAuth, asyncHandler(async (req, res) => {
  const body = z.object({
    amount: z.union([z.number(), z.string()]),
    payChain: z.string().optional(),
    chain: z.string().optional(),
    payToken: z.string().optional(),
    token: z.string().optional()
  })
    .refine((value) => Boolean(value.payChain || value.chain), {
      path: ["payChain"],
      message: "请选择支付链"
    })
    .refine((value) => Boolean(value.payToken || value.token), {
      path: ["payToken"],
      message: "请选择支付代币"
    })
    .parse(req.body);
  const payment = await createCryptoWalletOrder({
    userId: req.auth!.objectId,
    amount: body.amount,
    payChain: body.payChain || body.chain!,
    payToken: body.payToken || body.token!
  });
  created(res, toPublicCryptoPaymentPayload(payment));
}));

userRouter.get("/wallet/recharge/crypto/orders/:id", requireAuth, asyncHandler(async (req, res) => {
  const payment = assertFound(
    await CryptoPaymentModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }),
    "Crypto 订单不存在"
  );
  if (["pending", "processing"].includes(String(payment.status))) {
    await pollCryptoPaymentOnce(payment._id.toString()).catch(() => undefined);
  }
  const latestPayment = assertFound(
    await CryptoPaymentModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }),
    "Crypto 订单不存在"
  );
  ok(res, toPublicCryptoPaymentPayload(latestPayment));
}));

userRouter.get("/wallet/withdrawal-address", requireAuth, asyncHandler(async (req, res) => {
  ok(res, await getWithdrawalAddress(req.auth!.objectId));
}));

userRouter.put("/wallet/withdrawal-address", requireAuth, asyncHandler(async (req, res) => {
  throwWalletWithdrawalClosed();
}));

userRouter.get("/wallet/withdrawals", requireAuth, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const [list, total] = await Promise.all([
    WalletWithdrawalModel.find({ userId: req.auth!.objectId, deletedAt: null }).sort({ createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    WalletWithdrawalModel.countDocuments({ userId: req.auth!.objectId, deletedAt: null })
  ]);
  paged(res, list, page, pageSize, total);
}));

userRouter.post("/wallet/withdrawals", requireAuth, asyncHandler(async (req, res) => {
  throwWalletWithdrawalClosed();
}));

userRouter.post("/wallet/withdrawals/:id/cancel", requireAuth, asyncHandler(async (req, res) => {
  throwWalletWithdrawalClosed();
}));

userRouter.get("/payments/providers", asyncHandler(async (req, res) => {
  const runtime = String(req.query.clientRuntime || req.header("x-client-runtime") || "h5-google");
  const allowed = allowedProvidersForRuntime(runtime);
  const list = await PaymentProviderConfigModel.find({
    provider: { $in: allowed },
    enabled: true,
    deletedAt: null
  }).select("-configEncrypted").sort({ sort: 1 }).lean();
  ok(res, list.map(toPublicPaymentProviderPayload));
}));

userRouter.post("/credits/recharge-orders", requireAuth, asyncHandler(async (req, res) => {
  await assertAppFeatureEnabled("recharge");
  const body = z.object({
    amountCents: z.number().int().min(100),
    clientRuntime: z.string()
  }).parse(req.body);
  const rechargePolicy = await getRechargePolicy();
  if (!rechargePolicy.allowCustomAmount) {
    throw new ApiError(403, "CUSTOM_RECHARGE_DISABLED", "当前点数充值已由后台关闭");
  }
  if (body.amountCents < rechargePolicy.minAmountCents || body.amountCents > rechargePolicy.maxAmountCents) {
    throw new ApiError(422, "RECHARGE_AMOUNT_INVALID", "充值金额不在允许范围内", {
      fieldErrors: {
        amountCents: `充值金额需在 ${rechargePolicy.minAmountCents} 到 ${rechargePolicy.maxAmountCents} 分之间`
      },
      action: "fix_form"
    });
  }
  const order = await createPaymentOrder({
    userId: req.auth!.objectId,
    clientRuntime: body.clientRuntime,
    amountCents: body.amountCents,
    payScene: "recharge"
  });
  created(res, toPublicPaymentOrderPayload(order));
}));

userRouter.post("/credits/generation-payment-orders", requireAuth, asyncHandler(async (req, res) => {
  await assertAppFeatureEnabled("generation");
  const body = z.object({
    toolKey: z.string(),
    modeKey: z.string().optional(),
    modelKey: z.string().optional(),
    channelOfferId: generationAssetIdSchema.optional(),
    quoteId: generationAssetIdSchema.optional(),
    prompt: z.string().optional(),
    params: z.record(z.unknown()).optional(),
    inputAssetIds: z.array(generationAssetIdSchema).optional(),
    inputAssets: generationInputAssetsSchema.optional(),
    clientRuntime: z.string()
  }).parse(req.body);
  const [creditPolicy, rechargePolicy] = await Promise.all([
    getCreditPolicy(),
    getRechargePolicy()
  ]);
  if (!creditPolicy.allowPayPerGeneration || !rechargePolicy.allowPayPerGeneration) {
    throw new ApiError(403, "PAY_PER_GENERATION_DISABLED", "当前暂未开放生成时直接支付");
  }
  let quotedTool: any;
  let quotedModeKey: string | undefined;
  let quotedModelKey: string | undefined;
  let costPoints = 0;
  if (typeof body.prompt === "string") {
    const quote = await quoteGenerationCost({
      userId: req.auth!.objectId,
      toolKey: body.toolKey,
      prompt: body.prompt,
      modeKey: body.modeKey,
      modelKey: body.modelKey,
      channelOfferId: body.channelOfferId,
      params: body.params,
      inputAssetIds: body.inputAssetIds?.map((id) => new Types.ObjectId(id)),
      inputAssets: normalizeGenerationInputAssetsPayload(body.inputAssets)
    });
    quotedTool = quote.tool;
    quotedModeKey = quote.modeKey;
    quotedModelKey = quote.modelKey;
    costPoints = quote.costPoints;
  } else {
    const tool = assertFound(
      await ToolModel.findOne({ toolKey: body.toolKey, enabled: true, deletedAt: null }),
      "工具不存在或已下架"
    );
    const selectedMode = selectToolModeForRequest(tool, body.modeKey);
    quotedTool = tool;
    quotedModeKey = selectedMode ? modeKeyOf(selectedMode) : undefined;
    costPoints = costPointsForMode(tool, selectedMode);
  }
  let lockedQuote: any = null;
  if (body.channelOfferId) {
    if (!body.quoteId) {
      throw new ApiError(409, "GENERATION_QUOTE_REQUIRED", "请先确认当前渠道报价", { action: "refresh_quote" });
    }
    lockedQuote = await GenerationQuoteModel.findOne({
      _id: new Types.ObjectId(body.quoteId),
      userId: req.auth!.objectId,
      channelOfferId: new Types.ObjectId(body.channelOfferId),
      consumedAt: { $exists: false },
      paymentOrderId: { $exists: false },
      expiresAt: { $gt: new Date() },
      deletedAt: null
    }).lean();
    if (!lockedQuote) {
      throw new ApiError(409, "GENERATION_QUOTE_UNAVAILABLE", "生成报价已失效，请重新确认", { action: "refresh_quote" });
    }
    costPoints = Math.max(0, Math.ceil(Number(lockedQuote.pricePoints || 0)));
    quotedModelKey = lockedQuote.modelKey;
  }
  const amountCents = cnyCentsForPoints(costPoints);
  const order = await createPaymentOrder({
    userId: req.auth!.objectId,
    clientRuntime: body.clientRuntime,
    amountCents,
    payScene: "generation",
    generationQuoteId: lockedQuote?._id,
    channelOfferId: lockedQuote?.channelOfferId
  });
  if (lockedQuote) {
    const boundQuote = await GenerationQuoteModel.findOneAndUpdate(
      {
        _id: lockedQuote._id,
        userId: req.auth!.objectId,
        consumedAt: { $exists: false },
        paymentOrderId: { $exists: false },
        expiresAt: { $gt: new Date() },
        deletedAt: null
      },
      {
        $set: { paymentOrderId: order._id },
        $unset: { purgeAt: 1 }
      },
      { new: true }
    );
    if (!boundQuote) {
      await PaymentOrderModel.deleteOne({ _id: order._id, status: "pending" });
      throw new ApiError(409, "GENERATION_QUOTE_UNAVAILABLE", "生成报价已失效或正在使用，请重新获取", {
        action: "refresh_quote"
      });
    }
  }
  created(res, {
    order: toPublicPaymentOrderPayload(order),
    tool: {
      toolKey: quotedTool.toolKey,
      name: quotedTool.name,
      modeKey: quotedModeKey,
      modelKey: quotedModelKey,
      cost: costPoints
    },
    amountCents,
    pointRate: rechargePolicy.pointRate
  });
}));

userRouter.get("/payments/orders/:orderId", requireAuth, asyncHandler(async (req, res) => {
  const order = assertFound(await PaymentOrderModel.findOne({ _id: req.params.orderId, userId: req.auth!.objectId }), "支付订单不存在");
  ok(res, toPublicPaymentOrderPayload(order));
}));

userRouter.post("/payments/callback/:provider", asyncHandler(async (req, res) => {
  if (req.params.provider === "crypto_bridge") {
    const body = z
      .object({
        id: z.union([z.string(), z.number()]).optional(),
        orderId: z.union([z.string(), z.number()]).optional(),
        order_id: z.union([z.string(), z.number()]).optional(),
        payment_id: z.union([z.string(), z.number()]).optional(),
        status: z.string().optional()
      })
      .passthrough()
      .parse(req.body);
    const bridgeOrderId = String(body.id || body.orderId || body.order_id || body.payment_id || "");
    const crypto = assertFound(
      await CryptoPaymentModel.findOne({ bridgeOrderId, bridgeProvider: "crypto_bridge", deletedAt: null }),
      "Crypto 订单不存在"
    ) as any;
    const result = crypto.paymentOrderId
      ? await syncCryptoPaymentStatus(crypto._id.toString())
      : await pollCryptoPaymentOnce(crypto._id.toString());
    ok(res, {
      accepted: true,
      provider: req.params.provider,
      status: (result as any)?.crypto?.status || (result as any)?.status
    });
    return;
  }
  if (["telegram-stars", "telegram"].includes(req.params.provider)) {
    assertTelegramWebhookSecret(req);
    ok(res, await handleTelegramStarsUpdate(req.body));
    return;
  }
  if (["wechat-pay", "alipay", "douyin-pay", "qq-pay"].includes(req.params.provider)) {
    const result = await applyPlatformPaymentCallback({
      provider: req.params.provider,
      body: req.body,
      signature: req.headers["x-seefactory-pay-signature"]
    });
    if (req.params.provider === "alipay") {
      res.type("text/plain").send("success");
      return;
    }
    ok(res, result);
    return;
  }
  throw new ApiError(400, "PAYMENT_PROVIDER_UNSUPPORTED", "不支持的支付回调渠道");
}));

userRouter.post("/payments/crypto-orders", requireAuth, asyncHandler(async (req, res) => {
  const body = z.object({
    paymentOrderId: z.string(),
    chainName: z.string().optional(),
    payChain: z.string().optional(),
    chain: z.string().optional(),
    token: z.string().optional(),
    payToken: z.string().optional()
  })
    .refine((value) => Boolean(value.chainName || value.payChain || value.chain), {
      path: ["chainName"],
      message: "请选择支付链"
    })
    .refine((value) => Boolean(value.token || value.payToken), {
      path: ["token"],
      message: "请选择支付代币"
    })
    .parse(req.body);
  const crypto = await createCryptoOrder({
    userId: req.auth!.objectId,
    paymentOrderId: body.paymentOrderId,
    chainName: body.chainName || body.payChain || body.chain!,
    token: body.token || body.payToken!
  });
  created(res, toPublicCryptoPaymentPayload(crypto));
}));

userRouter.get("/payments/crypto-orders/:id", requireAuth, asyncHandler(async (req, res) => {
  let order: any = assertFound(
    await CryptoPaymentModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }),
    "Crypto 订单不存在"
  );
  const shouldSync = order.paymentOrderId && (
    ["pending", "processing"].includes(String(order.status)) ||
    (String(order.status) === "paid" && !order.creditedTransactionId)
  );
  if (shouldSync) {
    const result = await syncCryptoPaymentStatus(order._id.toString()).catch(() => null);
    order = (result as any)?.crypto || order;
  }
  ok(res, toPublicCryptoPaymentPayload(order));
}));

userRouter.post("/payments/telegram-stars-orders", requireAuth, asyncHandler(async (req, res) => {
  const body = z.object({ paymentOrderId: z.string() }).parse(req.body);
  const stars = await createTelegramStarsOrder({
    userId: req.auth!.objectId,
    paymentOrderId: body.paymentOrderId
  });
  created(res, toPublicTelegramStarsPaymentPayload(stars));
}));

userRouter.post("/payments/platform-orders", requireAuth, asyncHandler(async (req, res) => {
  const body = z.object({ paymentOrderId: z.string() }).parse(req.body);
  const platformPayment = await createPlatformPaymentOrder({
    userId: req.auth!.objectId,
    paymentOrderId: body.paymentOrderId
  });
  created(res, toPublicPlatformPaymentPayload(platformPayment));
}));

userRouter.get("/payments/telegram-stars-orders/:id", requireAuth, asyncHandler(async (req, res) => {
  const order = assertFound(
    await TelegramStarsPaymentModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }),
    "Telegram Stars 订单不存在"
  );
  ok(res, toPublicTelegramStarsPaymentPayload(order));
}));

userRouter.get("/agent/profile", requireAuth, asyncHandler(async (req, res) => {
  await assertAppFeatureEnabled("agent");
  const profile = (await AgentProfileModel.findOne({ userId: req.auth!.objectId, deletedAt: null }).lean()) as any;
  ok(res, {
    isAgent: Boolean(profile),
    profile,
    applyEnabled: false
  });
}));
userRouter.get("/agent/invite-code", requireAuth, asyncHandler(async (req, res) => {
  await assertAppFeatureEnabled("agent");
  const profile = (await AgentProfileModel.findOne({ userId: req.auth!.objectId, deletedAt: null }).lean()) as any;
  ok(res, { inviteCode: profile?.inviteCode || null });
}));
userRouter.get("/agent/stats", requireAuth, asyncHandler(async (req, res) => {
  await assertAppFeatureEnabled("agent");
  const profile = (await AgentProfileModel.findOne({ userId: req.auth!.objectId, deletedAt: null }).lean()) as any;
  if (!profile) {
    ok(res, { invitedUsers: 0, activatedUsers: 0, commissionTotal: 0, pendingCommission: 0, settledCommission: 0, withdrawEnabled: false });
    return;
  }
  const [invitedUsers, activatedUsers, commissionRows] = await Promise.all([
    AgentRelationModel.countDocuments({ agentId: profile._id, deletedAt: null }),
    AgentRelationModel.countDocuments({ agentId: profile._id, status: "active", deletedAt: null }),
    AgentCommissionModel.aggregate([
      { $match: { agentId: profile._id, deletedAt: null, status: { $ne: "void" } } },
      {
        $group: {
          _id: "$status",
          amount: { $sum: "$commissionAmountCents" }
        }
      }
    ])
  ]);
  const commissionMap = new Map(commissionRows.map((row) => [row._id, row.amount]));
  const pendingCommission = commissionMap.get("pending") || 0;
  const settledCommission = commissionMap.get("settled") || 0;
  ok(res, {
    invitedUsers,
    activatedUsers,
    commissionTotal: pendingCommission + settledCommission,
    pendingCommission,
    settledCommission,
    withdrawEnabled: false
  });
}));
userRouter.get("/agent/commissions", requireAuth, asyncHandler(async (req, res) => {
  await assertAppFeatureEnabled("agent");
  const profile = (await AgentProfileModel.findOne({ userId: req.auth!.objectId, deletedAt: null }).lean()) as any;
  const { page, pageSize, skip } = getPagination(req);
  if (!profile) {
    paged(res, [], page, pageSize, 0);
    return;
  }
  const query: Record<string, unknown> = { agentId: profile._id, deletedAt: null };
  if (req.query.status) query.status = req.query.status;
  const [list, total] = await Promise.all([
    AgentCommissionModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    AgentCommissionModel.countDocuments(query)
  ]);
  paged(res, list, page, pageSize, total);
}));

userRouter.get("/agreements/:type", asyncHandler(async (req, res) => {
  const type = z.enum(["user", "privacy", "creator", "agent"]).parse(req.params.type);
  const agreement = assertFound(
    await AgreementModel.findOne({ type, status: "published", deletedAt: null }).sort({ publishedAt: -1, createdAt: -1 }).lean(),
    "协议暂未发布"
  );
  ok(res, toPublicAgreementPayload(agreement));
}));

userRouter.get("/customer-service", asyncHandler(async (_req, res) => {
  const keys = ["customer.wechat", "customer.telegram", "customer.email", "customer.qrCodeUrl", "customer.note"];
  const configs = await AppConfigModel.find({ key: { $in: keys }, enabled: true }).lean();
  const configMap = Object.fromEntries(configs.map((item) => [item.key, item.value]));
  ok(res, {
    wechat: configMap["customer.wechat"] || "seeFactory-service",
    telegram: configMap["customer.telegram"] || "@seeFactorySupport",
    email: configMap["customer.email"] || "support@seefactory.ai",
    qrCodeUrl: configMap["customer.qrCodeUrl"],
    note: configMap["customer.note"] || "添加客服获取创作建议和充值说明"
  });
}));

userRouter.get("/faqs", asyncHandler(async (_req, res) => {
  const config = await AppConfigModel.findOne({ key: "faq.items", enabled: true }).lean().exec() as { value?: unknown } | null;
  const rawItems: unknown[] = Array.isArray(config?.value) ? config.value : [];
  type PublicFaqDraft = {
    question: string;
    answer: string;
    category: string;
    sort: number;
    enabled: boolean;
  };
  const list = rawItems
    .map((item: unknown, index: number): PublicFaqDraft => {
      const payload = item && typeof item === "object" ? item as Record<string, unknown> : {};
      return {
        question: String(payload.question || "").trim(),
        answer: String(payload.answer || "").trim(),
        category: String(payload.category || "常见问题").trim(),
        sort: Number.isFinite(Number(payload.sort)) ? Number(payload.sort) : index,
        enabled: payload.enabled !== false
      };
    })
    .filter((item) => item.enabled && item.question && item.answer)
    .sort((left, right) => right.sort - left.sort)
    .map((item) => ({
      question: item.question,
      answer: item.answer,
      category: item.category,
      sort: item.sort
    }));
  ok(res, { list });
}));
