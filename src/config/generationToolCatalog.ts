import { GENERATION_PROVIDER_REQUEST_TIMEOUT_MS } from "./generationTimeouts.js";

export type GenerationToolMode = "image" | "text_to_video" | "image_to_video";

export type GenerationToolCatalogItem = {
  toolKey: string;
  name: string;
  category: "image" | "video";
  mode: GenerationToolMode;
  cost: number;
  modelKey: string;
  description: string;
  featured?: boolean;
  homeRecommended?: boolean;
};

export type CustomResolutionSpec = {
  enabled: boolean;
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
  maxPixels: number;
  step: number;
  ratioTolerance: number;
};

export type ModelResolutionSpec = {
  supportedRatios: string[];
  supportedResolutions: string[];
  ratioResolutionMap: Record<string, string[]>;
  defaultResolution: string;
  allowCustomResolution: boolean;
  customResolution: CustomResolutionSpec;
};

const standardImageSpec: ModelResolutionSpec = {
  supportedRatios: ["1:1", "4:3", "3:4", "16:9", "9:16"],
  supportedResolutions: [
    "512x512",
    "1024x1024",
    "1024x768",
    "1365x1024",
    "768x1024",
    "1024x1365",
    "1024x576",
    "1792x1024",
    "576x1024",
    "1024x1792"
  ],
  ratioResolutionMap: {
    "1:1": ["512x512", "1024x1024"],
    "4:3": ["1024x768", "1365x1024"],
    "3:4": ["768x1024", "1024x1365"],
    "16:9": ["1024x576", "1792x1024"],
    "9:16": ["576x1024", "1024x1792"]
  },
  defaultResolution: "1024x1024",
  allowCustomResolution: false,
  customResolution: {
    enabled: false,
    minWidth: 512,
    maxWidth: 1792,
    minHeight: 512,
    maxHeight: 1792,
    maxPixels: 1792 * 1792,
    step: 64,
    ratioTolerance: 0.04
  }
};

const image4kSpec: ModelResolutionSpec = {
  supportedRatios: ["1:1", "4:3", "3:4", "16:9", "9:16"],
  supportedResolutions: [
    "2048x2048",
    "4096x4096",
    "2048x1536",
    "4096x3072",
    "1536x2048",
    "3072x4096",
    "2048x1152",
    "4096x2304",
    "1152x2048",
    "2304x4096"
  ],
  ratioResolutionMap: {
    "1:1": ["2048x2048", "4096x4096"],
    "4:3": ["2048x1536", "4096x3072"],
    "3:4": ["1536x2048", "3072x4096"],
    "16:9": ["2048x1152", "4096x2304"],
    "9:16": ["1152x2048", "2304x4096"]
  },
  defaultResolution: "4096x4096",
  allowCustomResolution: false,
  customResolution: {
    enabled: false,
    minWidth: 1024,
    maxWidth: 4096,
    minHeight: 1024,
    maxHeight: 4096,
    maxPixels: 4096 * 4096,
    step: 64,
    ratioTolerance: 0.04
  }
};

const video720Spec: ModelResolutionSpec = {
  supportedRatios: ["4:3", "3:4", "16:9", "9:16"],
  supportedResolutions: ["480P", "720P", "1080P"],
  ratioResolutionMap: {
    "4:3": ["480P", "720P", "1080P"],
    "3:4": ["480P", "720P", "1080P"],
    "16:9": ["480P", "720P", "1080P"],
    "9:16": ["480P", "720P", "1080P"]
  },
  defaultResolution: "720P",
  allowCustomResolution: false,
  customResolution: {
    enabled: false,
    minWidth: 480,
    maxWidth: 1920,
    minHeight: 480,
    maxHeight: 1920,
    maxPixels: 1920 * 1080,
    step: 2,
    ratioTolerance: 0.04
  }
};

const explicitModelResolutionSpecs: Record<string, ModelResolutionSpec> = {
  "newapi.gpt-image-2": standardImageSpec,
  "newapi.gpt-image-2-4k": image4kSpec,
  "newapi.oai-4k-gpt-image-2-4k": image4kSpec
};

