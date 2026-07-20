import { GenerationQuoteModel } from "../models/index.js";

const RETENTION_TTL_INDEX_NAME = "generation_quotes_unconsumed_ttl";

function isLegacyQuoteTtlIndex(index: Record<string, any>) {
  const keys = Object.entries(index.key || {});
  return keys.length === 1
    && keys[0][0] === "expiresAt"
    && keys[0][1] === 1
    && index.expireAfterSeconds !== undefined;
}

export async function migrateGenerationQuoteRetention() {
  try {
    await GenerationQuoteModel.createCollection();
  } catch (error: any) {
    if (error?.code !== 48 && error?.codeName !== "NamespaceExists") throw error;
  }
  const collection = GenerationQuoteModel.collection;
  const indexes = await collection.indexes();

  for (const index of indexes) {
    if (index.name && isLegacyQuoteTtlIndex(index as Record<string, any>)) {
      try {
        await collection.dropIndex(index.name);
      } catch (error: any) {
        if (error?.code !== 27 && error?.codeName !== "IndexNotFound") throw error;
      }
    }
  }

  const unbound = {
    consumedAt: { $exists: false },
    paymentOrderId: { $exists: false }
  };
  const now = new Date();
  await collection.deleteMany({
    ...unbound,
    expiresAt: { $type: "date", $lte: now }
  });
  await collection.updateMany(
    {
      ...unbound,
      purgeAt: { $exists: false },
      expiresAt: { $type: "date", $gt: now }
    },
    [{ $set: { purgeAt: "$expiresAt" } }]
  );
  await collection.updateMany(
    {
      purgeAt: { $exists: true },
      $or: [
        { consumedAt: { $exists: true } },
        { paymentOrderId: { $exists: true } }
      ]
    },
    { $unset: { purgeAt: 1 } }
  );
  await collection.createIndex(
    { purgeAt: 1 },
    { expireAfterSeconds: 0, name: RETENTION_TTL_INDEX_NAME }
  );
}
