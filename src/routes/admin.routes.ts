import { Router } from "express";
import mongoose from "mongoose";
import type { Model, SortOrder } from "mongoose";
import { z } from "zod";
import { env } from "../config/env.js";
import { requireAdmin } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import {
  AgentProfileModel,
  AgentCommissionModel,
  AgentRelationModel,
  AgreementModel,
  AppConfigModel,
  AssetModel,
  AuthIdentityModel,
  AuditLogModel,
  CaseContentModel,
  ComponentDefinitionModel,
  CreditTransactionModel,
  CreditRuleModel,
  CryptoAcquiringSettingModel,
  CryptoPaymentModel,
  ExportTaskModel,
  GenerationQuoteModel,
  GenerationProviderConfigModel,
  GenerationTaskModel,
  ModelCapabilityModel,
  PaymentOrderModel,
  PaymentProviderConfigModel,
  ProviderJobModel,
  ProviderModel,
  ProviderModelRawModel,
  PromptCaseModel,
  RechargeSettingModel,
  TelegramStarsPaymentModel,
  ToolCategoryModel,
  ToolModel,
  UserModel,
  WalletAccountModel,
  WalletTransactionModel,
  WalletWithdrawalAddressModel,
  WalletWithdrawalModel,
  WorkModel,
  WorkflowCreatorIncomeModel,
  WorkflowManifestModel,
  WorkflowModel,
  WorkflowPurchaseModel,
  WorkflowRunModel,
  WorkflowRunNodeModel,
  WorkflowVersionModel
} from "../models/index.js";
import { loginAdmin, refreshAuthSession, revokeAuthSession } from "../services/auth.service.js";
import { settleDueAgentCommissions } from "../services/agent.service.js";
import { importSeed, previewSeed } from "../services/seed.service.js";
import {
  syncCaseContentSourceState,
  syncPromptCaseContent,
  syncWorkCaseContent
} from "../services/case-content.service.js";
import { writeAudit } from "../services/audit.service.js";
import { adjustCredits } from "../services/credit.service.js";
import { retryGenerationTask, rollbackTask } from "../services/generation.service.js";
import { adminMarkPaymentOrderPaid, adminUpdatePaymentOrderStatus, syncCryptoPaymentStatus } from "../services/payment.service.js";
import { testPaymentProviderConfig } from "../services/payment-provider-test.service.js";
import { getDeploymentReadiness } from "../services/readiness.service.js";
import { throwWalletWithdrawalClosed } from "../services/wallet.service.js";
import {
  createProvider,
  mapProviderModelToCapability,
  refreshProviderJob,
  saveProviderTestResult,
  syncProviderModels,
  testProvider,
  updateProvider
} from "../services/provider.service.js";
import { createExportObjectKey, createUploadPolicy, getOssRuntimeStatus, putObjectToOss, resolveDownloadUrl } from "../providers/storage.provider.js";
import { runNewApiGenerationWithProvider, testNewApiProviderConfig } from "../providers/newapi.provider.js";
import { findCryptoToken } from "../providers/crypto-bridge.provider.js";
import { hashPassword } from "../utils/password.js";
import { ApiError, assertFound } from "../utils/apiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { getPagination, regexKeyword } from "../utils/pagination.js";
import { renderDashboardChartPng, type ChartPoint } from "../utils/pngChart.js";
import { created, ok, paged } from "../utils/response.js";

export const adminRouter = Router();

const adminAuthRateLimit = rateLimit({
  scope: "admin-auth",
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_ADMIN_AUTH_MAX
});

type AnyModel = Model<any>;

const resources: Record<string, AnyModel> = {
  users: UserModel,
  "auth-identities": AuthIdentityModel,
  "tool-categories": ToolCategoryModel,
  tools: ToolModel,
  "prompt-cases": PromptCaseModel,
  assets: AssetModel,
  works: WorkModel,
  "gallery-works": WorkModel,
  "generation-tasks": GenerationTaskModel,
  "generation-quotes": GenerationQuoteModel,
  workflows: WorkflowModel,
  "workflow-versions": WorkflowVersionModel,
  "workflow-runs": WorkflowRunModel,
  "workflow-run-nodes": WorkflowRunNodeModel,
  "workflow-manifests": WorkflowManifestModel,
  "case-contents": CaseContentModel,
  "workflow-purchases": WorkflowPurchaseModel,
  "workflow-creator-income": WorkflowCreatorIncomeModel,
  "credit-transactions": CreditTransactionModel,
  "credit-rules": CreditRuleModel,
  "recharge-settings": RechargeSettingModel,
  "payment-orders": PaymentOrderModel,
  "payment/crypto-orders": CryptoPaymentModel,
  "payment/telegram-stars-orders": TelegramStarsPaymentModel,
  "crypto-payments": CryptoPaymentModel,
  "wallet-accounts": WalletAccountModel,
  "wallet-transactions": WalletTransactionModel,
  "wallet-withdrawal-addresses": WalletWithdrawalAddressModel,
  "wallet-withdrawals": WalletWithdrawalModel,
  "payment-providers": PaymentProviderConfigModel,
  "crypto-acquiring-settings": CryptoAcquiringSettingModel,
  providers: ProviderModel,
  "provider-models": ProviderModelRawModel,
  models: ModelCapabilityModel,
  components: ComponentDefinitionModel,
  "provider-jobs": ProviderJobModel,
  "newapi-providers": GenerationProviderConfigModel,
  "generation-provider-configs": GenerationProviderConfigModel,
  agents: AgentProfileModel,
  "agent-relations": AgentRelationModel,
  "commission-records": AgentCommissionModel,
  "app-configs": AppConfigModel,
  agreements: AgreementModel,
  "audit-logs": AuditLogModel,
  "export-tasks": ExportTaskModel
};

function getModel(resource: string) {
  const model = resources[resource];
  if (!model) {
    throw new ApiError(404, "ADMIN_RESOURCE_NOT_FOUND", "后台资源不存在");
  }
  return model;
}

function buildQuery(req: any, resource: string) {
  return buildQueryFromParams(req.query, resource);
}

function buildSortFromParams(params: Record<string, unknown>): Record<string, SortOrder> {
  const sortBy = String(params.sortBy || "createdAt").replace(/[^\w.]/g, "") || "createdAt";
  const sortOrder: SortOrder = params.sortOrder === "asc" ? 1 : -1;
  return { [sortBy]: sortOrder };
}

function buildQueryFromParams(params: Record<string, unknown>, resource: string) {
  const query: Record<string, unknown> = {};
  if (params.includeDeleted !== "true") {
    query.deletedAt = null;
  }
  if (params.status) {
    if (resource === "workflow-versions") {
      query.versionStatus = params.status;
    } else if (resource === "case-contents") {
      query.visibility = params.status;
    } else {
      query.status = params.status;
    }
  }
  if (params.enabled) query.enabled = params.enabled === "true";
  if (params.provider) query.provider = params.provider;
  if (params.providerKey) query.providerKey = params.providerKey;
  if (params.modelKey) query.modelKey = params.modelKey;
  if (params.modality) query.modality = params.modality;
  if (params.type) query.type = params.type;
  if (params.toolKey) query.toolKey = params.toolKey;
  if (params.caseType) query.caseType = params.caseType;
  if (params.licenseMode) query.licenseMode = params.licenseMode;
  if (params.visibility) query.visibility = params.visibility;
  if (params.userId && mongoose.Types.ObjectId.isValid(String(params.userId))) {
    query.userId = new mongoose.Types.ObjectId(String(params.userId));
  }
  if (params.dateFrom || params.dateTo) {
    const createdAt: Record<string, Date> = {};
    if (params.dateFrom) {
      const dateFrom = new Date(String(params.dateFrom));
      if (!Number.isNaN(dateFrom.getTime())) createdAt.$gte = dateFrom;
    }
    if (params.dateTo) {
      const dateTo = new Date(String(params.dateTo));
      if (!Number.isNaN(dateTo.getTime())) {
        dateTo.setHours(23, 59, 59, 999);
        createdAt.$lte = dateTo;
      }
    }
    if (Object.keys(createdAt).length) query.createdAt = createdAt;
  }
  if (params.keyword) {
    const keyword = regexKeyword(params.keyword);
    if (keyword) {
      if (resource === "users") {
        query.$or = [{ nickname: keyword }, { email: keyword }, { phone: keyword }, { account: keyword }];
      } else if (resource === "auth-identities") {
        query.$or = [
          { provider: keyword },
          { providerUserId: keyword },
          { appId: keyword },
          { unionId: keyword },
          { nickname: keyword }
        ];
      } else if (resource === "payment/crypto-orders") {
        query.$or = [
          { bridgeOrderId: keyword },
          { bridgeStatus: keyword },
          { chainName: keyword },
          { token: keyword },
          { payCurrency: keyword }
        ];
      } else if (resource === "payment/telegram-stars-orders") {
        query.$or = [
          { payload: keyword },
          { invoiceLink: keyword },
          { telegramPaymentChargeId: keyword },
          { providerPaymentChargeId: keyword }
        ];
      } else if (resource === "providers") {
        query.$or = [
          { providerKey: keyword },
          { name: keyword },
          { endpointBaseUrl: keyword },
          { failureReason: keyword }
        ];
      } else if (resource === "provider-models") {
        query.$or = [
          { providerKey: keyword },
          { upstreamModelName: keyword },
          { status: keyword }
        ];
      } else if (resource === "models") {
        query.$or = [
          { modelKey: keyword },
          { name: keyword },
          { provider: keyword },
          { providerKey: keyword },
          { upstreamModelName: keyword },
          { capabilityKey: keyword },
          { nodeType: keyword }
        ];
      } else if (resource === "components") {
        query.$or = [
          { componentKey: keyword },
          { label: keyword },
          { category: keyword },
          { modelKey: keyword },
          { description: keyword }
        ];
      } else if (resource === "provider-jobs") {
        query.$or = [
          { providerKey: keyword },
          { modelKey: keyword },
          { upstreamModelName: keyword },
          { upstreamJobId: keyword },
          { status: keyword },
          { errorMessage: keyword }
        ];
      } else if (resource === "generation-quotes") {
        const objectId = mongoose.Types.ObjectId.isValid(String(params.keyword).trim())
          ? new mongoose.Types.ObjectId(String(params.keyword).trim())
          : undefined;
        query.$or = [
          { toolKey: keyword },
          { modeKey: keyword },
          { modelKey: keyword },
          { capabilityKey: keyword },
          { providerKey: keyword },
          ...(objectId ? [
            { _id: objectId },
            { userId: objectId },
            { channelOfferId: objectId },
            { taskId: objectId },
            { paymentOrderId: objectId }
          ] : [])
        ];
      } else if (resource === "workflows") {
        query.$or = [
          { title: keyword },
          { description: keyword },
          { editorMode: keyword },
          { status: keyword }
        ];
      } else if (resource === "workflow-versions") {
        query.$or = [
          { title: keyword },
          { summary: keyword },
          { category: keyword },
          { tags: keyword },
          { licenseMode: keyword },
          { visibility: keyword },
          { versionStatus: keyword },
          { disabledReason: keyword }
        ];
      } else if (resource === "case-contents") {
        query.$or = [
          { title: keyword },
          { summary: keyword },
          { category: keyword },
          { tags: keyword },
          { licenseMode: keyword },
          { visibility: keyword },
          { listingStatus: keyword },
          { disabledReason: keyword }
        ];
      } else if (resource === "workflow-purchases") {
        query.$or = [
          { status: keyword },
          { disabledReason: keyword }
        ];
      } else if (resource === "workflow-creator-income") {
        query.$or = [
          { sourceType: keyword },
          { status: keyword }
        ];
      } else if (resource === "workflow-runs") {
        query.$or = [
          { status: keyword },
          { failureReason: keyword }
        ];
      } else if (resource === "workflow-run-nodes") {
        query.$or = [
          { nodeId: keyword },
          { componentKey: keyword },
          { label: keyword },
          { status: keyword },
          { errorMessage: keyword }
        ];
      } else if (resource === "workflow-manifests") {
        query.$or = [
          { direction: keyword },
          { sourceFilename: keyword }
        ];
      } else {
        query.$or = [{ name: keyword }, { title: keyword }, { key: keyword }, { toolKey: keyword }];
      }
    }
  }
  if (resource === "gallery-works") {
    query.galleryStatus = params.galleryStatus || { $in: ["published", "hidden"] };
  }
  const ids = params.ids;
  if (Array.isArray(ids) && ids.length) {
    query._id = { $in: ids };
  }
  return query;
}

const exportOmitKeys = new Set([
  "_id",
  "__v",
  "passwordHash",
  "accessTokenEncrypted",
  "refreshTokenEncrypted",
  "sessionKeyEncrypted",
  "apiKeyEncrypted",
  "configEncrypted",
  "deletedBy"
]);

const alwaysSensitiveProjection = "-passwordHash -accessTokenEncrypted -refreshTokenEncrypted -sessionKeyEncrypted -apiKeyEncrypted";
const listSensitiveProjection = `${alwaysSensitiveProjection} -configEncrypted`;
const adminResponseSensitiveKeys = new Set([
  "__v",
  "passwordHash",
  "accessTokenEncrypted",
  "refreshTokenEncrypted",
  "sessionKeyEncrypted",
  "apiKeyEncrypted"
]);
const configEditableResources = new Set([
  "payment-providers",
  "newapi-providers",
  "generation-provider-configs",
  "crypto-acquiring-settings"
]);

function objectIdText(value: unknown) {
  if (!value || typeof value !== "object" || value instanceof Date) return "";
  const candidate = value as {
    $oid?: unknown;
    toHexString?: () => string;
    toString?: () => string;
  };
  if (typeof candidate.$oid === "string") return candidate.$oid;
  if (typeof candidate.toHexString === "function") return candidate.toHexString();
  if (typeof candidate.toString === "function" && candidate.toString !== Object.prototype.toString) {
    const text = candidate.toString();
    return text && text !== "[object Object]" ? text : "";
  }
  return "";
}

function sanitizeAdminValue(value: unknown, options: { includeConfigEncrypted?: boolean } = {}, depth = 0): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAdminValue(item, options, depth));
  }
  if (value instanceof Date || !value || typeof value !== "object") {
    return value;
  }
  const objectId = objectIdText(value);
  if (objectId && mongoose.isValidObjectId(objectId)) return objectId;
  const source = typeof (value as any).toJSON === "function" ? (value as any).toJSON() : value;
  if (source instanceof Date || !source || typeof source !== "object") {
    return source;
  }
  const sanitized = Object.fromEntries(
    Object.entries(source as Record<string, unknown>)
      .filter(([key]) => {
        if (adminResponseSensitiveKeys.has(key)) return false;
        if (key === "configEncrypted" && !(options.includeConfigEncrypted && depth === 0)) return false;
        return true;
      })
      .map(([key, item]) => [key, sanitizeAdminValue(item, options, depth + 1)])
  );
  if (!sanitized.id && typeof sanitized._id === "string") {
    sanitized.id = sanitized._id;
  }
  return sanitized;
}

function withModelContractAliases(item: Record<string, unknown>) {
  const provider = item.provider ?? item.providerKey;
  const priceCents = item.priceCents ?? item.pricePoints ?? 0;
  return {
    ...item,
    provider,
    providerKey: item.providerKey ?? provider,
    priceCents,
    pricePoints: item.pricePoints ?? priceCents
  };
}

function withProviderModelContractAliases(item: Record<string, unknown>) {
  return {
    ...item,
    provider_key: item.provider_key ?? item.providerKey,
    upstream_model_name: item.upstream_model_name ?? item.upstreamModelName,
    raw_json: item.raw_json ?? item.raw,
    synced_at: item.synced_at ?? item.syncedAt,
    mapped_model_key: item.mapped_model_key ?? item.mappedModelKey,
    mapped_name: item.mapped_name ?? item.mappedName,
    mapped_modality: item.mapped_modality ?? item.mappedModality,
    mapped_price_cents: item.mapped_price_cents ?? item.mappedPriceCents,
    mapped_latency_ms: item.mapped_latency_ms ?? item.mappedLatencyMs,
    mapped_capability_status: item.mapped_capability_status ?? item.mappedCapabilityStatus,
    mapped_logo_url: item.mapped_logo_url ?? item.mappedLogoUrl,
    mapped_schema_json: item.mapped_schema_json ?? item.mappedSchemaJson
  };
}

function normalizeAdminResourceWrite(resource: string, body: Record<string, unknown>) {
  if (resource !== "models") return body;
  const provider = body.provider ?? body.providerKey;
  const priceCents = body.priceCents ?? body.pricePoints;
  const next = {
    ...body,
    ...(provider ? { provider, providerKey: provider } : {}),
    ...(priceCents !== undefined ? { priceCents, pricePoints: priceCents } : {})
  };
  return next;
}

function adminStringList(value: unknown) {
  if (Array.isArray(value)) return value.map((item) => String(item || "").trim()).filter(Boolean);
  if (typeof value === "string") {
    return value.split(",").map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

function adminObjectList(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item))
    : [];
}

function adminPlainObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function adminModeKey(mode: Record<string, unknown>, index: number) {
  return String(mode.modeKey || mode.key || mode.id || `mode_${index + 1}`).trim();
}

