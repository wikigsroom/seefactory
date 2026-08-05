import { generationToolCatalog, resolutionSpecForTool } from "../config/generationToolCatalog.js";
import {
  providerGenerationModelLabels,
  providerReferenceAssetSlots,
  providerReferenceUploadOptions,
  providerGenerationToolCatalog,
  type ProviderGenerationModeDefinition,
  type ProviderGenerationToolDefinition
} from "../config/providerGenerationToolCatalog.js";
import { ModelCapabilityModel, ToolCategoryModel, ToolModel } from "../models/index.js";
import { publicChannelAvailability } from "../utils/publicChannelAvailability.js";

type ProviderCapability = {
  modelKey: string;
  pricePoints?: number;
  priceCents?: number;
  status?: string;
  publicEnabled?: boolean;
  publicVisible?: boolean;
  schema?: Record<string, unknown>;
};

export type ProviderGenerationToolSyncResult = {
  apply: boolean;
  toolCount: number;
  imageToolCount: number;
  videoToolCount: number;
  recommendedToolCount: number;
  generationModelCount: number;
  multiReferenceModeCount: number;
  optionalSingleReferenceModeCount: number;
  requiredSingleReferenceModeCount: number;
  noReferenceModeCount: number;
  missingModelKeys: string[];
  unavailableOnlyToolKeys: string[];
  providerToolsDisabled: number;
  legacyToolsDisabled: number;
};

function fieldsForMode(modeKey: ProviderGenerationModeDefinition["modeKey"]) {
  if (modeKey === "text_image_to_image") return ["prompt", "style", "ratio", "resolution", "model"];
  if (modeKey === "image_to_video") return ["upload", "prompt", "style", "ratio", "resolution", "duration", "model"];
  return ["prompt", "style", "ratio", "resolution", "duration", "model"];
}

function modeOptions(definition: ProviderGenerationToolDefinition, mode: ProviderGenerationModeDefinition) {
  const resolutionMode = definition.category === "image"
    ? "image"
    : mode.modeKey === "image_to_video" ? "image_to_video" : "text_to_video";
  const resolutionSpec = resolutionSpecForTool({
    modelKey: mode.defaultModelKey,
    mode: resolutionMode
  });
  const imageMode = definition.category === "image";
  return {
    styles: imageMode
      ? ["电影感", "商业摄影", "品牌插画", "赛博霓虹"]
      : ["电影运镜", "产品广告", "赛博霓虹", "真实记录"],
    ratios: resolutionSpec.supportedRatios,
    resolutions: resolutionSpec.supportedResolutions,
    ratioResolutionMap: resolutionSpec.ratioResolutionMap,
    defaultResolution: resolutionSpec.defaultResolution,
    allowCustomResolution: resolutionSpec.allowCustomResolution,
    customResolution: resolutionSpec.customResolution,
    ...(imageMode ? {} : { durations: ["5 秒", "8 秒", "12 秒"] }),
    ...providerReferenceUploadOptions(mode)
  };
}

function capabilityPrice(capability: ProviderCapability | undefined) {
  return Math.max(0, Number(capability?.pricePoints ?? capability?.priceCents ?? 0));
}

function toolDocument(
  definition: ProviderGenerationToolDefinition,
  capabilityByKey: Map<string, ProviderCapability>,
  index: number
) {
  const defaultCapability = capabilityByKey.get(definition.defaultModelKey);
  const labels = providerGenerationModelLabels(definition.modelItems);
  const modes = definition.modes.map((mode) => ({
    modeKey: mode.modeKey,
    name: mode.name,
    outputType: definition.category,
    fields: fieldsForMode(mode.modeKey),
    costPoints: capabilityPrice(capabilityByKey.get(mode.defaultModelKey)),
    allowedModels: mode.modelKeys,
    defaultModelKey: mode.defaultModelKey,
    assetSlots: providerReferenceAssetSlots(mode),
    options: modeOptions(definition, mode),
    enabled: true,
    default: mode.defaultModelKey === definition.defaultModelKey
  }));
  const defaultMode = modes.find((mode) => mode.default) || modes[0];
  const homeSort = 2000 - index * 10;
  return {
    toolKey: definition.toolKey,
    name: definition.name,
    category: definition.category,
    description: definition.category === "image"
      ? `${definition.name} 图像生成`
      : `${definition.name} 视频生成`,
    icon: definition.category === "image" ? "image" : "video",
    cost: capabilityPrice(defaultCapability),
    fields: defaultMode.fields,
    modes,
    assetSlots: defaultMode.assetSlots,
    outputTypes: [definition.category],
    homeTabs: [
      ...(definition.homeRecommended ? ["recommended"] : []),
      definition.category === "image" ? "ai_image" : "ai_video"
    ],
    homeRecommended: definition.homeRecommended,
    homeSort,
    searchKeywords: [
      definition.name,
      definition.familyKey,
      definition.category === "image" ? "AI 生图" : "AI 生视频",
      ...definition.modelItems.map((item) => item.upstreamModelName)
    ],
    options: {
      ...modeOptions(definition, definition.modes.find((mode) => mode.defaultModelKey === definition.defaultModelKey) || definition.modes[0]),
      models: definition.modelKeys,
      defaultModelKey: definition.defaultModelKey,
      modelLabels: labels
    },
    featured: definition.homeRecommended,
    enabled: true,
    sort: homeSort,
    deletedAt: null,
    deletedBy: null
  };
}

