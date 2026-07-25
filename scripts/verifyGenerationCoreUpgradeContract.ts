import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { requiredInputModalitiesForValidatedTask } from "../src/services/generation.service.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = (file: string) => readFileSync(resolve(root, file), "utf8");
const includes = (text: string, pattern: string, message: string) => assert.ok(text.includes(pattern), message);

const models = source("src/models/index.ts");
const generation = source("src/services/generation.service.ts");
const routes = source("src/routes/user.routes.ts");
const adminRoutes = source("src/routes/admin.routes.ts");
const storage = source("src/providers/storage.provider.ts");
const mongo = source("src/db/mongoose.ts");
const quoteRetention = source("src/db/generation-quote-retention.ts");
const openapi = source("../docs/api/openapi.yaml");

for (const pattern of [
  "publicEnabled",
  "publicName",
  "qualityLabel",
  "pricingVersion",
  "generationQuoteSchema",
  "purgeAt",
  "generation_quotes_unconsumed_ttl",
  "sourceAssetId",
  "sourceWorkId",
  "inputAssetIds"
]) includes(models, pattern, `generation core models must include ${pattern}`);
assert.ok(!models.includes(".index({ expiresAt: 1 }, { expireAfterSeconds: 0 })"), "Consumed quotes must not use expiresAt TTL deletion.");

for (const pattern of [
  "export async function createGenerationQuote",
  "generationRequestHash",
  "GENERATION_QUOTE_MISMATCH",
  "consumedAt: new Date()",
  "$unset: { purgeAt: 1 }",
  "inputAssetTypes",
  "(selectedCapability || allowedModels.length) && !allowedModels.includes(requested)",
  "export async function prepareWorkReuseContext",
  "sourceAssetId: sourceAsset._id"
]) includes(generation, pattern, `generation service must include ${pattern}`);
assert.ok(!generation.includes('const primary = accepted.includes("image")'), "Model modality validation must not infer the uploaded type from slot configuration.");
assert.deepEqual(
  requiredInputModalitiesForValidatedTask({ inputAssetTypes: ["video", "image", "video"] }),
  ["video", "image"],
  "Model modality validation must use the distinct actual uploaded asset types."
);
assert.deepEqual(
  requiredInputModalitiesForValidatedTask({ inputAssetTypes: ["audio"] }),
  ["audio"],
  "Audio uploads must not be treated as image inputs."
);
const retryFunction = generation.slice(generation.indexOf("export async function retryGenerationTask"));
for (const pattern of ["const channelOfferId =", "await createGenerationQuote({", "quoteId: retryQuote?.quoteId"]) {
  includes(retryFunction, pattern, `generation retry must include ${pattern}`);
}

for (const pattern of [
  'userRouter.post("/generation-quotes"',
  'userRouter.post("/works/:id/reuse-context"',
  'clientRuntime: String(req.header("x-client-runtime") || "")',
  "channelOffers",
  "defaultChannelOfferId",
  "WORK_REUSE_FORBIDDEN"
]) includes(routes, pattern, `user routes must include ${pattern}`);
for (const pattern of [
  "GenerationQuoteModel.findOneAndUpdate",
  "paymentOrderId: { $exists: false }",
  "paymentOrderId: order._id",
  "$unset: { purgeAt: 1 }",
  'PaymentOrderModel.deleteOne({ _id: order._id, status: "pending" })'
]) {
  includes(routes, pattern, `generation payment quote retention must include ${pattern}`);
}

for (const pattern of [
  'resource === "generation-quotes"',
  "{ _id: objectId }",
  "{ userId: objectId }",
  "{ channelOfferId: objectId }",
  "{ taskId: objectId }",
  "{ paymentOrderId: objectId }"
]) includes(adminRoutes, pattern, `generation quote admin search must include ${pattern}`);

includes(mongo, "migrateGenerationQuoteRetention", "Mongo startup must run generation quote retention migration.");
for (const pattern of [
  'keys[0][0] === "expiresAt"',
  "dropIndex(index.name)",
  'error?.codeName !== "IndexNotFound"',
  'purgeAt: "$expiresAt"',
  "consumedAt: { $exists: true }",
  "paymentOrderId: { $exists: true }",
  "generation_quotes_unconsumed_ttl"
]) includes(quoteRetention, pattern, `generation quote retention migration must include ${pattern}`);

for (const pattern of [
  '"signed-put"',
  "signedPutUpload",
  "uploadModeFor",
  '"h5-x"',
  '"telegram-tma"',
  '"wechat-miniapp"',
  '"signed-post"',
  "signedPostUploadUrl",
  "isMiniappClientRuntime",
  "normalizedUploadMimeType",
  '"Content-Type": mimeType'
]) includes(storage, pattern, `storage policy must include ${pattern}`);

for (const pattern of [
  "/generation-quotes:",
  "/works/{id}/reuse-context:",
  "generationQuoteId:",
  "channelOfferId:",
  "uploadMode:"
]) includes(openapi, pattern, `OpenAPI generation core contract must include ${pattern}`);

console.log(JSON.stringify({
  checked: [
    "public generation channels",
    "persistent request-bound quotes",
    "consumed and payment-bound quote retention",
    "atomic quote consumption",
    "actual uploaded asset modality validation",
    "channel-aware generation retry quotes",
    "generation quote relation search",
    "complete work reuse context",
    "cross-user asset provenance",
    "runtime-aware signed PUT and POST uploads"
  ]
}, null, 2));