function adminToolModeOptions(tool: Record<string, unknown>, mode?: Record<string, unknown>) {
  const modeLevel: Record<string, unknown> = {};
  if (mode) {
    const allowedModels = adminStringList(mode.allowedModels);
    if (allowedModels.length) modeLevel.models = allowedModels;
    if (mode.defaultModelKey) modeLevel.defaultModelKey = mode.defaultModelKey;
  }
  return {
    ...adminPlainObject(tool.options),
    ...modeLevel,
    ...adminPlainObject(mode?.options)
  };
}

function adminToolOutputType(tool: Record<string, unknown>, mode?: Record<string, unknown>) {
  const explicit = String(mode?.outputType || "").trim().toLowerCase();
  if (explicit) return explicit;
  const outputTypes = adminStringList(tool.outputTypes).map((item) => item.toLowerCase());
  if (outputTypes.length === 1) return outputTypes[0];
  const category = String(tool.category || "").toLowerCase();
  if (category.includes("video")) return "video";
  if (category.includes("audio")) return "audio";
  if (category.includes("text")) return "text";
  return "image";
}

function adminToolOutputTypes(tool: Record<string, unknown>) {
  const outputTypes = new Set(adminStringList(tool.outputTypes).map((item) => item.toLowerCase()));
  adminObjectList(tool.modes).forEach((mode) => {
    const outputType = adminToolOutputType(tool, mode);
    if (outputType) outputTypes.add(outputType);
  });
  if (!outputTypes.size) outputTypes.add(adminToolOutputType(tool));
  return outputTypes;
}

function adminSlotKey(slot: Record<string, unknown>) {
  return String(slot.slotKey || slot.key || slot.name || "").trim();
}

function adminSlotMinCount(slot: Record<string, unknown>) {
  if (slot.required === false) return Math.max(0, Number(slot.minCount ?? slot.min ?? 0) || 0);
  return Math.max(1, Number(slot.minCount ?? slot.min ?? 1) || 1);
}

function adminSlotMaxCount(slot: Record<string, unknown>) {
  const fallback = slot.multiple ? 6 : 1;
  return Math.max(adminSlotMinCount(slot), Number(slot.maxCount ?? slot.max ?? fallback) || fallback);
}

function adminSlotAcceptTypes(slot: Record<string, unknown>) {
  const types = adminStringList(slot.acceptTypes || slot.types || slot.type).map((item) => item.toLowerCase());
  return types.length ? types : ["image"];
}

function adminSlotsForMode(tool: Record<string, unknown>, mode?: Record<string, unknown>): Array<Record<string, unknown> & { slotKey: string }> {
  const rawSlots = Array.isArray(mode?.assetSlots) ? mode?.assetSlots : tool.assetSlots;
  return adminObjectList(rawSlots).map((slot): Record<string, unknown> & { slotKey: string } => ({
    ...slot,
    slotKey: adminSlotKey(slot)
  })).filter((slot) => slot.slotKey);
}

function adminModeNeedsInputAsset(modeKey: string) {
  return (
    modeKey.includes("text_image_to_image") ||
    modeKey.includes("image_to_image") ||
    modeKey.includes("image_to_video") ||
    modeKey.includes("first_last_frame_video") ||
    modeKey.includes("action_clone_video")
  );
}

function adminRequiredSlots(slots: Array<Record<string, unknown> & { slotKey: string }>) {
  return slots.filter((slot) => adminSlotMinCount(slot) > 0 && slot.required !== false);
}

function adminHasRequiredAssetType(slots: Array<Record<string, unknown> & { slotKey: string }>, type: string) {
  return adminRequiredSlots(slots).some((slot) => adminSlotAcceptTypes(slot).includes(type));
}

function adminFindRequiredSlot(
  slots: Array<Record<string, unknown> & { slotKey: string }>,
  slotKey: string,
  types: string[]
) {
  return adminRequiredSlots(slots).find((slot) => (
    slot.slotKey === slotKey &&
    adminSlotAcceptTypes(slot).some((type) => types.includes(type))
  ));
}

function adminCapabilityInputModalities(capability: Record<string, unknown>) {
  const inputs = new Set(adminStringList(capability.inputModalities).map((item) => item.toLowerCase()));
  const nodeType = String(capability.nodeType || "").toLowerCase();
  const capabilityKey = String(capability.capabilityKey || "").toLowerCase();
  if (!inputs.size) inputs.add("text");
  if (nodeType.includes("image_to") || nodeType.includes("first_last") || capabilityKey.includes("image")) inputs.add("image");
  if (nodeType.includes("video_to") || nodeType.includes("action_clone") || capabilityKey.includes("video.input")) inputs.add("video");
  return inputs;
}

function adminCapabilityOutputModalities(capability: Record<string, unknown>) {
  const outputs = new Set(adminStringList(capability.outputModalities).map((item) => item.toLowerCase()));
  const modality = String(capability.modality || "").toLowerCase();
  if (modality) outputs.add(modality);
  return outputs;
}

async function assertAdminToolConfig(tool: Record<string, unknown>) {
  const fieldErrors: Record<string, string> = {};
  const outputTypes = adminToolOutputTypes(tool);
  const allowedOutputTypes = new Set(["image", "video", "audio", "text"]);
  const allowedHomeTabs = new Set(["recommended", "ai_image", "ai_video"]);
  const allowedAssetTypes = new Set(["image", "video", "audio", "file"]);

  for (const outputType of outputTypes) {
    if (!allowedOutputTypes.has(outputType)) {
      fieldErrors.outputTypes = "Tool outputTypes only support image, video, audio or text.";
    }
  }

  for (const homeTab of adminStringList(tool.homeTabs)) {
    if (!allowedHomeTabs.has(homeTab)) {
      fieldErrors.homeTabs = "Home tabs only support recommended, ai_image and ai_video.";
    }
    if (homeTab === "ai_image" && !outputTypes.has("image")) {
      fieldErrors.homeTabs = "ai_image tab requires at least one image output mode.";
    }
    if (homeTab === "ai_video" && !outputTypes.has("video")) {
      fieldErrors.homeTabs = "ai_video tab requires at least one video output mode.";
    }
  }

  const modelRequirements = new Map<string, Array<{
    expectedOutputType: string;
    inputTypes: string[];
    field: string;
  }>>();
  const modes = adminObjectList(tool.modes).filter((mode) => mode.enabled !== false);
  const modeEntries = modes.length ? modes.map((mode, index) => ({ mode, index })) : [{ mode: undefined, index: -1 }];
  const seenModeKeys = new Set<string>();

  for (const { mode, index } of modeEntries) {
    const path = mode ? `modes.${index}` : "options";
    const modeKey = mode ? adminModeKey(mode, index) : "";
    if (mode) {
      if (!modeKey) fieldErrors[`${path}.modeKey`] = "Mode key is required.";
      if (seenModeKeys.has(modeKey)) fieldErrors[`${path}.modeKey`] = "Mode key must be unique.";
      seenModeKeys.add(modeKey);
    }

    const outputType = adminToolOutputType(tool, mode);
    if (mode && !adminStringList(tool.outputTypes).map((item) => item.toLowerCase()).includes(outputType)) {
      fieldErrors[`${path}.outputType`] = "Mode outputType must be included in tool outputTypes.";
    }

    const slots = adminSlotsForMode(tool, mode);
    const seenSlotKeys = new Set<string>();
    const requiredInputTypes = new Set<string>();
    for (const slot of slots) {
      const slotKey = String(slot.slotKey);
      const slotPath = `${path}.assetSlots.${slotKey}`;
      const minCount = adminSlotMinCount(slot);
      const maxCount = adminSlotMaxCount(slot);
      const acceptTypes = adminSlotAcceptTypes(slot);
      if (seenSlotKeys.has(slotKey)) fieldErrors[slotPath] = "Asset slot key must be unique in the mode.";
      seenSlotKeys.add(slotKey);
      if (minCount > maxCount) fieldErrors[`${slotPath}.maxCount`] = "Asset slot maxCount cannot be lower than minCount.";
      if (slot.required !== false && minCount < 1) fieldErrors[`${slotPath}.minCount`] = "Required asset slot minCount must be at least 1.";
      for (const type of acceptTypes) {
        if (!allowedAssetTypes.has(type)) fieldErrors[`${slotPath}.acceptTypes`] = "Asset slot acceptTypes only support image, video, audio or file.";
      }
      if (minCount > 0) {
        if (acceptTypes.includes("image")) requiredInputTypes.add("image");
        if (acceptTypes.includes("video")) requiredInputTypes.add("video");
        if (acceptTypes.includes("audio")) requiredInputTypes.add("audio");
      }
    }

    if (mode && adminModeNeedsInputAsset(modeKey) && !adminHasRequiredAssetType(slots, "image")) {
      fieldErrors[`${path}.assetSlots`] = "Image-driven mode must define at least one required image asset slot.";
    }
    if (modeKey.includes("text_to_image") && adminRequiredSlots(slots).length) {
      fieldErrors[`${path}.assetSlots`] = "text_to_image mode must not require input asset slots.";
    }
    if (modeKey.includes("multi_image_fusion")) {
      const slot = slots.find((item) => adminSlotMinCount(item) >= 2 && adminSlotAcceptTypes(item).includes("image"));
      if (!slot) {
        fieldErrors[`${path}.assetSlots`] = "multi_image_fusion requires one image asset slot with minCount at least 2.";
      }
    }
    if (modeKey.includes("video_extend")) {
      const slot = adminFindRequiredSlot(slots, "source_video", ["video"]);
      if (!slot) {
        fieldErrors[`${path}.assetSlots.source_video`] = "video_extend requires a required source_video asset slot accepting video.";
      }
    }
    if (modeKey.includes("first_last_frame_video")) {
      for (const requiredKey of ["first_frame", "last_frame"]) {
        const slot = slots.find((item) => item.slotKey === requiredKey);
        if (!slot || adminSlotMinCount(slot) < 1 || !adminSlotAcceptTypes(slot).includes("image")) {
          fieldErrors[`${path}.assetSlots.${requiredKey}`] = "first_last_frame_video requires first_frame and last_frame image slots.";
        }
      }
    }
    if (modeKey.includes("action_clone_video")) {
      const slot = slots.find((item) => item.slotKey === "motion_reference");
      if (!slot || adminSlotMinCount(slot) < 1 || !adminSlotAcceptTypes(slot).some((type) => ["video", "image"].includes(type))) {
        fieldErrors[`${path}.assetSlots.motion_reference`] = "action_clone_video requires a motion_reference asset slot.";
      }
    }

    const options = adminToolModeOptions(tool, mode);
    const allowedModels = adminStringList(options.models);
    const defaultModelKey = String(options.defaultModelKey || "").trim();
    if (defaultModelKey && allowedModels.length && !allowedModels.includes(defaultModelKey)) {
      fieldErrors[`${path}.defaultModelKey`] = "defaultModelKey must be included in allowedModels/options.models.";
    }
    for (const modelKey of Array.from(new Set([...allowedModels, defaultModelKey].filter(Boolean)))) {
      const items = modelRequirements.get(modelKey) || [];
      items.push({
        expectedOutputType: outputType,
        inputTypes: Array.from(requiredInputTypes),
        field: `${path}.models`
      });
      modelRequirements.set(modelKey, items);
    }
  }

  if (modelRequirements.size) {
    const modelKeys = Array.from(modelRequirements.keys());
    const models = await ModelCapabilityModel.find({ modelKey: { $in: modelKeys }, deletedAt: null }).lean();
    const modelByKey = new Map(models.map((model: any) => [String(model.modelKey), model as Record<string, unknown>]));
    for (const modelKey of modelKeys) {
      const capability = modelByKey.get(modelKey);
      const requirements = modelRequirements.get(modelKey) || [];
      if (!capability) {
        fieldErrors[requirements[0]?.field || "options.models"] = `Model ${modelKey} is not configured in model capabilities.`;
        continue;
      }
      const outputs = adminCapabilityOutputModalities(capability);
      const inputs = adminCapabilityInputModalities(capability);
      for (const requirement of requirements) {
        if (requirement.expectedOutputType && !outputs.has(requirement.expectedOutputType)) {
          fieldErrors[requirement.field] = `Model ${modelKey} does not support ${requirement.expectedOutputType} output.`;
        }
        for (const inputType of requirement.inputTypes) {
          if (!inputs.has(inputType)) {
            fieldErrors[requirement.field] = `Model ${modelKey} does not support ${inputType} input required by this mode.`;
          }
        }
      }
    }
  }

  if (Object.keys(fieldErrors).length) {
    throw new ApiError(422, "ADMIN_TOOL_CONFIG_INVALID", "Tool configuration is invalid.", {
      fieldErrors,
      action: "fix_form"
    });
  }
}

async function normalizeAdminResourceWriteForMutation(
  resource: string,
  body: Record<string, unknown>,
  current: Record<string, unknown> | null = null
) {
  const normalized = normalizeAdminResourceWrite(resource, body);
  if (resource === "tools") {
    await assertAdminToolConfig({
      ...(current || {}),
      ...normalized
    });
  }
  return normalized;
}

async function attachProviderModelMappings(rows: Record<string, unknown>[]) {
  if (!rows.length) return rows;
  const clauses = rows
    .map((row) => ({
      providerKey: row.providerKey,
      upstreamModelName: row.upstreamModelName
    }))
    .filter((item) => item.providerKey && item.upstreamModelName);
  if (!clauses.length) return rows;
  const models = await ModelCapabilityModel.find({
    deletedAt: null,
    $or: clauses
  }).lean();
  const byProviderModel = new Map(
    models.map((model: any) => [`${model.providerKey}\u0000${model.upstreamModelName}`, model])
  );
  return rows.map((row) => {
    const model = byProviderModel.get(`${row.providerKey}\u0000${row.upstreamModelName}`) as any;
    if (!model) return row;
    return {
      ...row,
      mappedModelKey: model.modelKey,
      mappedName: model.name,
      mappedModality: model.modality,
      mappedPriceCents: model.priceCents ?? model.pricePoints ?? 0,
      mappedLatencyMs: model.latencyMs,
      mappedCapabilityStatus: model.status,
      mappedPublicName: model.publicName || "",
      mappedPublicVisible: model.publicVisible !== false,
      mappedPublicEnabled: model.publicEnabled !== false,
      mappedQualityLabel: model.qualityLabel || "",
      mappedPublicSort: model.publicSort || 0,
      mappedPricingVersion: model.pricingVersion || 1,
      mappedLogoUrl: model.logoUrl || "",
      mappedSchemaJson: model.schema
    };
  });
}

function sanitizeAdminResource(resource: string, value: unknown, options: { includeConfigEncrypted?: boolean } = {}) {
  const sanitized = sanitizeAdminValue(value, {
    includeConfigEncrypted: options.includeConfigEncrypted && configEditableResources.has(resource)
  });
  if (!sanitized || typeof sanitized !== "object" || Array.isArray(sanitized)) return sanitized;
  if (resource === "models") return withModelContractAliases(sanitized as Record<string, unknown>);
  if (resource === "provider-models") return withProviderModelContractAliases(sanitized as Record<string, unknown>);
  return sanitized;
}

function csvCell(value: unknown) {
  if (value === null || value === undefined) return "";
  const normalized = value instanceof Date
    ? value.toISOString()
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);
  return `"${normalized.replace(/"/g, "\"\"")}"`;
}

