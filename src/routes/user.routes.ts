import { Router, type Request } from "express";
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
  CreditTransactionModel,
  CryptoPaymentModel,
  GenerationTaskModel,
  PaymentOrderModel,
  PaymentProviderConfigModel,
  PromptCaseModel,
  TelegramStarsPaymentModel,
  ToolCategoryModel,
  ToolModel,
  UserModel,
  WalletTransactionModel,
  WalletWithdrawalModel,
  WorkModel
} from "../models/index.js";
import { loginByProvider, refreshAuthSession, requireUser, revokeAuthSession } from "../services/auth.service.js";
import { assertAppFeatureEnabled, isAppFeatureEnabled } from "../services/app-config.service.js";
import { createXAuthorizeUrl, verifyPlatformLogin, type PlatformProvider } from "../services/platform-auth.service.js";
import { createGenerationTask, quoteGenerationCost, retryGenerationTask, rollbackTask } from "../services/generation.service.js";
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
import { cnyCentsForPoints } from "../services/economy.service.js";
import { createUploadPolicy, getLocalStoredObject, resolveDownloadUrl, validateUploadedAssetRecord } from "../providers/storage.provider.js";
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

const generationRateLimit = rateLimit({
  scope: "generation",
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_GENERATION_MAX
});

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
  res.setHeader("content-length", String(file.size));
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