export function resolutionSpecForTool(item: Pick<GenerationToolCatalogItem, "modelKey" | "mode">): ModelResolutionSpec {
  if (explicitModelResolutionSpecs[item.modelKey]) return explicitModelResolutionSpecs[item.modelKey];
  return item.mode === "image" ? standardImageSpec : video720Spec;
}

function nodeTypeForTool(item: Pick<GenerationToolCatalogItem, "mode">) {
  if (item.mode === "image") return "text_image_to_image";
  if (item.mode === "text_to_video") return "text_image_to_video";
  return item.mode;
}

function capabilityKeyForTool(item: Pick<GenerationToolCatalogItem, "mode">) {
  if (item.mode === "image_to_video") return "video.image.animate";
  if (item.mode === "text_to_video") return "video.generate";
  return "image.generate";
}

function inputModalitiesForTool(item: Pick<GenerationToolCatalogItem, "mode">) {
  if (item.mode === "image" || item.mode === "text_to_video" || item.mode === "image_to_video") return ["text", "image"];
  return ["text"];
}

function outputModalitiesForTool(item: Pick<GenerationToolCatalogItem, "mode">) {
  return item.mode === "image" ? ["image"] : ["video"];
}

export function buildModelCapabilitySchema(item: GenerationToolCatalogItem, existingSchema: Record<string, unknown> = {}) {
  const resolutionSpec = resolutionSpecForTool(item);
  const nodeType = nodeTypeForTool(item);
  const isVideo = item.mode !== "image";
  const capabilityKey = capabilityKeyForTool(item);
  const inputModalities = inputModalitiesForTool(item);
  const outputModalities = outputModalitiesForTool(item);
  const runtime = isVideo
    ? {
      generationMode: "async_polling",
      createEndpoint: "/v1/video/generations",
      timeoutMs: GENERATION_PROVIDER_REQUEST_TIMEOUT_MS,
      pollEndpoint: "/v1/video/generations/{{task_id}}",
      taskIdPath: "task_id",
      statusPath: "status",
      resultUrlPath: "url",
      pendingStatuses: ["queued", "pending", "processing", "running", "in_progress", "created"],
      successStatuses: ["success", "succeeded", "completed", "complete", "done"],
      failedStatuses: ["failed", "failure", "error", "cancelled", "canceled", "expired"]
    }
    : {
      generationMode: "sync_result",
      endpoint: "/v1/images/generations",
      timeoutMs: GENERATION_PROVIDER_REQUEST_TIMEOUT_MS,
      responseUrlPath: "data.0.url"
    };
  return {
    ...existingSchema,
    protocol: existingSchema.protocol || "QuantumNous/new-api-compatible",
    nodeType,
    capabilityKey,
    inputModalities,
    outputModalities,
    upstreamModelName: item.modelKey.replace(/^newapi\./, ""),
    newApi: {
      ...runtime,
      ...(existingSchema.newApi && typeof existingSchema.newApi === "object" ? existingSchema.newApi : {})
    },
    supportedRatios: resolutionSpec.supportedRatios,
    supportedResolutions: resolutionSpec.supportedResolutions,
    ratioResolutionMap: resolutionSpec.ratioResolutionMap,
    defaultResolution: resolutionSpec.defaultResolution,
    allowCustomResolution: resolutionSpec.allowCustomResolution,
    customResolution: resolutionSpec.customResolution
  };
}