function toCsv(rows: Record<string, unknown>[]) {
  const keys = Array.from(new Set(rows.flatMap((row) => Object.keys(row))))
    .filter((key) => !exportOmitKeys.has(key))
    .slice(0, 80);
  if (!keys.length) {
    return "\uFEFFempty\r\n";
  }
  const lines = [
    keys.map(csvCell).join(","),
    ...rows.map((row) => keys.map((key) => csvCell(row[key])).join(","))
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

function adminExportDownloadPath(exportTaskId: string) {
  return `${env.API_PREFIX}/admin/export-tasks/${exportTaskId}/download`;
}

function exportFileStem(module: string) {
  return module.replace(/[\\/]+/g, "-").replace(/[^a-zA-Z0-9._-]+/g, "-");
}

function normalizeExportFilters(filters: Record<string, unknown> = {}, ids: string[] = []) {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  const invalid = uniqueIds.find((id) => !mongoose.isValidObjectId(id));
  if (invalid) {
    throw new ApiError(400, "INVALID_OBJECT_ID", "导出数据中存在不合法的数据 ID");
  }
  return {
    ...filters,
    ...(uniqueIds.length ? { ids: uniqueIds } : {})
  };
}

async function createAdminExportTask(req: any, module: string, filters: Record<string, unknown> = {}, ids: string[] = []) {
  const model = getModel(module);
  const exportFilters = normalizeExportFilters(filters, ids);
  const query = buildQueryFromParams(exportFilters, module);
  const task = await ExportTaskModel.create({
    module,
    filters: exportFilters,
    status: "processing",
    provider: "aliyun-oss",
    createdBy: req.auth!.objectId
  });
  try {
    const rows = await model.find(query).sort(buildSortFromParams(exportFilters)).lean();
    const csv = toCsv(rows.map((row) => sanitizeAdminResource(module, row)) as Record<string, unknown>[]);
    const ossKey = createExportObjectKey(task._id.toString());
    const contentType = "text/csv; charset=utf-8";
    const uploaded = await putObjectToOss(ossKey, csv, contentType);
    task.status = "success";
    task.totalRows = rows.length;
    task.provider = uploaded.provider;
    task.ossKey = uploaded.ossKey;
    task.contentType = contentType;
    task.fileSize = Buffer.byteLength(csv, "utf8");
    task.fileUrl = uploaded.configured ? uploaded.publicUrl : adminExportDownloadPath(task._id.toString());
    await task.save();
    await writeAudit(req, "create", "export-tasks", task._id.toString(), task);
    return task;
  } catch (error) {
    task.status = "failed";
    task.failureReason = error instanceof Error ? error.message : "导出任务失败";
    await task.save();
    throw error;
  }
}

async function createQueuedAdminExportTask(req: any, module: string, filters: Record<string, unknown> = {}, ids: string[] = []) {
  getModel(module);
  const exportFilters = normalizeExportFilters(filters, ids);
  const task = await ExportTaskModel.create({
    module,
    filters: exportFilters,
    status: "queued",
    provider: "aliyun-oss",
    contentType: "text/csv; charset=utf-8",
    createdBy: req.auth!.objectId
  });
  task.fileUrl = adminExportDownloadPath(task._id.toString());
  await task.save();
  await writeAudit(req, "create", "export-tasks", task._id.toString(), task);
  scheduleAdminExportTaskProcessing(task._id.toString());
  return task;
}

function scheduleAdminExportTaskProcessing(taskId: string) {
  const timer = setTimeout(() => {
    void processAdminExportTask(taskId);
  }, 0);
  timer.unref?.();
}

async function processAdminExportTask(taskId: string) {
  const task: any = await ExportTaskModel.findById(taskId);
  if (!task || task.status !== "queued") return;
  try {
    task.status = "processing";
    await task.save();
    const module = String(task.module || "");
    const model = getModel(module);
    const exportFilters = (task.filters || {}) as Record<string, unknown>;
    const query = buildQueryFromParams(exportFilters, module);
    const rows = await model.find(query).sort(buildSortFromParams(exportFilters)).lean();
    const csv = toCsv(rows.map((row) => sanitizeAdminResource(module, row)) as Record<string, unknown>[]);
    const ossKey = createExportObjectKey(taskId);
    const contentType = "text/csv; charset=utf-8";
    const uploaded = await putObjectToOss(ossKey, csv, contentType);
    task.status = "success";
    task.totalRows = rows.length;
    task.provider = uploaded.provider;
    task.ossKey = uploaded.ossKey;
    task.contentType = contentType;
    task.fileSize = Buffer.byteLength(csv, "utf8");
    task.fileUrl = uploaded.configured ? uploaded.publicUrl : adminExportDownloadPath(taskId);
    await task.save();
  } catch (error) {
    task.status = "failed";
    task.failureReason = error instanceof Error ? error.message : "Export task failed";
    await task.save();
  }
}

function toAdminUser(user: any) {
  if (!user) return null;
  return {
    id: user._id?.toString?.() || user.id,
    account: user.account,
    email: user.email,
    nickname: user.nickname,
    role: user.role,
    status: user.status,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    deletedAt: user.deletedAt
  };
}

const identityBodySchema = z.object({
  provider: z.string().trim().min(2).max(80),
  providerUserId: z.string().trim().min(1).max(256),
  appId: z.string().trim().min(1).max(128).default("default"),
  unionId: z.string().trim().max(256).nullable().optional(),
  nickname: z.string().trim().max(120).nullable().optional(),
  avatarUrl: z.string().trim().max(1024).nullable().optional()
});

const createIdentityBodySchema = identityBodySchema.extend({
  userId: z.string().optional(),
  setPrimary: z.boolean().default(false)
});

const patchIdentityBodySchema = identityBodySchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: "至少需要提交一个登录身份字段"
});

function assertObjectId(id: string, message: string) {
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, "INVALID_OBJECT_ID", message);
  }
  return id;
}

function sameObjectId(left: unknown, right: unknown) {
  if (left === null || left === undefined || right === null || right === undefined) {
    return false;
  }
  return String(left) === String(right);
}

function assignNullableString(target: any, key: string, value: unknown) {
  if (value === null || value === "") {
    target[key] = undefined;
    return;
  }
  target[key] = value;
}

function toAdminIdentity(identity: any) {
  if (!identity) return null;
  const value = typeof identity.toJSON === "function" ? identity.toJSON() : { ...identity };
  value.id = value.id || value._id?.toString?.();
  delete value._id;
  delete value.__v;
  delete value.accessTokenEncrypted;
  delete value.refreshTokenEncrypted;
  delete value.sessionKeyEncrypted;
  return value;
}

async function assertUserForIdentity(userId: string) {
  assertObjectId(userId, "用户 ID 不合法");
  return assertFound(await UserModel.findById(userId), "用户不存在");
}

async function assertIdentityForUser(userId: string, identityId: string, includeDeleted = true) {
  assertObjectId(userId, "用户 ID 不合法");
  assertObjectId(identityId, "登录身份 ID 不合法");
  const query: Record<string, unknown> = { _id: identityId, userId };
  if (!includeDeleted) {
    query.deletedAt = null;
  }
  return assertFound(await AuthIdentityModel.findOne(query), "登录身份不存在");
}

async function assertIdentityKeyAvailable(
  provider: string,
  providerUserId: string,
  appId: string,
  excludeId?: unknown
) {
  const query: Record<string, unknown> = { provider, providerUserId, appId };
  if (excludeId) {
    query._id = { $ne: excludeId };
  }
  const exists = await AuthIdentityModel.findOne(query).select("_id userId deletedAt").lean();
  if (exists) {
    throw new ApiError(409, "AUTH_IDENTITY_EXISTS", "该平台登录身份已存在，请先处理原身份记录");
  }
}

async function updatePrimaryIdentityAfterRemoval(user: any, removedIdentityId: unknown) {
  if (!sameObjectId(user.primaryIdentityId, removedIdentityId)) {
    return;
  }
  const nextPrimary = await AuthIdentityModel.findOne({
    userId: user._id,
    _id: { $ne: removedIdentityId },
    deletedAt: null
  }).sort({ createdAt: -1 });
  if (nextPrimary) {
    user.primaryIdentityId = nextPrimary._id;
  } else {
    user.set("primaryIdentityId", undefined);
  }
  await user.save();
}

type CreateIdentityBody = z.infer<typeof createIdentityBodySchema>;
type PatchIdentityBody = z.infer<typeof patchIdentityBodySchema>;

async function assertIdentityById(identityId: string, includeDeleted = true) {
  assertObjectId(identityId, "登录身份 ID 不合法");
  const query: Record<string, unknown> = { _id: identityId };
  if (!includeDeleted) {
    query.deletedAt = null;
  }
  return assertFound(await AuthIdentityModel.findOne(query), "登录身份不存在");
}

async function bindIdentityToUser(req: any, userId: string, body: CreateIdentityBody) {
  const user: any = await assertUserForIdentity(userId);
  const existing: any = await AuthIdentityModel.findOne({
    provider: body.provider,
    providerUserId: body.providerUserId,
    appId: body.appId
  });

  if (existing && !sameObjectId(existing.userId, user._id) && !existing.deletedAt) {
    throw new ApiError(409, "AUTH_IDENTITY_BOUND", "该平台登录身份已绑定到其他用户");
  }

  const before = existing ? toAdminIdentity(existing.toObject()) : undefined;
  const identity: any = existing || await AuthIdentityModel.create({
    userId: user._id,
    provider: body.provider,
    providerUserId: body.providerUserId,
    appId: body.appId
  });

  identity.userId = user._id;
  identity.provider = body.provider;
  identity.providerUserId = body.providerUserId;
  identity.appId = body.appId;
  if ("unionId" in body) assignNullableString(identity, "unionId", body.unionId);
  if ("nickname" in body) assignNullableString(identity, "nickname", body.nickname);
  if ("avatarUrl" in body) assignNullableString(identity, "avatarUrl", body.avatarUrl);
  identity.deletedAt = null;
  identity.deletedBy = null;
  await identity.save();

  if (body.setPrimary || !user.primaryIdentityId) {
    user.primaryIdentityId = identity._id;
    await user.save();
  }

  await writeAudit(req, "identity_bind", "users", user._id.toString(), {
    user: toAdminUser(user),
    identity: toAdminIdentity(identity),
    setPrimary: body.setPrimary
  }, before);

  return { user, identity };
}

async function updateIdentity(req: any, identity: any, body: PatchIdentityBody) {
  const nextProvider = body.provider ?? identity.provider;
  const nextProviderUserId = body.providerUserId ?? identity.providerUserId;
  const nextAppId = body.appId ?? identity.appId ?? "default";
  await assertIdentityKeyAvailable(nextProvider, nextProviderUserId, nextAppId, identity._id);

  const before = toAdminIdentity(identity.toObject());
  if ("provider" in body) identity.provider = body.provider;
  if ("providerUserId" in body) identity.providerUserId = body.providerUserId;
  if ("appId" in body) identity.appId = body.appId || "default";
  if ("unionId" in body) assignNullableString(identity, "unionId", body.unionId);
  if ("nickname" in body) assignNullableString(identity, "nickname", body.nickname);
  if ("avatarUrl" in body) assignNullableString(identity, "avatarUrl", body.avatarUrl);
  await identity.save();

  await writeAudit(req, "identity_update", "auth-identities", identity._id.toString(), toAdminIdentity(identity), before);
  return identity;
}

async function removeIdentity(req: any, identity: any) {
  const user: any = await assertUserForIdentity(identity.userId.toString());
  const before = toAdminIdentity(identity.toObject());
  identity.deletedAt = new Date();
  identity.deletedBy = req.auth!.objectId;
  await identity.save();
  await updatePrimaryIdentityAfterRemoval(user, identity._id);
  await writeAudit(req, "identity_unbind", "auth-identities", identity._id.toString(), {
    user: toAdminUser(user),
    identity: toAdminIdentity(identity)
  }, before);
  return { user, identity };
}

async function restoreIdentity(req: any, identity: any, setPrimary = false) {
  const user: any = await assertUserForIdentity(identity.userId.toString());
  await assertIdentityKeyAvailable(identity.provider, identity.providerUserId, identity.appId || "default", identity._id);
  const before = toAdminIdentity(identity.toObject());
  identity.deletedAt = null;
  identity.deletedBy = null;
  await identity.save();
  if (setPrimary || !user.primaryIdentityId) {
    user.primaryIdentityId = identity._id;
    await user.save();
  }
  await writeAudit(req, "identity_restore", "auth-identities", identity._id.toString(), {
    user: toAdminUser(user),
    identity: toAdminIdentity(identity),
    setPrimary
  }, before);
  return { user, identity };
}

function dayLabels(days: number) {
  return Array.from({ length: days }).map((_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (days - index - 1));
    date.setHours(0, 0, 0, 0);
    return date.toISOString().slice(0, 10);
  });
}

async function dailyAggregate(model: AnyModel, options: {
  days: number;
  match?: Record<string, unknown>;
  sumField?: string;
}) {
  const labels = dayLabels(options.days);
  const since = new Date(labels[0]);
  const rows = await model.aggregate([
    { $match: { ...(options.match || {}), createdAt: { $gte: since } } },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
        count: { $sum: 1 },
        amount: options.sumField ? { $sum: `$${options.sumField}` } : { $sum: 0 }
      }
    },
    { $sort: { _id: 1 } }
  ]);
  const map = new Map(rows.map((row) => [row._id, row]));
  return labels.map((date) => ({
    date,
    count: map.get(date)?.count || 0,
    amount: map.get(date)?.amount || 0
  }));
}

const dashboardChartKeys = ["registrations", "generations", "payments", "works"] as const;
type DashboardChartKey = typeof dashboardChartKeys[number];

const dashboardChartExportBodySchema = z.object({
  chart: z.enum(dashboardChartKeys).default("registrations"),
  days: z.coerce.number().min(7).max(30).default(7)
});

const dashboardChartConfig: Record<DashboardChartKey, {
  title: string;
  valueKey: "count" | "amount";
  valueSuffix?: string;
  valueDivisor?: number;
}> = {
  registrations: { title: "USER REGISTRATIONS", valueKey: "count", valueSuffix: "" },
  generations: { title: "GENERATION TASKS", valueKey: "count", valueSuffix: "" },
  payments: { title: "PAYMENT AMOUNT CNY", valueKey: "amount", valueSuffix: " CNY", valueDivisor: 100 },
  works: { title: "WORK OUTPUT", valueKey: "count", valueSuffix: "" }
};

function normalizeDashboardChart(value: unknown): DashboardChartKey {
  const key = String(value || "registrations");
  return dashboardChartKeys.includes(key as DashboardChartKey) ? key as DashboardChartKey : "registrations";
}

function normalizeDashboardDays(value: unknown) {
  const days = Number(value || 7);
  if (!Number.isFinite(days)) return 7;
  return Math.min(Math.max(Math.trunc(days), 7), 30);
}

async function dashboardChartPoints(chart: DashboardChartKey, days: number): Promise<ChartPoint[]> {
  if (chart === "registrations") {
    return dailyAggregate(UserModel, { days, match: { role: "user", deletedAt: null } });
  }
  if (chart === "generations") {
    return dailyAggregate(GenerationTaskModel, { days, match: { deletedAt: null } });
  }
  if (chart === "payments") {
    return dailyAggregate(PaymentOrderModel, { days, match: { status: "paid", deletedAt: null }, sumField: "amount" });
  }
  return dailyAggregate(WorkModel, { days, match: { deletedAt: null } });
}

async function renderDashboardChartExport(filters: Record<string, unknown>) {
  const chart = normalizeDashboardChart(filters.chart);
  const days = normalizeDashboardDays(filters.days);
  const config = dashboardChartConfig[chart];
  const points = await dashboardChartPoints(chart, days);
  const png = renderDashboardChartPng({
    title: config.title,
    subtitle: `LAST ${days} DAYS`,
    points,
    valueKey: config.valueKey,
    valueSuffix: config.valueSuffix,
    valueDivisor: config.valueDivisor
  });
  return { chart, days, points, png, config };
}

async function createDashboardChartExportTask(req: any, input: { chart: DashboardChartKey; days: number }) {
  const filters = { chart: input.chart, days: input.days };
  const task = await ExportTaskModel.create({
    module: "dashboard-charts",
    filters,
    status: "processing",
    provider: "aliyun-oss",
    createdBy: req.auth!.objectId,
    contentType: "image/png"
  });

  try {
    const { png } = await renderDashboardChartExport(filters);
    const ossKey = createExportObjectKey(task._id.toString(), "png");
    const uploaded = await putObjectToOss(ossKey, png, "image/png");
    task.status = "success";
    task.totalRows = 1;
    task.provider = uploaded.provider;
    task.ossKey = uploaded.ossKey;
    task.contentType = "image/png";
    task.fileSize = png.byteLength;
    task.fileUrl = uploaded.configured ? uploaded.publicUrl : adminExportDownloadPath(task._id.toString());
    await task.save();
    await writeAudit(req, "export_png", "dashboard-charts", task._id.toString(), task);
    return task;
  } catch (error) {
    task.status = "failed";
    task.failureReason = error instanceof Error ? error.message : "Dashboard PNG 导出失败";
    await task.save();
    throw error;
  }
}

async function createQueuedDashboardChartExportTask(req: any, input: { chart: DashboardChartKey; days: number }) {
  const filters = { chart: input.chart, days: input.days };
  const task = await ExportTaskModel.create({
    module: "dashboard-charts",
    filters,
    status: "queued",
    provider: "aliyun-oss",
    createdBy: req.auth!.objectId,
    contentType: "image/png"
  });
  task.fileUrl = adminExportDownloadPath(task._id.toString());
  await task.save();
  await writeAudit(req, "export_png", "dashboard-charts", task._id.toString(), task);
  scheduleDashboardChartExportTaskProcessing(task._id.toString());
  return task;
}

function scheduleDashboardChartExportTaskProcessing(taskId: string) {
  const timer = setTimeout(() => {
    void processDashboardChartExportTask(taskId);
  }, 0);
  timer.unref?.();
}

async function processDashboardChartExportTask(taskId: string) {
  const task: any = await ExportTaskModel.findById(taskId);
  if (!task || task.status !== "queued") return;
  try {
    task.status = "processing";
    await task.save();
    const { png } = await renderDashboardChartExport((task.filters || {}) as Record<string, unknown>);
    const ossKey = createExportObjectKey(taskId, "png");
    const uploaded = await putObjectToOss(ossKey, png, "image/png");
    task.status = "success";
    task.totalRows = 1;
    task.provider = uploaded.provider;
    task.ossKey = uploaded.ossKey;
    task.contentType = "image/png";
    task.fileSize = png.byteLength;
    task.fileUrl = uploaded.configured ? uploaded.publicUrl : adminExportDownloadPath(taskId);
    await task.save();
  } catch (error) {
    task.status = "failed";
    task.failureReason = error instanceof Error ? error.message : "Dashboard PNG export failed";
    await task.save();
  }
}

const newApiProviderTestBodySchema = z.object({
  dryRun: z.boolean().default(true),
  model: z.string().trim().min(1).max(200).optional(),
  prompt: z.string().trim().min(1).max(4000).optional(),
  toolKey: z.string().trim().min(1).max(120).optional(),
  params: z.record(z.unknown()).optional()
});

const newApiProviderModelTestBodySchema = newApiProviderTestBodySchema.extend({
  prompt: z.string().trim().min(1).max(4000).default("seeFactory admin model test")
});

const newApiProviderReorderBodySchema = z.object({
  ids: z.array(z.string()).optional(),
  items: z.array(z.object({
    id: z.string().optional(),
    key: z.string().optional(),
    sort: z.number().optional()
  })).optional()
});

const paymentProviderTestBodySchema = z.object({
  dryRun: z.boolean().default(true)
});

const providerStatusSchema = z.enum(["testing", "enabled", "disabled", "failed"]);