export async function syncProviderGenerationTools(apply: boolean): Promise<ProviderGenerationToolSyncResult> {
  const definitions = providerGenerationToolCatalog();
  const modes = definitions.flatMap((definition) => definition.modes);
  const desiredToolKeys = definitions.map((definition) => definition.toolKey);
  const desiredModelKeys = [...new Set(definitions.flatMap((definition) => definition.modelKeys))];
  const capabilities = await ModelCapabilityModel.find({
    modelKey: { $in: desiredModelKeys },
    deletedAt: null
  }).select("modelKey pricePoints priceCents status publicEnabled publicVisible schema").lean() as unknown as ProviderCapability[];
  const capabilityByKey = new Map(capabilities.map((capability) => [String(capability.modelKey), capability]));
  const missingModelKeys = desiredModelKeys.filter((modelKey) => !capabilityByKey.has(modelKey));
  const unavailableOnlyToolKeys = definitions
    .filter((definition) => definition.modelKeys.every((modelKey) => {
      const capability = capabilityByKey.get(modelKey);
      return !capability || !publicChannelAvailability(capability as Record<string, unknown>).selectable;
    }))
    .map((definition) => definition.toolKey);
  const staleProviderFilter = {
    $and: [
      { toolKey: /^provider-/ },
      { toolKey: { $nin: desiredToolKeys } }
    ],
    deletedAt: null
  };
  const legacyToolKeys = generationToolCatalog.map((item) => item.toolKey);
  const legacyFilter = { toolKey: { $in: legacyToolKeys }, deletedAt: null, enabled: true };
  const providerToolsDisabled = await ToolModel.countDocuments({ ...staleProviderFilter, enabled: true });
  const legacyToolsDisabled = await ToolModel.countDocuments(legacyFilter);

  const result: ProviderGenerationToolSyncResult = {
    apply,
    toolCount: definitions.length,
    imageToolCount: definitions.filter((definition) => definition.category === "image").length,
    videoToolCount: definitions.filter((definition) => definition.category === "video").length,
    recommendedToolCount: definitions.filter((definition) => definition.homeRecommended).length,
    generationModelCount: desiredModelKeys.length,
    multiReferenceModeCount: modes.filter((mode) => mode.referenceImages.maxCount > 1).length,
    optionalSingleReferenceModeCount: modes.filter((mode) => mode.referenceImages.maxCount === 1 && !mode.referenceImages.required).length,
    requiredSingleReferenceModeCount: modes.filter((mode) => mode.referenceImages.maxCount === 1 && mode.referenceImages.required).length,
    noReferenceModeCount: modes.filter((mode) => mode.referenceImages.maxCount === 0).length,
    missingModelKeys,
    unavailableOnlyToolKeys,
    providerToolsDisabled,
    legacyToolsDisabled
  };

  if (!apply) return result;
  if (missingModelKeys.length) {
    throw new Error(`Provider generation capabilities missing: ${JSON.stringify(missingModelKeys)}`);
  }

  const now = new Date();
  await ToolCategoryModel.updateOne(
    { key: "image" },
    { $set: { key: "image", name: "AI 生图", sort: 90, enabled: true, deletedAt: null, updatedAt: now } },
    { upsert: true }
  );
  await ToolCategoryModel.updateOne(
    { key: "video" },
    { $set: { key: "video", name: "AI 生视频", sort: 80, enabled: true, deletedAt: null, updatedAt: now } },
    { upsert: true }
  );

  for (const [index, definition] of definitions.entries()) {
    await ToolModel.updateOne(
      { toolKey: definition.toolKey },
      {
        $set: { ...toolDocument(definition, capabilityByKey, index), updatedAt: now },
        $setOnInsert: { createdAt: now }
      },
      { upsert: true }
    );
  }

  await ToolModel.updateMany(
    {
      toolKey: { $nin: desiredToolKeys },
      deletedAt: null,
      $or: [
        { homeRecommended: true },
        { homeTabs: "recommended" }
      ]
    },
    {
      $set: { homeRecommended: false, updatedAt: now },
      $pull: { homeTabs: "recommended" }
    }
  );

  const disabledProvider = await ToolModel.updateMany(
    staleProviderFilter,
    { $set: { enabled: false, updatedAt: now } }
  );
  const disabledLegacy = await ToolModel.updateMany(
    legacyFilter,
    { $set: { enabled: false, updatedAt: now } }
  );
  return {
    ...result,
    providerToolsDisabled: disabledProvider.modifiedCount,
    legacyToolsDisabled: disabledLegacy.modifiedCount
  };
}