export const generationToolCatalog: GenerationToolCatalogItem[] = [
  {
    toolKey: "image-gpt-image-2",
    name: "图像-GPT Image 2",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.gpt-image-2",
    description: "使用 GPT Image 2 生成通用高质量图像。",
    homeRecommended: true
  },
  {
    toolKey: "image-gpt-image-2-4k",
    name: "图像-GPT Image 2 4K",
    category: "image",
    mode: "image",
    cost: 10,
    modelKey: "newapi.gpt-image-2-4k",
    description: "使用 GPT Image 2 4K 生成更高规格图像。",
    homeRecommended: true
  },
  {
    toolKey: "image-oai-4k-gpt-image-2",
    name: "图像-OAI 4K GPT Image 2",
    category: "image",
    mode: "image",
    cost: 10,
    modelKey: "newapi.oai-4k-gpt-image-2-4k",
    description: "使用 OAI 4K GPT Image 2 生成高规格图像。"
  },
  {
    toolKey: "image-qwen-image-2",
    name: "图像-Qwen Image 2.0",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.Qwen-Image-2.0",
    description: "使用 Qwen Image 2.0 生成中文语义友好的图像。",
    homeRecommended: true
  },
  {
    toolKey: "image-happyhorse-1",
    name: "图像-HappyHorse 1.0",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.HappyHorse-1.0",
    description: "使用 HappyHorse 1.0 生成创意图像。"
  },
  {
    toolKey: "image-doubao",
    name: "图像-豆包基础",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.doubao",
    description: "使用豆包基础模型生成图像。"
  },
  {
    toolKey: "image-doubao-expert",
    name: "图像-豆包专家",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.doubao-expert",
    description: "使用豆包专家模型生成图像。"
  },
  {
    toolKey: "image-doubao-image",
    name: "图像-豆包图像",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.doubao-image",
    description: "使用豆包图像模型生成图像。"
  },
  {
    toolKey: "image-doubao-pro",
    name: "图像-豆包 Pro",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.doubao-pro",
    description: "使用豆包 Pro 模型生成图像。"
  },
  {
    toolKey: "image-doubao-think",
    name: "图像-豆包 Think",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.doubao-think",
    description: "使用豆包 Think 模型生成图像。"
  },
  {
    toolKey: "image-doubao-music",
    name: "图像-豆包 Music",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.doubao-music",
    description: "使用豆包 Music 模型生成图像。"
  },
  {
    toolKey: "image-jimeng-3-0",
    name: "图像-即梦 3.0",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.jimeng-3.0",
    description: "使用即梦 3.0 生成图像。"
  },
  {
    toolKey: "image-jimeng-3-1",
    name: "图像-即梦 3.1",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.jimeng-3.1",
    description: "使用即梦 3.1 生成图像。"
  },
  {
    toolKey: "image-jimeng-4-0",
    name: "图像-即梦 4.0",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.jimeng-4.0",
    description: "使用即梦 4.0 生成图像。"
  },
  {
    toolKey: "image-jimeng-4-1",
    name: "图像-即梦 4.1",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.jimeng-4.1",
    description: "使用即梦 4.1 生成图像。"
  },
  {
    toolKey: "image-jimeng-4-5",
    name: "图像-即梦 4.5",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.jimeng-4.5",
    description: "使用即梦 4.5 生成图像。"
  },
  {
    toolKey: "image-jimeng-4-6",
    name: "图像-即梦 4.6",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.jimeng-4.6",
    description: "使用即梦 4.6 生成图像。"
  },
  {
    toolKey: "image-jimeng-5-0",
    name: "图像-即梦 5.0",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.jimeng-5.0",
    description: "使用即梦 5.0 生成图像。",
    homeRecommended: true
  },
  {
    toolKey: "image-jimeng-image-3-0",
    name: "图像-即梦图像 3.0",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.jimeng-image-3.0",
    description: "使用即梦图像 3.0 生成图像。"
  },
  {
    toolKey: "image-jimeng-image-3-1",
    name: "图像-即梦图像 3.1",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.jimeng-image-3.1",
    description: "使用即梦图像 3.1 生成图像。"
  },
  {
    toolKey: "image-jimeng-image-4-0",
    name: "图像-即梦图像 4.0",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.jimeng-image-4.0",
    description: "使用即梦图像 4.0 生成图像。"
  },
  {
    toolKey: "image-jimeng-image-4-1",
    name: "图像-即梦图像 4.1",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.jimeng-image-4.1",
    description: "使用即梦图像 4.1 生成图像。"
  },
  {
    toolKey: "image-jimeng-image-4-5",
    name: "图像-即梦图像 4.5",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.jimeng-image-4.5",
    description: "使用即梦图像 4.5 生成图像。"
  },
  {
    toolKey: "image-jimeng-image-4-6",
    name: "图像-即梦图像 4.6",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.jimeng-image-4.6",
    description: "使用即梦图像 4.6 生成图像。"
  },
  {
    toolKey: "image-jimeng-image-5-0",
    name: "图像-即梦图像 5.0",
    category: "image",
    mode: "image",
    cost: 5,
    modelKey: "newapi.jimeng-image-5.0",
    description: "使用即梦图像 5.0 生成图像。",
    homeRecommended: true
  },
  {
    toolKey: "video-doubao-video",
    name: "视频-豆包视频",
    category: "video",
    mode: "text_to_video",
    cost: 30,
    modelKey: "newapi.doubao-video",
    description: "使用豆包视频模型生成短视频。"
  },
  {
    toolKey: "video-jimeng-video-2-0",
    name: "视频-即梦视频 2.0",
    category: "video",
    mode: "text_to_video",
    cost: 30,
    modelKey: "newapi.jimeng-video-2.0",
    description: "使用即梦视频 2.0 生成短视频。"
  },
  {
    toolKey: "video-jimeng-video-2-0-pro",
    name: "视频-即梦视频 2.0 Pro",
    category: "video",
    mode: "text_to_video",
    cost: 40,
    modelKey: "newapi.jimeng-video-2.0-pro",
    description: "使用即梦视频 2.0 Pro 生成短视频。"
  },
  {
    toolKey: "video-jimeng-video-3-0",
    name: "视频-即梦视频 3.0",
    category: "video",
    mode: "text_to_video",
    cost: 35,
    modelKey: "newapi.jimeng-video-3.0",
    description: "使用即梦视频 3.0 生成短视频。"
  },
  {
    toolKey: "video-jimeng-video-3-0-fast",
    name: "视频-即梦视频 3.0 Fast",
    category: "video",
    mode: "text_to_video",
    cost: 30,
    modelKey: "newapi.jimeng-video-3.0-fast",
    description: "使用即梦视频 3.0 Fast 快速生成短视频。",
    homeRecommended: true
  },
  {
    toolKey: "video-jimeng-video-3-0-pro",
    name: "视频-即梦视频 3.0 Pro",
    category: "video",
    mode: "text_to_video",
    cost: 45,
    modelKey: "newapi.jimeng-video-3.0-pro",
    description: "使用即梦视频 3.0 Pro 生成高质量短视频。"
  },
  {
    toolKey: "video-jimeng-video-3-5-pro",
    name: "视频-即梦视频 3.5 Pro",
    category: "video",
    mode: "text_to_video",
    cost: 45,
    modelKey: "newapi.jimeng-video-3.5-pro",
    description: "使用即梦视频 3.5 Pro 生成高质量短视频。",
    homeRecommended: true
  },
  {
    toolKey: "video-jimeng-seedance-2-0",
    name: "视频-即梦 Seedance 2.0",
    category: "video",
    mode: "text_to_video",
    cost: 30,
    modelKey: "newapi.jimeng-video-seedance-2.0",
    description: "使用即梦 Seedance 2.0 生成短视频。"
  },
  {
    toolKey: "video-jimeng-seedance-2-0-fast",
    name: "视频-即梦 Seedance 2.0 Fast",
    category: "video",
    mode: "text_to_video",
    cost: 25,
    modelKey: "newapi.jimeng-video-seedance-2.0-fast",
    description: "使用即梦 Seedance 2.0 Fast 快速生成短视频。"
  },
  {
    toolKey: "video-jimeng-seedance-2-0-mini",
    name: "视频-即梦 Seedance 2.0 Mini",
    category: "video",
    mode: "text_to_video",
    cost: 20,
    modelKey: "newapi.jimeng-video-seedance-2.0-mini",
    description: "使用即梦 Seedance 2.0 Mini 轻量生成短视频。"
  },
  {
    toolKey: "video-seedance-2-0",
    name: "视频-Seedance 2.0",
    category: "video",
    mode: "text_to_video",
    cost: 30,
    modelKey: "newapi.seedance-2.0",
    description: "使用 Seedance 2.0 生成短视频。"
  },
  {
    toolKey: "video-seedance-2-0-fast",
    name: "视频-Seedance 2.0 Fast",
    category: "video",
    mode: "text_to_video",
    cost: 25,
    modelKey: "newapi.seedance-2.0-fast",
    description: "使用 Seedance 2.0 Fast 快速生成短视频。"
  },
  {
    toolKey: "video-seedance-2-0-mini",
    name: "视频-Seedance 2.0 Mini",
    category: "video",
    mode: "text_to_video",
    cost: 20,
    modelKey: "newapi.seedance-2.0-mini",
    description: "使用 Seedance 2.0 Mini 轻量生成短视频。"
  },
  {
    toolKey: "video-kling-v1",
    name: "视频-可灵 V1",
    category: "video",
    mode: "text_to_video",
    cost: 25,
    modelKey: "newapi.kling-v1",
    description: "使用可灵 V1 生成短视频。"
  },
  {
    toolKey: "video-kling-v1-5",
    name: "视频-可灵 V1.5",
    category: "video",
    mode: "text_to_video",
    cost: 25,
    modelKey: "newapi.kling-v1-5",
    description: "使用可灵 V1.5 生成短视频。"
  },
  {
    toolKey: "video-kling-v1-6",
    name: "视频-可灵 V1.6",
    category: "video",
    mode: "text_to_video",
    cost: 25,
    modelKey: "newapi.kling-v1-6",
    description: "使用可灵 V1.6 生成短视频。"
  },
  {
    toolKey: "video-kling-v2-1",
    name: "视频-可灵 V2.1",
    category: "video",
    mode: "text_to_video",
    cost: 30,
    modelKey: "newapi.kling-v2-1",
    description: "使用可灵 V2.1 生成短视频。"
  },
  {
    toolKey: "video-kling-v2-1-master",
    name: "视频-可灵 V2.1 Master",
    category: "video",
    mode: "text_to_video",
    cost: 45,
    modelKey: "newapi.kling-v2-1-master",
    description: "使用可灵 V2.1 Master 生成高质量短视频。"
  },
  {
    toolKey: "video-kling-v2-5-turbo",
    name: "视频-可灵 V2.5 Turbo",
    category: "video",
    mode: "text_to_video",
    cost: 35,
    modelKey: "newapi.kling-v2-5-turbo",
    description: "使用可灵 V2.5 Turbo 生成短视频。"
  },
  {
    toolKey: "video-kling-v2-6",
    name: "视频-可灵 V2.6",
    category: "video",
    mode: "text_to_video",
    cost: 35,
    modelKey: "newapi.kling-v2-6",
    description: "使用可灵 V2.6 生成短视频。"
  },
  {
    toolKey: "video-kling-v2-master",
    name: "视频-可灵 V2 Master",
    category: "video",
    mode: "text_to_video",
    cost: 45,
    modelKey: "newapi.kling-v2-master",
    description: "使用可灵 V2 Master 生成高质量短视频。"
  },
  {
    toolKey: "video-kling-v3",
    name: "视频-可灵 V3",
    category: "video",
    mode: "text_to_video",
    cost: 45,
    modelKey: "newapi.kling-v3",
    description: "使用可灵 V3 生成高质量短视频。",
    homeRecommended: true
  },
  {
    toolKey: "video-kling-video-2-0",
    name: "视频-可灵 2.0",
    category: "video",
    mode: "text_to_video",
    cost: 30,
    modelKey: "newapi.kling-video-2.0",
    description: "使用可灵视频 2.0 生成短视频。"
  },
  {
    toolKey: "video-kling-video-2-1",
    name: "视频-可灵 2.1",
    category: "video",
    mode: "text_to_video",
    cost: 30,
    modelKey: "newapi.kling-video-2.1",
    description: "使用可灵视频 2.1 生成短视频。"
  },
  {
    toolKey: "video-kling-video-2-1-hq",
    name: "视频-可灵 2.1 HQ",
    category: "video",
    mode: "text_to_video",
    cost: 40,
    modelKey: "newapi.kling-video-2.1-hq",
    description: "使用可灵视频 2.1 HQ 生成高质量短视频。"
  },
  {
    toolKey: "video-kling-video-2-5-turbo",
    name: "视频-可灵 2.5 Turbo",
    category: "video",
    mode: "text_to_video",
    cost: 35,
    modelKey: "newapi.kling-video-2.5-turbo",
    description: "使用可灵视频 2.5 Turbo 生成短视频。"
  },
  {
    toolKey: "video-kling-video-3-0",
    name: "视频-可灵 3.0",
    category: "video",
    mode: "text_to_video",
    cost: 45,
    modelKey: "newapi.kling-video-3.0",
    description: "使用可灵视频 3.0 生成高质量短视频。"
  },
  {
    toolKey: "i2v-kling-image",
    name: "图生视频-可灵图像",
    category: "video",
    mode: "image_to_video",
    cost: 35,
    modelKey: "newapi.kling-image",
    description: "上传图片并使用可灵图像模型生成动态视频。"
  },
  {
    toolKey: "i2v-kling-image-i2i",
    name: "图生视频-可灵图像 I2I",
    category: "video",
    mode: "image_to_video",
    cost: 35,
    modelKey: "newapi.kling-image-i2i",
    description: "上传图片并使用可灵图像 I2I 生成动态视频。"
  },
  {
    toolKey: "i2v-kling-image-v1-5",
    name: "图生视频-可灵图像 V1.5",
    category: "video",
    mode: "image_to_video",
    cost: 35,
    modelKey: "newapi.kling-image-v1-5",
    description: "上传图片并使用可灵图像 V1.5 生成动态视频。"
  },
  {
    toolKey: "i2v-kling-image-v2",
    name: "图生视频-可灵图像 V2",
    category: "video",
    mode: "image_to_video",
    cost: 40,
    modelKey: "newapi.kling-image-v2",
    description: "上传图片并使用可灵图像 V2 生成动态视频。"
  },
  {
    toolKey: "i2v-kling-image-v2-1",
    name: "图生视频-可灵图像 V2.1",
    category: "video",
    mode: "image_to_video",
    cost: 40,
    modelKey: "newapi.kling-image-v2-1",
    description: "上传图片并使用可灵图像 V2.1 生成动态视频。"
  },
  {
    toolKey: "i2v-kling-action-clone",
    name: "视频-可灵动作克隆",
    category: "video",
    mode: "image_to_video",
    cost: 40,
    modelKey: "newapi.kling-action-clone",
    description: "上传参考素材并使用可灵动作克隆生成视频。"
  },
  {
    toolKey: "i2v-kling-video-extend",
    name: "视频-可灵视频延展",
    category: "video",
    mode: "image_to_video",
    cost: 40,
    modelKey: "newapi.kling-video-extend",
    description: "上传参考素材并使用可灵视频延展生成视频。"
  },
  {
    toolKey: "i2v-kling-first-last-frame",
    name: "视频-可灵首尾帧",
    category: "video",
    mode: "image_to_video",
    cost: 40,
    modelKey: "newapi.kling-video-first-last-frame",
    description: "上传首尾帧素材并使用可灵生成过渡视频。"
  }
];