const providerBodySchema = z.object({
  providerKey: z.string().trim().min(2).max(80).regex(/^[a-z0-9][a-z0-9._-]*$/i),
  name: z.string().trim().min(1).max(120),
  endpointBaseUrl: z.string().trim().min(1).max(500),
  logoUrl: z.string().trim().max(1024).optional(),
  apiKey: z.string().trim().max(500).optional(),
  status: providerStatusSchema.default("testing"),
  weight: z.coerce.number().int().min(1).max(1000).default(1),
  priority: z.coerce.number().int().min(1).max(10000).default(100),
  settings: z.record(z.unknown()).default({}),
  modelMapping: z.record(z.unknown()).default({})
});

const providerPatchBodySchema = providerBodySchema.omit({ providerKey: true }).partial().extend({
  apiKey: z.string().trim().max(500).optional()
});

const providerModelMapBodySchema = z.object({
  modelKey: z.string().trim().min(2).max(120).optional(),
  name: z.string().trim().min(1).max(160).optional(),
  logoUrl: z.string().trim().max(1024).optional(),
  nodeType: z.string().trim().max(80).optional(),
  capabilityKey: z.string().trim().max(120).optional(),
  modality: z.enum(["image", "video", "audio", "text", "utility"]).optional(),
  priceCents: z.coerce.number().int().min(0).optional(),
  pricePoints: z.coerce.number().int().min(0).optional(),
  latencyMs: z.coerce.number().int().min(0).optional(),
  publicName: z.string().trim().max(160).optional(),
  publicVisible: z.coerce.boolean().optional(),
  publicEnabled: z.coerce.boolean().optional(),
  qualityLabel: z.string().trim().max(80).optional(),
  pricingVersion: z.coerce.number().int().min(1).optional(),
  publicSort: z.coerce.number().int().min(-100000).max(100000).optional(),
  status: z.enum(["online", "testing", "offline"]).optional(),
  schema: z.record(z.unknown()).optional()
});

const providerModelPatchBodySchema = providerModelMapBodySchema.extend({
  status: z.enum(["available", "mapped", "disabled", "online", "testing", "offline"]).optional()
});

const providerModelsBatchMapBodySchema = providerModelMapBodySchema.extend({
  ids: z.array(z.string().trim().min(1)).min(1).max(200)
});

const adminUploadTokenBodySchema = z.object({
  type: z.enum(["image", "video", "audio", "file"]).default("image"),
  filename: z.string().max(255).optional(),
  mimeType: z.string().max(120).optional(),
  size: z.coerce.number().int().min(1).optional(),
  purpose: z.enum(["logo", "asset"]).default("logo")
});

const agreementTypeSchema = z.enum(["user", "privacy", "creator", "agent"]);

const agreementBodySchema = z.object({
  type: agreementTypeSchema.optional(),
  title: z.string().trim().min(1).max(200).optional(),
  version: z.string().trim().min(1).max(80).optional(),
  contentMarkdown: z.string().trim().min(1).max(200000).optional(),
  externalUrl: z.string().trim().max(1024).nullable().optional(),
  status: z.enum(["draft", "published", "archived"]).optional()
});

const agentRelationCreateBodySchema = z.object({
  userId: z.string().trim().min(1),
  agentId: z.string().trim().min(1),
  inviteCode: z.string().trim().max(64).optional(),
  status: z.enum(["active", "disabled"]).default("active")
});

const agentRelationPatchBodySchema = z.object({
  userId: z.string().trim().min(1).optional(),
  agentId: z.string().trim().min(1).optional(),
  inviteCode: z.string().trim().max(64).optional(),
  status: z.enum(["active", "disabled"]).optional()
});

const agentRelationRebindBodySchema = z.object({
  agentId: z.string().trim().min(1),
  inviteCode: z.string().trim().max(64).optional()
});

const agentCommissionSettleBodySchema = z.object({
  limit: z.coerce.number().int().min(1).max(1000).default(200)
});

const workflowCaseGovernanceBodySchema = z.object({
  disabledReason: z.string().trim().max(500).optional()
});

const bulkIdsBodySchema = z.object({
  ids: z.array(z.string().trim().min(1)).min(1).max(1000)
});

const genericBulkBlockedResources = new Set([
  "audit-logs",
  "export-tasks",
  "credit-transactions",
  "wallet-accounts",
  "wallet-transactions",
  "generation-tasks",
  "generation-quotes",
  "payment-orders",
  "payment/crypto-orders",
  "payment/telegram-stars-orders",
  "crypto-payments",
  "wallet-withdrawals",
  "gallery-works",
  "workflow-purchases",
  "workflow-creator-income",
  "workflow-runs",
  "workflow-run-nodes",
  "workflow-manifests"
]);

const genericCreateBlockedResources = new Set([
  ...genericBulkBlockedResources,
  "assets",
  "works",
  "commission-records"
]);

const genericUpdateBlockedResources = new Set([
  "audit-logs",
  "export-tasks",
  "credit-transactions",
  "wallet-accounts",
  "wallet-transactions",
  "generation-tasks",
  "generation-quotes",
  "payment-orders",
  "payment/crypto-orders",
  "payment/telegram-stars-orders",
  "crypto-payments",
  "wallet-withdrawals",
  "assets",
  "works",
  "commission-records",
  "workflow-purchases",
  "workflow-creator-income",
  "workflow-runs",
  "workflow-run-nodes",
  "workflow-manifests"
]);

const genericDeleteRestoreBlockedResources = new Set([
  ...genericBulkBlockedResources
]);

function parseBulkObjectIds(body: unknown) {
  const parsed = bulkIdsBodySchema.parse(body || {});
  const ids = Array.from(new Set(parsed.ids));
  const invalid = ids.find((id) => !mongoose.isValidObjectId(id));
  if (invalid) {
    throw new ApiError(400, "INVALID_OBJECT_ID", "批量操作中存在不合法的数据 ID");
  }
  return ids;
}

function assertGenericBulkResource(resource: string) {
  if (genericBulkBlockedResources.has(resource)) {
    throw new ApiError(400, "ADMIN_BULK_ACTION_UNSUPPORTED", "该资源不允许通用批量删除或恢复");
  }
  return getModel(resource);
}

function assertGenericMutationResource(resource: string, action: "create" | "update" | "delete" | "restore") {
  const blocked = action === "create"
    ? genericCreateBlockedResources
    : action === "update"
      ? genericUpdateBlockedResources
      : genericDeleteRestoreBlockedResources;
  if (blocked.has(resource)) {
    throw new ApiError(400, "ADMIN_GENERIC_MUTATION_UNSUPPORTED", "该资源不允许通过通用写入接口操作，请使用专用动作接口");
  }
  return getModel(resource);
}

const forbiddenCryptoBridgeConfigKeys = new Set([
  "bridgeapikeys",
  "bridgeapikey",
  "bridgeapisecret",
  "apikey",
  "apisecret"
]);

function cryptoBridgeConfigSecretKeys(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.keys(value as Record<string, unknown>).filter((key) => (
    forbiddenCryptoBridgeConfigKeys.has(key.replace(/[\s_-]/g, "").toLowerCase())
  ));
}

function assertCryptoBridgeProviderConfigPolicy(resource: string, body: Record<string, unknown>, current: Record<string, unknown> | null = null) {
  if (resource !== "payment-providers") return;
  const provider = String(body.provider ?? current?.provider ?? "");
  if (provider !== "crypto_bridge") return;

  const currentConfig = current?.configEncrypted;
  const nextConfig = Object.prototype.hasOwnProperty.call(body, "configEncrypted")
    ? body.configEncrypted
    : currentConfig;
  const forbiddenKeys = cryptoBridgeConfigSecretKeys(nextConfig);
  if (!forbiddenKeys.length) return;

  throw new ApiError(422, "CRYPTO_BRIDGE_ADMIN_KEY_FORBIDDEN", "Bridge API Key 只能通过环境变量 BRIDGE_API_KEYS 注入，不能保存在 Admin 支付渠道配置中", {
    fieldErrors: {
      configEncrypted: `请删除 ${forbiddenKeys.join(", ")}，改用部署环境变量 BRIDGE_API_KEYS`
    },
    action: "fix_form"
  });
}

function softDeleteUpdateForResource(resource: string, operatorId: unknown) {
  return {
    deletedAt: new Date(),
    deletedBy: operatorId,
    ...(resource === "users" ? { status: "deleted" } : {})
  };
}

function restoreUpdateForResource(resource: string) {
  return {
    deletedAt: null,
    deletedBy: null,
    ...(resource === "users" ? { status: "active" } : {})
  };
}

function newApiProviderAdminModule(req: any) {
  return String(req.path || "").startsWith("/generation-provider-configs")
    ? "generation-provider-configs"
    : "newapi-providers";
}

async function assertNewApiProvider(id: string) {
  assertObjectId(id, "NewAPI 渠道 ID 不合法");
  const provider = assertFound(await GenerationProviderConfigModel.findById(id), "NewAPI 渠道不存在");
  if (provider.provider !== "newapi") {
    throw new ApiError(400, "NEWAPI_PROVIDER_REQUIRED", "该渠道不是 NewAPI 类型");
  }
  return provider;
}

async function saveNewApiHealth(provider: any, isOk: boolean) {
  provider.healthStatus = isOk ? "ok" : "degraded";
  await provider.save();
}

async function assertPaymentProvider(id: string) {
  assertObjectId(id, "支付渠道 ID 不合法");
  return assertFound(await PaymentProviderConfigModel.findById(id), "支付渠道不存在");
}

const handleNewApiProviderTest = asyncHandler(async (req, res) => {
  const body = newApiProviderTestBodySchema.parse(req.body || {});
  const provider = await assertNewApiProvider(req.params.id);
  const before = provider.toObject();
  const result = await testNewApiProviderConfig(provider, body);
  await saveNewApiHealth(provider, result.ok);
  await writeAudit(req, "test", newApiProviderAdminModule(req), provider._id.toString(), result, before);
  ok(res, result);
});

const handleNewApiProviderModelTest = asyncHandler(async (req, res) => {
  const body = newApiProviderModelTestBodySchema.parse(req.body || {});
  const provider = await assertNewApiProvider(req.params.id);
  const before = provider.toObject();
  const result = body.dryRun === false
    ? await runNewApiGenerationWithProvider({
      taskId: `admin-test-${Date.now()}`,
      toolKey: body.toolKey || "admin-newapi-test",
      prompt: body.prompt,
      params: {
        ratio: "1:1",
        ...(body.params || {}),
        ...(body.model ? { model: body.model } : {})
      },
      resultCount: 1
    }, provider)
    : await testNewApiProviderConfig(provider, body);

  await saveNewApiHealth(provider, result.ok);
  await writeAudit(
    req,
    body.dryRun === false ? "test_model" : "test_model_preview",
    newApiProviderAdminModule(req),
    provider._id.toString(),
    result,
    before
  );
  ok(res, result);
});

const handleNewApiProviderReorder = asyncHandler(async (req, res) => {
  const body = newApiProviderReorderBodySchema.parse(req.body || {});
  const items: Array<{ id?: string; key?: string; sort?: number }> = body.items?.length
    ? body.items
    : (body.ids || []).map((id, index) => ({ id, sort: (index + 1) * 10 }));

  if (!items.length) {
    throw new ApiError(400, "NEWAPI_REORDER_EMPTY", "请提交需要排序的 NewAPI 渠道");
  }

  let matchedCount = 0;
  let modifiedCount = 0;
  for (const [index, item] of items.entries()) {
    const sort = item.sort ?? (index + 1) * 10;
    let filter: Record<string, unknown>;
    if (item.id) {
      filter = { _id: assertObjectId(item.id, "NewAPI 渠道 ID 不合法"), provider: "newapi" };
    } else if (item.key) {
      filter = { key: item.key, provider: "newapi" };
    } else {
      throw new ApiError(400, "NEWAPI_REORDER_ITEM_INVALID", "排序项必须包含 id 或 key");
    }
    const result = await GenerationProviderConfigModel.updateOne(filter, { sort });
    matchedCount += result.matchedCount;
    modifiedCount += result.modifiedCount;
  }

  const list = await GenerationProviderConfigModel.find({ provider: "newapi", deletedAt: null })
    .select(listSensitiveProjection)
    .sort({ sort: 1, createdAt: -1 })
    .lean();
  const payload = { matchedCount, modifiedCount, list };
  await writeAudit(req, "reorder", newApiProviderAdminModule(req), undefined, payload);
  ok(res, payload);
});

const handlePaymentProviderTest = asyncHandler(async (req, res) => {
  const body = paymentProviderTestBodySchema.parse(req.body || {});
  const provider = await assertPaymentProvider(req.params.id);
  const before = provider.toObject();
  const result = await testPaymentProviderConfig(provider, body);
  provider.healthStatus = result.ok ? "ok" : "degraded";
  await provider.save();
  await writeAudit(req, "test", "payment-providers", provider._id.toString(), result, before);
  ok(res, result);
});

async function updateWorkflowCaseGovernance(req: any, action: "feature" | "unfeature" | "hide" | "list" | "disable") {
  assertObjectId(req.params.id, "统一案例 ID 不合法");
  const body = workflowCaseGovernanceBodySchema.parse(req.body || {});
  const caseContent = assertFound(
    await CaseContentModel.findOne({ _id: req.params.id, deletedAt: null }),
    "统一案例不存在"
  ) as any;
  const before = caseContent.toObject();
  if (action === "feature") {
    caseContent.featured = true;
  } else if (action === "unfeature") {
    caseContent.featured = false;
  } else if (action === "hide") {
    caseContent.visibility = "hidden";
    caseContent.listingStatus = "hidden";
    caseContent.public = false;
  } else if (action === "list") {
    caseContent.visibility = "listed";
    caseContent.listingStatus = "listed";
    caseContent.public = true;
    caseContent.disabledReason = "";
  } else if (action === "disable") {
    caseContent.visibility = "disabled";
    caseContent.listingStatus = "disabled";
    caseContent.public = false;
    caseContent.disabledReason = body.disabledReason || caseContent.disabledReason || "管理员禁用该统一案例";
  }
  await caseContent.save();

  if (caseContent.workflowVersionId && ["hide", "list", "disable"].includes(action)) {
    await WorkflowVersionModel.updateOne(
      { _id: caseContent.workflowVersionId },
      {
        visibility: caseContent.visibility,
        ...(action === "disable"
          ? { disabledReason: caseContent.disabledReason }
          : action === "list"
            ? { disabledReason: "" }
            : {})
      }
    );
  }
  await syncCaseContentSourceState(caseContent);

  await writeAudit(req, `workflow_case_${action}`, "case-contents", req.params.id, sanitizeAdminResource("case-contents", caseContent), before);
  return caseContent;
}

adminRouter.post(
  "/auth/login",
  adminAuthRateLimit,
  asyncHandler(async (req, res) => {
    const body = z.object({ account: z.string(), password: z.string() }).parse(req.body);
    const result = await loginAdmin(body.account, body.password);
    ok(res, result);
  })
);

adminRouter.post("/auth/refresh", adminAuthRateLimit, asyncHandler(async (req, res) => {
  const body = z.object({ refreshToken: z.string() }).parse(req.body);
  const result = await refreshAuthSession(body.refreshToken);
  if (result.user.role !== "super_admin") {
    throw new ApiError(403, "ADMIN_REQUIRED", "无权访问管理后台");
  }
  ok(res, result);
}));

adminRouter.post("/auth/logout", requireAdmin, asyncHandler(async (req, res) => {
  const body = z.object({ refreshToken: z.string().optional() }).parse(req.body || {});
  await revokeAuthSession({ refreshToken: body.refreshToken, sessionId: req.auth?.sessionId });
  ok(res, true);
}));

adminRouter.get("/auth/me", requireAdmin, asyncHandler(async (req, res) => {
  const admin = assertFound(
    await UserModel.findOne({
      _id: req.auth!.objectId,
      role: "super_admin",
      status: "active",
      deletedAt: null
    }).select(listSensitiveProjection).lean(),
    "管理员不存在或已停用"
  );
  ok(res, { admin: toAdminUser(admin) });
}));

adminRouter.get("/dashboard/summary", requireAdmin, asyncHandler(async (_req, res) => {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const [
    users,
    todayUsers,
    activeTasks,
    failedTasks,
    works,
    galleryWorks,
    pendingPayments
  ] = await Promise.all([
    UserModel.countDocuments({ role: "user", deletedAt: null }),
    UserModel.countDocuments({ role: "user", createdAt: { $gte: start }, deletedAt: null }),
    GenerationTaskModel.countDocuments({ status: { $in: ["queued", "processing"] }, deletedAt: null }),
    GenerationTaskModel.countDocuments({ status: "failed", deletedAt: null }),
    WorkModel.countDocuments({ deletedAt: null }),
    WorkModel.countDocuments({ galleryVisible: true, galleryStatus: "published", deletedAt: null }),
    PaymentOrderModel.countDocuments({ status: "pending", deletedAt: null })
  ]);
  ok(res, {
    users,
    todayUsers,
    activeTasks,
    failedTasks,
    works,
    galleryWorks,
    pendingPayments,
    health: "ok"
  });
}));