function toPublicToolPayload(tool: any) {
  return {
    id: String(tool._id || tool.id),
    toolKey: tool.toolKey,
    name: tool.name,
    category: tool.category,
    description: tool.description || "",
    icon: tool.icon || "sparkles",
    cost: tool.cost ?? 0,
    fields: tool.fields || [],
    modes: Array.isArray(tool.modes) ? tool.modes : [],
    assetSlots: Array.isArray(tool.assetSlots) ? tool.assetSlots : [],
    outputTypes: Array.isArray(tool.outputTypes) ? tool.outputTypes : [],
    homeTabs: Array.isArray(tool.homeTabs) ? tool.homeTabs : [],
    homeRecommended: Boolean(tool.homeRecommended),
    homeSort: tool.homeSort ?? tool.sort ?? 0,
    searchKeywords: Array.isArray(tool.searchKeywords) ? tool.searchKeywords : [],
    options: tool.options || {},
    featured: Boolean(tool.featured),
    enabled: tool.enabled !== false,
    sort: tool.sort ?? 0,
    createdAt: tool.createdAt,
    updatedAt: tool.updatedAt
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

function toPublicWorkPayload(work: any) {
  const contentType = work.contentType || work.type || "image";
  return {
    id: String(work._id || work.id),
    generationTaskId: work.generationTaskId ? String(work.generationTaskId) : undefined,
    toolKey: work.toolKey || "",
    title: work.title || "",
    prompt: work.prompt || "",
    params: work.params || {},
    modeKey: work.modeKey || work.params?.modeKey,
    inputAssets: work.inputAssets || {},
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
    viewCount: work.viewCount ?? 0,
    likeCount: work.likeCount ?? 0,
    createdAt: work.createdAt,
    updatedAt: work.updatedAt
  };
}

function toPublicGalleryWorkPayload(work: any) {
  return {
    ...toPublicWorkPayload(work),
    author: {
      nickname: work.userId?.nickname || DEFAULT_AUTHOR_NAME,
      avatarUrl: work.userId?.avatarUrl || ""
    }
  };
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
userRouter.post("/auth/h5/google-login", authRateLimit, publicLogin("h5-google"));
userRouter.get("/auth/h5/x/authorize-url", authRateLimit, asyncHandler(async (req, res) => {
  const query = z.object({
    codeChallenge: z.string(),
    redirectUri: z.string().url().optional()
  }).parse(req.query);
  ok(res, await createXAuthorizeUrl(query));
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
  const configMap = Object.fromEntries(configs.map((item) => [item.key, item.value]));
  ok(res, {
    brand: {
      name: configMap["brand.name"] || "seeFactory",
      logoUrl: configMap["brand.logoUrl"] || "docs/logo.png",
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
    }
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
  ok(res, list.map(toPublicToolPayload));
}));

userRouter.get("/tools/:toolKey", asyncHandler(async (req, res) => {
  const tool = assertFound(
    await ToolModel.findOne({ toolKey: req.params.toolKey, enabled: true, deletedAt: null }).lean(),
    "工具不存在或已下架"
  );
  ok(res, toPublicToolPayload(tool));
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
  await PromptCaseModel.updateOne({ _id: req.params.id, public: true, deletedAt: null }, { $inc: { useCount: 1 } });
  ok(res, { copied: true });
}));

userRouter.post("/prompt-cases/:id/use", requireAuth, asyncHandler(async (req, res) => {
  const promptCase = assertFound(
    await PromptCaseModel.findOne({ _id: req.params.id, public: true, deletedAt: null }).lean(),
    "案例不存在或已下架"
  ) as any;
  await PromptCaseModel.updateOne({ _id: promptCase._id }, { $inc: { useCount: 1 } });
  ok(res, { toolKey: promptCase.toolKey, prompt: promptCase.prompt, params: promptCase.params });
}));

userRouter.post("/assets/upload-token", requireAuth, uploadRateLimit, (req, res) => {
  const body = z.object({
    type: z.enum(["image", "video", "audio", "file"]).default("image"),
    filename: z.string().optional(),
    mimeType: z.string().optional(),
    size: z.number().optional()
  }).parse(req.body || {});
  ok(res, createUploadPolicy({
    userId: req.auth!.userId,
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
    size: z.number().optional()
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

userRouter.post("/generation-tasks", requireAuth, generationRateLimit, asyncHandler(async (req, res) => {
  const body = z.object({
    toolKey: z.string(),
    prompt: z.string(),
    modeKey: z.string().optional(),
    modelKey: z.string().optional(),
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
  const [list, total] = await Promise.all([
    WorkModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    WorkModel.countDocuments(query)
  ]);
  paged(res, list.map(toPublicWorkPayload), page, pageSize, total);
}));

userRouter.get("/works/:id", requireAuth, asyncHandler(async (req, res) => {
  const work = assertFound(
    await WorkModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, deletedAt: null }).lean(),
    "作品不存在"
  );
  ok(res, toPublicWorkPayload(work));
}));

userRouter.delete("/works/:id", requireAuth, asyncHandler(async (req, res) => {
  await WorkModel.updateOne({ _id: req.params.id, userId: req.auth!.objectId }, { deletedAt: new Date(), deletedBy: req.auth!.objectId });
  ok(res, true);
}));

userRouter.post("/works/clear-failed", requireAuth, asyncHandler(async (req, res) => {
  const result = await WorkModel.updateMany({ userId: req.auth!.objectId, status: "failed" }, { deletedAt: new Date(), deletedBy: req.auth!.objectId });
  ok(res, { deleted: result.modifiedCount });
}));

userRouter.post("/works/:id/share-ticket", requireAuth, asyncHandler(async (req, res) => {
  const work = assertFound(
    await WorkModel.findOne({ _id: req.params.id, userId: req.auth!.objectId, status: "success", deletedAt: null }),
    "仅成功作品可分享"
  );
  work.shareTicket ||= nanoid(24);
  await work.save();
  ok(res, { shareTicket: work.shareTicket, shareUrl: `/share/${work.shareTicket}` });
}));

userRouter.get("/works/share/:ticket", optionalAuth, asyncHandler(async (req, res) => {
  const ticket = z.string().trim().min(8).parse(req.params.ticket);
  const work = assertFound(
    await WorkModel.findOne({ shareTicket: ticket, status: "success", deletedAt: null }).populate("userId", "nickname avatarUrl"),
    "分享作品不存在或已失效"
  ) as any;
  if (shouldIncrementPublicWorkView(req, work._id.toString(), "share")) {
    await WorkModel.updateOne({ _id: work._id }, { $inc: { viewCount: 1 } });
    work.viewCount = Number(work.viewCount || 0) + 1;
  }
  ok(res, toPublicGalleryWorkPayload(work));
}));

userRouter.get("/works/:id/download-url", optionalAuth, asyncHandler(async (req, res) => {
  const query: Record<string, unknown> = { _id: req.params.id, deletedAt: null };
  const work = assertFound(await WorkModel.findOne(query), "作品不存在");
  const isOwner = req.auth?.userId === work.userId.toString();
  const galleryEnabled = await isAppFeatureEnabled("gallery");
  const isPublic = galleryEnabled && work.galleryVisible && work.galleryStatus === "published" && work.downloadEnabled;
  const shareTicket = typeof req.query.shareTicket === "string" ? req.query.shareTicket : "";
  const isShared = Boolean(shareTicket && work.shareTicket && shareTicket === work.shareTicket && work.downloadEnabled !== false);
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
  work.galleryVisible = true;
  work.galleryStatus = "published";
  work.galleryPublishedAt = new Date();
  work.galleryTitle = work.galleryTitle || work.title;
  work.gallerySummary = work.gallerySummary || work.prompt.slice(0, 120);
  await work.save();
  ok(res, toPublicWorkPayload(work));
}));

userRouter.post("/works/:id/unpublish-gallery", requireAuth, asyncHandler(async (req, res) => {
  const work = assertFound(await WorkModel.findOne({ _id: req.params.id, userId: req.auth!.objectId }), "作品不存在");
  work.galleryVisible = false;
  work.galleryStatus = "private";
  await work.save();
  ok(res, toPublicWorkPayload(work));
}));

userRouter.get("/gallery/works", optionalAuth, asyncHandler(async (req, res) => {
  await assertAppFeatureEnabled("gallery");
  const { page, pageSize, skip } = getPagination(req);
  const query: Record<string, unknown> = { galleryVisible: true, galleryStatus: "published", status: "success", deletedAt: null };
  if (req.query.toolKey) query.toolKey = req.query.toolKey;
  if (req.query.featured) query.galleryFeatured = req.query.featured === "true";
  const [works, total] = await Promise.all([
    WorkModel.find(query).sort({ galleryFeatured: -1, gallerySort: -1, galleryPublishedAt: -1 }).skip(skip).limit(pageSize).populate("userId", "nickname avatarUrl").lean(),
    WorkModel.countDocuments(query)
  ]);
  const list = works.map((work: any) => toPublicGalleryWorkPayload(work));
  paged(res, list, page, pageSize, total);
}));

userRouter.get("/gallery/works/:id", optionalAuth, asyncHandler(async (req, res) => {
  await assertAppFeatureEnabled("gallery");
  const work = assertFound(
    await WorkModel.findOne({ _id: req.params.id, galleryVisible: true, galleryStatus: "published", deletedAt: null })
      .populate("userId", "nickname avatarUrl"),
    "公开作品不存在"
  ) as any;
  if (shouldIncrementPublicWorkView(req, work._id.toString(), "gallery")) {
    await WorkModel.updateOne({ _id: work._id }, { $inc: { viewCount: 1 } });
    work.viewCount = Number(work.viewCount || 0) + 1;
  }
  ok(res, toPublicGalleryWorkPayload(work));
}));

userRouter.get("/credits/balance", requireAuth, asyncHandler(async (req, res) => {
  const [user, creditPolicy] = await Promise.all([
    requireUser(req.auth!.objectId),
    getCreditPolicy()
  ]);
  ok(res, { balance: user.creditBalance, pointRate: creditPolicy.pointRate });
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
  const amountCents = cnyCentsForPoints(costPoints);
  const order = await createPaymentOrder({
    userId: req.auth!.objectId,
    clientRuntime: body.clientRuntime,
    amountCents,
    payScene: "generation"
  });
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
    ok(res, await handleTelegramStarsUpdate(req.body));
    return;
  }
  if (["wechat-pay", "alipay", "douyin-pay", "qq-pay"].includes(req.params.provider)) {
    ok(res, await applyPlatformPaymentCallback({
      provider: req.params.provider,
      body: req.body,
      signature: req.headers["x-seefactory-pay-signature"]
    }));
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