function toolFields(mode: GenerationToolMode) {
  if (mode === "image") return ["prompt", "style", "ratio", "resolution", "model"];
  if (mode === "image_to_video") return ["upload", "prompt", "style", "ratio", "resolution", "duration", "model"];
  return ["prompt", "style", "ratio", "resolution", "duration", "model"];
}

function outputTypeForMode(mode: GenerationToolMode) {
  return mode === "image" ? "image" : "video";
}

function referenceImageAssetSlot(label = "参考图") {
  return [{
    slotKey: "reference_image",
    label,
    type: "image",
    acceptTypes: ["image"],
    minCount: 1,
    maxCount: 1,
    required: true
  }];
}

function assetSlotsForTool(item: GenerationToolCatalogItem) {
  if (item.mode !== "image_to_video") return [];
  return referenceImageAssetSlot("参考图");
}

function toolOptions(item: GenerationToolCatalogItem) {
  const resolutionSpec = resolutionSpecForTool(item);
  const base = item.mode === "image"
    ? {
      styles: ["深空电影感", "冷调商业摄影", "品牌漫画", "赛博霓虹"],
      ratios: resolutionSpec.supportedRatios,
      resolutions: resolutionSpec.supportedResolutions,
      ratioResolutionMap: resolutionSpec.ratioResolutionMap,
      defaultResolution: resolutionSpec.defaultResolution,
      allowCustomResolution: resolutionSpec.allowCustomResolution,
      customResolution: resolutionSpec.customResolution
    }
    : {
      styles: ["电影运镜", "产品广告", "赛博霓虹", "真实记录"],
      ratios: resolutionSpec.supportedRatios,
      resolutions: resolutionSpec.supportedResolutions,
      ratioResolutionMap: resolutionSpec.ratioResolutionMap,
      defaultResolution: resolutionSpec.defaultResolution,
      allowCustomResolution: resolutionSpec.allowCustomResolution,
      customResolution: resolutionSpec.customResolution,
      durations: ["5 秒", "8 秒", "12 秒"]
    };

  return {
    ...base,
    models: [item.modelKey],
    defaultModelKey: item.modelKey,
    modelLabels: {
      [item.modelKey]: item.name.replace(/^(图像|视频|图生视频)-/, "")
    },
    uploadMin: item.mode === "image_to_video" ? 1 : 0,
    uploadMax: 1,
    acceptAssetTypes: ["image"],
    referenceAcceptAssetTypes: ["image"],
    referenceUploadMin: item.mode === "image_to_video" ? 1 : 0,
    referenceUploadMax: 1,
    allowReferenceUpload: item.mode !== "image_to_video"
  };
}