adminRouter.get("/dashboard/charts", requireAdmin, asyncHandler(async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days || 7), 7), 30);
  const [registrations, generations, payments, works] = await Promise.all([
    dailyAggregate(UserModel, { days, match: { role: "user", deletedAt: null } }),
    dailyAggregate(GenerationTaskModel, { days, match: { deletedAt: null } }),
    dailyAggregate(PaymentOrderModel, { days, match: { status: "paid", deletedAt: null }, sumField: "amount" }),
    dailyAggregate(WorkModel, { days, match: { deletedAt: null } })
  ]);
  ok(res, {
    days,
    registrations,
    generations,
    payments,
    works,
    exportPngSupported: true
  });
}));

adminRouter.post("/dashboard/charts/export-png", requireAdmin, asyncHandler(async (req, res) => {
  const body = dashboardChartExportBodySchema.parse(req.body || {});
  created(res, await createQueuedDashboardChartExportTask(req, body));
}));

adminRouter.get("/users/:id/identities", requireAdmin, asyncHandler(async (req, res) => {
  const user: any = await assertUserForIdentity(req.params.id);
  const query: Record<string, unknown> = { userId: user._id };
  if (req.query.includeDeleted !== "true") {
    query.deletedAt = null;
  }
  const list = await AuthIdentityModel.find(query).select(listSensitiveProjection).sort({ createdAt: -1 }).lean();
  ok(res, {
    user: toAdminUser(user),
    primaryIdentityId: user.primaryIdentityId?.toString?.() || null,
    list: list.map(toAdminIdentity)
  });
}));

adminRouter.post("/users/:id/identities", requireAdmin, asyncHandler(async (req, res) => {
  const body = createIdentityBodySchema.parse(req.body);
  const result = await bindIdentityToUser(req, req.params.id, body);
  created(res, {
    user: toAdminUser(result.user),
    identity: toAdminIdentity(result.identity)
  });
}));

adminRouter.patch("/users/:id/identities/:identityId", requireAdmin, asyncHandler(async (req, res) => {
  const body = patchIdentityBodySchema.parse(req.body);
  const identity = await assertIdentityForUser(req.params.id, req.params.identityId);
  const updated = await updateIdentity(req, identity, body);
  ok(res, toAdminIdentity(updated));
}));

adminRouter.delete("/users/:id/identities/:identityId", requireAdmin, asyncHandler(async (req, res) => {
  const identity = await assertIdentityForUser(req.params.id, req.params.identityId);
  const result = await removeIdentity(req, identity);
  ok(res, {
    user: toAdminUser(result.user),
    identity: toAdminIdentity(result.identity)
  });
}));

adminRouter.post("/users/:id/identities/:identityId/restore", requireAdmin, asyncHandler(async (req, res) => {
  const body = z.object({ setPrimary: z.boolean().default(false) }).parse(req.body || {});
  const identity = await assertIdentityForUser(req.params.id, req.params.identityId);
  const result = await restoreIdentity(req, identity, body.setPrimary);
  ok(res, {
    user: toAdminUser(result.user),
    identity: toAdminIdentity(result.identity)
  });
}));

adminRouter.post("/users/:id/identities/:identityId/set-primary", requireAdmin, asyncHandler(async (req, res) => {
  const user: any = await assertUserForIdentity(req.params.id);
  const identity = await assertIdentityForUser(req.params.id, req.params.identityId, false);
  const before = toAdminUser(user);
  user.primaryIdentityId = identity._id;
  await user.save();
  await writeAudit(req, "identity_set_primary", "users", req.params.id, {
    user: toAdminUser(user),
    identity: toAdminIdentity(identity)
  }, before);
  ok(res, {
    user: toAdminUser(user),
    identity: toAdminIdentity(identity)
  });
}));

adminRouter.post("/auth-identities", requireAdmin, asyncHandler(async (req, res) => {
  const body = createIdentityBodySchema.parse(req.body);
  if (!body.userId) {
    throw new ApiError(400, "USER_ID_REQUIRED", "创建登录身份时必须指定用户 ID");
  }
  const result = await bindIdentityToUser(req, body.userId, body);
  created(res, {
    user: toAdminUser(result.user),
    identity: toAdminIdentity(result.identity)
  });
}));

adminRouter.get("/auth-identities/:id", requireAdmin, asyncHandler(async (req, res) => {
  const identity = await assertIdentityById(req.params.id);
  ok(res, toAdminIdentity(identity));
}));

adminRouter.patch("/auth-identities/:id", requireAdmin, asyncHandler(async (req, res) => {
  const body = patchIdentityBodySchema.parse(req.body);
  const identity = await assertIdentityById(req.params.id);
  const updated = await updateIdentity(req, identity, body);
  ok(res, toAdminIdentity(updated));
}));

adminRouter.delete("/auth-identities/:id", requireAdmin, asyncHandler(async (req, res) => {
  const identity = await assertIdentityById(req.params.id);
  const result = await removeIdentity(req, identity);
  ok(res, {
    user: toAdminUser(result.user),
    identity: toAdminIdentity(result.identity)
  });
}));

adminRouter.post("/auth-identities/:id/restore", requireAdmin, asyncHandler(async (req, res) => {
  const body = z.object({ setPrimary: z.boolean().default(false) }).parse(req.body || {});
  const identity = await assertIdentityById(req.params.id);
  const result = await restoreIdentity(req, identity, body.setPrimary);
  ok(res, {
    user: toAdminUser(result.user),
    identity: toAdminIdentity(result.identity)
  });
}));

adminRouter.post("/auth-identities/:id/set-primary", requireAdmin, asyncHandler(async (req, res) => {
  const identity = await assertIdentityById(req.params.id, false);
  const user: any = await assertUserForIdentity(identity.userId.toString());
  const before = toAdminUser(user);
  user.primaryIdentityId = identity._id;
  await user.save();
  await writeAudit(req, "identity_set_primary", "auth-identities", identity._id.toString(), {
    user: toAdminUser(user),
    identity: toAdminIdentity(identity)
  }, before);
  ok(res, {
    user: toAdminUser(user),
    identity: toAdminIdentity(identity)
  });
}));

adminRouter.post("/users/:id/credits-adjust", requireAdmin, asyncHandler(async (req, res) => {
  const body = z.object({ amount: z.number(), reason: z.string().default("admin_adjust") }).parse(req.body);
  const transaction = await adjustCredits({
    userId: req.params.id as any,
    type: "adjust",
    amount: body.amount,
    reason: body.reason,
    operatorId: req.auth!.objectId
  });
  await writeAudit(req, "credits_adjust", "users", req.params.id, { amount: body.amount });
  created(res, transaction);
}));

adminRouter.post("/generation-tasks/:id/retry", requireAdmin, asyncHandler(async (req, res) => {
  const task = assertFound(await GenerationTaskModel.findById(req.params.id), "生成任务不存在");
  if (task.status !== "failed") {
    throw new ApiError(400, "TASK_NOT_RETRYABLE", "仅失败任务可重试");
  }
  const before = task.toObject();
  const result = await retryGenerationTask(task._id);
  await writeAudit(req, "retry", "generation-tasks", req.params.id, result, before);
  ok(res, result);
}));

adminRouter.post("/generation-tasks/:id/sync", requireAdmin, asyncHandler(async (req, res) => {
  const task = assertFound(await GenerationTaskModel.findById(req.params.id), "生成任务不存在");
  await writeAudit(req, "sync", "generation-tasks", req.params.id, task);
  ok(res, task);
}));

adminRouter.post("/generation-tasks/:id/cancel", requireAdmin, asyncHandler(async (req, res) => {
  const task = assertFound(
    await GenerationTaskModel.findOne({ _id: req.params.id, status: { $in: ["queued", "processing"] }, deletedAt: null }),
    "任务不可取消"
  );
  const before = task.toObject();
  task.status = "canceled";
  task.finishedAt = new Date();
  task.processingStartedAt = undefined;
  await task.save();
  await WorkModel.updateOne(
    { generationTaskId: task._id },
    { $set: { status: "canceled", failureReason: "管理员取消任务" } }
  );
  await rollbackTask(task._id, "generation_canceled_by_admin");
  await writeAudit(req, "cancel", "generation-tasks", req.params.id, task, before);
  ok(res, task);
}));

adminRouter.post("/gallery-works/:id/feature", requireAdmin, asyncHandler(async (req, res) => {
  const work = assertFound(await WorkModel.findByIdAndUpdate(req.params.id, { galleryFeatured: true }, { new: true }), "作品不存在");
  await syncWorkCaseContent(work);
  await writeAudit(req, "feature", "gallery-works", req.params.id, work);
  ok(res, work);
}));

adminRouter.post("/gallery-works/:id/unfeature", requireAdmin, asyncHandler(async (req, res) => {
  const work = assertFound(await WorkModel.findByIdAndUpdate(req.params.id, { galleryFeatured: false }, { new: true }), "作品不存在");
  await syncWorkCaseContent(work);
  await writeAudit(req, "unfeature", "gallery-works", req.params.id, work);
  ok(res, work);
}));

adminRouter.post("/gallery-works/:id/hide", requireAdmin, asyncHandler(async (req, res) => {
  const work = assertFound(await WorkModel.findByIdAndUpdate(req.params.id, { galleryStatus: "hidden", galleryVisible: false }, { new: true }), "作品不存在");
  await syncWorkCaseContent(work);
  await writeAudit(req, "hide", "gallery-works", req.params.id, work);
  ok(res, work);
}));

adminRouter.post("/gallery-works/:id/restore", requireAdmin, asyncHandler(async (req, res) => {
  const work = assertFound(await WorkModel.findByIdAndUpdate(req.params.id, { galleryStatus: "published", galleryVisible: true }, { new: true }), "作品不存在");
  await syncWorkCaseContent(work);
  await writeAudit(req, "restore", "gallery-works", req.params.id, work);
  ok(res, work);
}));

adminRouter.post("/case-contents/:id/feature", requireAdmin, asyncHandler(async (req, res) => {
  const caseContent = await updateWorkflowCaseGovernance(req, "feature");
  ok(res, sanitizeAdminResource("case-contents", caseContent));
}));

adminRouter.post("/case-contents/:id/unfeature", requireAdmin, asyncHandler(async (req, res) => {
  const caseContent = await updateWorkflowCaseGovernance(req, "unfeature");
  ok(res, sanitizeAdminResource("case-contents", caseContent));
}));

adminRouter.post("/case-contents/:id/hide", requireAdmin, asyncHandler(async (req, res) => {
  const caseContent = await updateWorkflowCaseGovernance(req, "hide");
  ok(res, sanitizeAdminResource("case-contents", caseContent));
}));

adminRouter.post("/case-contents/:id/list", requireAdmin, asyncHandler(async (req, res) => {
  const caseContent = await updateWorkflowCaseGovernance(req, "list");
  ok(res, sanitizeAdminResource("case-contents", caseContent));
}));

adminRouter.post("/case-contents/:id/disable", requireAdmin, asyncHandler(async (req, res) => {
  const caseContent = await updateWorkflowCaseGovernance(req, "disable");
  ok(res, sanitizeAdminResource("case-contents", caseContent));
}));

adminRouter.post("/payment-providers/:id/test", requireAdmin, handlePaymentProviderTest);

const acquiringSettingBodySchema = z.object({
  id: z.string().optional(),
  key: z.string().trim().min(1).default("active-crypto-bridge"),
  chain: z.string().trim().min(1),
  chainName: z.string().trim().min(1).optional(),
  token: z.string().trim().min(1),
  receiveAddress: z.string().trim().min(4),
  enabled: z.boolean().default(true),
  active: z.boolean().default(true),
  minAmountCents: z.number().optional(),
  maxAmountCents: z.number().optional(),
  priority: z.number().optional(),
  sort: z.number().optional(),
  remark: z.string().optional()
});

type CryptoAcquiringState = {
  _id?: unknown;
  active?: boolean | null;
  enabled?: boolean | null;
};

const cryptoAcquiringEffectiveActiveQuery = {
  bridgeProvider: "crypto_bridge",
  active: true,
  enabled: true,
  deletedAt: null
};

function isEffectiveActiveCryptoAcquiring(value: CryptoAcquiringState) {
  return value.active === true && value.enabled === true;
}

function normalizeCryptoAcquiringChain(value: unknown) {
  const normalized = String(value || "").trim().toLowerCase();
  const aliases: Record<string, string> = {
    trc20: "tron",
    tron: "tron",
    eth: "ethereum",
    erc20: "ethereum",
    ethereum: "ethereum",
    bnb: "bsc",
    "bnb smart chain": "bsc",
    bsc: "bsc",
    bep20: "bsc",
    matic: "polygon",
    polygon: "polygon",
    arbitrum: "arbitrum",
    "arbitrum one": "arbitrum",
    arb: "arbitrum",
    base: "base",
    sol: "solana",
    solana: "solana",
    ton: "ton"
  };
  return aliases[normalized] || normalized;
}

function withCryptoBridgeAcquiringDefaults(body: Record<string, unknown>, current: Record<string, unknown> = {}) {
  const merged = { ...current, ...body };
  const hasRouteInput = Boolean(merged.chain || merged.chainName || merged.token || merged.bridgeCurrency || merged.payCurrency);
  const canonical = hasRouteInput
    ? findCryptoToken(normalizeCryptoAcquiringChain(merged.chain || merged.chainName), String(merged.token || ""))
    : null;
  if (merged.active === true && merged.enabled === true && !String(merged.receiveAddress || "").trim()) {
    throw new ApiError(422, "bridge_receive_address_missing", "启用 active 收单配置必须填写平台最终收款地址", {
      fieldErrors: { receiveAddress: "请填写平台最终收款地址" },
      action: "fix_form"
    });
  }
  return {
    ...body,
    ...(canonical
      ? {
        chain: canonical.chain,
        chainName: canonical.label,
        token: canonical.token,
        bridgeCurrency: canonical.bridgeCurrency,
        payCurrency: canonical.bridgeCurrency
      }
      : {}),
    bridgeProvider: "crypto_bridge",
    confirmationSource: "provider_status"
  };
}

async function reconcileSingleActiveCryptoAcquiringSetting(preferredId?: unknown) {
  let preferred: any = null;
  if (preferredId && mongoose.isValidObjectId(String(preferredId))) {
    preferred = await CryptoAcquiringSettingModel.findOne({
      ...cryptoAcquiringEffectiveActiveQuery,
      _id: preferredId
    }).select("_id").lean();
  }
  if (!preferred) {
    preferred = await CryptoAcquiringSettingModel.findOne(cryptoAcquiringEffectiveActiveQuery)
      .sort({ updatedAt: -1, _id: -1 })
      .select("_id")
      .lean();
  }
  if (!preferred?._id) return;
  await CryptoAcquiringSettingModel.updateMany(
    {
      ...cryptoAcquiringEffectiveActiveQuery,
      _id: { $ne: preferred._id }
    },
    { active: false }
  );
}

async function reconcileAfterCryptoAcquiringChange(setting: CryptoAcquiringState | null | undefined) {
  if (setting && isEffectiveActiveCryptoAcquiring(setting)) {
    await reconcileSingleActiveCryptoAcquiringSetting(setting._id);
  }
}

const agreementDefaultTitles: Record<z.infer<typeof agreementTypeSchema>, string> = {
  user: "seeFactory 用户服务协议",
  privacy: "seeFactory 隐私政策",
  creator: "seeFactory 创作与生成服务条款",
  agent: "seeFactory 代理推广协议"
};

function todayVersion() {
  return new Date().toISOString().slice(0, 10);
}

async function findAdminAgreementByType(type: z.infer<typeof agreementTypeSchema>) {
  return AgreementModel.findOne({ type, deletedAt: null }).sort({
    status: -1,
    publishedAt: -1,
    updatedAt: -1,
    createdAt: -1
  });
}

function agreementPayloadForType(type: z.infer<typeof agreementTypeSchema>, body: unknown) {
  const parsed = agreementBodySchema.parse(body || {});
  if (parsed.type && parsed.type !== type) {
    throw new ApiError(422, "AGREEMENT_TYPE_MISMATCH", "协议类型与路径不一致", {
      fieldErrors: { type: "协议类型必须与路径保持一致" },
      action: "fix_form"
    });
  }
  return {
    ...parsed,
    type
  };
}

async function createAgreementDraft(req: any, type: z.infer<typeof agreementTypeSchema>, body: unknown) {
  const parsed = agreementPayloadForType(type, body);
  const doc = await AgreementModel.create({
    type,
    title: parsed.title || agreementDefaultTitles[type],
    version: parsed.version || todayVersion(),
    contentMarkdown: parsed.contentMarkdown || "# seeFactory 协议文本\n\n请在 Admin 后台补充协议正文。",
    externalUrl: parsed.externalUrl || undefined,
    status: parsed.status === "published" ? "draft" : (parsed.status || "draft"),
    createdBy: req.auth!.objectId,
    updatedBy: req.auth!.objectId
  });
  if (parsed.status === "published") {
    return publishAgreement(req, doc, doc.toObject());
  }
  await writeAudit(req, "create", "agreements", doc._id.toString(), doc);
  return doc;
}

async function updateAgreementDraft(req: any, agreement: any, body: unknown) {
  const parsed = agreementPayloadForType(agreement.type, body);
  const before = agreement.toObject();
  if (parsed.title !== undefined) agreement.title = parsed.title;
  if (parsed.version !== undefined) agreement.version = parsed.version;
  if (parsed.contentMarkdown !== undefined) agreement.contentMarkdown = parsed.contentMarkdown;
  if (parsed.externalUrl !== undefined) agreement.externalUrl = parsed.externalUrl || undefined;
  if (parsed.status && parsed.status !== "published") {
    agreement.status = parsed.status;
    if (parsed.status === "draft") {
      agreement.publishedAt = undefined;
    }
  }
  agreement.updatedBy = req.auth!.objectId;
  await agreement.save();
  if (parsed.status === "published") {
    return publishAgreement(req, agreement, before);
  }
  await writeAudit(req, "update", "agreements", agreement._id.toString(), agreement, before);
  return agreement;
}

