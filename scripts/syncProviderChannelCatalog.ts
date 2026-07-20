import {
  AuditLogModel,
  ComponentDefinitionModel,
  ModelCapabilityModel,
  ProviderModel,
  ProviderModelRawModel,
  ToolModel
} from "../src/models/index.js";
import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import {
  providerCapabilityDefaults,
  providerChannelDefinitions,
  providerChannelForModel,
  providerModelCatalog,
  providerModelFamilyCatalog,
  providerModelKey,
  providerModelPublicName
} from "../src/config/providerChannelCatalog.js";

function toolModelKeys(tool: any) {
  const keys = new Set<string>();
  const options = tool.options || {};
  for (const key of Array.isArray(options.models) ? options.models : []) keys.add(String(key));
  if (options.defaultModelKey) keys.add(String(options.defaultModelKey));
  for (const mode of Array.isArray(tool.modes) ? tool.modes : []) {
    for (const key of Array.isArray(mode.allowedModels) ? mode.allowedModels : []) keys.add(String(key));
    if (mode.defaultModelKey) keys.add(String(mode.defaultModelKey));
  }
  return [...keys].filter(Boolean);
}

async function main() {
  const apply = process.argv.includes("--apply");
  await connectMongo();

  const provider: any = await ProviderModel.findOne({ providerKey: "newapi", deletedAt: null });
  if (!provider) throw new Error("Provider newapi not found.");

  const rawModels: any[] = await ProviderModelRawModel.find({ providerKey: "newapi" })
    .select("upstreamModelName status")
    .lean();
  const actualIds = rawModels.map((item) => String(item.upstreamModelName)).sort();
  const catalogIds = providerModelCatalog.map((item) => item.upstreamModelName).sort();
  const missing = catalogIds.filter((id) => !actualIds.includes(id));
  const unexpected = actualIds.filter((id) => !catalogIds.includes(id));
  if (missing.length || unexpected.length) {
    throw new Error(`Provider catalog mismatch: missing=${JSON.stringify(missing)} unexpected=${JSON.stringify(unexpected)}`);
  }

  const desiredModelKeys = providerModelCatalog.map((item) => providerModelKey(item.upstreamModelName));
  const desiredModelKeySet = new Set(desiredModelKeys);
  const existingCapabilities = await ModelCapabilityModel.find({ providerKey: "newapi" })
    .select("modelKey deletedAt status publicEnabled")
    .lean();
  const staleCapabilityCount = existingCapabilities.filter((item: any) => (
    !item.deletedAt && !desiredModelKeySet.has(String(item.modelKey))
  )).length;

  const tools: any[] = await ToolModel.find({ enabled: true, deletedAt: null }).select("_id toolKey options modes").lean();
  const staleTools = tools.filter((tool) => {
    const keys = toolModelKeys(tool);
    return keys.length > 0 && keys.every((key) => !desiredModelKeySet.has(key));
  });
  const staleComponentCount = await ComponentDefinitionModel.countDocuments({
    enabled: true,
    deletedAt: null,
    modelKey: { $nin: desiredModelKeys }
  });

  const preview = {
    apply,
    providerKey: provider.providerKey,
    modelCount: providerModelCatalog.length,
    familyCount: providerModelFamilyCatalog().length,
    stableCount: providerModelCatalog.filter((item) => providerChannelForModel(item.upstreamModelName)?.type === "stable").length,
    discountCount: providerModelCatalog.filter((item) => providerChannelForModel(item.upstreamModelName)?.type === "discount").length,
    staleCapabilityCount,
    staleToolCount: staleTools.length,
    staleComponentCount
  };

  if (!apply) {
    console.log(JSON.stringify(preview, null, 2));
    return;
  }

  const now = new Date();
  const previousSettings = provider.settings && typeof provider.settings === "object" ? provider.settings : {};
  provider.settings = {
    ...previousSettings,
    modelChannelPrefixes: providerChannelDefinitions.map((channel) => channel.prefix),
    modelChannelDefinitions: providerChannelDefinitions,
    modelFamilyCatalog: providerModelFamilyCatalog(),
    modelChannelCatalogUpdatedAt: now.toISOString()
  };
  provider.markModified("settings");
  await provider.save();

  for (const item of providerModelCatalog) {
    const channel = providerChannelForModel(item.upstreamModelName);
    if (!channel) throw new Error(`Channel definition missing for ${item.upstreamModelName}`);
    const capability = providerCapabilityDefaults(item.nodeType);
    // Use the native collection so the migration also works while an older
    // production process is still running with a pre-channel Mongoose schema.
    await ModelCapabilityModel.collection.findOneAndUpdate(
      { modelKey: providerModelKey(item.upstreamModelName) },
      {
        $set: {
          name: item.upstreamModelName,
          publicName: providerModelPublicName(item),
          publicVisible: true,
          publicEnabled: false,
          qualityLabel: channel.label,
          publicSort: channel.publicSort,
          modality: item.modality,
          providerKey: "newapi",
          provider: "newapi",
          upstreamModelName: item.upstreamModelName,
          capabilityKey: capability.capabilityKey,
          nodeType: item.nodeType,
          inputModalities: capability.inputModalities,
          outputModalities: capability.outputModalities,
          status: "testing",
          deletedAt: null,
          deletedBy: null,
          schema: {
            protocol: "QuantumNous/new-api-compatible",
            nodeType: item.nodeType,
            upstreamModelName: item.upstreamModelName,
            capabilityKey: capability.capabilityKey,
            inputModalities: capability.inputModalities,
            outputModalities: capability.outputModalities,
            modelFamilyKey: item.familyKey,
            modelFamilyName: item.familyName,
            modelVariantName: item.variantName,
            channelPrefix: channel.prefix,
            channelType: channel.type,
            channelLabel: channel.label,
            capabilityVerified: false,
            pricingPending: true
          }
        },
        $setOnInsert: {
          pricePoints: 0,
          priceCents: 0,
          latencyMs: 1000,
          pricingVersion: 1
        }
      },
      { upsert: true, returnDocument: "after" }
    );
  }

  const staleCapabilities = await ModelCapabilityModel.updateMany(
    { providerKey: "newapi", modelKey: { $nin: desiredModelKeys }, deletedAt: null },
    { $set: { publicEnabled: false, status: "offline", deletedAt: now } }
  );
  const mappedRawModels = await ProviderModelRawModel.updateMany(
    { providerKey: "newapi", upstreamModelName: { $in: catalogIds } },
    { $set: { status: "mapped" } }
  );
  const disabledTools = await ToolModel.updateMany(
    { _id: { $in: staleTools.map((tool) => tool._id) } },
    { $set: { enabled: false } }
  );
  const disabledComponents = await ComponentDefinitionModel.updateMany(
    { enabled: true, deletedAt: null, modelKey: { $nin: desiredModelKeys } },
    { $set: { enabled: false } }
  );

  const result = {
    ...preview,
    apply: true,
    upsertedOrUpdatedCapabilities: providerModelCatalog.length,
    staleCapabilitiesDisabled: staleCapabilities.modifiedCount,
    rawModelsMapped: mappedRawModels.modifiedCount,
    staleToolsDisabled: disabledTools.modifiedCount,
    staleComponentsDisabled: disabledComponents.modifiedCount
  };
  await AuditLogModel.create({
    action: "sync_provider_channel_catalog",
    module: "providers",
    targetId: String(provider._id),
    before: {
      modelChannelDefinitions: previousSettings.modelChannelDefinitions || [],
      modelFamilyCatalogCount: Array.isArray(previousSettings.modelFamilyCatalog) ? previousSettings.modelFamilyCatalog.length : 0,
      activeCapabilityCount: existingCapabilities.filter((item: any) => !item.deletedAt).length
    },
    after: result,
    requestId: `system-provider-channel-catalog-${Date.now()}`
  });

  console.log(JSON.stringify(result, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectMongo().catch(() => undefined);
  });
