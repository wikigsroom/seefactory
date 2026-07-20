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
import {
  parseProviderUpstreamPricing,
  resolveProviderCatalogPricing
} from "../src/config/providerPricing.js";
import { ECONOMY_POINT_RATES } from "../src/services/economy.service.js";

const PRICING_PATH = "/api/pricing";

async function fetchProviderPricing(endpointBaseUrl: string) {
  const url = new URL(PRICING_PATH, endpointBaseUrl.endsWith("/") ? endpointBaseUrl : `${endpointBaseUrl}/`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { accept: "application/json", "user-agent": "seeFactory-provider-pricing-sync/1.0" }
    });
    if (!response.ok) throw new Error(`Upstream pricing request failed with HTTP ${response.status}.`);
    return {
      sourceUrl: url.toString(),
      snapshot: parseProviderUpstreamPricing(await response.json())
    };
  } finally {
    clearTimeout(timer);
  }
}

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
  const existingCapabilities: any[] = await ModelCapabilityModel.find({ providerKey: "newapi" })
    .select("modelKey deletedAt status publicEnabled pricePoints priceCents pricingVersion schema")
    .lean();
  const existingCapabilityByKey = new Map(existingCapabilities.map((item: any) => [String(item.modelKey), item]));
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
  const { sourceUrl: pricingSourceUrl, snapshot: pricingSnapshot } = await fetchProviderPricing(provider.endpointBaseUrl);
  const resolvedPricing = resolveProviderCatalogPricing(
    pricingSnapshot,
    catalogIds,
    ECONOMY_POINT_RATES.USD
  );
  const pricingByModelName = new Map(resolvedPricing.map((item) => [item.modelName, item]));
  const fixedPricing = resolvedPricing.filter((item) => item.quotaType === 1);
  const meteredPricing = resolvedPricing.filter((item) => item.quotaType === 0);

  const preview = {
    apply,
    providerKey: provider.providerKey,
    modelCount: providerModelCatalog.length,
    familyCount: providerModelFamilyCatalog().length,
    stableCount: providerModelCatalog.filter((item) => providerChannelForModel(item.upstreamModelName)?.type === "stable").length,
    discountCount: providerModelCatalog.filter((item) => providerChannelForModel(item.upstreamModelName)?.type === "discount").length,
    pricingSourceUrl,
    upstreamPricingVersion: pricingSnapshot.pricingVersion,
    upstreamDefaultGroupRatio: pricingSnapshot.defaultGroupRatio,
    usdPointRate: ECONOMY_POINT_RATES.USD,
    pricingFormula: "ceil(model_price_usd * default_group_ratio * usd_point_rate)",
    fixedPriceCount: fixedPricing.length,
    meteredPriceCount: meteredPricing.length,
    pricePointDistribution: Object.fromEntries(
      [...new Set(fixedPricing.map((item) => item.pricePoints as number))]
        .sort((left, right) => left - right)
        .map((points) => [String(points), fixedPricing.filter((item) => item.pricePoints === points).length])
    ),
    meteredModels: meteredPricing.map((item) => item.modelName),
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
    modelChannelCatalogUpdatedAt: now.toISOString(),
    modelPricingPolicy: {
      sourceUrl: pricingSourceUrl,
      upstreamPricingVersion: pricingSnapshot.pricingVersion,
      sourceCurrency: "USD",
      pointCurrency: "CNY",
      defaultGroupRatio: pricingSnapshot.defaultGroupRatio,
      usdPointRate: ECONOMY_POINT_RATES.USD,
      roundingMode: "ceil",
      formula: "ceil(model_price_usd * default_group_ratio * usd_point_rate)",
      fixedPriceCount: fixedPricing.length,
      meteredPriceCount: meteredPricing.length,
      syncedAt: now.toISOString()
    }
  };
  provider.markModified("settings");
  await provider.save();

  for (const item of providerModelCatalog) {
    const channel = providerChannelForModel(item.upstreamModelName);
    if (!channel) throw new Error(`Channel definition missing for ${item.upstreamModelName}`);
    const capability = providerCapabilityDefaults(item.nodeType);
    const pricing = pricingByModelName.get(item.upstreamModelName);
    if (!pricing) throw new Error(`Pricing definition missing for ${item.upstreamModelName}`);
    const fixedPrice = pricing.quotaType === 1;
    const pricePoints = pricing.pricePoints ?? 0;
    const existing: any = existingCapabilityByKey.get(providerModelKey(item.upstreamModelName));
    const previousPricingVersion = Math.max(1, Number(existing?.pricingVersion || 1));
    const effectivePriceChanged = Number(existing?.pricePoints ?? existing?.priceCents ?? 0) !== pricePoints;
    const pricingVersion = effectivePriceChanged ? previousPricingVersion + 1 : previousPricingVersion;
    const disabledReason = !fixedPrice
      ? "按量计费暂未开放"
      : channel.prefix === "sidcloud" ? "优惠渠道暂未开放" : "";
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
          pricePoints,
          priceCents: pricePoints,
          pricingVersion,
          updatedAt: now,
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
            pricingPending: !fixedPrice,
            ...(disabledReason ? { disabledReason } : {}),
            upstreamPricing: {
              sourceUrl: pricingSourceUrl,
              pricingVersion: pricingSnapshot.pricingVersion,
              quotaType: pricing.quotaType === 1 ? "fixed_per_request" : "token_multiplier",
              modelPriceUsd: pricing.modelPriceUsd,
              modelRatio: pricing.modelRatio,
              completionRatio: pricing.completionRatio,
              defaultGroupRatio: pricingSnapshot.defaultGroupRatio,
              enabledGroups: pricing.enabledGroups,
              supportedEndpointTypes: pricing.supportedEndpointTypes,
              syncedAt: now.toISOString()
            },
            effectivePricing: fixedPrice ? {
              sourceCurrency: "USD",
              sourcePrice: pricing.modelPriceUsd,
              pointCurrency: "CNY",
              usdPointRate: ECONOMY_POINT_RATES.USD,
              roundingMode: "ceil",
              pricePoints
            } : null
          }
        },
        $setOnInsert: {
          latencyMs: 1000,
          createdAt: now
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
    fixedPricesConfigured: fixedPricing.length,
    meteredPricesPending: meteredPricing.length,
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
