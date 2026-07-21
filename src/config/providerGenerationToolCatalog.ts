import {
  providerChannelForModel,
  providerModelCatalog,
  providerModelKey,
  providerModelPublicName,
  type ProviderModelCatalogItem,
  type ProviderModelNodeType
} from "./providerChannelCatalog.js";

export type ProviderGenerationCategory = "image" | "video";

export type ProviderGenerationModeDefinition = {
  modeKey: Exclude<ProviderModelNodeType, "text_to_text" | "text_to_image">;
  name: string;
  modelItems: ProviderModelCatalogItem[];
  modelKeys: string[];
  defaultModelKey: string;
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
  "provider-gemini-image-image",
  "provider-grok-imagine-image-pro-image",
  "provider-nano-banana-image",
  "provider-seedance-2-0-video",
  "provider-kling-video-video",
  "provider-sora-2-video",
  "provider-wan-2-7-video"
]);

const categoryOrder: Record<ProviderGenerationCategory, string[]> = {
  image: [
    "gpt-image-2",
    "gemini-image",
    "grok-imagine-image-pro",
    "nano-banana",
    "kling-image",
    "midjourney",
    "qwen-image",
    "doubao-image",
    "jimeng-image"
  ],
  video: [
    "seedance-2-0",
    "kling-video",
    "sora-2",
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
          defaultModelKey: providerModelKey(sortedItems[0].upstreamModelName)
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