async function publishAgreement(req: any, agreement: any, before?: unknown) {
  if (!String(agreement.contentMarkdown || "").trim()) {
    throw new ApiError(422, "AGREEMENT_CONTENT_REQUIRED", "发布协议前必须填写完整正文", {
      fieldErrors: { contentMarkdown: "请填写协议正文" },
      action: "fix_form"
    });
  }
  const previousPublished = await AgreementModel.find({
    type: agreement.type,
    status: "published",
    deletedAt: null,
    _id: { $ne: agreement._id }
  }).select("_id type title version status publishedAt").lean();
  await AgreementModel.updateMany(
    {
      type: agreement.type,
      status: "published",
      deletedAt: null,
      _id: { $ne: agreement._id }
    },
    {
      $set: {
        status: "archived",
        updatedBy: req.auth!.objectId
      }
    }
  );
  agreement.status = "published";
  agreement.publishedAt = new Date();
  agreement.updatedBy = req.auth!.objectId;
  await agreement.save();
  await writeAudit(req, "publish", "agreements", agreement._id.toString(), {
    agreement,
    archivedPreviousPublished: previousPublished
  }, before);
  return agreement;
}

function normalizeAdminInviteCode(value?: string | null) {
  return String(value || "").trim().replace(/\s+/g, "").slice(0, 64);
}

async function assertAgentRelationParties(userId: string, agentId: string) {
  assertObjectId(userId, "用户 ID 不合法");
  assertObjectId(agentId, "代理 ID 不合法");
  const [user, agent] = await Promise.all([
    UserModel.findOne({ _id: userId, role: "user", deletedAt: null }).select("_id nickname status").lean(),
    AgentProfileModel.findOne({ _id: agentId, deletedAt: null }).select("_id userId inviteCode status").lean()
  ]);
  if (!user) {
    throw new ApiError(404, "AGENT_RELATION_USER_NOT_FOUND", "绑定用户不存在");
  }
  if (!agent) {
    throw new ApiError(404, "AGENT_RELATION_AGENT_NOT_FOUND", "代理身份不存在");
  }
  if (String((agent as any).userId) === String((user as any)._id)) {
    throw new ApiError(422, "AGENT_RELATION_SELF_BIND_FORBIDDEN", "不能将用户绑定为自己的代理", {
      fieldErrors: { agentId: "代理身份不能属于被绑定用户本人" },
      action: "fix_form"
    });
  }
  return { user, agent };
}

async function reconcileActiveAgentRelation(userId: unknown, preferredId: unknown, operatorId: unknown) {
  await AgentRelationModel.updateMany(
    {
      userId,
      status: "active",
      deletedAt: null,
      _id: { $ne: preferredId }
    },
    {
      $set: {
        status: "disabled",
        unboundAt: new Date(),
        operatorId
      }
    }
  );
}

async function createAdminAgentRelation(req: any, body: unknown) {
  const parsed = agentRelationCreateBodySchema.parse(body || {});
  const { agent } = await assertAgentRelationParties(parsed.userId, parsed.agentId);
  const inviteCode = normalizeAdminInviteCode(parsed.inviteCode || (agent as any).inviteCode);
  if (parsed.status === "active") {
    const existingActive = await AgentRelationModel.findOne({
      userId: parsed.userId,
      status: "active",
      deletedAt: null
    }).select("_id").lean();
    if (existingActive) {
      throw new ApiError(409, "AGENT_RELATION_ACTIVE_EXISTS", "该用户已存在有效邀请关系，请使用改绑动作", {
        fieldErrors: { userId: "该用户已有 active 邀请关系" },
        action: "fix_form"
      });
    }
  }
  const relation = await AgentRelationModel.create({
    userId: parsed.userId,
    agentId: parsed.agentId,
    inviteCode,
    status: parsed.status,
    boundAt: parsed.status === "active" ? new Date() : undefined,
    unboundAt: parsed.status === "disabled" ? new Date() : undefined,
    operatorId: req.auth!.objectId
  });
  await writeAudit(req, "agent_relation_create", "agent-relations", relation._id.toString(), relation);
  return relation;
}

async function updateAdminAgentRelation(req: any, relation: any, body: unknown) {
  const parsed = agentRelationPatchBodySchema.parse(body || {});
  const before = relation.toObject();
  const nextUserId = parsed.userId || relation.userId.toString();
  const nextAgentId = parsed.agentId || relation.agentId.toString();
  const nextStatus = parsed.status || relation.status;
  const { agent } = await assertAgentRelationParties(nextUserId, nextAgentId);

  relation.userId = nextUserId;
  relation.agentId = nextAgentId;
  if (parsed.inviteCode !== undefined || parsed.agentId) {
    relation.inviteCode = normalizeAdminInviteCode(parsed.inviteCode || (agent as any).inviteCode);
  }
  if (parsed.status) {
    relation.status = parsed.status;
  }
  if (nextStatus === "active") {
    relation.deletedAt = null;
    relation.deletedBy = null;
    relation.boundAt = relation.boundAt || new Date();
    relation.unboundAt = undefined;
  } else if (nextStatus === "disabled" && before.status === "active") {
    relation.unboundAt = new Date();
  }
  relation.operatorId = req.auth!.objectId;
  if (relation.status === "active") {
    await reconcileActiveAgentRelation(relation.userId, relation._id, req.auth!.objectId);
  }
  await relation.save();
  await writeAudit(req, "agent_relation_update", "agent-relations", relation._id.toString(), relation, before);
  return relation;
}

async function unbindAdminAgentRelation(req: any, relation: any) {
  const before = relation.toObject();
  relation.status = "disabled";
  relation.unboundAt = new Date();
  relation.operatorId = req.auth!.objectId;
  await relation.save();
  await writeAudit(req, "agent_relation_unbind", "agent-relations", relation._id.toString(), relation, before);
  return relation;
}

async function rebindAdminAgentRelation(req: any, relation: any, body: unknown) {
  const parsed = agentRelationRebindBodySchema.parse(body || {});
  const before = relation.toObject();
  const { agent } = await assertAgentRelationParties(relation.userId.toString(), parsed.agentId);
  relation.agentId = parsed.agentId;
  relation.inviteCode = normalizeAdminInviteCode(parsed.inviteCode || (agent as any).inviteCode);
  relation.status = "active";
  relation.deletedAt = null;
  relation.deletedBy = null;
  relation.boundAt = new Date();
  relation.unboundAt = undefined;
  relation.operatorId = req.auth!.objectId;
  await reconcileActiveAgentRelation(relation.userId, relation._id, req.auth!.objectId);
  await relation.save();
  await writeAudit(req, "agent_relation_rebind", "agent-relations", relation._id.toString(), relation, before);
  return relation;
}

adminRouter.get("/payment/acquiring-setting", requireAdmin, asyncHandler(async (_req, res) => {
  const setting = await CryptoAcquiringSettingModel.findOne({
    bridgeProvider: "crypto_bridge",
    active: true,
    enabled: true,
    deletedAt: null
  }).sort({ updatedAt: -1 }).lean();
  ok(res, {
    bridgeProvider: "crypto_bridge",
    confirmationSource: "provider_status",
    setting
  });
}));

adminRouter.put("/payment/acquiring-setting", requireAdmin, asyncHandler(async (req, res) => {
  const body = acquiringSettingBodySchema.parse(req.body || {});
  const before = (body.id && mongoose.isValidObjectId(body.id)
    ? await CryptoAcquiringSettingModel.findById(body.id).lean()
    : await CryptoAcquiringSettingModel.findOne({ key: body.key, deletedAt: null }).lean()) as any;
  const canonical = findCryptoToken(normalizeCryptoAcquiringChain(body.chain), body.token);
  const payload = {
    key: body.key,
    bridgeProvider: "crypto_bridge",
    chain: canonical.chain,
    chainName: canonical.label,
    token: canonical.token,
    bridgeCurrency: canonical.bridgeCurrency,
    payCurrency: canonical.bridgeCurrency,
    receiveAddress: body.receiveAddress,
    enabled: body.enabled,
    active: body.active,
    minAmountCents: body.minAmountCents,
    maxAmountCents: body.maxAmountCents,
    priority: body.priority,
    sort: body.sort,
    remark: body.remark,
    confirmationSource: "provider_status"
  };
  const setting = (before?._id
    ? await CryptoAcquiringSettingModel.findByIdAndUpdate(before._id, payload, { new: true })
    : await CryptoAcquiringSettingModel.create(payload)) as any;
  await reconcileAfterCryptoAcquiringChange(setting);
  await writeAudit(req, before ? "update" : "create", "payment/acquiring-setting", setting._id.toString(), setting, before);
  ok(res, setting);
}));

adminRouter.get("/payment/acquiring-settings", requireAdmin, asyncHandler(async (_req, res) => {
  const list = await CryptoAcquiringSettingModel.find({ bridgeProvider: "crypto_bridge", deletedAt: null }).sort({ active: -1, sort: 1, priority: -1 }).lean();
  ok(res, {
    bridgeProvider: "crypto_bridge",
    confirmationSource: "provider_status",
    list
  });
}));

adminRouter.post("/payment/acquiring-settings", requireAdmin, asyncHandler(async (req, res) => {
  const body = z.object({
    key: z.string(),
    chainName: z.string(),
    token: z.string(),
    payCurrency: z.string().optional(),
    active: z.boolean().optional(),
    enabled: z.boolean().optional(),
    receiveAddress: z.string().optional(),
    sort: z.number().optional(),
    priority: z.number().optional(),
    minAmountCents: z.number().optional(),
    maxAmountCents: z.number().optional()
  }).parse(req.body);
  const setting = await CryptoAcquiringSettingModel.create({
    ...withCryptoBridgeAcquiringDefaults(body),
    healthStatus: "unknown"
  });
  await reconcileAfterCryptoAcquiringChange(setting);
  await writeAudit(req, "create", "payment/acquiring-settings", setting._id.toString(), setting);
  created(res, setting);
}));

adminRouter.patch("/payment/acquiring-settings/:id", requireAdmin, asyncHandler(async (req, res) => {
  const before = await CryptoAcquiringSettingModel.findById(req.params.id).lean() as Record<string, unknown> | null;
  const setting = assertFound(
    await CryptoAcquiringSettingModel.findByIdAndUpdate(
      req.params.id,
      withCryptoBridgeAcquiringDefaults(req.body || {}, before || {}),
      { new: true }
    ),
    "Crypto 收单配置不存在"
  );
  await reconcileAfterCryptoAcquiringChange(setting);
  await writeAudit(req, "update", "payment/acquiring-settings", req.params.id, setting, before);
  ok(res, setting);
}));

adminRouter.get("/payment/crypto-orders", requireAdmin, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const query = buildQueryFromParams(req.query, "payment/crypto-orders");
  const sort = buildSortFromParams(req.query);
  const [list, total] = await Promise.all([
    CryptoPaymentModel.find(query).sort(sort).skip(skip).limit(pageSize).lean(),
    CryptoPaymentModel.countDocuments(query)
  ]);
  paged(res, list.map((item) => sanitizeAdminResource("payment/crypto-orders", item)), page, pageSize, total);
}));

adminRouter.get("/payment/crypto-orders/:id", requireAdmin, asyncHandler(async (req, res) => {
  ok(res, assertFound(await CryptoPaymentModel.findById(req.params.id), "Crypto 订单不存在"));
}));

adminRouter.post("/payment/crypto-orders/:id/sync", requireAdmin, asyncHandler(async (req, res) => {
  const before = await CryptoPaymentModel.findById(req.params.id).lean();
  const result = await syncCryptoPaymentStatus(req.params.id);
  await writeAudit(req, "sync", "payment/crypto-orders", req.params.id, result, before);
  ok(res, result);
}));

adminRouter.get("/crypto-payments", requireAdmin, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const query = buildQueryFromParams(req.query, "crypto-payments");
  const sort = buildSortFromParams(req.query);
  const [list, total] = await Promise.all([
    CryptoPaymentModel.find(query).sort(sort).skip(skip).limit(pageSize).lean(),
    CryptoPaymentModel.countDocuments(query)
  ]);
  paged(res, list.map((item) => sanitizeAdminResource("crypto-payments", item)), page, pageSize, total);
}));

adminRouter.get("/crypto-payments/:id", requireAdmin, asyncHandler(async (req, res) => {
  ok(res, assertFound(await CryptoPaymentModel.findById(req.params.id), "Crypto 订单不存在"));
}));

adminRouter.post("/crypto-payments/:id/sync", requireAdmin, asyncHandler(async (req, res) => {
  const before = await CryptoPaymentModel.findById(req.params.id).lean();
  const result = await syncCryptoPaymentStatus(req.params.id);
  await writeAudit(req, "sync", "crypto-payments", req.params.id, result, before);
  ok(res, result);
}));

adminRouter.get("/wallet-withdrawals", requireAdmin, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const query = buildQueryFromParams(req.query, "wallet-withdrawals");
  const sort = buildSortFromParams(req.query);
  const [list, total] = await Promise.all([
    WalletWithdrawalModel.find(query).sort(sort).skip(skip).limit(pageSize).lean(),
    WalletWithdrawalModel.countDocuments(query)
  ]);
  paged(res, list, page, pageSize, total);
}));

adminRouter.get("/wallet-withdrawals/:id", requireAdmin, asyncHandler(async (req, res) => {
  ok(res, assertFound(await WalletWithdrawalModel.findById(req.params.id), "提现申请不存在"));
}));

adminRouter.patch("/wallet-withdrawals/:id", requireAdmin, asyncHandler(async (req, res) => {
  throwWalletWithdrawalClosed();
}));

adminRouter.get("/payment/telegram-stars-orders", requireAdmin, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const query = buildQueryFromParams(req.query, "payment/telegram-stars-orders");
  const sort = buildSortFromParams(req.query);
  const [list, total] = await Promise.all([
    TelegramStarsPaymentModel.find(query).sort(sort).skip(skip).limit(pageSize).lean(),
    TelegramStarsPaymentModel.countDocuments(query)
  ]);
  paged(res, list, page, pageSize, total);
}));

adminRouter.get("/payment/telegram-stars-orders/:id", requireAdmin, asyncHandler(async (req, res) => {
  ok(res, assertFound(await TelegramStarsPaymentModel.findById(req.params.id), "Telegram Stars 订单不存在"));
}));

adminRouter.post("/payment/telegram-stars-orders/:id/sync", requireAdmin, asyncHandler(async (req, res) => {
  const order = assertFound(await TelegramStarsPaymentModel.findById(req.params.id), "Telegram Stars 订单不存在");
  await writeAudit(req, "sync", "payment/telegram-stars-orders", req.params.id, order);
  ok(res, order);
}));

adminRouter.post("/payment-orders/:id/mark-paid", requireAdmin, asyncHandler(async (req, res) => {
  const body = z.object({
    providerTradeNo: z.string().trim().max(200).optional()
  }).parse(req.body || {});
  const before = await PaymentOrderModel.findById(req.params.id).lean();
  const result = await adminMarkPaymentOrderPaid({
    paymentOrderId: req.params.id,
    providerTradeNo: body.providerTradeNo,
    operatorId: req.auth!.objectId
  });
  await writeAudit(req, "mark_paid", "payment-orders", req.params.id, result, before);
  ok(res, result);
}));

adminRouter.post("/payment-orders/:id/close", requireAdmin, asyncHandler(async (req, res) => {
  const before = await PaymentOrderModel.findById(req.params.id).lean();
  const result = await adminUpdatePaymentOrderStatus({
    paymentOrderId: req.params.id,
    status: "closed",
    operatorId: req.auth!.objectId
  });
  await writeAudit(req, "close", "payment-orders", req.params.id, result, before);
  ok(res, result);
}));

adminRouter.post("/payment-orders/:id/mark-failed", requireAdmin, asyncHandler(async (req, res) => {
  const before = await PaymentOrderModel.findById(req.params.id).lean();
  const result = await adminUpdatePaymentOrderStatus({
    paymentOrderId: req.params.id,
    status: "failed",
    operatorId: req.auth!.objectId
  });
  await writeAudit(req, "mark_failed", "payment-orders", req.params.id, result, before);
  ok(res, result);
}));

adminRouter.get("/bootstrap-configs/preview", requireAdmin, asyncHandler(async (_req, res) => {
  ok(res, await previewSeed());
}));

adminRouter.post("/bootstrap-configs/import", requireAdmin, asyncHandler(async (req, res) => {
  const result = await importSeed();
  await writeAudit(req, "import", "bootstrap-configs", undefined, result);
  ok(res, result);
}));

adminRouter.get("/audit-logs", requireAdmin, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const [list, total] = await Promise.all([
    AuditLogModel.find({}).sort({ createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    AuditLogModel.countDocuments({})
  ]);
  paged(res, list, page, pageSize, total);
}));

