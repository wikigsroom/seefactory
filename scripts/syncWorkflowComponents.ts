import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import { ComponentDefinitionModel, ModelCapabilityModel } from "../src/models/index.js";

const allClientRuntimes = [
  "h5-google",
  "h5-x",
  "h5-crypto",
  "telegram-tma",
  "wechat-miniapp",
  "alipay-miniapp",
  "douyin-miniapp",
  "qq-miniapp"
];

const defaultImageRatioResolutionMap = {
  "1:1": ["512x512", "1024x1024"],
  "4:3": ["1024x768", "1365x1024"],
  "3:4": ["768x1024", "1024x1365"],
  "16:9": ["1024x576", "1792x1024"],
  "9:16": ["576x1024", "1024x1792"]
};

const defaultVideoQualities = ["480P", "720P", "1080P"];
const defaultVideoRatios = ["4:3", "3:4", "16:9", "9:16", "1:1"];

function componentKeyFor(modelKey: string) {
  return `model.${modelKey}`.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-").slice(0, 140);
}

function outputModalitiesOf(model: any) {
  return Array.isArray(model.outputModalities) && model.outputModalities.length
    ? model.outputModalities.map((item: unknown) => String(item))
    : [String(model.modality || "image")];
}

function categoryOf(model: any) {
  const outputs = outputModalitiesOf(model);
  if (outputs.includes("video") || model.modality === "video") return "video";
  if (outputs.includes("image") || model.modality === "image") return "image";
  if (outputs.includes("audio") || model.modality === "audio") return "audio";
  return "utility";
}

function schemaOf(model: any) {
  return model.schema && typeof model.schema === "object" ? model.schema : {};
}

function buildInputSchema(model: any) {
  const category = categoryOf(model);
  const baseProperties: Record<string, unknown> = {
    prompt: { type: "string", title: "提示词", minLength: 1 },
    modelKey: { type: "string", title: "模型", const: model.modelKey },
    inputAssetIds: { type: "array", title: "输入素材", items: { type: "string" } }
  };
  if (category === "image") {
    baseProperties.ratio = { type: "string", title: "比例", enum: Object.keys(defaultImageRatioResolutionMap) };
    baseProperties.resolution = { type: "string", title: "分辨率" };
    baseProperties.style = { type: "string", title: "风格" };
  }
  if (category === "video") {
    baseProperties.ratio = { type: "string", title: "比例", enum: defaultVideoRatios };
    baseProperties.quality = { type: "string", title: "精度", enum: defaultVideoQualities };
    baseProperties.duration = { type: "number", title: "时长" };
    baseProperties.style = { type: "string", title: "风格" };
  }
  return {
    type: "object",
    required: ["prompt", "modelKey"],
    properties: baseProperties
  };
}

function buildOutputSchema(model: any) {
  const category = categoryOf(model);
  return {
    type: "object",
    properties: {
      workId: { type: "string", title: "作品 ID" },
      assetIds: { type: "array", title: "素材 ID", items: { type: "string" } },
      outputType: { type: "string", const: category === "video" ? "video" : category === "audio" ? "audio" : "image" }
    }
  };
}

function buildUiSchema(model: any) {
  const category = categoryOf(model);
  const schema = schemaOf(model);
  if (category === "video") {
    return {
      fields: ["prompt", "style", "ratio", "quality", "duration", "model"],
      ratios: schema.ratios || defaultVideoRatios,
      videoQualityOptions: schema.videoQualityOptions || schema.qualities || defaultVideoQualities,
      modelLocked: true
    };
  }
  if (category === "image") {
    const ratioResolutionMap = schema.ratioResolutionMap || defaultImageRatioResolutionMap;
    return {
      fields: ["prompt", "style", "ratio", "resolution", "model"],
      ratios: schema.ratios || Object.keys(ratioResolutionMap),
      ratioResolutionMap,
      allowCustomResolution: false,
      modelLocked: true
    };
  }
  return {
    fields: ["prompt", "model"],
    modelLocked: true
  };
}

async function main() {
  await connectMongo();
  const models = await ModelCapabilityModel.find({
    status: "online",
    deletedAt: null
  }).sort({ modality: 1, modelKey: 1 }).lean();

  let created = 0;
  let skipped = 0;
  for (const model of models as any[]) {
    const schema = schemaOf(model);
    const category = categoryOf(model);
    const componentKey = componentKeyFor(String(model.modelKey));
    const ratioResolutionMap = category === "image"
      ? schema.ratioResolutionMap || defaultImageRatioResolutionMap
      : {};
    const videoQualityOptions = category === "video"
      ? schema.videoQualityOptions || schema.qualities || defaultVideoQualities
      : [];

    const result = await ComponentDefinitionModel.updateOne(
      { componentKey },
      {
        $setOnInsert: {
          componentKey,
          label: `${model.name || model.modelKey}`,
          displayName: `${model.name || model.modelKey}`,
          category,
          description: `调用 ${model.name || model.modelKey} 的 ${category} 生成节点。`,
          modelKey: model.modelKey,
          inputSchema: buildInputSchema(model),
          outputSchema: buildOutputSchema(model),
          uiSchema: buildUiSchema(model),
          supportedPlatforms: allClientRuntimes,
          allowedInLinear: true,
          allowedPublishModes: ["open_free", "closed_paid"],
          ratioResolutionMap,
          videoQualityOptions,
          timeoutSeconds: Number(schema.timeoutSeconds || (category === "video" ? 600 : 180)),
          retryPolicy: { maxRetries: 1 },
          enabled: true
        }
      },
      { upsert: true }
    );
    if (result.upsertedCount) created += 1;
    else skipped += 1;
  }

  console.log(JSON.stringify({
    onlineModels: models.length,
    created,
    skipped
  }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectMongo();
  });