function toolModes(item: GenerationToolCatalogItem) {
  const baseOptions = toolOptions(item);
  const common = {
    outputType: outputTypeForMode(item.mode),
    fields: toolFields(item.mode),
    costPoints: item.cost,
    allowedModels: [item.modelKey],
    defaultModelKey: item.modelKey,
    enabled: true
  };
  if (item.mode === "image") {
    return [{
      ...common,
      modeKey: "text_image_to_image",
      name: "图文生图",
      assetSlots: [],
      options: {
        ...baseOptions,
        uploadMin: 0,
        uploadMax: 1,
        acceptAssetTypes: ["image"],
        referenceAcceptAssetTypes: ["image"],
        referenceUploadMin: 0,
        referenceUploadMax: 1,
        allowReferenceUpload: true
      },
      default: true
    }];
  }
  return [{
    ...common,
    modeKey: item.mode === "text_to_video" ? "text_image_to_video" : item.mode,
    name: "图文生视频",
    assetSlots: assetSlotsForTool(item),
    options: baseOptions,
    default: true
  }];
}

export function buildGenerationTools() {
  return generationToolCatalog.map((item, index) => ({
    modes: toolModes(item),
    assetSlots: assetSlotsForTool(item),
    outputTypes: [outputTypeForMode(item.mode)],
    homeTabs: [
      ...(item.homeRecommended ? ["recommended"] : []),
      outputTypeForMode(item.mode) === "image" ? "ai_image" : "ai_video"
    ],
    homeRecommended: Boolean(item.homeRecommended),
    homeSort: 1000 - index * 10,
    searchKeywords: [
      item.category === "image" ? "生图" : "生视频",
      item.mode === "image" ? "图文生图" : "图文生视频",
      item.name,
      item.modelKey
    ].filter(Boolean),
    toolKey: item.toolKey,
    name: item.name,
    category: item.category,
    description: item.description,
    icon: item.category === "image" ? "image" : "video",
    cost: item.cost,
    fields: toolFields(item.mode),
    options: toolOptions(item),
    featured: Boolean(item.homeRecommended),
    enabled: true,
    sort: 1000 - index * 10
  }));
}
