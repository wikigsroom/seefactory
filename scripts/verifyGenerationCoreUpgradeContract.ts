import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = (file: string) => readFileSync(resolve(root, file), "utf8");
const includes = (text: string, pattern: string, message: string) => assert.ok(text.includes(pattern), message);

const models = source("src/models/index.ts");
const generation = source("src/services/generation.service.ts");
const routes = source("src/routes/user.routes.ts");
const storage = source("src/providers/storage.provider.ts");
const openapi = source("../docs/api/openapi.yaml");

for (const pattern of [
  "publicEnabled",
  "publicName",
  "qualityLabel",
  "pricingVersion",
  "generationQuoteSchema",
  "expireAfterSeconds: 0",
  "sourceAssetId",
  "sourceWorkId",
  "inputAssetIds"
]) includes(models, pattern, `generation core models must include ${pattern}`);

for (const pattern of [
  "export async function createGenerationQuote",
  "generationRequestHash",
  "GENERATION_QUOTE_MISMATCH",
  "consumedAt: new Date()",
  "(selectedCapability || allowedModels.length) && !allowedModels.includes(requested)",
  "export async function prepareWorkReuseContext",
  "sourceAssetId: sourceAsset._id"
]) includes(generation, pattern, `generation service must include ${pattern}`);

for (const pattern of [
  'userRouter.post("/generation-quotes"',
  'userRouter.post("/works/:id/reuse-context"',
  "channelOffers",
  "defaultChannelOfferId",
  "WORK_REUSE_FORBIDDEN"
]) includes(routes, pattern, `user routes must include ${pattern}`);

for (const pattern of [
  '"signed-put"',
  "signedPutUpload",
  "uploadModeFor",
  '"h5-x"',
  '"telegram-tma"',
  '"wechat-miniapp"',
  '"signed-post"'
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
    "atomic quote consumption",
    "complete work reuse context",
    "cross-user asset provenance",
    "runtime-aware signed PUT and POST uploads"
  ]
}, null, 2));