adminRouter.get("/export-tasks/:id/download", requireAdmin, asyncHandler(async (req, res) => {
  const task = assertFound(await ExportTaskModel.findById(req.params.id), "导出任务不存在");
  if (task.status !== "success") {
    throw new ApiError(
      409,
      task.status === "failed" ? "EXPORT_TASK_FAILED" : "EXPORT_TASK_NOT_READY",
      task.status === "failed" ? (task.failureReason || "导出任务失败") : "导出任务尚未完成，请稍后重试",
      {
        retryable: task.status !== "failed",
        action: task.status === "failed" ? "contact_support" : "retry",
        fieldErrors: task.failureReason ? { exportTask: task.failureReason } : undefined
      }
    );
  }
  if (task.fileUrl && /^https?:\/\//.test(task.fileUrl)) {
    const download = resolveDownloadUrl({
      url: task.fileUrl,
      ossKey: task.ossKey
    });
    if (!download.url) {
      throw new ApiError(500, "EXPORT_DOWNLOAD_URL_EMPTY", "导出文件下载地址为空");
    }
    res.redirect(download.url);
    return;
  }
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  if (task.module === "dashboard-charts" && task.contentType === "image/png") {
    const { chart, days, png } = await renderDashboardChartExport((task.filters || {}) as Record<string, unknown>);
    res.setHeader("content-type", "image/png");
    res.setHeader("content-disposition", `attachment; filename="seefactory-dashboard-${chart}-${days}d-${timestamp}.png"`);
    res.send(png);
    return;
  }
  const model = getModel(task.module);
  const filters = (task.filters || {}) as Record<string, unknown>;
  const query = buildQueryFromParams(filters, task.module);
  const rows = await model.find(query).sort(buildSortFromParams(filters)).lean();
  const csv = toCsv(rows.map((row) => sanitizeAdminResource(task.module, row)) as Record<string, unknown>[]);
  res.setHeader("content-type", "text/csv; charset=utf-8");
  res.setHeader("content-disposition", `attachment; filename="seefactory-${exportFileStem(task.module)}-${timestamp}.csv"`);
  res.send(csv);
}));

adminRouter.post("/export-tasks", requireAdmin, asyncHandler(async (req, res) => {
  const body = z.object({
    module: z.string(),
    filters: z.record(z.unknown()).optional(),
    ids: z.array(z.string()).optional()
  }).parse(req.body);
  created(res, await createQueuedAdminExportTask(req, body.module, body.filters || {}, body.ids || []));
}));

adminRouter.get("/admin-users", requireAdmin, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const query = buildQueryFromParams(req.query, "users");
  const finalQuery = { ...query, role: "super_admin" };
  const [list, total] = await Promise.all([
    UserModel.find(finalQuery).select(listSensitiveProjection).sort({ createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    UserModel.countDocuments(finalQuery)
  ]);
  paged(res, list.map(toAdminUser), page, pageSize, total);
}));

adminRouter.post("/admin-users", requireAdmin, asyncHandler(async (req, res) => {
  const body = z.object({
    account: z.string().min(3),
    password: z.string().min(8),
    nickname: z.string().min(1).default("超级管理员"),
    email: z.string().email().optional(),
    status: z.enum(["active", "disabled"]).default("active")
  }).parse(req.body);
  const exists = await UserModel.exists({
    role: "super_admin",
    deletedAt: null,
    $or: [{ account: body.account }, ...(body.email ? [{ email: body.email }] : [])]
  });
  if (exists) {
    throw new ApiError(409, "ADMIN_ACCOUNT_EXISTS", "管理员账号或邮箱已存在");
  }
  const doc = await UserModel.create({
    role: "super_admin",
    account: body.account,
    email: body.email,
    nickname: body.nickname,
    status: body.status,
    passwordHash: await hashPassword(body.password)
  });
  await writeAudit(req, "create", "admin-users", doc._id.toString(), toAdminUser(doc));
  created(res, toAdminUser(doc));
}));

adminRouter.patch("/admin-users/:id", requireAdmin, asyncHandler(async (req, res) => {
  const body = z.object({
    account: z.string().min(3).optional(),
    password: z.string().min(8).optional(),
    nickname: z.string().min(1).optional(),
    email: z.string().email().nullable().optional(),
    status: z.enum(["active", "disabled"]).optional()
  }).parse(req.body);
  const before = await UserModel.findOne({ _id: req.params.id, role: "super_admin" }).select(listSensitiveProjection).lean();
  if (!before) {
    throw new ApiError(404, "ADMIN_USER_NOT_FOUND", "管理员不存在");
  }
  if (body.account || body.email) {
    const exists = await UserModel.exists({
      _id: { $ne: req.params.id },
      role: "super_admin",
      deletedAt: null,
      $or: [
        ...(body.account ? [{ account: body.account }] : []),
        ...(body.email ? [{ email: body.email }] : [])
      ]
    });
    if (exists) {
      throw new ApiError(409, "ADMIN_ACCOUNT_EXISTS", "管理员账号或邮箱已存在");
    }
  }
  const update: Record<string, unknown> = { ...body };
  delete update.password;
  if (body.password) {
    update.passwordHash = await hashPassword(body.password);
  }
  const doc = assertFound(
    await UserModel.findOneAndUpdate({ _id: req.params.id, role: "super_admin" }, update, { new: true }).select(listSensitiveProjection),
    "管理员不存在"
  );
  await writeAudit(req, "update", "admin-users", req.params.id, toAdminUser(doc), before);
  ok(res, toAdminUser(doc));
}));

adminRouter.delete("/admin-users/:id", requireAdmin, asyncHandler(async (req, res) => {
  const doc = assertFound(
    await UserModel.findOneAndUpdate(
      { _id: req.params.id, role: "super_admin" },
      { deletedAt: new Date(), deletedBy: req.auth!.objectId, status: "deleted" },
      { new: true }
    ).select(listSensitiveProjection),
    "管理员不存在"
  );
  await writeAudit(req, "delete", "admin-users", req.params.id, toAdminUser(doc));
  ok(res, toAdminUser(doc));
}));

adminRouter.post("/admin-users/:id/restore", requireAdmin, asyncHandler(async (req, res) => {
  const doc = assertFound(
    await UserModel.findOneAndUpdate(
      { _id: req.params.id, role: "super_admin" },
      { deletedAt: null, deletedBy: null, status: "active" },
      { new: true }
    ).select(listSensitiveProjection),
    "管理员不存在"
  );
  await writeAudit(req, "restore", "admin-users", req.params.id, toAdminUser(doc));
  ok(res, toAdminUser(doc));
}));

const paymentRuntimeRequirements = [
  { runtime: "wechat-miniapp", label: "微信小程序", providers: ["wechat-pay"] },
  { runtime: "alipay-miniapp", label: "支付宝小程序", providers: ["alipay"] },
  { runtime: "douyin-miniapp", label: "抖音小程序", providers: ["douyin-pay"] },
  { runtime: "qq-miniapp", label: "QQ 小程序", providers: ["qq-pay"] },
  { runtime: "telegram-tma", label: "Telegram Mini App", providers: ["telegram-stars", "crypto_bridge"] },
  { runtime: "h5-google", label: "H5 Google", providers: ["crypto_bridge"] },
  { runtime: "h5-x", label: "H5 X", providers: ["crypto_bridge"] }
];

function compactProviderTest(result: Awaited<ReturnType<typeof testPaymentProviderConfig>>) {
  return {
    providerKey: result.providerKey,
    providerName: result.providerName,
    provider: result.provider,
    enabled: result.enabled,
    ok: result.ok,
    failedChecks: result.checks
      .filter((check) => check.required && !check.ok)
      .map((check) => ({
        key: check.key,
        label: check.label,
        source: check.source,
        message: check.message || "配置不完整"
      }))
  };
}

function compactNewApiTest(result: Awaited<ReturnType<typeof testNewApiProviderConfig>>) {
  return {
    providerKey: result.providerKey,
    providerName: result.providerName,
    model: result.model,
    ok: result.ok,
    mode: result.mode,
    endpoint: result.endpoint,
    baseUrlOrigin: result.baseUrlOrigin,
    hasApiKey: result.hasApiKey,
    error: result.error
  };
}

function buildPaymentCoverage(providers: any[]) {
  return paymentRuntimeRequirements.map((requirement) => {
    const matchedProviders = providers
      .filter((provider) => {
        const providerName = String(provider.provider || provider.key || "");
        const scope = Array.isArray(provider.clientRuntimeScope) ? provider.clientRuntimeScope : [];
        return requirement.providers.includes(providerName) && scope.includes(requirement.runtime);
      })
      .map((provider) => ({
        key: provider.key,
        name: provider.name,
        provider: provider.provider
      }));

    return {
      ...requirement,
      ok: matchedProviders.length > 0,
      matchedProviders
    };
  });
}

adminRouter.get("/system/health", requireAdmin, asyncHandler(async (_req, res) => {
  const dbStateMap: Record<number, string> = {
    0: "disconnected",
    1: "connected",
    2: "connecting",
    3: "disconnecting"
  };
  const [
    admins,
    users,
    pendingTasks,
    pendingPayments,
    enabledTools,
    enabledNewApiProviders,
    enabledPaymentProviders,
    newApiProviders,
    enabledCryptoRoutes,
    activeCryptoRoutes
  ] = await Promise.all([
    UserModel.countDocuments({ role: "super_admin", status: "active", deletedAt: null }),
    UserModel.countDocuments({ role: "user", deletedAt: null }),
    GenerationTaskModel.countDocuments({ status: { $in: ["queued", "processing"] }, deletedAt: null }),
    PaymentOrderModel.countDocuments({ status: "pending", deletedAt: null }),
    ToolModel.countDocuments({ enabled: true, deletedAt: null }),
    GenerationProviderConfigModel.countDocuments({ enabled: true, deletedAt: null }),
    PaymentProviderConfigModel.find({ enabled: true, deletedAt: null }).sort({ sort: 1 }).lean(),
    GenerationProviderConfigModel.find({ provider: "newapi", enabled: true, deletedAt: null }).sort({ sort: 1 }).lean(),
    CryptoAcquiringSettingModel.find({ bridgeProvider: "crypto_bridge", enabled: true, deletedAt: null })
      .select("key chainName token bridgeCurrency payCurrency active priority healthStatus receiveAddress")
      .sort({ priority: -1, sort: 1 })
      .lean(),
    CryptoAcquiringSettingModel.find({ bridgeProvider: "crypto_bridge", enabled: true, active: true, deletedAt: null })
      .select("key chainName token bridgeCurrency payCurrency active priority healthStatus receiveAddress")
      .sort({ priority: -1, sort: 1 })
      .lean()
  ]);

  const [paymentProviderTests, newApiProviderTests] = await Promise.all([
    Promise.all(enabledPaymentProviders.map((provider) => testPaymentProviderConfig(provider, { dryRun: true }))),
    Promise.all(newApiProviders.map((provider) => testNewApiProviderConfig(provider, { dryRun: true })))
  ]);
  const oss = getOssRuntimeStatus();
  const paymentCoverage = buildPaymentCoverage(enabledPaymentProviders);
  const activeCryptoRouteSummaries = activeCryptoRoutes.map((route: any) => ({
    key: route.key,
    chainName: route.chainName,
    token: route.token,
    bridgeCurrency: route.bridgeCurrency,
    payCurrency: route.payCurrency,
    priority: route.priority,
    healthStatus: route.healthStatus,
    receiveAddressConfigured: Boolean(route.receiveAddress)
  }));
  const newApiOk = newApiProviderTests.length > 0 && newApiProviderTests.every((result) => result.ok);
  const paymentOk = paymentCoverage.every((item) => item.ok) && paymentProviderTests.every((result) => result.ok);
  const cryptoBridgeOk = activeCryptoRoutes.length === 1
    && activeCryptoRouteSummaries.every((route) => route.receiveAddressConfigured)
    && env.CRYPTO_PAYMENT_POLLER_ENABLED;
  const dependenciesOk = (
    mongoose.connection.readyState === 1
    && (oss.status === "ok" || env.NODE_ENV !== "production")
    && newApiOk
    && paymentOk
    && cryptoBridgeOk
  );

  ok(res, {
    status: dependenciesOk ? "ok" : "degraded",
    checkedAt: new Date().toISOString(),
    api: {
      nodeEnv: env.NODE_ENV,
      apiPrefix: env.API_PREFIX,
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024)
    },
    database: {
      status: dbStateMap[mongoose.connection.readyState] || "unknown",
      name: mongoose.connection.name || "",
      host: mongoose.connection.host || ""
    },
    counters: {
      admins,
      users,
      pendingTasks,
      pendingPayments,
      enabledTools,
      enabledNewApiProviders
    },
    dependencies: {
      oss,
      newapi: {
        status: newApiOk ? "ok" : "degraded",
        enabledProviders: newApiProviders.length,
        providers: newApiProviderTests.map(compactNewApiTest)
      },
      payments: {
        status: paymentOk ? "ok" : "degraded",
        enabledProviders: enabledPaymentProviders.length,
        providers: paymentProviderTests.map(compactProviderTest),
        coverage: paymentCoverage
      },
      cryptoBridge: {
        status: cryptoBridgeOk ? "ok" : "degraded",
        enabledRoutes: enabledCryptoRoutes.length,
        activeRoutes: activeCryptoRouteSummaries,
        activeRouteCount: activeCryptoRoutes.length,
        pollerEnabled: env.CRYPTO_PAYMENT_POLLER_ENABLED,
        pollIntervalMs: env.BRIDGE_POLL_INTERVAL_MS
      }
    },
    policy: {
      cors: "allow_any_origin",
      oss: "aliyun_oss_only",
      exportFormat: "csv",
      contentReview: "disabled",
      maxActiveTasksPerUser: 5
    },
    workers: {
      generation: {
        enabled: env.GENERATION_WORKER_ENABLED,
        intervalMs: env.GENERATION_WORKER_INTERVAL_MS,
        batchSize: env.GENERATION_WORKER_BATCH_SIZE,
        processingTimeoutMs: env.GENERATION_PROCESSING_TIMEOUT_MS
      },
      cryptoPayments: {
        enabled: env.CRYPTO_PAYMENT_POLLER_ENABLED,
        intervalMs: env.BRIDGE_POLL_INTERVAL_MS,
        orderTtlMs: env.BRIDGE_ORDER_TTL_MS
      }
    }
  });
}));

adminRouter.get("/system/readiness", requireAdmin, asyncHandler(async (_req, res) => {
  ok(res, await getDeploymentReadiness());
}));

for (const newApiRoutePrefix of ["/newapi-providers", "/generation-provider-configs"]) {
  adminRouter.post(`${newApiRoutePrefix}/reorder`, requireAdmin, handleNewApiProviderReorder);
  adminRouter.post(`${newApiRoutePrefix}/:id/test`, requireAdmin, handleNewApiProviderTest);
  adminRouter.post(`${newApiRoutePrefix}/:id/test-model`, requireAdmin, handleNewApiProviderModelTest);
}

adminRouter.post("/providers", requireAdmin, asyncHandler(async (req, res) => {
  const body = providerBodySchema.parse(req.body || {});
  const doc = await createProvider(body);
  await writeAudit(req, "create", "providers", doc._id.toString(), doc);
  created(res, sanitizeAdminResource("providers", doc));
}));

adminRouter.patch("/providers/:id", requireAdmin, asyncHandler(async (req, res) => {
  assertObjectId(req.params.id, "供应方 ID 不合法");
  const body = providerPatchBodySchema.parse(req.body || {});
  const provider = assertFound(await ProviderModel.findById(req.params.id), "供应方不存在");
  const before = provider.toObject();
  const doc = await updateProvider(provider, body);
  await writeAudit(req, "update", "providers", doc._id.toString(), doc, before);
  ok(res, sanitizeAdminResource("providers", doc));
}));

adminRouter.post("/providers/:id/test", requireAdmin, asyncHandler(async (req, res) => {
  assertObjectId(req.params.id, "供应方 ID 不合法");
  const provider = assertFound(await ProviderModel.findById(req.params.id), "供应方不存在");
  const before = provider.toObject();
  const result = await testProvider(provider);
  await saveProviderTestResult(provider, result);
  await writeAudit(req, "test", "providers", provider._id.toString(), result, before);
  ok(res, result);
}));

adminRouter.post("/providers/:id/sync-models", requireAdmin, asyncHandler(async (req, res) => {
  assertObjectId(req.params.id, "供应方 ID 不合法");
  const provider = assertFound(await ProviderModel.findById(req.params.id), "供应方不存在");
  const before = provider.toObject();
  const result = await syncProviderModels(provider);
  await writeAudit(req, "sync_models", "providers", provider._id.toString(), result, before);
  ok(res, result);
}));

adminRouter.patch("/provider-models/:id", requireAdmin, asyncHandler(async (req, res) => {
  assertObjectId(req.params.id, "上游模型 ID 不合法");
  const body = providerModelPatchBodySchema.parse(req.body || {});
  const providerModel = assertFound(await ProviderModelRawModel.findById(req.params.id), "上游模型不存在");
  const before = providerModel.toObject();
  const shouldMap = Boolean(body.modelKey || body.name || body.logoUrl !== undefined || body.nodeType || body.capabilityKey || body.modality || body.priceCents !== undefined || body.pricePoints !== undefined || body.publicName !== undefined || body.publicVisible !== undefined || body.publicEnabled !== undefined || body.qualityLabel !== undefined || body.pricingVersion !== undefined || body.publicSort !== undefined || body.schema);
  let result: any;
  if (shouldMap) {
    result = await mapProviderModelToCapability(providerModel, body);
  } else {
    if (["available", "mapped", "disabled"].includes(String(body.status))) {
      providerModel.status = body.status as any;
    }
    await providerModel.save();
    result = providerModel;
  }
  await writeAudit(req, shouldMap ? "map" : "update", "provider-models", req.params.id, result, before);
  ok(res, sanitizeAdminResource(shouldMap ? "models" : "provider-models", result));
}));

