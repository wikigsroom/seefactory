import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import {
  providerChannelForModel,
  providerModelCatalog,
  providerModelKey
} from "../src/config/providerChannelCatalog.js";
import { callablePublicationState } from "../src/config/providerChannelRelease.js";
import { AuditLogModel, ModelCapabilityModel, ProviderModel } from "../src/models/index.js";
import { testProvider } from "../src/services/provider.service.js";

function recordOf(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

async function main() {
  const apply = process.argv.includes("--apply");
  await connectMongo();

  const provider: any = await ProviderModel.findOne({ providerKey: "newapi", deletedAt: null });
  if (!provider) throw new Error("Provider newapi not found.");
  if (provider.status !== "enabled") throw new Error(`Provider newapi is not enabled: ${provider.status}`);

  // This verifies address, credentials and model visibility only. It never submits a generation.
  const providerTest = await testProvider(provider);
  if (!providerTest.ok) throw new Error(providerTest.error || "Provider model listing failed.");
  const upstreamIds = new Set((providerTest.models || []).map((item) => item.id));
  const missingUpstreamModels = providerModelCatalog
    .map((item) => item.upstreamModelName)
    .filter((modelName) => !upstreamIds.has(modelName));
  if (missingUpstreamModels.length) {
    throw new Error(`Provider models missing upstream: ${JSON.stringify(missingUpstreamModels)}`);
  }

  const modelKeys = providerModelCatalog.map((item) => providerModelKey(item.upstreamModelName));
  const capabilities: any[] = await ModelCapabilityModel.find({
    modelKey: { $in: modelKeys },
    deletedAt: null
  }).select("modelKey modality status publicEnabled schema").lean();
  const capabilityByKey = new Map(capabilities.map((item) => [String(item.modelKey), item]));
  const missingCapabilities = modelKeys.filter((modelKey) => !capabilityByKey.has(modelKey));
  if (missingCapabilities.length) {
    throw new Error(`Provider capabilities missing: ${JSON.stringify(missingCapabilities)}`);
  }

  const desired = providerModelCatalog.map((item) => {
    const channel = providerChannelForModel(item.upstreamModelName);
    if (!channel) throw new Error(`Channel definition missing for ${item.upstreamModelName}`);
    const modelKey = providerModelKey(item.upstreamModelName);
    const capability: any = capabilityByKey.get(modelKey);
    const schema = recordOf(capability.schema);
    const release = callablePublicationState({
      channelPrefix: channel.prefix,
      pricingPending: schema.pricingPending === true,
      endpointRoutable: schema.endpointRoutable === true
    });
    return { item, channel, capability, modelKey, release };
  });
  const callable = desired.filter((entry) => entry.release.publicEnabled);
  const unavailable = desired.filter((entry) => !entry.release.publicEnabled);
  const preview = {
    apply,
    providerKey: provider.providerKey,
    providerEndpoint: provider.endpointBaseUrl,
    providerModelListOk: providerTest.ok,
    providerResponseMs: providerTest.responseMs,
    providerModelCount: providerTest.modelCount,
    catalogModelCount: providerModelCatalog.length,
    callableCount: callable.length,
    callableGenerationCount: callable.filter((entry) => entry.item.modality === "image" || entry.item.modality === "video").length,
    callableByModality: {
      image: callable.filter((entry) => entry.item.modality === "image").length,
      video: callable.filter((entry) => entry.item.modality === "video").length,
      text: callable.filter((entry) => entry.item.modality === "text").length
    },
    unavailableCount: unavailable.length,
    sidcloudUnavailableCount: unavailable.filter((entry) => entry.channel.prefix === "sidcloud").length,
    pricingPendingUnavailableCount: unavailable.filter((entry) => recordOf(entry.capability.schema).pricingPending === true).length,
    missingUpstreamModels,
    missingCapabilities,
    verificationMode: "provider_model_listing_only",
    generationSubmitted: false
  };

  if (!apply) {
    console.log(JSON.stringify(preview, null, 2));
    return;
  }

  const now = new Date();
  const operations = desired.map((entry) => ({
    updateOne: {
      filter: { modelKey: entry.modelKey, deletedAt: null },
      update: {
        $set: {
          publicVisible: true,
          publicEnabled: entry.release.publicEnabled,
          status: entry.release.status,
          updatedAt: now,
          "schema.capabilityVerified": entry.release.capabilityVerified,
          "schema.callableConfigured": entry.release.callableConfigured,
          "schema.releaseBasis": "provider_model_listing",
          "schema.callableConfiguredAt": now.toISOString(),
          "schema.disabledReason": entry.release.disabledReason
        }
      }
    }
  }));
  const writeResult = await ModelCapabilityModel.bulkWrite(operations);

  const previousSettings = recordOf(provider.settings);
  provider.settings = {
    ...previousSettings,
    channelPublicationPolicy: {
      releaseBasis: "provider_model_listing",
      generationSubmitted: false,
      preserveOperationalStateDuringCatalogSync: true,
      forceSidcloudUnavailable: true,
      forcePricingPendingUnavailable: true,
      callableCount: callable.length,
      unavailableCount: unavailable.length,
      publishedAt: now.toISOString()
    }
  };
  provider.markModified("settings");
  await provider.save();

  const result = {
    ...preview,
    apply: true,
    matchedCount: writeResult.matchedCount,
    modifiedCount: writeResult.modifiedCount
  };
  await AuditLogModel.create({
    action: "publish_provider_callable_channels",
    module: "providers",
    targetId: String(provider._id),
    before: {
      onlineCount: capabilities.filter((item) => item.status === "online").length,
      publicEnabledCount: capabilities.filter((item) => item.publicEnabled === true).length
    },
    after: result,
    requestId: `system-provider-callable-publication-${Date.now()}`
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
