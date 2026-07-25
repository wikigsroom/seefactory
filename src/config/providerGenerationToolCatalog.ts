import {
  providerChannelForModel,
  providerModelCatalog,
  providerModelKey,
  providerModelPublicName,
  type ProviderModelCatalogItem,
  type ProviderModelNodeType
} from "./providerChannelCatalog.js";

export type ProviderGenerationCategory = "image" | "video";

export type ProviderReferenceImagePolicy = {
  minCount: number;
  maxCount: number;
  required: boolean;
};

export type ProviderGenerationModeDefinition = {
  modeKey: Exclude<ProviderModelNodeType, "text_to_text" | "text_to_image">;
  name: string;
  modelItems: ProviderModelCatalogItem[];
  modelKeys: string[];
  defaultModelKey: string;
  referenceImages: ProviderReferenceImagePolicy;
};

export type ProviderGenerationToolDefinition = {
  toolKey: string;
  familyKey: string;
  name: string;
  category: ProviderGenerationCategory;
  modelItems: ProviderModelCatalogItem[];
  modelKeys: string[];
  defaultModelKey: string;
  modes: ProviderGenerationModeDefinition[];
  homeRecommended: boolean;
};

export const providerRecommendedGenerationToolKeys = new Set([
  "provider-gpt-image-2-image",
  "provider-nano-banana-image",
  "provider-grok-imagine-image-pro-image",
  "provider-seedance-2-0-video",
  "provider-sora-2-video",
  "provider-kling-video-video"
]);

const categoryOrder: Record<ProviderGenerationCategory, string[]> = {
  image: [
    "gpt-image-2",
    "nano-banana",
    "grok-imagine-image-pro",
    "gemini-image",
    "kling-image",
    "midjourney",
    "qwen-image",
    "doubao-image",
    "jimeng-image"
  ],
  video: [
    "seedance-2-0",
    "sora-2",
    "kling-video",
    "wan-2-7",
    "veo-3-1",
    "pika-1-5",
    "happyhorse",
    "midjourney",
    "doubao-video"
  ]
};

function channelPriority(item: ProviderModelCatalogItem) {
  const channel = providerChannelForModel(item.upstreamModelName);
  if (!channel) throw new Error(`Channel definition missing for ${item.upstreamModelName}`);
  if (channel.prefix === "sidcloud") return 2;
  return channel.type === "stable" ? 0 : 1;
}

function sortedModelItems(items: ProviderModelCatalogItem[]) {
  return [...items].sort((left, right) => (
    channelPriority(left) - channelPriority(right)
    || left.upstreamModelName.localeCompare(right.upstreamModelName)
  ));
}

function modeName(nodeType: ProviderModelNodeType) {
  if (nodeType === "image_to_video") return "图生视频";
  if (nodeType === "text_to_video") return "文生视频";
  if (nodeType === "text_image_to_video") return "图文生视频";
  return "图文生图";
}

export function providerReferenceImagePolicy(nodeType: ProviderModelNodeType): ProviderReferenceImagePolicy {
  if (nodeType === "text_image_to_image") {
    return { minCount: 0, maxCount: 6, required: false };
  }
  if (nodeType === "text_image_to_video") {
    return { minCount: 0, maxCount: 1, required: false };
  }
  if (nodeType === "image_to_video") {
    return { minCount: 1, maxCount: 1, required: true };
  }
  return { minCount: 0, maxCount: 0, required: false };
}

export function providerReferenceAssetSlots(mode: ProviderGenerationModeDefinition) {
  const policy = mode.referenceImages;
  if (policy.maxCount < 1) return [];
  return [{
    slotKey: policy.maxCount > 1 ? "reference_images" : "reference_image",
    label: policy.maxCount > 1 ? "参考图片" : "参考图",
    type: "image",
    acceptTypes: ["image"],
    minCount: policy.minCount,
    maxCount: policy.maxCount,
    multiple: policy.maxCount > 1,
    required: policy.required
  }];
}

export function providerReferenceUploadOptions(mode: ProviderGenerationModeDefinition) {
  const policy = mode.referenceImages;
  return {
    uploadMin: policy.minCount,
    uploadMax: policy.maxCount,
    acceptAssetTypes: ["image"],
    referenceAcceptAssetTypes: ["image"],
    referenceUploadMin: policy.minCount,
    referenceUploadMax: policy.maxCount,
    allowReferenceUpload: policy.maxCount > 0 && !policy.required
  };
}

function definitionOrder(item: ProviderGenerationToolDefinition) {
  const families = categoryOrder[item.category];
  const familyIndex = families.indexOf(item.familyKey);
  return familyIndex < 0 ? Number.MAX_SAFE_INTEGER : familyIndex;
}

export function providerGenerationToolCatalog(): ProviderGenerationToolDefinition[] {
  const groups = new Map<string, ProviderModelCatalogItem[]>();
  for (const item of providerModelCatalog) {
    if (item.modality !== "image" && item.modality !== "video") continue;
    const groupKey = `${item.familyKey}:${item.modality}`;
    const group = groups.get(groupKey) || [];
    group.push(item);
    groups.set(groupKey, group);
  }

  return [...groups.values()]
    .map((group): ProviderGenerationToolDefinition => {
      const modelItems = sortedModelItems(group);
      const first = modelItems[0];
      const category = first.modality as ProviderGenerationCategory;
      const toolKey = `provider-${first.familyKey}-${category}`;
      const modeGroups = new Map<ProviderModelNodeType, ProviderModelCatalogItem[]>();
      for (const item of modelItems) {
        const modeGroup = modeGroups.get(item.nodeType) || [];
        modeGroup.push(item);
        modeGroups.set(item.nodeType, modeGroup);
      }
      const modes = [...modeGroups.entries()].map(([nodeType, items]) => {
        const sortedItems = sortedModelItems(items);
        return {
          modeKey: nodeType as ProviderGenerationModeDefinition["modeKey"],
          name: modeName(nodeType),
          modelItems: sortedItems,
          modelKeys: sortedItems.map((item) => providerModelKey(item.upstreamModelName)),
          defaultModelKey: providerModelKey(sortedItems[0].upstreamModelName),
          referenceImages: providerReferenceImagePolicy(nodeType)
        };
      });
      return {
        toolKey,
        familyKey: first.familyKey,
        name: first.familyName,
        category,
        modelItems,
        modelKeys: modelItems.map((item) => providerModelKey(item.upstreamModelName)),
        defaultModelKey: providerModelKey(modelItems[0].upstreamModelName),
        modes,
        homeRecommended: providerRecommendedGenerationToolKeys.has(toolKey)
      };
    })
    .sort((left, right) => (
      (left.category === right.category ? 0 : left.category === "image" ? -1 : 1)
      || definitionOrder(left) - definitionOrder(right)
      || left.name.localeCompare(right.name)
    ));
}

export function providerGenerationModelLabels(items: ProviderModelCatalogItem[]) {
  return Object.fromEntries(items.map((item) => [
    providerModelKey(item.upstreamModelName),
    `${providerModelPublicName(item)} (${item.upstreamModelName.split(".", 1)[0]})`
  ]));
}
