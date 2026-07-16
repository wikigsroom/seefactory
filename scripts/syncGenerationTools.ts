import { buildGenerationTools, buildModelCapabilitySchema, generationToolCatalog } from "../src/config/generationToolCatalog.js";
import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import { ModelCapabilityModel, ToolCategoryModel, ToolModel } from "../src/models/index.js";

async function main() {
  await connectMongo();

  const allDesiredTools = buildGenerationTools();
  const modelKeys = allDesiredTools.map((tool) => tool.options.defaultModelKey);
  const capabilities = await ModelCapabilityModel.find({
    modelKey: { $in: modelKeys },
    status: "online",
    deletedAt: null
  }).select("modelKey schema").lean();
  const onlineModelKeys = new Set(capabilities.map((item) => item.modelKey));
  const missingModelKeys = modelKeys.filter((modelKey) => !onlineModelKeys.has(modelKey));
  const desiredTools = allDesiredTools.filter((tool) => onlineModelKeys.has(tool.options.defaultModelKey));
  const desiredToolKeys = desiredTools.map((tool) => tool.toolKey);
  const deployableCatalog = generationToolCatalog.filter((item) => onlineModelKeys.has(item.modelKey));

  const capabilityByModelKey = new Map(capabilities.map((item: any) => [item.modelKey, item]));
  for (const item of deployableCatalog) {
    const capability: any = capabilityByModelKey.get(item.modelKey);
    const schema = buildModelCapabilitySchema(item, capability?.schema || {});
    await ModelCapabilityModel.updateOne(
      { modelKey: item.modelKey },
      {
        $set: {
          modality: item.mode === "image" ? "image" : "video",
          capabilityKey: schema.capabilityKey,
          nodeType: schema.nodeType,
          inputModalities: schema.inputModalities,
          outputModalities: schema.outputModalities,
          upstreamModelName: item.modelKey.replace(/^newapi\./, ""),
          pricePoints: item.cost,
          priceCents: item.cost,
          schema
        }
      }
    );
  }

  await ToolCategoryModel.updateOne(
    { key: "image" },
    { $set: { key: "image", name: "图片生成", sort: 90, enabled: true, deletedAt: null } },
    { upsert: true }
  );
  await ToolCategoryModel.updateOne(
    { key: "video" },
    { $set: { key: "video", name: "视频生成", sort: 80, enabled: true, deletedAt: null } },
    { upsert: true }
  );

  for (const tool of desiredTools) {
    await ToolModel.updateOne(
      { toolKey: tool.toolKey },
      {
        $set: {
          ...tool,
          deletedAt: null,
          deletedBy: null
        }
      },
      { upsert: true }
    );
  }

  const softDeleted = await ToolModel.updateMany(
    {
      toolKey: { $nin: desiredToolKeys },
      deletedAt: null
    },
    {
      $set: {
        enabled: false,
        deletedAt: new Date()
      }
    }
  );

  const imageCount = desiredTools.filter((tool) => tool.category === "image").length;
  const videoCount = desiredTools.filter((tool) => tool.category === "video").length;
  console.log(JSON.stringify({
    ok: true,
    total: desiredTools.length,
    imageCount,
    videoCount,
    modelSpecsUpdated: deployableCatalog.length,
    missingModelKeys,
    softDeleted: softDeleted.modifiedCount,
    firstTool: desiredTools[0]?.toolKey,
    lastTool: desiredTools[desiredTools.length - 1]?.toolKey
  }, null, 2));

  await disconnectMongo();
}

main().catch(async (error) => {
  console.error(error);
  await disconnectMongo().catch(() => undefined);
  process.exit(1);
});
