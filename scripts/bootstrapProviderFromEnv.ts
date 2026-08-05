import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import { env } from "../src/config/env.js";
import { ProviderModel } from "../src/models/index.js";
import { encryptProviderApiKey } from "../src/services/provider.service.js";

async function main() {
  const endpointBaseUrl = String(env.NEWAPI_BASE_URL || "").trim().replace(/\/+$/, "");
  const apiKey = String(env.NEWAPI_API_KEY || env.NEWAPI_KEYS?.split(",").find(Boolean) || "").trim();
  if (!endpointBaseUrl) throw new Error("NEWAPI_BASE_URL is required.");
  if (!apiKey) throw new Error("NEWAPI_API_KEY or NEWAPI_KEYS is required.");

  await connectMongo();
  const now = new Date();
  const provider = await ProviderModel.findOneAndUpdate(
    { providerKey: "newapi" },
    {
      $set: {
        name: "NewAPI",
        type: "newapi",
        endpointBaseUrl,
        apiKeyEncrypted: encryptProviderApiKey(apiKey),
        status: "enabled",
        weight: 1,
        priority: 100,
        settings: {
          modelsEndpoint: "/v1/models",
          timeoutMs: 30_000,
          generationTimeoutMs: 20 * 60 * 1000,
          allowedModelPrefixes: ["camel", "sidcloud", "sub2api", "tuzi", "weai", "xiaoji"]
        },
        modelMapping: {},
        deletedAt: null,
        deletedBy: null,
        updatedAt: now
      },
      $setOnInsert: { createdAt: now }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  await ProviderModel.updateMany(
    { _id: { $ne: provider._id }, deletedAt: null },
    { $set: { status: "disabled", deletedAt: now, deletedBy: null } }
  );
  console.log(JSON.stringify({
    status: true,
    providerKey: provider.providerKey,
    endpointBaseUrl: provider.endpointBaseUrl,
    apiKeyConfigured: Boolean(provider.apiKeyEncrypted)
  }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectMongo().catch(() => undefined);
  });