adminRouter.post("/provider-models/batch-map", requireAdmin, asyncHandler(async (req, res) => {
  const body = providerModelsBatchMapBodySchema.parse(req.body || {});
  const ids = parseBulkObjectIds({ ids: body.ids });
  const rows = await ProviderModelRawModel.find({ _id: { $in: ids }, deletedAt: null });
  const mapped = [];
  for (const row of rows) {
    mapped.push(await mapProviderModelToCapability(row, body));
  }
  const payload = { matchedCount: rows.length, modifiedCount: mapped.length, items: mapped };
  await writeAudit(req, "batch_map", "provider-models", undefined, payload, rows.map((row) => row.toObject()));
  ok(res, payload);
}));

adminRouter.post("/provider-jobs/poll", requireAdmin, asyncHandler(async (req, res) => {
  const jobs = await ProviderJobModel.find({
    status: { $in: ["queued", "processing"] },
    deletedAt: null
  }).sort({ updatedAt: 1 }).limit(50);
  let refreshed = 0;
  let failed = 0;
  for (const job of jobs) {
    try {
      await refreshProviderJob(job._id.toString());
      refreshed += 1;
    } catch {
      failed += 1;
    }
  }
  const payload = { matchedCount: jobs.length, refreshed, failed };
  await writeAudit(req, "poll", "provider-jobs", undefined, payload);
  ok(res, payload);
}));

adminRouter.post("/provider-jobs/:id/refresh", requireAdmin, asyncHandler(async (req, res) => {
  assertObjectId(req.params.id, "上游任务 ID 不合法");
  const before = await ProviderJobModel.findById(req.params.id).lean();
  const job = await refreshProviderJob(req.params.id);
  await writeAudit(req, "refresh", "provider-jobs", req.params.id, job, before);
  ok(res, sanitizeAdminResource("provider-jobs", job));
}));

function routeAgreementType(req: any, next: any) {
  const result = agreementTypeSchema.safeParse(req.params.type);
  if (!result.success) {
    next();
    return null;
  }
  return result.data;
}

adminRouter.get("/agreements/:type", requireAdmin, asyncHandler(async (req, res, next) => {
  const type = routeAgreementType(req, next);
  if (!type) return;
  const agreement = assertFound(await findAdminAgreementByType(type), "协议不存在，请先新建协议草稿");
  ok(res, agreement);
}));

adminRouter.patch("/agreements/:type", requireAdmin, asyncHandler(async (req, res, next) => {
  const type = routeAgreementType(req, next);
  if (!type) return;
  const agreement = await findAdminAgreementByType(type);
  const result = agreement
    ? await updateAgreementDraft(req, agreement, req.body || {})
    : await createAgreementDraft(req, type, req.body || {});
  ok(res, sanitizeAdminResource("agreements", result));
}));

adminRouter.post("/agreements/:type/publish", requireAdmin, asyncHandler(async (req, res, next) => {
  const type = routeAgreementType(req, next);
  if (!type) return;
  const agreement = assertFound(await findAdminAgreementByType(type), "协议不存在，请先新建协议草稿");
  const before = agreement.toObject();
  const result = await publishAgreement(req, agreement, before);
  ok(res, sanitizeAdminResource("agreements", result));
}));

adminRouter.post("/agreements/by-id/:id/publish", requireAdmin, asyncHandler(async (req, res) => {
  assertObjectId(req.params.id, "协议 ID 不合法");
  const agreement = assertFound(await AgreementModel.findById(req.params.id), "协议不存在");
  const before = agreement.toObject();
  const result = await publishAgreement(req, agreement, before);
  ok(res, sanitizeAdminResource("agreements", result));
}));

adminRouter.post("/agent-relations/:id/unbind", requireAdmin, asyncHandler(async (req, res) => {
  assertObjectId(req.params.id, "邀请关系 ID 不合法");
  const relation = assertFound(await AgentRelationModel.findById(req.params.id), "邀请关系不存在");
  const result = await unbindAdminAgentRelation(req, relation);
  ok(res, sanitizeAdminResource("agent-relations", result));
}));

adminRouter.post("/agent-relations/:id/rebind", requireAdmin, asyncHandler(async (req, res) => {
  assertObjectId(req.params.id, "邀请关系 ID 不合法");
  const relation = assertFound(await AgentRelationModel.findById(req.params.id), "邀请关系不存在");
  const result = await rebindAdminAgentRelation(req, relation, req.body || {});
  ok(res, sanitizeAdminResource("agent-relations", result));
}));

adminRouter.post("/commission-records/settle-due", requireAdmin, asyncHandler(async (req, res) => {
  const body = agentCommissionSettleBodySchema.parse(req.body || {});
  const result = await settleDueAgentCommissions({ limit: body.limit });
  await writeAudit(req, "agent_commission_settle_due", "commission-records", undefined, result);
  ok(res, result);
}));

adminRouter.get("/provider-models", requireAdmin, asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = getPagination(req);
  const query = buildQuery(req, "provider-models");
  const sort = buildSortFromParams(req.query);
  const [rawList, total] = await Promise.all([
    ProviderModelRawModel.find(query).select(listSensitiveProjection).sort(sort).skip(skip).limit(pageSize).lean(),
    ProviderModelRawModel.countDocuments(query)
  ]);
  const list = await attachProviderModelMappings(rawList as Record<string, unknown>[]);
  paged(res, list.map((item) => sanitizeAdminResource("provider-models", item)), page, pageSize, total);
}));

adminRouter.get("/provider-models/:id", requireAdmin, asyncHandler(async (req, res) => {
  assertObjectId(req.params.id, "上游模型 ID 不合法");
  const raw = assertFound(
    await ProviderModelRawModel.findById(req.params.id).select(alwaysSensitiveProjection).lean(),
    "上游模型不存在"
  ) as Record<string, unknown>;
  const [item] = await attachProviderModelMappings([raw]);
  ok(res, sanitizeAdminResource("provider-models", item));
}));

adminRouter.post("/assets/upload-token", requireAdmin, asyncHandler(async (req, res) => {
  const body = adminUploadTokenBodySchema.parse(req.body || {});
  if (body.purpose === "logo" && body.type !== "image") {
    throw new ApiError(422, "ADMIN_LOGO_UPLOAD_TYPE_INVALID", "Logo 只能上传图片文件", {
      fieldErrors: { type: "请选择 JPG、PNG 或 WebP 图片" },
      action: "fix_form"
    });
  }
  ok(res, createUploadPolicy({
    userId: req.auth!.userId,
    clientRuntime: "admin-web",
    uploadMode: "signed-put",
    objectPrefix: body.purpose === "logo"
      ? `admin/logos/${req.auth!.userId}`
      : `admin/assets/${req.auth!.userId}`,
    contentType: body.type,
    filename: body.filename,
    mimeType: body.mimeType,
    size: body.size
  }));
}));

adminRouter.get("/:resource", requireAdmin, asyncHandler(async (req, res) => {
  const resource = req.params.resource;
  const model = getModel(resource);
  const { page, pageSize, skip } = getPagination(req);
  const query = buildQuery(req, resource);
  const sort = buildSortFromParams(req.query);
  const [list, total] = await Promise.all([
    model.find(query).select(listSensitiveProjection).sort(sort).skip(skip).limit(pageSize).lean(),
    model.countDocuments(query)
  ]);
  paged(res, list.map((item) => sanitizeAdminResource(resource, item)), page, pageSize, total);
}));

adminRouter.post("/:resource/export", requireAdmin, asyncHandler(async (req, res) => {
  const body = z.object({
    filters: z.record(z.unknown()).optional(),
    ids: z.array(z.string()).optional()
  }).parse(req.body || {});
  created(res, await createQueuedAdminExportTask(req, req.params.resource, body.filters || {}, body.ids || []));
}));

adminRouter.post("/:resource", requireAdmin, asyncHandler(async (req, res) => {
  const resource = req.params.resource;
  if (resource === "agreements") {
    const body = agreementBodySchema.extend({ type: agreementTypeSchema }).parse(req.body || {});
    const doc = await createAgreementDraft(req, body.type, body);
    created(res, sanitizeAdminResource(resource, doc));
    return;
  }
  if (resource === "agent-relations") {
    created(res, sanitizeAdminResource(resource, await createAdminAgentRelation(req, req.body || {})));
    return;
  }
  const model = assertGenericMutationResource(resource, "create");
  assertCryptoBridgeProviderConfigPolicy(resource, req.body || {});
  const writePayload = resource === "crypto-acquiring-settings"
    ? withCryptoBridgeAcquiringDefaults(req.body || {})
    : await normalizeAdminResourceWriteForMutation(resource, req.body || {});
  const doc = await model.create(writePayload);
  if (resource === "crypto-acquiring-settings") {
    await reconcileAfterCryptoAcquiringChange(doc);
  }
  if (resource === "prompt-cases") {
    await syncPromptCaseContent(doc);
  }
  if (resource === "case-contents") {
    await syncCaseContentSourceState(doc);
  }
  await writeAudit(req, "create", resource, doc._id.toString(), doc);
  created(res, sanitizeAdminResource(resource, doc));
}));

adminRouter.post("/:resource/batch-delete", requireAdmin, asyncHandler(async (req, res) => {
  const resource = req.params.resource;
  const ids = parseBulkObjectIds(req.body);

  if (resource === "auth-identities") {
    const items = [];
    for (const id of ids) {
      const identity = await assertIdentityById(id);
      if (identity.deletedAt) continue;
      const result = await removeIdentity(req, identity);
      items.push(toAdminIdentity(result.identity));
    }
    ok(res, {
      ids,
      matchedCount: ids.length,
      modifiedCount: items.length,
      items
    });
    return;
  }

  if (resource === "agent-relations") {
    const items = [];
    for (const id of ids) {
      const relation = await AgentRelationModel.findById(id);
      if (!relation || relation.deletedAt) continue;
      await unbindAdminAgentRelation(req, relation);
      relation.deletedAt = new Date();
      relation.deletedBy = req.auth!.objectId;
      await relation.save();
      items.push(sanitizeAdminResource(resource, relation));
    }
    ok(res, {
      ids,
      matchedCount: ids.length,
      modifiedCount: items.length,
      items
    });
    return;
  }

  const model = assertGenericBulkResource(resource);
  const before = await model.find({ _id: { $in: ids } }).select(listSensitiveProjection).lean();
  const result = await model.updateMany(
    { _id: { $in: ids }, deletedAt: null },
    { $set: softDeleteUpdateForResource(resource, req.auth!.objectId) }
  );
  if (resource === "prompt-cases") {
    const docs = await PromptCaseModel.find({ _id: { $in: ids } });
    for (const doc of docs) {
      await syncPromptCaseContent(doc);
    }
  }
  if (resource === "case-contents") {
    const docs = await CaseContentModel.find({ _id: { $in: ids } });
    for (const doc of docs) {
      await syncCaseContentSourceState(doc);
    }
  }
  const payload = {
    ids,
    matchedCount: result.matchedCount,
    modifiedCount: result.modifiedCount
  };
  await writeAudit(req, "bulk_delete", resource, undefined, payload, before);
  ok(res, payload);
}));

adminRouter.post("/:resource/batch-restore", requireAdmin, asyncHandler(async (req, res) => {
  const resource = req.params.resource;
  const ids = parseBulkObjectIds(req.body);

  if (resource === "auth-identities") {
    const items = [];
    for (const id of ids) {
      const identity = await assertIdentityById(id);
      if (!identity.deletedAt) continue;
      const result = await restoreIdentity(req, identity);
      items.push(toAdminIdentity(result.identity));
    }
    ok(res, {
      ids,
      matchedCount: ids.length,
      modifiedCount: items.length,
      items
    });
    return;
  }

  const model = assertGenericBulkResource(resource);
  const before = await model.find({ _id: { $in: ids } }).select(listSensitiveProjection).lean();
  const result = await model.updateMany(
    { _id: { $in: ids }, deletedAt: { $ne: null } },
    { $set: restoreUpdateForResource(resource) }
  );
  if (resource === "crypto-acquiring-settings") {
    await reconcileSingleActiveCryptoAcquiringSetting(ids[0]);
  }
  if (resource === "prompt-cases") {
    const docs = await PromptCaseModel.find({ _id: { $in: ids } });
    for (const doc of docs) {
      await syncPromptCaseContent(doc);
    }
  }
  if (resource === "case-contents") {
    const docs = await CaseContentModel.find({ _id: { $in: ids } });
    for (const doc of docs) {
      await syncCaseContentSourceState(doc);
    }
  }
  const payload = {
    ids,
    matchedCount: result.matchedCount,
    modifiedCount: result.modifiedCount
  };
  await writeAudit(req, "bulk_restore", resource, undefined, payload, before);
  ok(res, payload);
}));

adminRouter.get("/:resource/:id", requireAdmin, asyncHandler(async (req, res) => {
  const resource = req.params.resource;
  const model = getModel(resource);
  const doc = assertFound(await model.findById(req.params.id).select(alwaysSensitiveProjection), "数据不存在");
  ok(res, sanitizeAdminResource(resource, doc, { includeConfigEncrypted: true }));
}));

adminRouter.patch("/:resource/:id", requireAdmin, asyncHandler(async (req, res) => {
  const resource = req.params.resource;
  if (resource === "payment-orders" && Object.prototype.hasOwnProperty.call(req.body || {}, "status")) {
    throw new ApiError(400, "PAYMENT_ORDER_STATUS_ACTION_REQUIRED", "支付订单状态必须通过人工处理动作接口修改");
  }
  if (resource === "agreements") {
    const agreement = assertFound(await AgreementModel.findById(req.params.id), "协议不存在");
    const doc = await updateAgreementDraft(req, agreement, req.body || {});
    ok(res, sanitizeAdminResource(resource, doc));
    return;
  }
  if (resource === "agent-relations") {
    const relation = assertFound(await AgentRelationModel.findById(req.params.id), "邀请关系不存在");
    const doc = await updateAdminAgentRelation(req, relation, req.body || {});
    ok(res, sanitizeAdminResource(resource, doc));
    return;
  }
  const model = assertGenericMutationResource(resource, "update");
  const before = await model.findById(req.params.id).lean() as Record<string, unknown> | null;
  assertCryptoBridgeProviderConfigPolicy(resource, req.body || {}, before);
  let writePayload = resource === "crypto-acquiring-settings"
    ? withCryptoBridgeAcquiringDefaults(req.body || {}, before || {})
    : await normalizeAdminResourceWriteForMutation(resource, req.body || {}, before);
  if (resource === "models" && before && req.body?.pricingVersion === undefined) {
    const previousPrice = Number(before.pricePoints ?? before.priceCents ?? 0);
    const nextPrice = Number(req.body?.pricePoints ?? req.body?.priceCents ?? previousPrice);
    if (Number.isFinite(nextPrice) && nextPrice !== previousPrice) {
      writePayload = {
        ...writePayload,
        pricingVersion: Math.max(1, Number(before.pricingVersion || 1)) + 1
      };
    }
  }
  const doc = assertFound(await model.findByIdAndUpdate(
    req.params.id,
    writePayload,
    { new: true }
  ), "数据不存在");
  if (resource === "crypto-acquiring-settings") {
    await reconcileAfterCryptoAcquiringChange(doc);
  }
  if (resource === "prompt-cases") {
    await syncPromptCaseContent(doc);
  }
  if (resource === "case-contents") {
    await syncCaseContentSourceState(doc);
  }
  await writeAudit(req, "update", resource, req.params.id, doc, before);
  ok(res, sanitizeAdminResource(resource, doc));
}));

adminRouter.delete("/:resource/:id", requireAdmin, asyncHandler(async (req, res) => {
  const resource = req.params.resource;
  if (resource === "agent-relations") {
    const relation = assertFound(await AgentRelationModel.findById(req.params.id), "邀请关系不存在");
    await unbindAdminAgentRelation(req, relation);
    relation.deletedAt = new Date();
    relation.deletedBy = req.auth!.objectId;
    await relation.save();
    ok(res, sanitizeAdminResource(resource, relation));
    return;
  }
  const model = assertGenericMutationResource(resource, "delete");
  const doc = assertFound(
    await model.findByIdAndUpdate(req.params.id, softDeleteUpdateForResource(resource, req.auth!.objectId), { new: true }),
    "数据不存在"
  );
  if (resource === "prompt-cases") {
    await syncPromptCaseContent(doc);
  }
  if (resource === "case-contents") {
    await syncCaseContentSourceState(doc);
  }
  await writeAudit(req, "delete", resource, req.params.id, doc);
  ok(res, sanitizeAdminResource(resource, doc));
}));

adminRouter.post("/:resource/:id/restore", requireAdmin, asyncHandler(async (req, res) => {
  const resource = req.params.resource;
  const model = assertGenericMutationResource(resource, "restore");
  const doc = assertFound(await model.findByIdAndUpdate(req.params.id, restoreUpdateForResource(resource), { new: true }), "数据不存在");
  if (resource === "crypto-acquiring-settings") {
    await reconcileAfterCryptoAcquiringChange(doc);
  }
  if (resource === "prompt-cases") {
    await syncPromptCaseContent(doc);
  }
  if (resource === "case-contents") {
    await syncCaseContentSourceState(doc);
  }
  await writeAudit(req, "restore", resource, req.params.id, doc);
  ok(res, sanitizeAdminResource(resource, doc));
}));
